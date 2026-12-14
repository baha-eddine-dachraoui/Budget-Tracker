import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpRoot = path.resolve(__dirname, '..');
const dataDir = path.join(mcpRoot, '.data');
const configPath = path.join(dataDir, 'config.json');
const daemonLogPath = path.join(dataDir, 'daemon.log');
const serverEntryPath = path.join(__dirname, 'server.ts');

const agentPort = Number(process.env.BD_MCP_AGENT_PORT ?? 8877);
const agentUrl = process.env.BD_MCP_AGENT_URL || `http://127.0.0.1:${agentPort}/mcp`;
const healthUrl = agentUrl.replace(/\/mcp\/?$/, '/health');

function readAgentKeyFromDisk(): string | null {
  if (process.env.BD_MCP_AGENT_KEY) return process.env.BD_MCP_AGENT_KEY;
  if (!fs.existsSync(configPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      agentKey?: string;
    };
    return parsed.agentKey ?? null;
  } catch {
    return null;
  }
}

async function isDaemonHealthy(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 700);
  try {
    const res = await fetch(healthUrl, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveTsxBin(): string {
  const localTsx = path.join(mcpRoot, 'node_modules', '.bin', 'tsx');
  if (fs.existsSync(localTsx)) return localTsx;
  return 'tsx';
}

function spawnDetachedDaemon(): void {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const logFd = fs.openSync(daemonLogPath, 'a', 0o600);
  try {
    const tsxBin = resolveTsxBin();
    const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', path.dirname(process.execPath)];
    const mergedPath = [...extraPath, process.env.PATH ?? ''].filter(Boolean).join(':');
    const args = [serverEntryPath];
    if (process.env.BD_MCP_DISABLE_TUNNEL !== '1') {
      args.push('--tunnel');
    }
    const child = spawn(tsxBin, args, {
      cwd: mcpRoot,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, PATH: mergedPath },
    });
    child.unref();
  } finally {
    fs.closeSync(logFd);
  }
}

let readyPromise: Promise<string> | null = null;

/**
 * Ensures the persistent BD Tracker MCP bridge daemon is running locally
 * (auto-spawning it detached on first Antigravity call if needed) and returns the agentKey.
 */
function ensureDaemonReady(forceRecheck = false): Promise<string> {
  if (!forceRecheck && readyPromise) return readyPromise;
  readyPromise = (async () => {
    if (await isDaemonHealthy()) {
      const key = readAgentKeyFromDisk();
      if (key) return key;
    }

    console.error('[BD-MCP stdio] Bridge daemon not running — auto-starting persistent bridge...');
    spawnDetachedDaemon();

    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      await sleep(200);
      if (await isDaemonHealthy()) {
        const key = readAgentKeyFromDisk();
        if (key) {
          console.error('[BD-MCP stdio] Persistent BD Tracker MCP bridge is online.');
          return key;
        }
      }
    }

    readyPromise = null;
    throw new Error(
      `Timed out waiting for BD Tracker MCP bridge at ${healthUrl}. Check ${daemonLogPath}.`
    );
  })();
  return readyPromise;
}

async function forwardJsonRpc(trimmed: string, allowRetry = true): Promise<void> {
  const agentKey = await ensureDaemonReady();
  try {
    const resp = await fetch(agentUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${agentKey}`,
      },
      body: trimmed,
    });
    const text = await resp.text();
    if (!text) return;
    if (text.includes('data:')) {
      for (const row of text.split('\n')) {
        if (row.startsWith('data:')) {
          const payload = row.slice(5).trim();
          if (payload) process.stdout.write(`${payload}\n`);
        }
      }
    } else {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    if (allowRetry) {
      readyPromise = null;
      await ensureDaemonReady(true);
      await forwardJsonRpc(trimmed, false);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[BD-MCP stdio proxy] Error reaching ${agentUrl}: ${msg}`);
  }
}

/**
 * Lightweight, auto-bootstrapping stdio-to-Streamable-HTTP proxy so Antigravity
 * automatically starts and shares the single persistent BD Tracker bridge daemon.
 */
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();

// Eagerly warm up the daemon in the background as soon as Antigravity launches this MCP
void ensureDaemonReady().catch(() => {
  // Handled on first request if startup takes longer
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  chain = chain.then(() => forwardJsonRpc(trimmed));
});
