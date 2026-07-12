import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const requiredBuildOutputs = [
  'dist/cli/index.js',
  'dist/client/app/main.js',
  'dist/client/app/preload.cjs',
  'dist/client/renderer/index.html',
  'dist/client/renderer/app.js',
  'dist/client/web/index.html',
  'dist/client/web/app.js',
  'dist/client/core/browser-rpc-client.js',
];

export function verifyBuildOutputs(rootDir = process.cwd()) {
  const missing = requiredBuildOutputs.filter((relativePath) => {
    const absolutePath = path.join(rootDir, relativePath);
    return !existsSync(absolutePath);
  });

  if (missing.length > 0) {
    throw new Error(`Build verification failed. Missing outputs:\n${missing.map((item) => `- ${item}`).join('\n')}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    verifyBuildOutputs();
    console.log('Build outputs verified.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
