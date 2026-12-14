import {
  deleteDeviceSecret,
  getDeviceSecret,
  setDeviceSecret,
} from '../security/deviceSecrets';
import {
  DEFAULT_MCP_PERMISSIONS,
  type McpPermissions,
  type McpStoredConfig,
} from './mcpTypes';

export const EMPTY_MCP_CONFIG: McpStoredConfig = {
  enabled: false,
  bridgeUrl: '',
  deviceKey: '',
  permissions: { ...DEFAULT_MCP_PERMISSIONS },
  permissionsEpoch: 1,
  lastSyncAt: null,
};

export function isValidBridgeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^wss?:\/\/[^\s]+$/i.test(trimmed);
}

export function isPlainLanWsUrl(raw: string): boolean {
  return /^ws:\/\//i.test(raw.trim());
}

export function parsePairingJson(raw: string): { url: string; deviceKey: string } | null {
  try {
    const parsed = JSON.parse(raw.trim()) as { url?: unknown; deviceKey?: unknown };
    if (
      typeof parsed?.url === 'string' &&
      typeof parsed?.deviceKey === 'string' &&
      isValidBridgeUrl(parsed.url) &&
      parsed.deviceKey.trim().length >= 16
    ) {
      return {
        url: parsed.url.trim(),
        deviceKey: parsed.deviceKey.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadMcpConfig(): Promise<McpStoredConfig> {
  try {
    const raw = await getDeviceSecret('mcp_config_v1');
    if (!raw) return { ...EMPTY_MCP_CONFIG, permissions: { ...DEFAULT_MCP_PERMISSIONS } };
    const parsed = JSON.parse(raw) as Partial<McpStoredConfig>;
    const perms: McpPermissions = {
      ...DEFAULT_MCP_PERMISSIONS,
      ...(parsed.permissions ?? {}),
    };
    return {
      enabled: Boolean(parsed.enabled),
      bridgeUrl: typeof parsed.bridgeUrl === 'string' ? parsed.bridgeUrl : '',
      deviceKey: typeof parsed.deviceKey === 'string' ? parsed.deviceKey : '',
      permissions: perms,
      permissionsEpoch:
        typeof parsed.permissionsEpoch === 'number' && parsed.permissionsEpoch >= 1
          ? parsed.permissionsEpoch
          : 1,
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
    };
  } catch {
    return { ...EMPTY_MCP_CONFIG, permissions: { ...DEFAULT_MCP_PERMISSIONS } };
  }
}

export async function saveMcpConfig(config: McpStoredConfig): Promise<McpStoredConfig> {
  await setDeviceSecret('mcp_config_v1', JSON.stringify(config));
  return config;
}

export async function clearMcpConfig(): Promise<McpStoredConfig> {
  await deleteDeviceSecret('mcp_config_v1');
  return { ...EMPTY_MCP_CONFIG, permissions: { ...DEFAULT_MCP_PERMISSIONS } };
}
