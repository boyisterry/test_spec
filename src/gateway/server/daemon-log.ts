import * as fs from 'node:fs';
import * as path from 'node:path';

export interface GatewayDaemonLogFile {
  path: string;
  fd: number;
}

function timestampForFile(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function createGatewayDaemonLogFile(dataDir: string, name = 'service'): GatewayDaemonLogFile {
  const logDir = path.join(dataDir, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logPath = path.join(logDir, `${name}-${timestampForFile()}-${process.pid}.log`);
  const fd = fs.openSync(logPath, 'a');
  fs.writeSync(fd, `TestSpec ${name} daemon log\nStarted at: ${new Date().toISOString()}\nPID: ${process.pid}\n\n`);
  return { path: logPath, fd };
}

export function closeGatewayDaemonLogFile(logFile: GatewayDaemonLogFile): void {
  fs.closeSync(logFile.fd);
}
