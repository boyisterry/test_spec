import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import {
  isTelemetryEnabled,
  getOrCreateAnonymousId,
  maybeShowTelemetryNotice,
  shutdown,
  trackCommand,
} from '../../src/telemetry/index.js';

// Telemetry is intentionally disabled in this internal build. The module is a
// stub: every function is a no-op and telemetry is always reported as off.
// These tests pin that contract.
describe('telemetry/index (disabled stub)', () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('isTelemetryEnabled', () => {
    it('always returns false', () => {
      expect(isTelemetryEnabled()).toBe(false);
    });

    it('ignores opt-out / CI environment variables (telemetry is hard-disabled)', () => {
      const originalEnv = { ...process.env };
      try {
        delete process.env.TESTSPEC_TELEMETRY;
        delete process.env.DO_NOT_TRACK;
        delete process.env.CI;
        expect(isTelemetryEnabled()).toBe(false);
      } finally {
        process.env = originalEnv;
      }
    });
  });

  describe('getOrCreateAnonymousId', () => {
    it("resolves to 'disabled'", async () => {
      await expect(getOrCreateAnonymousId()).resolves.toBe('disabled');
    });
  });

  describe('trackCommand', () => {
    it('is a no-op that resolves to undefined without throwing', async () => {
      await expect(trackCommand('test', '1.0.0')).resolves.toBeUndefined();
    });

    it('does not emit any console output', async () => {
      await trackCommand('test', '1.0.0');
      expect(consoleLogSpy).not.toHaveBeenCalled();
    });
  });

  describe('maybeShowTelemetryNotice', () => {
    it('is a no-op that resolves to undefined without throwing', async () => {
      await expect(maybeShowTelemetryNotice()).resolves.toBeUndefined();
    });

    it('does not show any notice', async () => {
      await maybeShowTelemetryNotice();
      expect(consoleLogSpy).not.toHaveBeenCalled();
    });
  });

  describe('shutdown', () => {
    it('is a no-op that resolves to undefined without throwing', async () => {
      await expect(shutdown()).resolves.toBeUndefined();
    });
  });
});
