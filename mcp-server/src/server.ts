import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  BridgeStateStore,
  timingSafeTokenEqual,
  type McpPermissions,
  type RamSnapshot,
} from './state.js';
import { registerBdTrackerTools, type DeviceRpcBridge } from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');

const AGENT_PORT = Number(process.env.BD_MCP_AGENT_PORT ?? 8877);
const DEVICE_PORT = Number(process.env.BD_MCP_DEVICE_PORT ?? 8878);
const MAX_HTTP_BODY_BYTES = 65_536;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQ = 60;
const MAX_UNAUTH_WS = 5;
const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_INTERVAL_MS = 30_000;

function detectLanIp(): string {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

class SlidingRateLimiter {
  private hits = new Map<string, number[]>();

  allow(key: string): boolean {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (arr.length >= RATE_LIMIT_MAX_REQ) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.hits.set(key, arr);
    return true;
  }
}

function resolveClientIp(req: http.IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? 'unknown';
  const isLoopback =
    remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (isLoopback) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const first = xff.split(',')[0]?.trim();
      if (first) return first;
    }
  }
  return remote;
}

function resolveCloudflaredBin(): string {
  if (process.env.CLOUDFLARED_BIN) return process.env.CLOUDFLARED_BIN;
  for (const candidate of ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'cloudflared';
}

function toDeviceWsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/device/ws')) {
    return trimmed.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  }
  return (
    trimmed.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://') +
    '/v1/device/ws'
  );
}

const store = new BridgeStateStore(DATA_DIR);
const agentLimiter = new SlidingRateLimiter();
const wsFailTracker = new Map<string, { count: number; blockUntilMs: number }>();

let activeDeviceWs: WebSocket | null = null;
let unauthCount = 0;
let activeTunnelUrl: string | null = null;
let permanentUrlConfigured = false;

function writeRuntimeMetadata(lanWsUrl: string, tunnelWssUrl?: string | null) {
  const runtimePath = path.join(DATA_DIR, 'runtime.json');
  const payload = {
    pid: process.pid,
    agentPort: AGENT_PORT,
    devicePort: DEVICE_PORT,
    lanWsUrl,
    activeTunnelUrl: tunnelWssUrl ?? null,
    permanentUrlConfigured,
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(runtimePath, JSON.stringify(payload, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(runtimePath, 0o600);
  } catch {
    // non-fatal
  }
}

interface PendingRpc {
  resolve: (res: { ok: boolean; data?: unknown; error?: string }) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingRpcs = new Map<string, PendingRpc>();

const deviceBridge: DeviceRpcBridge = {
  isConnected: () => activeDeviceWs !== null && activeDeviceWs.readyState === WebSocket.OPEN,
  sendRpc: (action, params, timeoutMs = 8_000) => {
    return new Promise((resolve) => {
      if (!activeDeviceWs || activeDeviceWs.readyState !== WebSocket.OPEN) {
        resolve({ ok: false, error: 'Device not connected.' });
        return;
      }
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        pendingRpcs.delete(requestId);
        resolve({ ok: false, error: 'Timed out waiting for phone response.' });
      }, timeoutMs);

      pendingRpcs.set(requestId, { resolve, timer });
      activeDeviceWs.send(
        JSON.stringify({
          type: 'rpc_request',
          payload: {
            requestId,
            action,
            params,
            permissionsEpoch: store.config.permissionsEpoch,
          },
        })
      );
    });
  },
};

function verifyDeviceChallenge(
  nonce: string,
  ts: number,
  providedHmac: string,
  authMode: string
): boolean {
  const message = `${nonce}:${ts}`;
  const expected =
    authMode === 'sha256_fallback'
      ? crypto
          .createHash('sha256')
          .update(`${store.config.deviceKey}:${message}`)
          .digest('hex')
      : crypto
          .createHmac('sha256', store.config.deviceKey)
          .update(message)
          .digest('hex');
  return timingSafeTokenEqual(expected, providedHmac);
}

// =========================================================================
// 1. DEVICE WEBSOCKET SERVER (Port 8788 — LAN or Cloudflare TLS Tunnel ONLY)
// =========================================================================
const deviceHttpServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, bridge: 'device-ws' }));
    return;
  }
  res.writeHead(404);
  res.end('Not Found');
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 1_048_576, // 1 MB hard cap
});

deviceHttpServer.on('upgrade', (req, socket, head) => {
  const urlPath = (req.url ?? '').split('?')[0];
  if (urlPath !== '/v1/device/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  const ip = resolveClientIp(req);
  const failState = wsFailTracker.get(ip);
  if (failState && Date.now() < failState.blockUntilMs) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }

  if (unauthCount >= MAX_UNAUTH_WS) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  const ip = resolveClientIp(req);
  unauthCount += 1;
  let authenticated = false;
  let isAlive = true;

  const nonce = crypto.randomBytes(24).toString('hex');
  const ts = Date.now();

  const authTimeout = setTimeout(() => {
    if (!authenticated) {
      ws.close(4001, 'Auth timeout');
    }
  }, AUTH_TIMEOUT_MS);

  ws.on('pong', () => {
    isAlive = true;
  });

  const heartbeat = setInterval(() => {
    if (!isAlive) {
      ws.terminate();
      return;
    }
    isAlive = false;
    ws.ping();
  }, HEARTBEAT_INTERVAL_MS);

  ws.send(JSON.stringify({ type: 'challenge', nonce, ts }));

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
    } catch {
      return;
    }

    if (!authenticated) {
      if (msg.type !== 'auth' || typeof msg.hmac !== 'string') {
        ws.close(4003, 'Expected auth frame');
        return;
      }
      const mode = typeof msg.authMode === 'string' ? msg.authMode : 'hmac_sha256';
      if (!verifyDeviceChallenge(nonce, ts, msg.hmac, mode)) {
        const prev = wsFailTracker.get(ip) ?? { count: 0, blockUntilMs: 0 };
        const nextCount = prev.count + 1;
        const backoffMs = nextCount >= 5 ? Math.min(300_000, 15_000 * nextCount) : 0;
        wsFailTracker.set(ip, { count: nextCount, blockUntilMs: Date.now() + backoffMs });
        ws.close(4003, 'Invalid device key');
        return;
      }

      clearTimeout(authTimeout);
      authenticated = true;
      unauthCount = Math.max(0, unauthCount - 1);
      wsFailTracker.delete(ip);

      // Atomic replacement of any prior active device socket
      if (activeDeviceWs && activeDeviceWs !== ws) {
        try {
          activeDeviceWs.close(4000, 'Replaced by newer device session');
        } catch {
          // ignore
        }
      }
      activeDeviceWs = ws;

      if (msg.permissions && typeof msg.permissions === 'object') {
        store.updatePermissionsFromDevice(
          msg.permissions as McpPermissions,
          typeof msg.permissionsEpoch === 'number' ? msg.permissionsEpoch : 1
        );
      }

      ws.send(JSON.stringify({ type: 'auth_ok' }));
      console.error(`[BD-MCP] Phone connected and authenticated (${ip}).`);

      // Drain any valid pending offline commands
      store.pruneExpiredQueue();
      if (store.queue.length > 0) {
        ws.send(JSON.stringify({ type: 'drain_queue', commands: store.queue }));
      }
      return;
    }

    if (msg.type === 'snapshot' && msg.snapshot && typeof msg.snapshot === 'object') {
      store.updateSnapshot(msg.snapshot as RamSnapshot);
      return;
    }

    if (msg.type === 'rpc_response' && msg.payload && typeof msg.payload === 'object') {
      const p = msg.payload as {
        requestId: string;
        ok: boolean;
        data?: unknown;
        error?: string;
      };
      const pending = pendingRpcs.get(p.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingRpcs.delete(p.requestId);
        pending.resolve({ ok: p.ok, data: p.data, error: p.error });
      }
      return;
    }

    if (msg.type === 'queue_ack' && Array.isArray(msg.results)) {
      const ackIds = (msg.results as Array<{ commandId?: string }>)
        .map((r) => r.commandId)
        .filter((id): id is string => typeof id === 'string');
      store.ackCommands(ackIds);
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    clearInterval(heartbeat);
    if (!authenticated) {
      unauthCount = Math.max(0, unauthCount - 1);
    }
    if (activeDeviceWs === ws) {
      activeDeviceWs = null;
      console.error('[BD-MCP] Phone disconnected (serving RAM snapshot / offline queue).');
    }
  });
});

// =========================================================================
// 2. AGENT MCP HTTP SERVER (127.0.0.1:8787 ONLY — NEVER LAN / NEVER TUNNELED)
// =========================================================================
function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_HTTP_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const agentHttpServer = http.createServer(async (req, res) => {
  if (req.url === '/health' && req.method === 'GET') {
    const lanWsUrl = `ws://${detectLanIp()}:${DEVICE_PORT}/v1/device/ws`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        pid: process.pid,
        phoneConnected: deviceBridge.isConnected(),
        queuedCommands: store.queue.length,
        lanWsUrl,
        activeTunnelUrl,
        permanentUrlConfigured,
      })
    );
    return;
  }

  if (req.url !== '/mcp') {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  // Fail-closed Bearer authentication
  const authHeader = req.headers.authorization ?? '';
  const expectedBearer = `Bearer ${store.config.agentKey}`;
  if (!timingSafeTokenEqual(authHeader, expectedBearer)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return;
  }

  const clientKey = req.socket.remoteAddress ?? 'local';
  if (!agentLimiter.allow(clientKey)) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Rate limit exceeded (60 req/min)' }));
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  try {
    const body = await readJsonBody(req);
    const mcpServer = new McpServer({
      name: 'bd-tracker',
      version: '1.0.0',
    });
    registerBdTrackerTools(mcpServer, store, deviceBridge);

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Bad Request',
        })
      );
    }
  }
});

// =========================================================================
// 3. STARTUP & OPTIONAL CLOUDFLARE SECURE TLS TUNNEL (--tunnel)
// =========================================================================
let tunnelProc: ChildProcess | null = null;

function printBanner(tunnelWssUrl?: string) {
  const lanIp = detectLanIp();
  const lanWsUrl = `ws://${lanIp}:${DEVICE_PORT}/v1/device/ws`;
  const lanPairing = JSON.stringify({
    url: lanWsUrl,
    deviceKey: store.config.deviceKey,
  });

  console.error('\n==============================================================');
  console.error('  BD TRACKER SECURE MCP BRIDGE');
  console.error('==============================================================');
  console.error(`  AI Agent MCP Endpoint (localhost only): http://127.0.0.1:${AGENT_PORT}/mcp`);
  console.error(`  AI Agent Key (set env BD_MCP_AGENT_KEY): ${store.config.agentKey}`);
  console.error('--------------------------------------------------------------');
  console.error(`  Same-Wi-Fi Pairing JSON (paste in BD Tracker Settings -> MCP):`);
  console.error(`  ${lanPairing}`);
  if (tunnelWssUrl) {
    const remotePairing = JSON.stringify({
      url: tunnelWssUrl,
      deviceKey: store.config.deviceKey,
    });
    console.error('--------------------------------------------------------------');
    console.error('  REMOTE / 5G SECURE TLS PAIRING JSON (works anywhere!):');
    console.error(`  ${remotePairing}`);
  }
  console.error('==============================================================\n');
}

deviceHttpServer.listen(DEVICE_PORT, '0.0.0.0', () => {
  agentHttpServer.listen(AGENT_PORT, '127.0.0.1', () => {
    const lanWsUrl = `ws://${detectLanIp()}:${DEVICE_PORT}/v1/device/ws`;
    const wantsTunnel =
      process.argv.includes('--tunnel') || process.env.BD_MCP_AUTO_TUNNEL === '1';
    const staticPublic = (
      process.env.MCP_PUBLIC_URL?.trim() ||
      store.config.publicUrl?.trim() ||
      ''
    );
    const tunnelToken = (
      process.env.BD_MCP_TUNNEL_TOKEN?.trim() ||
      store.config.tunnelToken?.trim() ||
      ''
    );
    const cloudflaredBin = resolveCloudflaredBin();

    // Mode 1: Permanent Named Cloudflare Tunnel (token passed strictly via env, never CLI args)
    if (tunnelToken) {
      permanentUrlConfigured = true;
      activeTunnelUrl = staticPublic ? toDeviceWsUrl(staticPublic) : null;
      writeRuntimeMetadata(lanWsUrl, activeTunnelUrl);
      console.error('[BD-MCP] Starting permanent Cloudflare Named Tunnel...');
      tunnelProc = spawn(cloudflaredBin, ['tunnel', 'run', '--no-autoupdate'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, TUNNEL_TOKEN: tunnelToken },
      });
      tunnelProc.stderr?.on('data', (buf: Buffer) => {
        const line = buf.toString('utf8').trim();
        if (line.includes('Registered tunnel connection') || line.includes('ERR')) {
          console.error(`[BD-MCP cloudflared] ${line}`);
        }
      });
      tunnelProc.on('error', (err) => {
        console.error(`[BD-MCP] Named tunnel failed to launch: ${err.message}`);
      });
      printBanner(activeTunnelUrl ?? undefined);
      return;
    }

    // Mode 2: Permanent static public URL (e.g. Tailscale Funnel or reverse proxy)
    if (staticPublic) {
      permanentUrlConfigured = true;
      activeTunnelUrl = toDeviceWsUrl(staticPublic);
      writeRuntimeMetadata(lanWsUrl, activeTunnelUrl);
      printBanner(activeTunnelUrl);
      return;
    }

    // Mode 3: Local LAN only
    if (!wantsTunnel) {
      writeRuntimeMetadata(lanWsUrl, null);
      printBanner();
      return;
    }

    // Mode 4: Free Cloudflare Quick Tunnel (auto-started on port DEVICE_PORT)
    writeRuntimeMetadata(lanWsUrl, null);
    console.error('[BD-MCP] Starting Cloudflare TLS tunnel to Device Bridge (port ' + DEVICE_PORT + ')...');
    tunnelProc = spawn(
      cloudflaredBin,
      ['tunnel', '--url', `http://127.0.0.1:${DEVICE_PORT}`, '--no-autoupdate'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let printed = false;
    const handleOutput = (buf: Buffer) => {
      const text = buf.toString('utf8');
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && !printed) {
        printed = true;
        const wssUrl = `${match[0].replace(/^https:/i, 'wss:')}/v1/device/ws`;
        activeTunnelUrl = wssUrl;
        writeRuntimeMetadata(lanWsUrl, wssUrl);
        printBanner(wssUrl);
      }
    };

    tunnelProc.stderr?.on('data', handleOutput);
    tunnelProc.stdout?.on('data', handleOutput);
    tunnelProc.on('error', (err) => {
      console.error(
        `[BD-MCP] Could not start cloudflared (${err.message}). Install with: brew install cloudflared`
      );
      printBanner();
    });
  });
});

function shutdown() {
  if (tunnelProc) {
    tunnelProc.kill('SIGTERM');
    tunnelProc = null;
  }
  wss.close();
  deviceHttpServer.close();
  agentHttpServer.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
