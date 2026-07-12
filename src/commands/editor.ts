import { spawn } from 'node:child_process';

export async function openInEditor(filePath: string): Promise<void> {
  const editor = process.env.EDITOR || process.env.VISUAL;
  if (!editor) {
    throw new Error('No editor configured. Set EDITOR or VISUAL to your preferred editor.');
  }

  // Support editors passed with flags, e.g. EDITOR="code --wait" or "vim -f".
  const [command, ...editorArgs] = editor.trim().split(/\s+/);
  if (!command) {
    throw new Error('Invalid EDITOR/VISUAL value.');
  }

  const child = spawn(command, [...editorArgs, filePath], {
    stdio: 'inherit',
    shell: false,
  });

  await new Promise<void>((resolve, reject) => {
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Editor exited with code ${code}`));
      }
    });
    child.on('error', reject);
  });
}
