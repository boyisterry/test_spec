import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type {
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewayRunStatus,
  GatewaySessionRecord,
  GatewaySessionStatus,
} from './types.js';

function toJson(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function fromJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function fromJsonArray(value: unknown): unknown[] | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function fromJsonValue(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export class GatewaySqliteStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initialize();
    this.migrateAgentEventInstanceIds();
    this.migrateMessageAttribution();
    this.backfillMessageAttribution();
    this.migrateLegacyMessageRoles();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.db.close();
  }

  private initialize(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        agent TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        metadata TEXT
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
        cwd TEXT NOT NULL,
        prompt TEXT NOT NULL,
        process_id INTEGER,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER,
        error TEXT,
        metadata TEXT,
        FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        run_id TEXT,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        agent_name TEXT,
        parent_agent_name TEXT,
        instance_id TEXT,
        raw_event_id INTEGER,
        tool_calls TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
        FOREIGN KEY (run_id) REFERENCES runs (id) ON DELETE CASCADE,
        FOREIGN KEY (raw_event_id) REFERENCES raw_events (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS raw_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        run_id TEXT,
        event_type TEXT NOT NULL,
        event_data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
        FOREIGN KEY (run_id) REFERENCES runs (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        parent_agent_name TEXT,
        instance_id TEXT,
        event_kind TEXT NOT NULL CHECK (event_kind IN (
          'started',
          'message',
          'tool_call',
          'tool_result',
          'status',
          'completed',
          'failed',
          'cancelled'
        )),
        title TEXT,
        content TEXT,
        status TEXT,
        raw_event_id INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (run_id) REFERENCES runs (id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
        FOREIGN KEY (raw_event_id) REFERENCES raw_events (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS file_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        path TEXT NOT NULL,
        absolute_path TEXT NOT NULL,
        change_kind TEXT NOT NULL CHECK (change_kind IN ('created', 'modified', 'deleted')),
        size INTEGER,
        additions INTEGER,
        deletions INTEGER,
        is_binary INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(run_id, path),
        FOREIGN KEY (run_id) REFERENCES runs (id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_runs_session_id ON runs(session_id);
      CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id);
      CREATE INDEX IF NOT EXISTS idx_raw_events_run_id ON raw_events(run_id);
      CREATE INDEX IF NOT EXISTS idx_agent_events_run_id ON agent_events(run_id);
      CREATE INDEX IF NOT EXISTS idx_file_changes_run_id ON file_changes(run_id);
    `);
  }

  private migrateAgentEventInstanceIds(): void {
    const columns = this.db.prepare('PRAGMA table_info(agent_events)').all() as Array<Record<string, unknown>>;
    if (!columns.some((column) => column.name === 'instance_id')) {
      this.db.exec('ALTER TABLE agent_events ADD COLUMN instance_id TEXT');
    }
  }

  private migrateMessageAttribution(): void {
    const columns = this.db.prepare('PRAGMA table_info(messages)').all() as Array<Record<string, unknown>>;
    const existing = new Set(columns.map((column) => String(column.name)));
    for (const [name, definition] of [
      ['run_id', 'TEXT'],
      ['agent_name', 'TEXT'],
      ['parent_agent_name', 'TEXT'],
      ['instance_id', 'TEXT'],
      ['raw_event_id', 'INTEGER'],
    ] as const) {
      if (!existing.has(name)) {
        this.db.exec(`ALTER TABLE messages ADD COLUMN ${name} ${definition}`);
      }
    }
  }

  private backfillMessageAttribution(): void {
    const assistantMessages = this.db.prepare(`
      SELECT id, session_id, content, created_at
      FROM messages
      WHERE role IN ('assistant', 'system') AND agent_name IS NULL
    `).all() as Array<Record<string, unknown>>;
    const findAgentEvent = this.db.prepare(`
      SELECT run_id, agent_name, parent_agent_name, instance_id, raw_event_id
      FROM agent_events
      WHERE session_id = ? AND event_kind = 'message' AND content = ?
      ORDER BY ABS(created_at - ?) ASC, id ASC
      LIMIT 1
    `);
    const updateMessage = this.db.prepare(`
      UPDATE messages
      SET run_id = ?, agent_name = ?, parent_agent_name = ?, instance_id = ?, raw_event_id = ?
      WHERE id = ?
    `);
    for (const message of assistantMessages) {
      const event = findAgentEvent.get(
        String(message.session_id),
        String(message.content),
        Number(message.created_at)
      ) as Record<string, unknown> | undefined;
      if (event) {
        updateMessage.run(
          typeof event.run_id === 'string' ? event.run_id : null,
          typeof event.agent_name === 'string' ? event.agent_name : null,
          typeof event.parent_agent_name === 'string' ? event.parent_agent_name : null,
          typeof event.instance_id === 'string' ? event.instance_id : null,
          typeof event.raw_event_id === 'number' ? event.raw_event_id : null,
          Number(message.id)
        );
      }
    }

    const userMessages = this.db.prepare(`
      SELECT id, session_id, content, created_at
      FROM messages
      WHERE role = 'user' AND run_id IS NULL
    `).all() as Array<Record<string, unknown>>;
    const findRun = this.db.prepare(`
      SELECT id, agent
      FROM runs
      WHERE session_id = ? AND prompt = ?
      ORDER BY ABS(created_at - ?) ASC, created_at ASC
      LIMIT 1
    `);
    const updateUserMessage = this.db.prepare(`
      UPDATE messages SET run_id = ?, agent_name = ? WHERE id = ?
    `);
    for (const message of userMessages) {
      const run = findRun.get(
        String(message.session_id),
        String(message.content),
        Number(message.created_at)
      ) as Record<string, unknown> | undefined;
      if (run) {
        updateUserMessage.run(
          typeof run.id === 'string' ? run.id : null,
          typeof run.agent === 'string' ? run.agent : null,
          Number(message.id)
        );
      }
    }
  }

  private migrateLegacyMessageRoles(): void {
    const rows = this.db.prepare(`
      SELECT id, role, content FROM messages WHERE role NOT IN ('user', 'assistant', 'system')
    `).all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      const content = typeof row.content === 'string' ? row.content : '';
      const normalizedRole = this.inferMessageRole(content, row.role);
      const id = Number(row.id);
      this.db.prepare(`
        UPDATE messages SET role = ? WHERE id = ?
      `).run(normalizedRole, id);
    }
  }

  private inferMessageRole(content: string, existingRole: unknown): GatewayMessageRecord['role'] {
    if (existingRole === 'assistant' || existingRole === 'user' || existingRole === 'system') {
      return existingRole;
    }
    const trimmed = content.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      return 'assistant';
    }
    return 'assistant';
  }

  createSession(record: GatewaySessionRecord): void {
    this.db.prepare(`
      INSERT INTO sessions (id, agent, status, created_at, updated_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        agent = excluded.agent,
        status = excluded.status,
        updated_at = excluded.updated_at,
        metadata = excluded.metadata
    `).run(
      record.id,
      record.agent,
      record.status,
      record.createdAt,
      record.updatedAt,
      toJson(record.metadata)
    );
  }

  updateSessionStatus(sessionId: string, status: GatewaySessionStatus, updatedAt = Date.now()): void {
    this.db.prepare(`
      UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?
    `).run(status, updatedAt, sessionId);
  }

  updateSessionTitle(sessionId: string, title: string, updatedAt = Date.now()): GatewaySessionRecord | null {
    const session = this.getSession(sessionId);
    if (!session) {
      return null;
    }
    const metadata = {
      ...(session.metadata ?? {}),
      title,
    };
    this.db.prepare(`
      UPDATE sessions SET metadata = ?, updated_at = ? WHERE id = ?
    `).run(toJson(metadata), updatedAt, sessionId);
    return this.getSession(sessionId);
  }

  deleteSession(sessionId: string): boolean {
    const result = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return Number(result.changes) > 0;
  }

  createRun(record: GatewayRunRecord): void {
    this.db.prepare(`
      INSERT INTO runs (
        id, session_id, agent, status, cwd, prompt, process_id,
        created_at, started_at, finished_at, error, metadata
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.sessionId,
      record.agent,
      record.status,
      record.cwd,
      record.prompt,
      record.processId ?? null,
      record.createdAt,
      record.startedAt ?? null,
      record.finishedAt ?? null,
      record.error ?? null,
      toJson(record.metadata)
    );
  }

  markRunStarted(runId: string, processId: number | undefined, startedAt = Date.now()): void {
    this.db.prepare(`
      UPDATE runs SET status = 'running', process_id = ?, started_at = ? WHERE id = ?
    `).run(processId ?? null, startedAt, runId);
  }

  markRunFinished(
    runId: string,
    status: Exclude<GatewayRunStatus, 'queued' | 'running'>,
    error: string | undefined,
    finishedAt = Date.now()
  ): void {
    this.db.prepare(`
      UPDATE runs SET status = ?, finished_at = ?, error = ? WHERE id = ?
    `).run(status, finishedAt, error ?? null, runId);
  }

  insertMessage(record: GatewayMessageRecord): number {
    const result = this.db.prepare(`
      INSERT INTO messages (
        session_id, run_id, role, content, agent_name, parent_agent_name,
        instance_id, raw_event_id, tool_calls, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.sessionId,
      record.runId ?? null,
      record.role,
      record.content,
      record.agentName ?? null,
      record.parentAgentName ?? null,
      record.instanceId ?? null,
      record.rawEventId ?? null,
      toJson(record.toolCalls),
      record.createdAt
    );
    return Number(result.lastInsertRowid);
  }

  insertRawEvent(record: GatewayRawEventRecord): number {
    const result = this.db.prepare(`
      INSERT INTO raw_events (session_id, run_id, event_type, event_data, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      record.sessionId,
      record.runId ?? null,
      record.eventType,
      typeof record.eventData === 'string' ? record.eventData : JSON.stringify(record.eventData),
      record.createdAt
    );
    return Number(result.lastInsertRowid);
  }

  insertAgentEvent(record: GatewayAgentEventRecord): number {
    const result = this.db.prepare(`
      INSERT INTO agent_events (
        run_id, session_id, agent_name, parent_agent_name, instance_id, event_kind,
        title, content, status, raw_event_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.runId,
      record.sessionId,
      record.agentName,
      record.parentAgentName ?? null,
      record.instanceId ?? null,
      record.eventKind,
      record.title ?? null,
      record.content ?? null,
      record.status ?? null,
      record.rawEventId ?? null,
      record.createdAt
    );
    return Number(result.lastInsertRowid);
  }

  deleteAgentEvents(runId: string): number {
    const result = this.db.prepare('DELETE FROM agent_events WHERE run_id = ?').run(runId);
    return Number(result.changes);
  }

  replaceAgentEvents(runId: string, records: GatewayAgentEventRecord[]): number {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.deleteAgentEvents(runId);
      for (const record of records) {
        this.insertAgentEvent(record);
      }
      this.db.exec('COMMIT');
      return records.length;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  upsertFileChange(record: GatewayFileChangeRecord): number {
    const result = this.db.prepare(`
      INSERT INTO file_changes (
        run_id, session_id, path, absolute_path, change_kind,
        size, additions, deletions, is_binary, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_id, path) DO UPDATE SET
        absolute_path = excluded.absolute_path,
        change_kind = excluded.change_kind,
        size = excluded.size,
        additions = excluded.additions,
        deletions = excluded.deletions,
        is_binary = excluded.is_binary,
        updated_at = excluded.updated_at
    `).run(
      record.runId,
      record.sessionId,
      record.path,
      record.absolutePath,
      record.changeKind,
      record.size ?? null,
      record.additions ?? null,
      record.deletions ?? null,
      record.isBinary ? 1 : 0,
      record.createdAt,
      record.updatedAt
    );
    return Number(result.lastInsertRowid);
  }

  getRun(runId: string): GatewayRunRecord | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as Record<string, unknown> | undefined;
    return row ? this.mapRun(row) : null;
  }

  getSession(sessionId: string): GatewaySessionRecord | null {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId) as Record<string, unknown> | undefined;
    return row ? this.mapSession(row) : null;
  }

  listSessions(limit = 100): GatewaySessionRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?
    `).all(limit) as Record<string, unknown>[];
    return rows.map((row) => this.mapSession(row));
  }

  listRuns(sessionId: string): GatewayRunRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM runs WHERE session_id = ? ORDER BY created_at ASC
    `).all(sessionId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRun(row));
  }

  listMessages(sessionId: string): GatewayMessageRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC
    `).all(sessionId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row.id),
      sessionId: String(row.session_id),
      runId: typeof row.run_id === 'string' ? row.run_id : undefined,
      role: row.role as GatewayMessageRecord['role'],
      content: String(row.content),
      agentName: typeof row.agent_name === 'string' ? row.agent_name : undefined,
      parentAgentName: typeof row.parent_agent_name === 'string' ? row.parent_agent_name : undefined,
      instanceId: typeof row.instance_id === 'string' ? row.instance_id : undefined,
      rawEventId: typeof row.raw_event_id === 'number' ? row.raw_event_id : undefined,
      toolCalls: fromJsonArray(row.tool_calls),
      createdAt: Number(row.created_at),
    }));
  }

  listAgentEvents(runId: string): GatewayAgentEventRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM agent_events WHERE run_id = ? ORDER BY id ASC
    `).all(runId) as Record<string, unknown>[];
    return rows.map((row) => this.mapAgentEvent(row));
  }

  listFileChanges(runId: string): GatewayFileChangeRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM file_changes WHERE run_id = ? ORDER BY updated_at ASC, id ASC
    `).all(runId) as Record<string, unknown>[];
    return rows.map((row) => this.mapFileChange(row));
  }

  listSessionAgentEvents(sessionId: string): GatewayAgentEventRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM agent_events WHERE session_id = ? ORDER BY id ASC
    `).all(sessionId) as Record<string, unknown>[];
    return rows.map((row) => this.mapAgentEvent(row));
  }

  private mapAgentEvent(row: Record<string, unknown>): GatewayAgentEventRecord {
    return {
      id: Number(row.id),
      runId: String(row.run_id),
      sessionId: String(row.session_id),
      agentName: String(row.agent_name),
      parentAgentName: typeof row.parent_agent_name === 'string' ? row.parent_agent_name : undefined,
      instanceId: typeof row.instance_id === 'string' ? row.instance_id : undefined,
      eventKind: row.event_kind as GatewayAgentEventRecord['eventKind'],
      title: typeof row.title === 'string' ? row.title : undefined,
      content: typeof row.content === 'string' ? row.content : undefined,
      status: typeof row.status === 'string' ? row.status : undefined,
      rawEventId: typeof row.raw_event_id === 'number' ? row.raw_event_id : undefined,
      createdAt: Number(row.created_at),
    };
  }

  private mapFileChange(row: Record<string, unknown>): GatewayFileChangeRecord {
    return {
      id: Number(row.id),
      runId: String(row.run_id),
      sessionId: String(row.session_id),
      path: String(row.path),
      absolutePath: String(row.absolute_path),
      changeKind: row.change_kind as GatewayFileChangeRecord['changeKind'],
      size: typeof row.size === 'number' ? row.size : undefined,
      additions: typeof row.additions === 'number' ? row.additions : undefined,
      deletions: typeof row.deletions === 'number' ? row.deletions : undefined,
      isBinary: Number(row.is_binary) === 1,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  listRawEvents(filter: { runId?: string; sessionId?: string } = {}): GatewayRawEventRecord[] {
    let rows: Record<string, unknown>[];
    if (filter.runId && filter.sessionId) {
      rows = this.db.prepare(`
        SELECT * FROM raw_events WHERE run_id = ? AND session_id = ? ORDER BY id ASC
      `).all(filter.runId, filter.sessionId) as Record<string, unknown>[];
    } else if (filter.runId) {
      rows = this.db.prepare(`
        SELECT * FROM raw_events WHERE run_id = ? ORDER BY id ASC
      `).all(filter.runId) as Record<string, unknown>[];
    } else if (filter.sessionId) {
      rows = this.db.prepare(`
        SELECT * FROM raw_events WHERE session_id = ? ORDER BY id ASC
      `).all(filter.sessionId) as Record<string, unknown>[];
    } else {
      rows = this.db.prepare(`
        SELECT * FROM raw_events ORDER BY id ASC
      `).all() as Record<string, unknown>[];
    }
    return rows.map((row) => ({
      id: Number(row.id),
      sessionId: String(row.session_id),
      runId: typeof row.run_id === 'string' ? row.run_id : undefined,
      eventType: String(row.event_type),
      eventData: fromJsonValue(row.event_data),
      createdAt: Number(row.created_at),
    }));
  }

  searchSessions(query: string): GatewaySessionRecord[] {
    const rows = this.db.prepare(`
      SELECT DISTINCT sessions.*
      FROM sessions
      JOIN messages ON messages.session_id = sessions.id
      WHERE messages.content LIKE '%' || ? || '%'
      ORDER BY sessions.updated_at DESC
    `).all(query) as Record<string, unknown>[];
    return rows.map((row) => this.mapSession(row));
  }

  private mapSession(row: Record<string, unknown>): GatewaySessionRecord {
    return {
      id: String(row.id),
      agent: String(row.agent),
      status: row.status as GatewaySessionRecord['status'],
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      metadata: fromJsonObject(row.metadata),
    };
  }

  private mapRun(row: Record<string, unknown>): GatewayRunRecord {
    return {
      id: String(row.id),
      sessionId: String(row.session_id),
      agent: String(row.agent),
      status: row.status as GatewayRunRecord['status'],
      cwd: String(row.cwd),
      prompt: String(row.prompt),
      processId: typeof row.process_id === 'number' ? row.process_id : undefined,
      createdAt: Number(row.created_at),
      startedAt: typeof row.started_at === 'number' ? row.started_at : undefined,
      finishedAt: typeof row.finished_at === 'number' ? row.finished_at : undefined,
      error: typeof row.error === 'string' ? row.error : undefined,
      metadata: fromJsonObject(row.metadata),
    };
  }
}
