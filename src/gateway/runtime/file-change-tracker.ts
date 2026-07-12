import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { GatewaySqliteStore } from '../store/sqlite-store.js';
import type { GatewayFileChangeKind, GatewayFileChangeRecord } from '../store/types.js';

const MAX_TEXT_BYTES = 1024 * 1024;
const BINARY_PROBE_BYTES = 8192;
const MAX_SCAN_CONCURRENCY = 32;
const IGNORED_NAMES = new Set([
  '.git',
  '.claude',
  'node_modules',
  'dist',
]);

interface FileSnapshotEntry {
  absolutePath: string;
  relativePath: string;
  size: number;
  mtimeMs: number;
  isBinary?: boolean;
}

interface CachedFileContent {
  isBinary: boolean;
  text?: string;
}

export interface FileChangeTrackerOptions {
  store: GatewaySqliteStore;
  runId: string;
  sessionId: string;
  roots: string[];
  ignoredRoots?: string[];
  intervalMs?: number;
  now?: () => number;
  onChanges?: (changes: GatewayFileChangeRecord[]) => void;
}

export class FileChangeTracker {
  private baseline = new Map<string, FileSnapshotEntry>();
  private current = new Map<string, FileSnapshotEntry>();
  private readonly contentCache = new Map<string, CachedFileContent>();
  private readonly changedKinds = new Map<string, GatewayFileChangeKind>();
  private timer?: NodeJS.Timeout;
  private pollPromise?: Promise<GatewayFileChangeRecord[]>;

  private constructor(
    private readonly options: Required<Omit<FileChangeTrackerOptions, 'ignoredRoots' | 'onChanges'>> & {
      ignoredRoots: string[];
      onChanges?: (changes: GatewayFileChangeRecord[]) => void;
    }
  ) {}

  static async create(options: FileChangeTrackerOptions): Promise<FileChangeTracker> {
    const tracker = new FileChangeTracker({
      ...options,
      roots: uniqueResolvedPaths(options.roots),
      ignoredRoots: uniqueResolvedPaths(options.ignoredRoots ?? []),
      intervalMs: options.intervalMs ?? 1500,
      now: options.now ?? Date.now,
    });
    tracker.baseline = await tracker.scan();
    tracker.current = new Map(tracker.baseline);
    return tracker;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.poll();
    }, this.options.intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<GatewayFileChangeRecord[]> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.pollPromise) {
      await this.pollPromise;
    }
    return this.poll();
  }

  async poll(): Promise<GatewayFileChangeRecord[]> {
    if (this.pollPromise) {
      return this.pollPromise;
    }
    
    const doPoll = async () => {
      const next = await this.scan();
      const changes = await this.diff(this.current, next);
      this.current = next;
      if (changes.length > 0) {
        for (const change of changes) {
          this.options.store.upsertFileChange(change);
        }
        this.options.onChanges?.(changes);
      }
      return changes;
    };
    
    this.pollPromise = doPoll().finally(() => {
      this.pollPromise = undefined;
    });
    
    return this.pollPromise;
  }

  private async scan(): Promise<Map<string, FileSnapshotEntry>> {
    const snapshot = new Map<string, FileSnapshotEntry>();
    for (const root of this.options.roots) {
      await this.scanRoot(root, snapshot);
    }
    return snapshot;
  }

  private async scanRoot(root: string, snapshot: Map<string, FileSnapshotEntry>): Promise<void> {
    const pending = [root];
    while (pending.length > 0) {
      const batch = pending.splice(0, MAX_SCAN_CONCURRENCY);
      const childLists = await Promise.all(batch.map((absolutePath) => this.inspectPath(root, absolutePath, snapshot)));
      for (const children of childLists) {
        if (children) {
          pending.push(...children);
        }
      }
    }
  }

  private async inspectPath(
    root: string,
    absolutePath: string,
    snapshot: Map<string, FileSnapshotEntry>
  ): Promise<string[] | undefined> {
    if (this.shouldIgnore(absolutePath)) {
      return undefined;
    }

    let stat;
    try {
      stat = await fs.lstat(absolutePath);
    } catch {
      return undefined;
    }

    if (stat.isSymbolicLink()) {
      return undefined;
    }

    if (stat.isDirectory()) {
      let entries;
      try {
        entries = await fs.readdir(absolutePath, { withFileTypes: true });
      } catch {
        return undefined;
      }
      return entries.map((entry) => path.join(absolutePath, entry.name));
    }

    if (!stat.isFile()) {
      return undefined;
    }

    const relativePath = normalizeRelativePath(path.relative(root, absolutePath));
    if (!relativePath) {
      return undefined;
    }
    snapshot.set(absolutePath, {
      absolutePath,
      relativePath,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
    return undefined;
  }

  private shouldIgnore(absolutePath: string): boolean {
    const normalized = path.resolve(absolutePath);
    if (this.options.ignoredRoots.some((ignoredRoot) => isPathInside(normalized, ignoredRoot))) {
      return true;
    }
    return normalized.split(path.sep).some((part) => IGNORED_NAMES.has(part));
  }

  private async diff(
    previous: Map<string, FileSnapshotEntry>,
    next: Map<string, FileSnapshotEntry>
  ): Promise<GatewayFileChangeRecord[]> {
    const changedAt = this.options.now();
    const changes: GatewayFileChangeRecord[] = [];

    for (const [absolutePath, nextEntry] of next) {
      const previousEntry = previous.get(absolutePath);
      if (!previousEntry) {
        changes.push(await this.createRecord(nextEntry, 'created', undefined, changedAt));
        continue;
      }
      if (previousEntry.size !== nextEntry.size || previousEntry.mtimeMs !== nextEntry.mtimeMs) {
        const existingKind = this.changedKinds.get(absolutePath);
        changes.push(await this.createRecord(
          nextEntry,
          existingKind === 'created' ? 'created' : 'modified',
          this.contentCache.get(absolutePath),
          changedAt
        ));
      }
    }

    for (const [absolutePath, previousEntry] of previous) {
      if (!next.has(absolutePath)) {
        changes.push(await this.createRecord(
          previousEntry,
          'deleted',
          this.contentCache.get(absolutePath),
          changedAt
        ));
      }
    }

    return changes;
  }

  private async createRecord(
    entry: FileSnapshotEntry,
    kind: GatewayFileChangeKind,
    previousContent: CachedFileContent | undefined,
    timestamp: number
  ): Promise<GatewayFileChangeRecord> {
    this.changedKinds.set(entry.absolutePath, kind);
    const nextContent = kind === 'deleted'
      ? undefined
      : await readSmallTextFile(entry.absolutePath, entry.size);
    const isBinary = kind === 'deleted'
      ? previousContent?.isBinary ?? entry.isBinary
      : nextContent?.isBinary ?? entry.isBinary;
    const counts = diffLineCounts(kind, previousContent?.text, nextContent?.text, Boolean(isBinary));
    if (kind === 'deleted') {
      this.contentCache.delete(entry.absolutePath);
    } else if (nextContent) {
      this.contentCache.set(entry.absolutePath, nextContent);
    }
    return {
      runId: this.options.runId,
      sessionId: this.options.sessionId,
      path: entry.relativePath,
      absolutePath: entry.absolutePath,
      changeKind: kind,
      size: entry.size,
      additions: counts.additions,
      deletions: counts.deletions,
      isBinary,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  }
}

function uniqueResolvedPaths(paths: string[]): string[] {
  return [...new Set(paths.filter(Boolean).map((inputPath) => path.resolve(inputPath)))];
}

function normalizeRelativePath(inputPath: string): string {
  return inputPath.split(path.sep).join('/');
}

function isPathInside(candidate: string, parent: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function readSmallTextFile(filePath: string, size: number): Promise<{ isBinary: boolean; text?: string }> {
  if (size > MAX_TEXT_BYTES) {
    return { isBinary: await hasNullByteProbe(filePath, size) };
  }
  try {
    const buffer = await fs.readFile(filePath);
    if (buffer.includes(0)) {
      return { isBinary: true };
    }
    return {
      isBinary: false,
      text: buffer.toString('utf-8'),
    };
  } catch {
    return { isBinary: false };
  }
}

async function hasNullByteProbe(filePath: string, size: number): Promise<boolean> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(filePath, 'r');
    const buffer = Buffer.alloc(Math.min(size, BINARY_PROBE_BYTES));
    const result = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, result.bytesRead).includes(0);
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function diffLineCounts(
  kind: GatewayFileChangeKind,
  previousText: string | undefined,
  nextText: string | undefined,
  isBinary: boolean
): { additions?: number; deletions?: number } {
  if (isBinary) {
    return {};
  }
  if (kind === 'created') {
    return { additions: countLines(nextText), deletions: 0 };
  }
  if (kind === 'deleted') {
    return { additions: 0, deletions: countLines(previousText) };
  }
  if (previousText === undefined || nextText === undefined) {
    return {};
  }

  const previousLines = toLines(previousText);
  const nextLines = toLines(nextText);
  let prefix = 0;
  while (
    prefix < previousLines.length &&
    prefix < nextLines.length &&
    previousLines[prefix] === nextLines[prefix]
  ) {
    prefix += 1;
  }

  let previousSuffix = previousLines.length - 1;
  let nextSuffix = nextLines.length - 1;
  while (
    previousSuffix >= prefix &&
    nextSuffix >= prefix &&
    previousLines[previousSuffix] === nextLines[nextSuffix]
  ) {
    previousSuffix -= 1;
    nextSuffix -= 1;
  }

  return {
    additions: Math.max(0, nextSuffix - prefix + 1),
    deletions: Math.max(0, previousSuffix - prefix + 1),
  };
}

function countLines(text: string | undefined): number | undefined {
  return text === undefined ? undefined : toLines(text).length;
}

function toLines(text: string): string[] {
  return text.length === 0 ? [] : text.split(/\r?\n/);
}
