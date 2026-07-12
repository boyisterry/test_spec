export class NodeSqliteUnavailableError extends Error {
  constructor(cause: unknown) {
    super(
      `TestSpec runtime service requires Node.js >=24.0.0 with node:sqlite available without experimental flags. ${(cause as Error)?.message ?? String(cause)}`
    );
    this.name = 'NodeSqliteUnavailableError';
  }
}

export async function assertNodeSqliteAvailable(): Promise<void> {
  try {
    const sqlite = await import('node:sqlite');
    if (typeof sqlite.DatabaseSync !== 'function') {
      throw new Error('DatabaseSync export not found');
    }
  } catch (error) {
    throw new NodeSqliteUnavailableError(error);
  }
}
