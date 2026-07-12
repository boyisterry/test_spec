import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function runTsc(project, extraArgs = []) {
  const tscPath = require.resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tscPath, '-p', project, ...extraArgs], {
    stdio: 'inherit',
  });
}
