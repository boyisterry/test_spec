import { z } from 'zod';

const DEFAULT_CLAUDE_ARGS = {
  outputFormat: 'stream-json',
  verbose: true,
  includePartialMessages: true,
  permissionMode: 'acceptEdits',
} as const;

const DEFAULT_AGENT = {
  description: 'Main TestSpec orchestration agent.',
  prompt:
    'You are the TestSpec master agent. Coordinate testing analysis, case generation, execution planning, and verification using the configured TestSpec skills.',
  skills: [] as string[],
} as const;

export const GatewayClaudeArgsSchema = z
  .object({
    outputFormat: z.enum(['text', 'json', 'stream-json']).default('stream-json'),
    verbose: z.boolean().default(true),
    includePartialMessages: z.boolean().default(true),
    permissionMode: z
      .enum(['acceptEdits', 'auto', 'bypassPermissions', 'default', 'dontAsk', 'plan'])
      .default('acceptEdits'),
    model: z.string().optional(),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
  })
  .passthrough();

export const GatewayAgentArgsSchema = z
  .object({
    outputFormat: z.enum(['text', 'json', 'stream-json']).optional(),
    verbose: z.boolean().optional(),
    includePartialMessages: z.boolean().optional(),
    permissionMode: z
      .enum(['acceptEdits', 'auto', 'bypassPermissions', 'default', 'dontAsk', 'plan'])
      .optional(),
    model: z.string().min(1).optional(),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
    extraArgs: z.array(z.string().min(1)).optional(),
  })
  .passthrough();

export const GatewayAgentSchema = z
  .object({
    description: z.string().min(1),
    prompt: z.string().min(1),
    skills: z.array(z.string().min(1)).default([]),
    args: GatewayAgentArgsSchema.optional(),
  })
  .passthrough();

export const GatewayWorkProjectSchema = z
  .object({
    description: z.string().optional(),
    rootDir: z.string().min(1).optional(),
    workDir: z.string().min(1).optional(),
    addDirs: z.array(z.string()).default([]),
  })
  .passthrough()
  .superRefine((value, context) => {
    if (!value.rootDir && !value.workDir) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Either rootDir or workDir must be configured for a work project.',
        path: ['rootDir'],
      });
    }
  });

export const GatewayProjectSchema = z
  .object({
    server: z
      .object({
        host: z.string().default('127.0.0.1'),
        port: z.number().int().min(1).max(65535).default(18789),
        dataDir: z.string().optional(),
      })
      .default({
        host: '127.0.0.1',
        port: 18789,
      }),
    claude: z
      .object({
        executable: z.string().min(1).default('claude'),
        defaultArgs: GatewayClaudeArgsSchema.default(DEFAULT_CLAUDE_ARGS),
        extraArgs: z.array(z.string()).default([]),
      })
      .default({
        executable: 'claude',
        defaultArgs: DEFAULT_CLAUDE_ARGS,
        extraArgs: [],
      }),
    workspace: z
      .object({
        cwd: z.string().default('.'),
        sharedDir: z.string().default('.testspec/shared'),
        runDir: z.string().default('.testspec/runs'),
        addDirs: z.array(z.string()).default(['.']),
      })
      .default({
        cwd: '.',
        sharedDir: '.testspec/shared',
        runDir: '.testspec/runs',
        addDirs: ['.'],
      }),
    orchestration: z
      .object({
        enabled: z.boolean().default(true),
        enforceReview: z.boolean().default(false),
        reviewerAgent: z.string().min(1).default('case-review-agent'),
        retrospectiveAgent: z.string().min(1).default('retrospective-knowledge-agent'),
        passPattern: z.string().min(1).default('\\bPASS\\b'),
        maxPlanRevisions: z.number().int().min(1).default(20),
        maxReworkRounds: z.number().int().min(0).default(3),
        maxAttemptsPerStep: z.number().int().min(1).default(3),
        maxParallelAgents: z.number().int().min(1).max(16).default(3),
        leaseTimeoutMs: z.number().int().min(10_000).default(90_000),
        autoResume: z.boolean().default(true),
        requireFinalReview: z.boolean().default(true),
      })
      .default({
        enabled: true,
        enforceReview: false,
        reviewerAgent: 'case-review-agent',
        retrospectiveAgent: 'retrospective-knowledge-agent',
        passPattern: '\\bPASS\\b',
        maxPlanRevisions: 20,
        maxReworkRounds: 3,
        maxAttemptsPerStep: 3,
        maxParallelAgents: 3,
        leaseTimeoutMs: 90_000,
        autoResume: true,
        requireFinalReview: true,
      }),
    masterAgent: z.string().min(1).default('testspec-master'),
    activeProject: z.string().min(1).default('default'),
    workProjects: z
      .record(z.string(), GatewayWorkProjectSchema)
      .default({}),
    agentTemplates: z
      .record(z.string(), GatewayAgentSchema)
      .default({}),
    agents: z
      .record(z.string(), GatewayAgentSchema)
      .default({
        'testspec-master': DEFAULT_AGENT,
      }),
  });

export type GatewayProjectConfigInput = z.input<typeof GatewayProjectSchema>;
export type GatewayProjectConfig = z.output<typeof GatewayProjectSchema>;
export type GatewayClaudeArgs = z.output<typeof GatewayClaudeArgsSchema>;
export type GatewayAgentArgs = z.output<typeof GatewayAgentArgsSchema>;
export type GatewayAgentConfig = z.output<typeof GatewayAgentSchema>;
export type GatewayWorkProjectConfig = z.output<typeof GatewayWorkProjectSchema>;

export interface ResolvedGatewayConfig extends GatewayProjectConfig {
  projectRoot: string;
  agentWorkspaces: Record<string, string>;
  workProjects: Record<string, GatewayWorkProjectConfig & {
    rootDir: string;
    workDir: string;
    addDirs: string[];
  }>;
  activeWorkProject?: GatewayWorkProjectConfig & {
    name: string;
    rootDir: string;
    workDir: string;
    addDirs: string[];
  };
  server: GatewayProjectConfig['server'] & {
    dataDir: string;
  };
  workspace: GatewayProjectConfig['workspace'] & {
    cwd: string;
    sharedDir: string;
    runDir: string;
    addDirs: string[];
    sharedDirConfigured: boolean;
  };
}
