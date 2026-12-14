import * as BdPlatform from '@modules/bd-platform/src';
import * as Crypto from 'expo-crypto';
import {
  buildAllowlistedSnapshot,
  executeMcpRequest,
  type McpExecutionDeps,
} from './mcpExecutor';
import { EMPTY_MCP_CONFIG, isValidBridgeUrl, saveMcpConfig } from './mcpConfigStore';
import type {
  McpConnectionStatus,
  McpRpcRequestPayload,
  McpStoredConfig,
} from './mcpTypes';

type StatusListener = (state: {
  status: McpConnectionStatus;
  config: McpStoredConfig;
  lastError: string | null;
}) => void;

async function computeChallengeHmac(
  deviceKey: string,
  nonce: string,
  ts: number
): Promise<string> {
  const message = `${nonce}:${ts}`;
  if (BdPlatform.hasNativeCryptoKdf()) {
    return BdPlatform.hmacSha256(deviceKey, message);
  }
  // Fallback when native binary has not been rebuilt yet
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${deviceKey}:${message}`
  );
}

/**
 * Outbound WebSocket MCP Bridge client running inside BD Tracker (iOS & Android).
 * Connects to either a trusted local LAN ws:// bridge or a TLS-encrypted remote wss:// tunnel.
 */
export class McpBridgeClient {
  private ws: WebSocket | null = null;
  private status: McpConnectionStatus = 'disabled';
  private config: McpStoredConfig = { ...EMPTY_MCP_CONFIG };
  private lastError: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private paused = false;
  private listeners = new Set<StatusListener>();

  constructor(private readonly deps: McpExecutionDeps) {}

  getState() {
    return {
      status: this.status,
      config: this.config,
      lastError: this.lastError,
    };
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const state = this.getState();
    for (const l of this.listeners) {
      l(state);
    }
  }

  setConfig(next: McpStoredConfig) {
    const urlOrKeyChanged =
      next.bridgeUrl !== this.config.bridgeUrl ||
      next.deviceKey !== this.config.deviceKey ||
      next.enabled !== this.config.enabled;
    const permsChanged =
      next.permissionsEpoch !== this.config.permissionsEpoch;

    this.config = next;

    if (!next.enabled || !isValidBridgeUrl(next.bridgeUrl) || !next.deviceKey) {
      this.disconnectInternal('disabled');
      return;
    }

    if (urlOrKeyChanged || !this.ws || this.status === 'disconnected' || this.status === 'disabled') {
      this.reconnectAttempt = 0;
      this.connect();
    } else if (permsChanged && this.status === 'connected') {
      void this.pushSnapshot();
    } else {
      this.emit();
    }
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.clearTimers();
      this.closeSocket();
      if (this.config.enabled) {
        this.status = 'disconnected';
        this.emit();
      }
    } else if (
      this.config.enabled &&
      isValidBridgeUrl(this.config.bridgeUrl) &&
      this.config.deviceKey
    ) {
      this.reconnectAttempt = 0;
      this.connect();
    }
  }

  scheduleSnapshotPush() {
    if (this.status !== 'connected') return;
    if (this.syncDebounceTimer) clearTimeout(this.syncDebounceTimer);
    this.syncDebounceTimer = setTimeout(() => {
      void this.pushSnapshot();
    }, 350);
  }

  async syncNow(): Promise<boolean> {
    if (!this.config.enabled) return false;
    if (this.status !== 'connected') {
      this.connect();
      return false;
    }
    await this.pushSnapshot();
    return true;
  }

  destroy() {
    this.clearTimers();
    this.closeSocket();
    this.listeners.clear();
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
  }

  private closeSocket() {
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
  }

  private disconnectInternal(nextStatus: McpConnectionStatus) {
    this.clearTimers();
    this.closeSocket();
    this.status = nextStatus;
    this.lastError = null;
    this.emit();
  }

  private connect() {
    if (
      this.paused ||
      !this.config.enabled ||
      !isValidBridgeUrl(this.config.bridgeUrl) ||
      !this.config.deviceKey
    ) {
      return;
    }

    this.clearTimers();
    this.closeSocket();
    this.status = 'connecting';
    this.lastError = null;
    this.emit();

    try {
      const ws = new WebSocket(this.config.bridgeUrl.trim());
      this.ws = ws;

      ws.onmessage = (event) => {
        void this.handleMessage(ws, String(event.data ?? ''));
      };

      ws.onerror = () => {
        this.lastError = 'Unable to reach MCP bridge.';
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) {
          this.ws = null;
        }
        if (!this.config.enabled || this.paused) {
          this.status = this.config.enabled ? 'disconnected' : 'disabled';
          this.emit();
          return;
        }
        this.status = 'disconnected';
        if (ev.code === 4001 || ev.code === 4003) {
          this.lastError = 'Authentication rejected by MCP bridge. Check Device Key.';
        }
        this.emit();
        this.scheduleReconnect();
      };
    } catch (err) {
      this.status = 'disconnected';
      this.lastError = err instanceof Error ? err.message : String(err);
      this.emit();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.paused || !this.config.enabled) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delayMs = Math.min(30_000, 2_000 * Math.pow(2, this.reconnectAttempt));
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 5);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  private async handleMessage(ws: WebSocket, raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'challenge') {
      const nonce = typeof msg.nonce === 'string' ? msg.nonce : '';
      const ts = typeof msg.ts === 'number' ? msg.ts : 0;
      const hmac = await computeChallengeHmac(this.config.deviceKey, nonce, ts);
      const authMode = BdPlatform.hasNativeCryptoKdf() ? 'hmac_sha256' : 'sha256_fallback';
      ws.send(
        JSON.stringify({
          type: 'auth',
          hmac,
          authMode,
          permissions: this.config.permissions,
          permissionsEpoch: this.config.permissionsEpoch,
        })
      );
      return;
    }

    if (msg.type === 'auth_ok') {
      this.reconnectAttempt = 0;
      this.status = 'connected';
      this.lastError = null;
      this.emit();
      await this.pushSnapshot();
      return;
    }

    if (msg.type === 'rpc_request') {
      const req = msg.payload as McpRpcRequestPayload | undefined;
      if (!req) return;
      const response = await executeMcpRequest(req, this.deps);
      if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'rpc_response', payload: response }));
      }
      if (response.ok && req.action !== 'get_overview' && req.action !== 'get_analytics' && req.action !== 'list_transactions') {
        await this.pushSnapshot();
      }
      return;
    }

    if (msg.type === 'drain_queue' && Array.isArray(msg.commands)) {
      const results = [];
      for (const cmd of msg.commands as McpRpcRequestPayload[]) {
        const res = await executeMcpRequest(cmd, this.deps);
        results.push(res);
      }
      if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'queue_ack', results }));
      }
      await this.pushSnapshot();
    }
  }

  private async pushSnapshot() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const snapshot = await buildAllowlistedSnapshot(this.deps);
    this.ws.send(
      JSON.stringify({
        type: 'snapshot',
        snapshot,
      })
    );
    const updated: McpStoredConfig = {
      ...this.config,
      lastSyncAt: snapshot.syncedAt,
    };
    this.config = updated;
    await saveMcpConfig(updated).catch(() => {});
    this.emit();
  }
}
