#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseLines() {
  const raw = process.env.FAKE_CLAUDE_LINES;
  if (!raw) {
    return [
      { type: 'assistant_delta', delta: { text: 'hello ' } },
      { type: 'assistant_delta', delta: { text: 'world' } },
      { type: 'result', subtype: 'success' },
    ];
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return raw.split(/\r?\n/).filter(Boolean);
  }
}

function writeStartedFile() {
  const startedFile = process.env.FAKE_CLAUDE_STARTED_FILE;
  if (!startedFile) {
    return;
  }
  fs.mkdirSync(path.dirname(startedFile), { recursive: true });
  fs.writeFileSync(startedFile, `${process.pid}\n`, 'utf-8');
}

function writeLine(line) {
  if (typeof line === 'string') {
    console.log(line);
    return;
  }
  console.log(JSON.stringify(line));
}

function parseFileWrites() {
  const raw = process.env.FAKE_CLAUDE_FILE_WRITES;
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function runFileWrites() {
  for (const entry of parseFileWrites()) {
    if (!entry || typeof entry !== 'object' || typeof entry.path !== 'string') {
      continue;
    }
    const delayMs = Number(entry.delayMs ?? 0);
    if (Number.isFinite(delayMs) && delayMs > 0) {
      await sleep(delayMs);
    }
    const targetPath = path.resolve(process.cwd(), entry.path);
    if (entry.delete === true) {
      fs.rmSync(targetPath, { force: true, recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const content = typeof entry.content === 'string' ? entry.content : '';
    if (entry.append === true) {
      fs.appendFileSync(targetPath, content, 'utf-8');
    } else {
      fs.writeFileSync(targetPath, content, 'utf-8');
    }
  }
}

async function main() {
  writeStartedFile();
  const fileWrites = runFileWrites();

  if (process.env.FAKE_CLAUDE_STDERR) {
    process.stderr.write(process.env.FAKE_CLAUDE_STDERR);
  }

  const startDelayMs = Number(process.env.FAKE_CLAUDE_START_DELAY_MS ?? 0);
  if (Number.isFinite(startDelayMs) && startDelayMs > 0) {
    await sleep(startDelayMs);
  }

  const lineDelayMs = Number(process.env.FAKE_CLAUDE_LINE_DELAY_MS ?? 0);
  for (const line of parseLines()) {
    writeLine(line);
    if (Number.isFinite(lineDelayMs) && lineDelayMs > 0) {
      await sleep(lineDelayMs);
    }
  }

  if (process.env.FAKE_CLAUDE_MALFORMED) {
    console.log(process.env.FAKE_CLAUDE_MALFORMED);
  }

  const endDelayMs = Number(process.env.FAKE_CLAUDE_END_DELAY_MS ?? 0);
  if (Number.isFinite(endDelayMs) && endDelayMs > 0) {
    await sleep(endDelayMs);
  }

  await fileWrites;

  if (process.env.FAKE_CLAUDE_NEVER_EXIT === '1') {
    setInterval(() => {}, 1000);
    return;
  }

  const exitCode = Number(process.env.FAKE_CLAUDE_EXIT_CODE ?? 0);
  process.exit(Number.isInteger(exitCode) ? exitCode : 0);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
