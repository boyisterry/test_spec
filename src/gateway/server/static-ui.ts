import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as http from 'node:http';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const contentTypes = new Map<string, string>([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
]);

function normalizeClientPath(urlPath: string): string | null {
  if (urlPath === '/') {
    return 'client/web/index.html';
  }
  if (!urlPath.startsWith('/client/')) {
    return null;
  }

  const relative = urlPath.slice(1);
  const normalized = path.posix.normalize(relative);
  if (!normalized.startsWith('client/') || normalized.includes('..')) {
    return null;
  }
  return normalized;
}

function candidateAssetPaths(relativePath: string): string[] {
  const candidates = [path.join(repoRoot, 'dist', relativePath)];
  if (relativePath.endsWith('.js')) {
    // Never fall back to the .ts source for a .js request: the browser cannot
    // execute TypeScript, and serving it as text/javascript silently breaks the UI.
    return candidates;
  }
  candidates.push(path.join(repoRoot, 'src', relativePath));
  return candidates;
}

function readClientAsset(relativePath: string): { body: Buffer; contentType: string } | null {
  const extension = path.extname(relativePath);
  const contentType = contentTypes.get(extension);
  if (!contentType) {
    return null;
  }

  for (const candidate of candidateAssetPaths(relativePath)) {
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      continue;
    }
    return {
      body: fs.readFileSync(candidate),
      contentType,
    };
  }
  return null;
}

function sendAsset(
  response: http.ServerResponse,
  statusCode: number,
  contentType: string,
  body: Buffer
): void {
  response.writeHead(statusCode, {
    'cache-control': 'no-store',
    'content-length': body.byteLength,
    'content-type': contentType,
  });
  response.end(body);
}

export function serveGatewayStaticAsset(request: http.IncomingMessage, response: http.ServerResponse): boolean {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return false;
  }

  const relativePath = normalizeClientPath(url.pathname);
  if (!relativePath) {
    return false;
  }

  const asset = readClientAsset(relativePath);
  if (!asset) {
    if (relativePath.endsWith('.js')) {
      sendAsset(
        response,
        503,
        'text/plain; charset=utf-8',
        Buffer.from('UI asset not built. Run `npm run build` and restart the service host.\n')
      );
    } else {
      sendAsset(response, 404, 'text/plain; charset=utf-8', Buffer.from('not found\n'));
    }
    return true;
  }

  sendAsset(
    response,
    200,
    asset.contentType,
    request.method === 'HEAD' ? Buffer.alloc(0) : asset.body
  );
  return true;
}
