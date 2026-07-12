import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { copyStaticAssets } from './assets.mjs';
import { runTsc } from './tsc.mjs';
import { verifyBuildOutputs } from './verify.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function cleanDist() {
  const distDir = path.join(rootDir, 'dist');
  if (existsSync(distDir)) {
    console.log('Cleaning dist directory...');
    rmSync(distDir, { recursive: true, force: true });
  }
}

function compileRuntime() {
  console.log('Compiling runtime (CLI, gateway, desktop host)...');
  runTsc(path.join(rootDir, 'tsconfig.json'));
}

function compileWebClient() {
  console.log('Compiling browser web console...');
  runTsc(path.join(rootDir, 'tsconfig.web.json'));
}

function copyAssets() {
  console.log('Copying static UI assets...');
  copyStaticAssets(rootDir);
}

function verify() {
  console.log('Verifying build outputs...');
  verifyBuildOutputs(rootDir);
}

function parseArgs(argv) {
  const assetsOnly = argv.includes('--assets-only');
  const runtimeOnly = argv.includes('--runtime-only');
  const webOnly = argv.includes('--web-only');

  return {
    clean: !argv.includes('--no-clean'),
    runtime: !webOnly && !assetsOnly,
    web: !runtimeOnly && !assetsOnly,
    assets: !runtimeOnly,
    verifyOutputs: !argv.includes('--no-verify'),
  };
}

export function build(options = {}) {
  const {
    clean = true,
    runtime = true,
    web = true,
    assets = true,
    verifyOutputs = true,
  } = options;

  console.log('Building TestSpec...\n');

  if (clean) {
    cleanDist();
  }

  if (runtime) {
    compileRuntime();
  }

  if (web) {
    compileWebClient();
  }

  if (assets) {
    copyAssets();
  }

  if (verifyOutputs) {
    verify();
  }

  console.log('\nBuild completed successfully!');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    build(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error('\nBuild failed!');
    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error(error);
    }
    process.exit(1);
  }
}
