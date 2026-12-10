import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const overlayPath = path.resolve(directory, '..', 'apps', 'overlay', 'index.html');
const dataDirectory = path.resolve(process.env.DATA_DIR || path.resolve(directory, 'data'));
const sessionsPath = path.resolve(dataDirectory, 'overlay-sessions.json');
const assetsDirectory = path.resolve(dataDirectory, 'overlay-assets');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4310);
const maxBodyBytes = 32 * 1024;
const maxAssetBodyBytes = 700 * 1024;
const maxAssetBytes = 512 * 1024;
const assetKeys = new Set(['match-logo', 'team-a', 'team-b', 'sponsor-1', 'sponsor-2', 'sponsor-3']);
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function safeEqual(left, right) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(value));
}

function sendOverlayPage(response, html) {
  response.writeHead(200, {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  response.end(html);
}

function sendImage(response, image) {
  response.writeHead(200, {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    'content-type': 'image/jpeg',
    'x-content-type-options': 'nosniff',
  });
  response.end(image);
}

async function readJson(request, maxBytes = maxBodyBytes) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk.toString();
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      throw new HttpError(413, 'Request body is too large.');
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
}

function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }
  return value;
}

function isSnapshot(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.teamA === 'string' &&
    typeof value.teamB === 'string' &&
    typeof value.battingName === 'string' &&
    ['active', 'innings-break', 'complete'].includes(value.status) &&
    Number.isFinite(value.runs) &&
    Number.isFinite(value.wickets),
  );
}

function requireSnapshot(value) {
  if (!isSnapshot(value)) {
    throw new HttpError(400, 'A valid live match score is required.');
  }
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 16 * 1024) {
    throw new HttpError(413, 'Match score data is too large.');
  }
}

function requireOwnerToken(request, session) {
  const authorization = request.headers.authorization || '';
  const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{40,})$/);
  if (!match || !safeEqual(hashToken(match[1]), session.writeTokenHash)) {
    throw new HttpError(401, 'Invalid backend write token.');
  }
  if (session.revokedAt || Date.parse(session.expiresAt) <= Date.now()) {
    throw new HttpError(401, 'Overlay session is revoked or expired.');
  }
}

async function loadSessions() {
  try {
    const raw = await readFile(sessionsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Stored overlay session data must be an array.');
    return parsed;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return [];
    throw new Error(`Could not load local backend data: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

let sessions = await loadSessions();
let writeQueue = Promise.resolve();

function saveSessions() {
  const contents = JSON.stringify(sessions);
  const operation = writeQueue.catch(() => undefined).then(async () => {
    await mkdir(dataDirectory, { recursive: true });
    const temporaryPath = `${sessionsPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, contents, 'utf8');
    await rename(temporaryPath, sessionsPath);
  });
  writeQueue = operation;
  return operation;
}

function findSessionByReadToken(token) {
  const tokenHash = hashToken(token);
  return sessions.find((session) => safeEqual(session.readTokenHash, tokenHash));
}

function findSessionById(id) {
  const session = sessions.find((entry) => entry.id === id);
  if (!session) throw new HttpError(404, 'Overlay session not found.');
  return session;
}

async function handleRequest(request, response) {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    response.end();
    return;
  }

  const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const pathname = requestUrl.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && pathname === '/health') {
    sendJson(response, 200, { ok: true, service: 'sportsscorer-local-api' });
    return;
  }

  if (request.method === 'GET' && (pathname === '/overlay' || pathname === '/overlay/index.html')) {
    sendOverlayPage(response, await readFile(overlayPath, 'utf8'));
    return;
  }

  if (request.method === 'POST' && pathname === '/api/overlay-sessions') {
    const body = requireObject(await readJson(request));
    requireSnapshot(body.state);

    const readToken = randomBytes(32).toString('base64url');
    const writeToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + sessionLifetimeMs).toISOString();
    const sessionId = randomUUID();
    const session = {
      id: sessionId,
      readTokenHash: hashToken(readToken),
      writeTokenHash: hashToken(writeToken),
      state: { ...body.state, overlaySessionId: sessionId },
      version: Number.isSafeInteger(body.state.updatedAt) ? body.state.updatedAt : Date.now(),
      expiresAt,
      revokedAt: null,
    };

    sessions.push(session);
    try {
      await saveSessions();
    } catch (error) {
      sessions = sessions.filter((entry) => entry.id !== session.id);
      throw error;
    }
    sendJson(response, 201, {
      sessionId: session.id,
      readToken,
      writeToken,
      expiresAt,
    });
    return;
  }

  if (request.method === 'POST' && pathname === '/api/overlay/read') {
    const body = requireObject(await readJson(request));
    if (typeof body.token !== 'string' || body.token.length < 40) {
      throw new HttpError(400, 'Overlay read token is required.');
    }
    const session = findSessionByReadToken(body.token);
    if (!session || session.revokedAt || Date.parse(session.expiresAt) <= Date.now()) {
      throw new HttpError(401, 'Overlay link is invalid, revoked, or expired.');
    }
    sendJson(response, 200, { state: session.state });
    return;
  }

  const assetRoute = pathname.match(/^\/api\/overlay-sessions\/([0-9a-f-]{36})\/assets\/([a-z0-9-]+)$/i);
  if (assetRoute && assetKeys.has(assetRoute[2])) {
    const session = findSessionById(assetRoute[1]);
    const assetPath = path.resolve(assetsDirectory, session.id, `${assetRoute[2]}.jpg`);

    if (request.method === 'POST') {
      requireOwnerToken(request, session);
      const body = requireObject(await readJson(request, maxAssetBodyBytes));
      if (
        typeof body.base64 !== 'string' ||
        body.base64.length > Math.ceil(maxAssetBytes / 3) * 4 + 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64)
      ) {
        throw new HttpError(400, 'A valid JPEG image is required.');
      }
      const image = Buffer.from(body.base64, 'base64');
      if (
        image.length === 0 ||
        image.length > maxAssetBytes ||
        image[0] !== 0xff ||
        image[1] !== 0xd8 ||
        image[2] !== 0xff
      ) {
        throw new HttpError(413, 'Choose a JPEG image smaller than 512 KB.');
      }
      await mkdir(path.dirname(assetPath), { recursive: true });
      await writeFile(assetPath, image);
      sendJson(response, 200, { uploaded: true });
      return;
    }

    if (request.method === 'GET') {
      const token = requestUrl.searchParams.get('token') || '';
      if (
        token.length < 40 ||
        !safeEqual(hashToken(token), session.readTokenHash) ||
        session.revokedAt ||
        Date.parse(session.expiresAt) <= Date.now()
      ) {
        throw new HttpError(401, 'Overlay asset link is invalid, revoked, or expired.');
      }
      try {
        sendImage(response, await readFile(assetPath));
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
          throw new HttpError(404, 'Overlay image not found.');
        }
        throw error;
      }
      return;
    }
  }

  const sessionRoute = pathname.match(/^\/api\/overlay-sessions\/([0-9a-f-]+)$/i);
  if (sessionRoute && (request.method === 'PUT' || request.method === 'DELETE')) {
    const session = findSessionById(sessionRoute[1]);
    requireOwnerToken(request, session);

    if (request.method === 'DELETE') {
      session.revokedAt = new Date().toISOString();
      await saveSessions();
      sendJson(response, 200, { revoked: true });
      return;
    }

    const body = requireObject(await readJson(request));
    requireSnapshot(body.state);
    if (typeof body.version !== 'number' || !Number.isSafeInteger(body.version) || body.version < 1) {
      throw new HttpError(400, 'A valid score version is required.');
    }
    if (body.version > session.version) {
      session.state = { ...body.state, overlaySessionId: session.id };
      session.version = body.version;
      await saveSessions();
    }
    sendJson(response, 200, { updated: true });
    return;
  }

  sendJson(response, 404, { error: 'Route not found.' });
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error('Local backend request failed:', error);
    sendJson(response, status, {
      error: error instanceof HttpError ? error.message : 'Internal backend error.',
    });
  });
});

server.on('error', (error) => {
  console.error(`Could not start the local backend on ${host}:${port}:`, error.message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  const displayHost = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`SportsScorer backend: http://${displayHost}:${port}`);
  console.log(`Browser Source page: http://${displayHost}:${port}/overlay`);
  console.log(`Local score data: ${sessionsPath}`);
});
