import { Command } from 'commander';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ora from 'ora';
import { stringify as stringifyYaml } from 'yaml';
import {
  getSchemaDir,
  getProjectSchemasDir,
  getUserSchemasDir,
  getPackageSchemasDir,
  listSchemas,
} from '../core/artifact-graph/resolver.js';
import { parseSchema, SchemaValidationError } from '../core/artifact-graph/schema.js';
import type { SchemaYaml, Artifact } from '../core/artifact-graph/types.js';

/**
 * Schema source location type
 */
type SchemaSource = 'project' | 'user' | 'package';

/**
 * Result of checking a schema location
 */
interface SchemaLocation {
  source: SchemaSource;
  path: string;
  exists: boolean;
}

/**
 * Schema resolution info with shadowing details
 */
interface SchemaResolution {
  name: string;
  source: SchemaSource;
  path: string;
  shadows: Array<{ source: SchemaSource; path: string }>;
}

/**
 * Validation issue structure
 */
interface ValidationIssue {
  level: 'error' | 'warning';
  path: string;
  message: string;
}

/**
 * Check all three locations for a schema and return which ones exist.
 */
function checkAllLocations(
  name: string,
  projectRoot: string
): SchemaLocation[] {
  const locations: SchemaLocation[] = [];

  // Project location
  const projectDir = path.join(getProjectSchemasDir(projectRoot), name);
  const projectSchemaPath = path.join(projectDir, 'schema.yaml');
  locations.push({
    source: 'project',
    path: projectDir,
    exists: fs.existsSync(projectSchemaPath),
  });

  // User location
  const userDir = path.join(getUserSchemasDir(), name);
  const userSchemaPath = path.join(userDir, 'schema.yaml');
  locations.push({
    source: 'user',
    path: userDir,
    exists: fs.existsSync(userSchemaPath),
  });

  // Package location
  const packageDir = path.join(getPackageSchemasDir(), name);
  const packageSchemaPath = path.join(packageDir, 'schema.yaml');
  locations.push({
    source: 'package',
    path: packageDir,
    exists: fs.existsSync(packageSchemaPath),
  });

  return locations;
}

/**
 * Get resolution info for a schema including shadow detection.
 */
function getSchemaResolution(
  name: string,
  projectRoot: string
): SchemaResolution | null {
  const locations = checkAllLocations(name, projectRoot);
  const existingLocations = locations.filter((loc) => loc.exists);

  if (existingLocations.length === 0) {
    return null;
  }

  const active = existingLocations[0];
  const shadows = existingLocations.slice(1).map((loc) => ({
    source: loc.source,
    path: loc.path,
  }));

  return {
    name,
    source: active.source,
    path: active.path,
    shadows,
  };
}

/**
 * Get all schemas with resolution info.
 */
function getAllSchemasWithResolution(
  projectRoot: string
): SchemaResolution[] {
  const schemaNames = listSchemas(projectRoot);
  const results: SchemaResolution[] = [];

  for (const name of schemaNames) {
    const resolution = getSchemaResolution(name, projectRoot);
    if (resolution) {
      results.push(resolution);
    }
  }

  return results;
}

/**
 * Validate a schema and return issues.
 */
function validateSchema(
  schemaDir: string,
  verbose: boolean = false
): { valid: boolean; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const schemaPath = path.join(schemaDir, 'schema.yaml');

  // Check schema.yaml exists
  if (verbose) {
    console.log('  Checking schema.yaml exists...');
  }
  if (!fs.existsSync(schemaPath)) {
    issues.push({
      level: 'error',
      path: 'schema.yaml',
      message: 'schema.yaml not found',
    });
    return { valid: false, issues };
  }

  // Parse YAML
  if (verbose) {
    console.log('  Parsing YAML...');
  }
  let content: string;
  try {
    content = fs.readFileSync(schemaPath, 'utf-8');
  } catch (err) {
    issues.push({
      level: 'error',
      path: 'schema.yaml',
      message: `Failed to read file: ${(err as Error).message}`,
    });
    return { valid: false, issues };
  }

  // Validate against Zod schema
  if (verbose) {
    console.log('  Validating schema structure...');
  }
  let schema: SchemaYaml;
  try {
    schema = parseSchema(content);
  } catch (err) {
    if (err instanceof SchemaValidationError) {
      issues.push({
        level: 'error',
        path: 'schema.yaml',
        message: err.message,
      });
    } else {
      issues.push({
        level: 'error',
        path: 'schema.yaml',
        message: `Parse error: ${(err as Error).message}`,
      });
    }
    return { valid: false, issues };
  }

  // Check template files exist
  // Templates can be in schemaDir directly or in a templates/ subdirectory
  if (verbose) {
    console.log('  Checking template files...');
  }
  for (const artifact of schema.artifacts) {
    // Try templates subdirectory first (standard location), then root
    const templatePathInTemplates = path.join(schemaDir, 'templates', artifact.template);
    const templatePathInRoot = path.join(schemaDir, artifact.template);

    if (!fs.existsSync(templatePathInTemplates) && !fs.existsSync(templatePathInRoot)) {
      issues.push({
        level: 'error',
        path: `artifacts.${artifact.id}.template`,
        message: `Template file '${artifact.template}' not found for artifact '${artifact.id}'`,
      });
    }
  }

  // Dependency graph validation is already done by parseSchema
  // (it throws on cycles and invalid references)
  if (verbose) {
    console.log('  Dependency graph validation passed (via parseSchema)');
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Validate schema name format (kebab-case).
 */
function isValidSchemaName(name: string): boolean {
  return /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name);
}

/**
 * Copy a directory recursively.
 */
function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });

  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Default artifacts with descriptions for schema init.
 */
const DEFAULT_ARTIFACTS: Array<{
  id: string;
  description: string;
  generates: string;
  template: string;
}> = [
  {
    id: 'analysis',
    description: '测试分析，基于用户输入和文档生成测试分析与测试计划',
    generates: 'analysis.md',
    template: 'analysis.md',
  },
  {
    id: 'function_case',
    description: '功能用例，基于测试分析生成功能用例 Markdown 脑图并遵循质量标准',
    generates: 'specs/function_case/spec.md',
    template: 'function_case.md',
  },
  {
    id: 'ui_case',
    description: 'UI执行用例，基于测试分析和功能用例生成 Playwright 工具即时执行的 UI 用例并回写关联关系',
    generates: 'specs/ui_case/spec.md',
    template: 'ui_case.md',
  },
  {
    id: 'api_case',
    description: '接口执行用例，基于测试分析和接口文档生成由模型临时接口调用完成的接口用例',
    generates: 'specs/api_case/spec.md',
    template: 'api_case.md',
  },
  {
    id: 'tasks',
    description: '用例执行任务，由模型临时执行接口调用和调用 Playwright 工具执行 UI 用例并分析结果',
    generates: 'tasks.md',
    template: 'tasks.md',
  },
];

/**
 * Register the schema command and all its subcommands.
 */
export function registerSchemaCommand(program: Command): void {
  const schemaCmd = program
    .command('schema')
    .description('Manage workflow schemas [experimental]');

  // Experimental warning
  schemaCmd.hook('preAction', () => {
    console.error('Note: Schema commands are experimental and may change.');
  });

  // schema which
  schemaCmd
    .command('which [name]')
    .description('Show where a schema resolves from')
    .option('--json', 'Output as JSON')
    .option('--all', 'List all schemas with their resolution sources')
    .action(async (name?: string, options?: { json?: boolean; all?: boolean }) => {
      try {
        const projectRoot = process.cwd();

        if (options?.all) {
          // List all schemas
          const schemas = getAllSchemasWithResolution(projectRoot);

          if (options?.json) {
            console.log(JSON.stringify(schemas, null, 2));
          } else {
            if (schemas.length === 0) {
              console.log('No schemas found.');
              return;
            }

            // Group by source
            const bySource = {
              project: schemas.filter((s) => s.source === 'project'),
              user: schemas.filter((s) => s.source === 'user'),
              package: schemas.filter((s) => s.source === 'package'),
            };

            if (bySource.project.length > 0) {
              console.log('\nProject schemas:');
              for (const schema of bySource.project) {
                const shadowInfo = schema.shadows.length > 0
                  ? ` (shadows: ${schema.shadows.map((s) => s.source).join(', ')})`
                  : '';
                console.log(`  ${schema.name}${shadowInfo}`);
              }
            }

            if (bySource.user.length > 0) {
              console.log('\nUser schemas:');
              for (const schema of bySource.user) {
                const shadowInfo = schema.shadows.length > 0
                  ? ` (shadows: ${schema.shadows.map((s) => s.source).join(', ')})`
                  : '';
                console.log(`  ${schema.name}${shadowInfo}`);
              }
            }

            if (bySource.package.length > 0) {
              console.log('\nPackage schemas:');
              for (const schema of bySource.package) {
                console.log(`  ${schema.name}`);
              }
            }
          }
          return;
        }

        if (!name) {
          console.error('Error: Schema name is required (or use --all to list all schemas)');
          process.exitCode = 1;
          return;
        }

        const resolution = getSchemaResolution(name, projectRoot);

        if (!resolution) {
          const available = listSchemas(projectRoot);
          if (options?.json) {
            console.log(JSON.stringify({
              error: `Schema '${name}' not found`,
              available,
            }, null, 2));
          } else {
            console.error(`Error: Schema '${name}' not found`);
            console.error(`Available schemas: ${available.join(', ')}`);
          }
          process.exitCode = 1;
          return;
        }

        if (options?.json) {
          console.log(JSON.stringify(resolution, null, 2));
        } else {
          console.log(`Schema: ${resolution.name}`);
          console.log(`Source: ${resolution.source}`);
          console.log(`Path: ${resolution.path}`);

          if (resolution.shadows.length > 0) {
            console.log('\nShadows:');
            for (const shadow of resolution.shadows) {
              console.log(`  ${shadow.source}: ${shadow.path}`);
            }
          }
        }
      } catch (error) {
        console.error(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  // schema validate
  schemaCmd
    .command('validate [name]')
    .description('Validate a schema structure and templates')
    .option('--json', 'Output as JSON')
    .option('--verbose', 'Show detailed validation steps')
    .action(async (name?: string, options?: { json?: boolean; verbose?: boolean }) => {
      try {
        const projectRoot = process.cwd();

        if (!name) {
          // Validate all project schemas
          const projectSchemasDir = getProjectSchemasDir(projectRoot);

          if (!fs.existsSync(projectSchemasDir)) {
            if (options?.json) {
              console.log(JSON.stringify({
                valid: true,
                message: 'No project schemas directory found',
                schemas: [],
              }, null, 2));
            } else {
              console.log('No project schemas directory found.');
            }
            return;
          }

          const entries = fs.readdirSync(projectSchemasDir, { withFileTypes: true });
          const schemaResults: Array<{
            name: string;
            path: string;
            valid: boolean;
            issues: ValidationIssue[];
          }> = [];

          let anyInvalid = false;

          for (const entry of entries) {
            if (!entry.isDirectory()) continue;

            const schemaDir = path.join(projectSchemasDir, entry.name);
            const schemaPath = path.join(schemaDir, 'schema.yaml');

            if (!fs.existsSync(schemaPath)) continue;

            if (options?.verbose && !options?.json) {
              console.log(`\nValidating ${entry.name}...`);
            }

            const result = validateSchema(schemaDir, options?.verbose && !options?.json);
            schemaResults.push({
              name: entry.name,
              path: schemaDir,
              valid: result.valid,
              issues: result.issues,
            });

            if (!result.valid) {
              anyInvalid = true;
            }
          }

          if (options?.json) {
            console.log(JSON.stringify({
              valid: !anyInvalid,
              schemas: schemaResults,
            }, null, 2));
          } else {
            if (schemaResults.length === 0) {
              console.log('No schemas found in project.');
              return;
            }

            console.log('\nValidation Results:');
            for (const result of schemaResults) {
              const status = result.valid ? '✓' : '✗';
              console.log(`  ${status} ${result.name}`);
              for (const issue of result.issues) {
                console.log(`    ${issue.level}: ${issue.message}`);
              }
            }

            if (anyInvalid) {
              process.exitCode = 1;
            }
          }
          return;
        }

        // Validate specific schema
        const schemaDir = getSchemaDir(name, projectRoot);

        if (!schemaDir) {
          const available = listSchemas(projectRoot);
          if (options?.json) {
            console.log(JSON.stringify({
              valid: false,
              error: `Schema '${name}' not found`,
              available,
            }, null, 2));
          } else {
            console.error(`Error: Schema '${name}' not found`);
            console.error(`Available schemas: ${available.join(', ')}`);
          }
          process.exitCode = 1;
          return;
        }

        if (options?.verbose && !options?.json) {
          console.log(`Validating ${name}...`);
        }

        const result = validateSchema(schemaDir, options?.verbose && !options?.json);

        if (options?.json) {
          console.log(JSON.stringify({
            name,
            path: schemaDir,
            valid: result.valid,
            issues: result.issues,
          }, null, 2));
        } else {
          if (result.valid) {
            console.log(`✓ Schema '${name}' is valid`);
          } else {
            console.log(`✗ Schema '${name}' has errors:`);
            for (const issue of result.issues) {
              console.log(`  ${issue.level}: ${issue.message}`);
            }
            process.exitCode = 1;
          }
        }
      } catch (error) {
        if (options?.json) {
          console.log(JSON.stringify({
            valid: false,
            error: (error as Error).message,
          }, null, 2));
        } else {
          console.error(`Error: ${(error as Error).message}`);
        }
        process.exitCode = 1;
      }
    });

  // schema fork
  schemaCmd
    .command('fork <source> [name]')
    .description('Copy an existing schema to project for customization')
    .option('--json', 'Output as JSON')
    .option('--force', 'Overwrite existing destination')
    .action(async (source: string, name?: string, options?: { json?: boolean; force?: boolean }) => {
      const spinner = options?.json ? null : ora();

      try {
        const projectRoot = process.cwd();
        const destinationName = name || `${source}-custom`;

        // Validate destination name
        if (!isValidSchemaName(destinationName)) {
          if (options?.json) {
            console.log(JSON.stringify({
              forked: false,
              error: `Invalid schema name '${destinationName}'. Use kebab-case (e.g., my-workflow)`,
            }, null, 2));
          } else {
            console.error(`Error: Invalid schema name '${destinationName}'`);
            console.error('Schema names must be kebab-case (e.g., my-workflow)');
          }
          process.exitCode = 1;
          return;
        }

        // Find source schema
        const sourceDir = getSchemaDir(source, projectRoot);
        if (!sourceDir) {
          const available = listSchemas(projectRoot);
          if (options?.json) {
            console.log(JSON.stringify({
              forked: false,
              error: `Schema '${source}' not found`,
              available,
            }, null, 2));
          } else {
            console.error(`Error: Schema '${source}' not found`);
            console.error(`Available schemas: ${available.join(', ')}`);
          }
          process.exitCode = 1;
          return;
        }

        // Determine source location
        const sourceResolution = getSchemaResolution(source, projectRoot);
        const sourceLocation = sourceResolution?.source || 'package';

        // Check destination
        const destinationDir = path.join(getProjectSchemasDir(projectRoot), destinationName);

        if (fs.existsSync(destinationDir)) {
          if (!options?.force) {
            if (options?.json) {
              console.log(JSON.stringify({
                forked: false,
                error: `Schema '${destinationName}' already exists`,
                suggestion: 'Use --force to overwrite',
              }, null, 2));
            } else {
              console.error(`Error: Schema '${destinationName}' already exists at ${destinationDir}`);
              console.error('Use --force to overwrite');
            }
            process.exitCode = 1;
            return;
          }

          // Remove existing
          if (spinner) spinner.start(`Removing existing schema '${destinationName}'...`);
          fs.rmSync(destinationDir, { recursive: true });
        }

        // Copy schema
        if (spinner) spinner.start(`Forking '${source}' to '${destinationName}'...`);
        copyDirRecursive(sourceDir, destinationDir);

        // Update name in schema.yaml
        const destSchemaPath = path.join(destinationDir, 'schema.yaml');
        const schemaContent = fs.readFileSync(destSchemaPath, 'utf-8');
        const schema = parseSchema(schemaContent);
        schema.name = destinationName;

        fs.writeFileSync(destSchemaPath, stringifyYaml(schema));

        if (spinner) spinner.succeed(`Forked '${source}' to '${destinationName}'`);

        if (options?.json) {
          console.log(JSON.stringify({
            forked: true,
            source,
            sourcePath: sourceDir,
            sourceLocation,
            destination: destinationName,
            destinationPath: destinationDir,
          }, null, 2));
        } else {
          console.log(`\nSource: ${sourceDir} (${sourceLocation})`);
          console.log(`Destination: ${destinationDir}`);
          console.log(`\nYou can now customize the schema at:`);
          console.log(`  ${destinationDir}/schema.yaml`);
        }
      } catch (error) {
        if (spinner) spinner.fail(`Fork failed`);
        if (options?.json) {
          console.log(JSON.stringify({
            forked: false,
            error: (error as Error).message,
          }, null, 2));
        } else {
          console.error(`Error: ${(error as Error).message}`);
        }
        process.exitCode = 1;
      }
    });

  // schema init
  schemaCmd
    .command('init <name>')
    .description('Create a new project-local schema')
    .option('--json', 'Output as JSON')
    .option('--description <text>', 'Schema description')
    .option('--artifacts <list>', 'Comma-separated artifact IDs (analysis,function_case,ui_case,api_case,tasks)')
    .option('--default', 'Set as project default schema')
    .option('--no-default', 'Do not prompt to set as default')
    .option('--force', 'Overwrite existing schema')
    .action(async (
      name: string,
      options?: {
        json?: boolean;
        description?: string;
        artifacts?: string;
        default?: boolean;
        force?: boolean;
      }
    ) => {
      const spinner = options?.json ? null : ora();

      try {
        const projectRoot = process.cwd();

        // Validate name
        if (!isValidSchemaName(name)) {
          if (options?.json) {
            console.log(JSON.stringify({
              created: false,
              error: `Invalid schema name '${name}'. Use kebab-case (e.g., my-workflow)`,
            }, null, 2));
          } else {
            console.error(`Error: Invalid schema name '${name}'`);
            console.error('Schema names must be kebab-case (e.g., my-workflow)');
          }
          process.exitCode = 1;
          return;
        }

        const schemaDir = path.join(getProjectSchemasDir(projectRoot), name);

        // Check if exists
        if (fs.existsSync(schemaDir)) {
          if (!options?.force) {
            if (options?.json) {
              console.log(JSON.stringify({
                created: false,
                error: `Schema '${name}' already exists`,
                suggestion: 'Use --force to overwrite or "testspec schema fork" to copy',
              }, null, 2));
            } else {
              console.error(`Error: Schema '${name}' already exists at ${schemaDir}`);
              console.error('Use --force to overwrite or "testspec schema fork" to copy');
            }
            process.exitCode = 1;
            return;
          }

          if (spinner) spinner.start(`Removing existing schema '${name}'...`);
          fs.rmSync(schemaDir, { recursive: true });
        }

        // Determine artifacts and description
        let description: string;
        let selectedArtifactIds: string[];

        // Check if we have explicit flags (non-interactive mode)
        const hasExplicitOptions = options?.description !== undefined || options?.artifacts !== undefined;
        const isInteractive = !options?.json && !hasExplicitOptions && process.stdout.isTTY;

        if (isInteractive) {
          // Interactive mode
          const { input, checkbox, confirm } = await import('@inquirer/prompts');

          description = await input({
            message: 'Schema description:',
            default: `Custom workflow schema for ${name}`,
          });

          const artifactChoices = DEFAULT_ARTIFACTS.map((a) => ({
            name: a.id,
            value: a.id,
            checked: true,
          }));

          selectedArtifactIds = await checkbox({
            message: 'Select artifacts to include:',
            choices: artifactChoices,
          });

          if (selectedArtifactIds.length === 0) {
            console.error('Error: At least one artifact must be selected');
            process.exitCode = 1;
            return;
          }

          // Ask about setting as default (unless --no-default was passed)
          if (options?.default === undefined) {
            const setAsDefault = await confirm({
              message: 'Set as project default schema?',
              default: false,
            });

            if (setAsDefault) {
              options = { ...options, default: true };
            }
          }
        } else {
          // Non-interactive mode
          description = options?.description || `Custom workflow schema for ${name}`;

          if (options?.artifacts) {
            selectedArtifactIds = options.artifacts.split(',').map((a) => a.trim());

            // Validate artifact IDs
            const validIds = DEFAULT_ARTIFACTS.map((a) => a.id);
            for (const id of selectedArtifactIds) {
              if (!validIds.includes(id)) {
                if (options?.json) {
                  console.log(JSON.stringify({
                    created: false,
                    error: `Unknown artifact '${id}'`,
                    valid: validIds,
                  }, null, 2));
                } else {
                  console.error(`Error: Unknown artifact '${id}'`);
                  console.error(`Valid artifacts: ${validIds.join(', ')}`);
                }
                process.exitCode = 1;
                return;
              }
            }
          } else {
            // Default to all artifacts
            selectedArtifactIds = DEFAULT_ARTIFACTS.map((a) => a.id);
          }
        }

        // Create schema directory
        if (spinner) spinner.start(`Creating schema '${name}'...`);
        fs.mkdirSync(schemaDir, { recursive: true });

        // Build artifacts array with proper dependencies
        const selectedArtifacts = selectedArtifactIds.map((id) => {
          const template = DEFAULT_ARTIFACTS.find((a) => a.id === id)!;
          const artifact: Artifact = {
            id: template.id,
            generates: template.generates,
            description: template.description,
            template: template.template,
            requires: [],
          };

          // Set up dependencies based on the default TestSpec workflow.
          if (id === 'function_case' || id === 'api_case') {
            artifact.requires = selectedArtifactIds.includes('analysis') ? ['analysis'] : [];
          } else if (id === 'ui_case') {
            const requires: string[] = [];
            if (selectedArtifactIds.includes('analysis')) requires.push('analysis');
            if (selectedArtifactIds.includes('function_case')) requires.push('function_case');
            artifact.requires = requires;
          } else if (id === 'tasks') {
            const requires: string[] = [];
            if (selectedArtifactIds.includes('analysis')) requires.push('analysis');
            if (selectedArtifactIds.includes('function_case')) requires.push('function_case');
            if (selectedArtifactIds.includes('ui_case')) requires.push('ui_case');
            if (selectedArtifactIds.includes('api_case')) requires.push('api_case');
            artifact.requires = requires;
          }

          return artifact;
        });

        // Create schema.yaml
        const schema: SchemaYaml = {
          name,
          version: 1,
          description,
          artifacts: selectedArtifacts,
        };

        // Add apply phase if tasks is included
        if (selectedArtifactIds.includes('tasks')) {
          schema.apply = {
            requires: ['tasks'],
            tracks: 'tasks.md',
          };
        }

        fs.writeFileSync(
          path.join(schemaDir, 'schema.yaml'),
          stringifyYaml(schema)
        );

        // Create template files in templates/ subdirectory (standard location)
        const templatesDir = path.join(schemaDir, 'templates');
        for (const artifact of selectedArtifacts) {
          const templatePath = path.join(templatesDir, artifact.template);
          const templateDir = path.dirname(templatePath);

          if (!fs.existsSync(templateDir)) {
            fs.mkdirSync(templateDir, { recursive: true });
          }

          // Create default template content
          const templateContent = createDefaultTemplate(artifact.id);
          fs.writeFileSync(templatePath, templateContent);
        }

        // Update config if --default
        if (options?.default) {
          const configPath = path.join(projectRoot, 'testspec', 'config.yaml');

          if (fs.existsSync(configPath)) {
            const { parse: parseYaml, stringify: stringifyYaml2 } = await import('yaml');
            const configContent = fs.readFileSync(configPath, 'utf-8');
            const config = parseYaml(configContent) || {};
            config.defaultSchema = name;
            fs.writeFileSync(configPath, stringifyYaml2(config));
          } else {
            // Create config file
            const configDir = path.dirname(configPath);
            if (!fs.existsSync(configDir)) {
              fs.mkdirSync(configDir, { recursive: true });
            }
            fs.writeFileSync(configPath, stringifyYaml({ defaultSchema: name }));
          }
        }

        if (spinner) spinner.succeed(`Created schema '${name}'`);

        if (options?.json) {
          console.log(JSON.stringify({
            created: true,
            path: schemaDir,
            schema: name,
            artifacts: selectedArtifactIds,
            setAsDefault: options?.default || false,
          }, null, 2));
        } else {
          console.log(`\nSchema created at: ${schemaDir}`);
          console.log(`\nArtifacts: ${selectedArtifactIds.join(', ')}`);
          if (options?.default) {
            console.log(`\nSet as project default schema.`);
          }
          console.log(`\nNext steps:`);
          console.log(`  1. Edit ${schemaDir}/schema.yaml to customize artifacts`);
          console.log(`  2. Modify templates in the schema directory`);
          console.log(`  3. Use with: testspec new --schema ${name}`);
        }
      } catch (error) {
        if (spinner) spinner.fail(`Creation failed`);
        if (options?.json) {
          console.log(JSON.stringify({
            created: false,
            error: (error as Error).message,
          }, null, 2));
        } else {
          console.error(`Error: ${(error as Error).message}`);
        }
        process.exitCode = 1;
      }
    });
}

/**
 * Create default template content for an artifact.
 */
function createDefaultTemplate(artifactId: string): string {
  switch (artifactId) {
    case 'analysis':
      return `# 测试分析模板

> 输入来源：用户输入、业务说明、接口文档、设计稿、会议纪要、历史缺陷和项目代码。
> 输出要求：本文件保存为 testspec/changes/<change>/analysis.md，同时生成 testspec/changes/<change>/test_plan.md。

## 功能分析（重要）

### 1. 产品背景

### 2. 功能点分析与拆解（重要）

### 3. 变更影响面&回归范围分析

### 4. 联调范围（可裁剪）

## 功能分析拆解（可根据项目裁剪）

### 1. 资损分析

### 2. 兼容分析

### 3. 环境准备

### 4. 数据准备

### 5. 性能

---

# 测试计划模板（另存为 test_plan.md）

## 1. 测试目标

## 2. 本次测试涉及模块

| 系统/产线 | 模块 | 页面/接口/任务 | 测试类型 | 负责人 | 备注 |
| --- | --- | --- | --- | --- | --- |
|  |  |  | 功能/UI执行用例/接口执行用例/联调/回归 |  |  |

## 3. 测试范围

### 3.1 功能测试范围

### 3.2 UI 执行用例范围

### 3.3 接口执行用例范围

### 3.4 回归范围

## 4. 环境、角色权限和数据准备

## 5. 执行顺序和准入条件

## 6. 完成标准

## 7. 风险和待确认问题

---

# 专项测试覆盖识别（强制）

> **目的**：分析阶段为每个待测对象（接口 / 页面 / 流程）打上专项测试 skill 标签，用例生成阶段会读取此表自动路由专项 skill。
> **门禁**：本表缺失或留有空白行时，\`api-test-case-generator\` skill、\`ui-playwright-test\` skill、\`gen-req-test-cases\` skill 会停止生成。

## A. 接口侧（依据 \`api-test-case-generator\` skill 路由表）

为每个本次涉及的接口逐项填写"是"；命中即"必须按对应辅助 skill 生成专项用例"。

| 接口（Method + Path） | 边界值<br/>\`api-basic-validation\` skill | 格式<br/>\`api-basic-validation\` skill | 空值<br/>\`api-basic-validation\` skill | 枚举<br/>\`api-basic-validation\` skill | 安全<br/>\`api-basic-validation\` skill | 组合<br/>\`api-basic-validation\` skill | 分页<br/>\`api-basic-validation\` skill | 兼容性<br/>\`api-compatibility\` skill | 幂等<br/>\`api-idempotency\` skill | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 例：POST /api/payroll/approve |  |  | 是 |  | 是 |  |  |  | 是（状态） | 写操作 + 状态机 |

> 触发判定：金额/年龄/长度→边界值；手机/邮箱/身份证→格式；任一必填字段→空值；任一枚举字段→枚举；
> 任一鉴权接口→安全；多互相影响参数→组合；带 pageNum/pageSize→分页；
> 字段类型/必填/枚举变更→兼容性；POST/PUT/PATCH/DELETE→幂等（GET 跳过）。

## B. UI 侧（依据 \`ui-playwright-test\` skill 路由表）

为每个本次涉及的页面/组件逐项填写"是"；命中即"必须按对应辅助 skill 生成专项用例"。

| 页面/组件 | 边界<br/>\`ui-boundary-validation\` skill | 并发触发<br/>\`ui-concurrency-test\` skill | 异常处理<br/>\`ui-exception-handling\` skill | 权限<br/>\`ui-permission-validation\` skill | 兼容/响应式<br/>\`ui-compatibility-test\` skill | 通用验证<br/>\`ui-validation-strategy\` skill | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 例：工资单审批页 | 是 | 是 | 是 | 是 |  | 是 | 关键提交按钮，多角色 |

> 触发判定：表单输入字段→边界；提交/审批/下单按钮→并发触发；调后端且需验错误分支→异常处理；
> 多角色/多租户/RBAC→权限；响应式/多视口/跨浏览器→兼容；任何 UI 任务都要勾通用验证。

## C. 联动建议

完成上表后，列出推荐的用例生成路径：

- 每条接口/页面对应的"必须生成的专项用例数 / 推荐辅助 skill 列表"
- 优先级建议（P0：所有勾选必出；P1：可分批；P2：可只做基本路径）
`;

    case 'function_case':
      return `# 功能测试用例 Markdown 脑图

> 最终功能用例 Markdown 脑图保存到：function_case/<一级模块>/<二级子模块>.md
> 当前变更追踪文件保存到：testspec/changes/<change>/specs/function_case/spec.md
> 禁止生成 CSV。

### <一级模块>

#### <二级子模块>

- 验证<具体验证对象>
  - 目录/模块：<模块路径>
  - 测试类型：<正向/异常/边界/业务规则>
  - 优先级：<P0/P1/P2>
  - 负责人：<负责人或待分配>
  - 关联接口用例：<AC-XXXXXX（场景简述）；无则填「无」>
  - 关联UI用例：<UC-XXXXXX（场景简述）；无则填「无」>
  - UI执行：待生成；执行方式：模型调用 Playwright 工具
  - 数据准备：
    - 【D1】<准备单个或多个测试数据、角色、状态、配置或依赖条件>
  - 操作步骤：
    - 【S1】<独立操作步骤一>
    - 【S2】<独立操作步骤二>
  - 验证点：
    - 【V1】【逻辑】<业务规则、状态流转、权限或计算逻辑验证>
    - 【V2】【数据库】<数据库字段、记录数、副作用或持久化一致性验证>

## ADDED Requirements

### Requirement: <功能点或功能用例组>

<说明该功能点的测试范围、业务价值、风险和覆盖目标。>

#### Scenario: <功能场景名称>
- **Title**: 验证<具体验证对象>
- **Directory/Module**: <目录/模块>
- **Type**: <正向/异常/边界/业务规则>
- **Priority**: <P0/P1/P2>
- **Owner**: <负责人或待分配>
- **Related API Cases**: <AC-XXXXXX（场景简述）；无则填「无」>
- **Related UI Cases**: <UC-XXXXXX（场景简述）；无则填「无」>
- **UI Execution**: 待生成；执行方式：模型调用 Playwright 工具
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、角色、状态、配置或依赖条件>
- **操作步骤**:
  - 【S1】<独立操作步骤一>
  - 【S2】<独立操作步骤二>
- **验证点**:
  - 【V1】【逻辑】<业务规则、状态流转、权限或计算逻辑验证>
  - 【V2】【数据库】<数据库字段、记录数、副作用或持久化一致性验证>

## 测试用例编写质量标准

### 数据准备要求

- 数据准备可包含一条或多条，编号使用 \`【D1】\`、\`【D2】\` 连续递增。
- 写清测试数据、角色权限、状态、配置、依赖服务或环境前提；需要造数时说明造数方式。
- 如果不知道数据准备方式或入口，先查询 \`knowledge/\` 知识库；仍缺失时标注“待确认”。

### 操作步骤要求

- 操作步骤可包含一条或多条，编号使用 \`【S1】\`、\`【S2】\` 连续递增。
- 每个步骤描述一个独立操作，例如查询、点击、输入、调用接口、核查或对比。
- 如果不知道操作路径，先查询 \`knowledge/\` 知识库；仍缺失时标注“待确认”。
- 禁止将“验证xxx是否正确”作为步骤；步骤是操作，不是验证结论。

### 验证点要求

- 验证点可包含一条或多条，编号使用 \`【V1】\`、\`【V2】\` 连续递增。
- 每条验证点必须是一个可执行断言，并标注数据源或验证类型。
- 验证点必须覆盖 \`[逻辑]\` 和 \`[数据库]\`；确实不适用时写明“不适用”及原因。
- 推荐标签：\`[UI]\`、\`[接口]\`、\`[数据库]\`、\`[逻辑]\`、\`[日志]\`、\`[缓存]\`。

### 优先级定义

| 级别 | 定义 | 典型场景 | 用例比例参考 |
| --- | --- | --- | --- |
| P0 | 核心主流程，必须通过；资损/数据一致性/状态机核心路径 | 审批通过主流程、金额计算核心逻辑、状态流转关键节点 | 控制在 30% 以内 |
| P1 | 重要功能，影响主业务；边界场景、角色权限、关键异常 | 边界值校验、权限拦截、审批驳回流程 | 约 50% |
| P2 | 边缘场景、优化项；低频路径、UI 细节验证 | 文案展示、样式兼容、低频异常 | 约 20% |

### 示例用例

用例标题: 验证审批人点击"通过"后工资单状态变为已审批
目录/模块: 加盟店工资单审批/审批操作/审批通过
测试类型: 正向
优先级: P0
数据准备:
  【D1】存在状态为「待审批」的工资单，审批人字段为当前测试用户
  【D2】当前测试用户具备工资单审批权限
操作步骤:
  【S1】使用审批人角色上下文进入工资单审批列表
  【S2】找到目标工资单，点击「审批」按钮
  【S3】在审批弹窗中点击「通过」
验证点:
  【V1】【UI】审批弹窗关闭，页面弹出「审批通过」提示
  【V2】【逻辑】工资单状态从「待审批」流转为「已审批」，审批流程结束
  【V3】【数据库】工资单主表状态字段更新为已审批，审批时间和审批人字段写入当前操作信息
`;

    case 'ui_case':
      return `# UI 执行用例关联

> UI 用例由模型调用 Playwright 工具即时执行，不沉淀 pytest、POM 或其他 UI 自动化脚本。
> 本文件记录功能用例与 UI 执行用例的关联关系，保存到：testspec/changes/<change>/specs/ui_case/spec.md
> 同步回写功能用例脑图：function_case/<一级模块>/<二级子模块>.md
> 最终 UI 用例规范文档保存到：ui_case/<一级模块>/<二级子模块>.md

## UI 用例映射表

| 功能用例标题 | 模块路径 | UI 用例 ID | UI 用例名称 | 执行方式 | 状态 | 验证点摘要 | 负责人 |
| --- | --- | --- | --- | --- | --- | --- | --- |
|  |  | UC-XXXXXX/待生成 |  | 模型调用 Playwright 工具即时执行 | 已生成/待生成/待确认/不可执行 |  |  |

## 回写到功能用例的标记格式

在对应功能用例条目下新增或更新：

\`\`\`markdown
- 关联UI用例：UC-XXXXXX（<场景简述>）
- UI执行：已生成；执行方式：模型调用 Playwright 工具
\`\`\`

如果暂时不能创建 UI 用例：

\`\`\`markdown
- 关联UI用例：无
- UI执行：待生成；执行方式：模型调用 Playwright 工具；阻塞原因：<原因>
\`\`\`

## ADDED Requirements

### Requirement: <UI 执行用例组>

#### Scenario: <UI 场景名称>
- **CaseID**: UC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Linked Functional Case**: <功能用例标题>
- **Module**: <模块路径>
- **Page/Flow**: <页面或流程>
- **Key Elements**: <关键元素、可定位文案、role、test-id 或 URL>
- **Execution Mode**: 模型调用 Playwright 工具即时操作浏览器，不沉淀脚本
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、角色、状态、配置、页面入口或鉴权状态>
- **操作步骤**:
  - 【S1】<打开页面、点击、输入、选择、提交、导航等 Playwright 可执行操作>
- **验证点**:
  - 【V1】【UI】<页面文案、组件状态、按钮显隐、URL 或交互反馈验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>
`;

    case 'api_case':
      return `# 接口执行用例变更

> 接口执行用例同步写入项目根目录：api_case/<一级模块>/<二级子模块>.md
> 当前变更追踪文件保存到：testspec/changes/<change>/specs/api_case/spec.md
> 执行层面不沉淀接口自动化脚本；执行时由模型基于用例临时编写接口调用或使用现有调试工具完成。

## ADDED Requirements

### Requirement: <接口或接口业务流>

<说明该接口或接口业务流的测试范围、风险、依赖和覆盖目标。>

#### Scenario: <接口场景名称>
- **CaseID**: AC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Category**: <正向/反向/边界/流程串联/状态转换/数据依赖/异常>
- **Method/Path**: <METHOD> <PATH>
- **Headers/Auth**: <鉴权、Header、Token 来源>
- **Request Params/Body**: <请求参数或请求体>
- **Execution Mode**: 模型临时编写接口调用并执行，不沉淀脚本
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、状态、角色、配置、依赖接口或清理方案>
- **操作步骤**:
  - 【S1】<按接口契约构造请求并发起调用>
- **验证点**:
  - 【V1】【接口】<状态码、业务码、响应字段、错误码或消息验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限、幂等或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>
`;

    case 'tasks':
      return `# 用例执行任务

## 1. 环境与数据准备

- [ ] 1.1 确认测试环境、依赖服务、角色权限和联调参与方
- [ ] 1.2 基于 analysis.md、test_plan.md、function_case、ui_case、api_case 梳理本次需要的数据准备清单
- [ ] 1.3 对数据准备或操作路径不明确的任务查询 knowledge/；仍缺失则标注待确认并暂停对应用例

## 2. 用例执行

- [ ] 2.1 按 api_case/<一级模块>/<二级子模块>.md 执行接口用例：由模型临时编写接口调用并记录请求、响应和验证结果
- [ ] 2.2 按 ui_case/<一级模块>/<二级子模块>.md 执行 UI 用例：由模型调用 Playwright 工具操作页面并记录页面证据
- [ ] 2.3 分析接口用例失败结果，记录请求、响应、日志、数据库变化和逻辑验证结论
- [ ] 2.4 分析 UI 用例失败结果，记录页面、元素、截图、网络请求、数据库变化和逻辑验证结论
- [ ] 2.5 检查功能用例脑图已写入 function_case/<一级模块>/<二级子模块>.md，接口用例已写入 api_case/<一级模块>/<二级子模块>.md
- [ ] 2.6 检查功能用例已回写 UI 用例 ID，UI 映射已写入 specs/ui_case/spec.md，并最终归档到 ui_case/<一级模块>/<二级子模块>.md

## 3. 调试与回归

- [ ] 3.1 定位失败用例，记录缺陷、日志、请求响应、页面证据、数据库证据和复现步骤
- [ ] 3.2 修复后按接口用例重新执行临时接口调用并复核验证点
- [ ] 3.3 修复后按 UI 用例重新调用 Playwright 工具执行并复核验证点
`;

    default:
      return `## ${artifactId}

<!-- Add content here -->
`;
  }
}
