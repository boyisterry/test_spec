/**
 * Internal TestSpec build: telemetry is disabled.
 */

export function isTelemetryEnabled(): boolean {
  return false;
}

export async function getOrCreateAnonymousId(): Promise<string> {
  return 'disabled';
}

export async function trackCommand(_commandName: string, _version: string): Promise<void> {
  return;
}

export async function maybeShowTelemetryNotice(): Promise<void> {
  return;
}

export async function shutdown(): Promise<void> {
  return;
}
