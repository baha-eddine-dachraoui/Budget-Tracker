# BD Tracker — AI Agent MCP Setup & Pairing Guide

Connect **Antigravity, Claude Desktop, Cursor, Windsurf**, or any **Model Context Protocol (MCP)** AI client directly to your personal **BD Tracker** mobile app — over local Wi-Fi or securely over 5G from anywhere in the world.

> **For AI Agents:** Read this guide whenever a user asks *"How do I connect BD Tracker?"*, *"Give me my BD Tracker pairing code"*, or *"Set up BD Tracker MCP"*.

---

## How It Works

```mermaid
flowchart LR
  Phone["📱 BD Tracker App<br/>(iOS / Android · Authoritative SQLite)"]
  Bridge["⚡ Local MCP Bridge<br/>(mcp-server · Port 8877 / 8878)"]
  Tunnel["🔒 Encrypted Tunnel<br/>(Cloudflare wss:// or Tailscale)"]
  AI["🤖 Your AI Agent<br/>(Antigravity / Claude / Cursor)"]

  Phone <-->|"Outbound WebSocket (wss:// or LAN ws://)"| Tunnel
  Tunnel <--> Bridge
  Bridge <-->|"MCP stdio (7 Scoped Tools)"| AI
```

- **Phone-owned truth**: Your SQLite ledger stays on your phone. The Mac/PC bridge never holds permanent financial files on disk.
- **Fail-closed permissions**: Every tool call is verified on your phone against the permission switches you enabled (**Read-Only** by default).
- **Clear AI attribution**: Every transaction created by an AI agent is visibly tagged with an **AI** badge in your History.
- **Offline resilience**: Read calls serve a RAM snapshot when offline; write calls safely queue with a 24h TTL and idempotent keys; destructive edits/deletes are **live-only** (never queued).

---

## Step 1 — Install & Start the Local MCP Bridge

From the root of your cloned `Budget-Tracker` repository:

```bash
# Install MCP server dependencies
pnpm mcp:install

# Option A (Recommended — works on Wi-Fi AND 5G via free Cloudflare Quick Tunnel):
pnpm mcp:tunnel

# Option B (Same local Wi-Fi network only):
pnpm mcp:start
```

On macOS, you can also install it as a persistent background LaunchAgent so it starts automatically on login:

```bash
pnpm mcp:autostart:install
```

---

## Step 2 — Register BD Tracker in Your AI Client

Add the following block to your MCP client configuration (replace `/path/to/Budget-Tracker` with your actual cloned directory). No secrets need to be hardcoded — `stdio.ts` automatically reads `agentKey` from `mcp-server/.data/config.json` and auto-starts the local bridge if it isn't running.

- **Antigravity**: `~/.gemini/config/mcp_config.json`
- **Claude Desktop**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Cursor**: `~/.cursor/mcp.json`

```json
{
  "mcpServers": {
    "bd-tracker": {
      "command": "/path/to/Budget-Tracker/mcp-server/node_modules/.bin/tsx",
      "args": [
        "/path/to/Budget-Tracker/mcp-server/src/stdio.ts"
      ],
      "env": {}
    }
  }
}
```

---

## Step 3 — Pair Your Phone in 10 Seconds

1. Ask your AI agent: **"Give me my BD Tracker pairing code"** — or run:
   ```bash
   curl -s http://127.0.0.1:8877/health
   ```
   and pair `activeTunnelUrl` (starts with `wss://...`) with `deviceKey` from `mcp-server/.data/config.json` (never share `agentKey` — `agentKey` is strictly for the desktop AI client):
   ```json
   {"url":"wss://your-tunnel.trycloudflare.com/v1/device/ws","deviceKey":"bd_dev_..."}
   ```
2. On your phone, open **BD Tracker → Settings → AI Agent Connection (MCP)**.
3. Paste the 1-line JSON into **Paste Pairing JSON** and tap **Connect AI**.
4. Choose your comfort level with one tap:
   - **Read-Only** — Ask questions about balances, spending, analytics, and history without allowing modifications.
   - **Full Assistant** — Also allow your AI to log expenses/income, transfer between accounts, create `@projects`, and pay recurring bills.
   - Toggle individual granular permissions anytime (changing a sensitive permission requires your App PIN if enabled).

---

## Optional — Permanent URL (Configure Phone Once Forever)

Cloudflare Quick Tunnels (`*.trycloudflare.com`) work across 5G/Wi-Fi with zero signup, but rotate their hostname when your machine reboots. To set a **permanent URL once forever**:

- **Option A — Free Cloudflare Named Tunnel** (Cloudflare account + domain):
  ```bash
  pnpm mcp:configure-permanent -- --url https://bd-mcp.yourdomain.com --token <CLOUDFLARE_TUNNEL_TOKEN>
  pnpm mcp:autostart:install
  ```
- **Option B — Free Tailscale Funnel** (no custom domain needed):
  ```bash
  tailscale funnel --bg 8878
  pnpm mcp:configure-permanent -- --url https://<your-machine>.ts.net
  pnpm mcp:autostart:install
  ```

Both commands output a permanent 1-line Pairing JSON you paste once into BD Tracker on iOS or Android.

---

## Available MCP Tools (7 Scoped Tools)

| Tool | Phone Permission | Offline Behavior | What It Does |
|---|---|---|---|
| `bd_get_overview` | `readOverview` | RAM snapshot | Main balance, combined net, all `@project` budgets, bills & cached FX rates. |
| `bd_get_analytics` | `readAnalytics` | Combined snapshot | Total spend, **Income Streams**, net cashflow, daily burn rate, top categories/suppliers/places. |
| `bd_list_transactions` | `readHistory` | Up to 500 cached; **unlimited live** | Paginated history search (`limit` 1–200, `offset`, `startDate`, `endDate`, `accountSlug`, `type`, `query`). |
| `bd_add_entry` | `writeEntries` | Safe 24h queue | Add an expense or income via structured fields or natural-language `chatText` (respects `defaultCurrency`). |
| `bd_transfer_funds` | `writeTransfers` | Safe 24h queue | Transfer funds between `main` and any `@project` bucket. |
| `bd_manage_projects_and_bills` | `manageEntities` | Safe 24h queue | Create a new `@project` budget or mark a recurring bill as paid. |
| `bd_update_or_delete_entry` | `destructiveOps` | **Live-only** (never queued) | Edit or permanently delete an existing transaction by ID. |

---

## Example Prompts to Try With Your AI

- *"How much did I spend on food this month, and what is my daily burn rate?"*
- *"Add 5 pizza to my expenses."*
- *"Log +1200 USD freelance payment from Client X."*
- *"Create a @laptop project with an 80% budget warning and transfer 500 to it."*
- *"Which recurring bills are still unpaid this cycle?"*
