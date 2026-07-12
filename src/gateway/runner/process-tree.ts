import { spawn } from 'node:child_process';

export async function terminateProcessTree(
  pid: number,
  options: { platform?: NodeJS.Platform; killAfterMs?: number } = {}
): Promise<void> {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    await new Promise<void>((resolve) => {
      const child = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      child.on('close', () => resolve());
      child.on('error', () => resolve());
    });
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    return;
  }

  await new Promise((resolve) => setTimeout(resolve, options.killAfterMs ?? 1500));

  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Process already exited.
  }
}
