import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', '.data');
const configPath = path.join(dataDir, 'config.json');

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

const urlArg = readArg('--url')?.trim();
const tokenArg = readArg('--token')?.trim();
const clearFlag = process.argv.includes('--clear');

if (!fs.existsSync(configPath)) {
  console.error('mcp-server/.data/config.json does not exist yet. Start the bridge once first.');
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));

if (clearFlag) {
  delete cfg.publicUrl;
  delete cfg.tunnelToken;
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(configPath, 0o600);
  console.log('Cleared permanent URL & tunnel token. Bridge will fall back to quick tunnel / LAN.');
  process.exit(0);
}

if (!urlArg) {
  console.log('Usage:');
  console.log('  pnpm mcp:configure-permanent -- --url https://bd-mcp.yourdomain.com --token <CLOUDFLARE_TUNNEL_TOKEN>');
  console.log('  pnpm mcp:configure-permanent -- --url https://<your-mac>.ts.net   (Tailscale Funnel)');
  console.log('  pnpm mcp:configure-permanent -- --clear');
  process.exit(1);
}

const cleanBase = urlArg.replace(/\/+$/, '');
cfg.publicUrl = cleanBase;
if (tokenArg) {
  cfg.tunnelToken = tokenArg;
}

fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 });
fs.chmodSync(configPath, 0o600);

const wsUrl = cleanBase.endsWith('/v1/device/ws')
  ? cleanBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://')
  : `${cleanBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://')}/v1/device/ws`;

console.log('\nPermanent MCP endpoint saved securely (mode 0600)!\n');
console.log('Paste this ONE-TIME Pairing JSON into BD Tracker (iOS or Android) Settings -> MCP:');
console.log(JSON.stringify({ url: wsUrl, deviceKey: cfg.deviceKey }));
console.log('\nRestart the bridge (or reinstall LaunchAgent via `pnpm mcp:autostart:install`) to activate.\n');
