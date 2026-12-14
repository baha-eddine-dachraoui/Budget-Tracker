import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpRoot = path.resolve(__dirname, '..');
const dataDir = path.join(mcpRoot, '.data');
const logPath = path.join(os.homedir(), 'Library', 'Logs', 'bdtracker-mcp.log');
const tsxCli = path.join(mcpRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const serverEntry = path.join(mcpRoot, 'src', 'server.ts');

const LABEL = 'com.siccalabs.bdtracker-mcp';
const plistDir = path.join(os.homedir(), 'Library', 'LaunchAgents');
const plistPath = path.join(plistDir, `${LABEL}.plist`);

function xmlEscape(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPlist() {
  const nodeBin = fs.existsSync('/opt/homebrew/bin/node')
    ? '/opt/homebrew/bin/node'
    : process.execPath;
  const nodeBinDir = path.dirname(nodeBin);
  const pathEnv = Array.from(
    new Set([nodeBinDir, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'])
  ).join(':');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodeBin)}</string>
    <string>${xmlEscape(tsxCli)}</string>
    <string>${xmlEscape(serverEntry)}</string>
    <string>--tunnel</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xmlEscape(pathEnv)}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(logPath)}</string>
</dict>
</plist>
`;
}

const action = process.argv[2] || 'install';
const uid = typeof process.getuid === 'function' ? process.getuid() : '';
const domain = `gui/${uid}`;

if (process.platform !== 'darwin') {
  console.error('This script configures macOS LaunchAgent. On Linux/Windows, Antigravity stdio auto-starts the bridge automatically.');
  process.exit(1);
}

if (action === 'uninstall') {
  try {
    execFileSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' });
  } catch {
    // already unloaded
  }
  if (fs.existsSync(plistPath)) {
    fs.unlinkSync(plistPath);
    console.log(`Removed ${plistPath}`);
  } else {
    console.log('LaunchAgent was not installed.');
  }
  process.exit(0);
}

fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
fs.mkdirSync(plistDir, { recursive: true });
fs.writeFileSync(plistPath, buildPlist(), { encoding: 'utf8', mode: 0o644 });

try {
  execFileSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' });
} catch {
  // not previously loaded
}

execFileSync('launchctl', ['bootstrap', domain, plistPath], { stdio: 'inherit' });
console.log(`Installed & started always-on LaunchAgent: ${plistPath}`);
console.log(`Logs: ${logPath}`);
