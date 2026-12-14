<div align="center">

<img src="docs/assets/banner.svg" alt="BD Tracker — Offline-First Multi-Currency Ledger with Stealth Privacy and Native AI MCP" width="100%" />

<br/>
<br/>

<img src="assets/icon.png" alt="BD Tracker Logo" width="84" height="84" />

<h3>BD Tracker — Precision Personal &amp; Project Finance Vault</h3>

<a href="https://github.com/baha-eddine-dachraoui/Budget-Tracker">
  <img src="https://readme-typing-svg.demolab.com?font=IBM+Plex+Sans&weight=600&size=17&duration=3000&pause=900&color=5DD62C&center=true&vCenter=true&width=720&lines=Log+expenses+in+2+seconds%3A+%225+pizza%22+or+%225+tnd+piza+%40saving%22;PIN-guarded+Stealth+Privacy+Mode+for+safe+use+in+public;Native+AI+Agent+MCP+Bridge+%E2%80%94+Antigravity+%C2%B7+Claude+%C2%B7+Cursor;100%25+Offline+SQLite+BigInt+Ledger+%E2%80%94+Zero+Cloud+Tracking" alt="BD Tracker highlights" />
</a>

<br/>

![iOS & Android](https://img.shields.io/badge/Platform-iOS%2018%2B%20%7C%20Android%2013%2B-5DD62C?style=flat-square&labelColor=0C0D0C)
![Expo React Native](https://img.shields.io/badge/Built%20With-Expo%20%C2%B7%20React%20Native%20%C2%B7%20TypeScript-5DD62C?style=flat-square&labelColor=0C0D0C)
![Offline SQLite](https://img.shields.io/badge/Accounting-SQLite%20BigInt%20%C2%B7%200%20Drift-5DD62C?style=flat-square&labelColor=0C0D0C)
![AI MCP Native](https://img.shields.io/badge/AI%20Agent-MCP%20Native%20%C2%B7%207%20Tools-84F04E?style=flat-square&labelColor=0C0D0C)
![Languages](https://img.shields.io/badge/Languages-EN%20%C2%B7%20FR%20%C2%B7%20AR%20(RTL)-5DD62C?style=flat-square&labelColor=0C0D0C)
![License](https://img.shields.io/badge/License-MIT-5DD62C?style=flat-square&labelColor=0C0D0C)

<br/>

[Download Builds](#-download-latest-builds-ios--android) ·
[Screenshots](#-app-showcase) ·
[Features](#-core-features) ·
[AI Agent (MCP)](#-connect-your-ai-agent-mcp) ·
[How to Use](#-how-to-use-bd-tracker) ·
[Build from Source](#-build--run-from-source)

</div>

---

## Why BD Tracker?

Most budget apps force cloud accounts, lag with floating-point rounding drift, expose your balance to anyone standing beside you, and lock your data away from modern AI workflows.

**BD Tracker** is an open-source, **100% offline-first** mobile finance vault engineered in React Native + Expo + SQLite with **exact integer BigInt accounting**, a **PIN-guarded Stealth Privacy Mode**, **multi-currency intelligence (`TND`, `USD`, `EUR`)**, **offline receipt OCR & voice capture**, and a **native Model Context Protocol (MCP) bridge** so your personal AI assistant can query analytics or log entries on your phone with fail-closed permissions.

---

## 📦 Download Latest Builds (iOS & Android)

Grab the latest pre-built standalone release binaries directly from this repository:

<div align="center">

| Platform | Package | Installation |
|---|---|---|
| **Android** (13+ / API 33+, `arm64-v8a`) | [**Download `BDTracker-Android-Release.apk`**](releases/BDTracker-Android-Release.apk) | Transfer `.apk` to your 64-bit Android device and install directly (enable *Install unknown apps*). |
| **iOS** (18.0+) | [**Download `BDTracker-iOS-Release.ipa`**](releases/BDTracker-iOS-Release.ipa) | Sideload with AltStore / SideStore / Sideloadly, or build & sign with Xcode from source. |

</div>

> Both binaries are standalone **Release** builds — no Metro server, no internet connection, and no external account required.

---

## 📸 App Showcase

### Core Vault, Stealth Privacy Mode & Real-Time Analytics

<div align="center">
<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/01-home-ledger.png" alt="BD Tracker Home Ledger with Hero Balance, Quick Actions, History, and Floating Laser Chat Input" width="240" /><br/>
      <strong>Home Ledger</strong><br/>
      <sub>Luminous balance card, one-thumb actions, daily grouped history &amp; floating chat bar</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/02-privacy-mode.png" alt="BD Tracker PIN-Guarded Stealth Privacy Mode hiding balances, history titles, and amounts" width="240" /><br/>
      <strong>Stealth Privacy Mode</strong><br/>
      <sub>One-tap Eye toggle hides balances, history names &amp; amounts while full entry still works</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/06-analytics-dashboard.png" alt="BD Tracker Analytics Dashboard with Spend, Inflow, Daily Burn, Net Cashflow, Bar Chart, and Trend Line" width="240" /><br/>
      <strong>Analytics &amp; Cashflow</strong><br/>
      <sub>Combined/Main/Project KPIs, daily burn rate, glowing peak bars &amp; spend trend</sub>
    </td>
  </tr>
</table>
</div>

### 2-Second Natural-Language Capture (Chat, `@project` Tagging, Camera OCR & Voice)

<div align="center">
<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/03-chat-dock-open.png" alt="BD Tracker expanded floating capture dock with Camera OCR, Voice Mic, and Quick Send" width="240" /><br/>
      <strong>Floating Capture Dock</strong><br/>
      <sub>Morphing input dock with Camera Receipt OCR, offline Voice Mic &amp; instant Send</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/04-quick-chat-capture.png" alt="Typing 5 tnd piza directly into BD Tracker chat capture bar" width="240" /><br/>
      <strong>Zero-Friction Parsing</strong><br/>
      <sub>Type <code>5 pizza</code> (uses default currency) or explicit <code>5 tnd piza</code> to save instantly</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/05-project-mention-chat.png" alt="Tagging a project inline in chat using @saving mention" width="240" /><br/>
      <strong>Inline <code>@project</code> Routing</strong><br/>
      <sub>Mention any project like <code>@saving</code> or <code>@4youth</code> to route spends straight into its budget</sub>
    </td>
  </tr>
</table>
</div>

### AI Agent (MCP), Project Buckets, Recurring Bills & Security

<div align="center">
<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/07-ai-mcp-agent-setup.png" alt="BD Tracker AI Agent MCP 3-step pairing setup and Read-Only vs Full Assistant permissions" width="240" /><br/>
      <strong>AI Agent Connection (MCP)</strong><br/>
      <sub>3-step pairing JSON, Read-Only / Full Assistant presets &amp; granular permission switches</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/08-project-budgets.png" alt="Creating a dedicated project budget bucket with @slug handle, low-balance floor, and spending warning percentage" width="240" /><br/>
      <strong>Dedicated <code>@project</code> Budgets</strong><br/>
      <sub>Track isolated project funds with custom <code>@slug</code>, low-balance floor &amp; warning %</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/09-recurring-bills.png" alt="Adding a multi-currency recurring bill with weekly, monthly, or yearly cadence" width="240" /><br/>
      <strong>Recurring Bills (Up to 40)</strong><br/>
      <sub>Weekly, monthly, or yearly bills in TND/USD/EUR with one-tap Mark as Paid</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/10-alerts-quiet-hours.png" alt="Notification settings showing Daily Logging Reminder, Quiet Hours, and Main Low-Balance Floor" width="240" /><br/>
      <strong>Localized Alerts &amp; Quiet Hours</strong><br/>
      <sub>EN/FR/AR notifications with daily reminders, quiet hours deferral &amp; floor alarms</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/11-settings-security-currency.png" alt="BD Tracker Settings screen with App PIN Passcode, AI MCP, Sound & Haptics, Default Currency TND/USD/EUR, Language EN/FR/AR, and Live FX" width="240" /><br/>
      <strong>PIN, Currency &amp; Languages</strong><br/>
      <sub>Dedicated 4-digit PIN, Default Currency selector, EN/FR/AR RTL &amp; cached FX rates</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/icon.png" alt="BD Tracker Vault App Icon" width="120" /><br/><br/>
      <strong>Obsidian Vault Craft</strong><br/>
      <sub>WCAG AA contrast-verified dark palette, tactile haptics &amp; 60fps Reanimated motion</sub>
    </td>
  </tr>
</table>
</div>

---

## ✨ Core Features

| Capability | Highlights |
|---|---|
| **Multi-Currency First-Time Setup (`TND`, `USD`, `EUR`)** | First-launch onboarding sets your default currency. Bare entries like `5 pizza` save directly in that currency, balances convert cleanly via cached FX rates, and explicit tokens (`$20`, `€15`, `50 tnd`) always work seamlessly. |
| **PIN-Guarded Stealth Privacy Mode** | Tap the **Eye** icon beside your Hero Balance to hide balances, history names, suppliers, places, charts, and receipt photos behind a sleek vault shield. If an App PIN is set, **both hiding and revealing** require your 4-digit PIN — while chat, Add Entry, transfers, and OCR keep working normally in public. |
| **2-Second Chat, Voice & Receipt OCR** | Type in English, French, Arabic, or Arabizi (`5 pizza`, `+1200 salary`, `2500 kahwa`, `15 coffee chez X fi Lac @4youth`), dictate offline, or scan paper receipts using on-device Apple Vision / ML Kit + Arabic OCR. |
| **Inflow-First Manual Entry & Zero-Drift Transfers** | Tapping **Add Entry** opens directly on the **Inflow** tab for fast income logging (with **Spend** one tap away). Transfers between Main Money and `@project` buckets use atomic paired legs with 0 drift. |
| **Native AI Agent Integration (MCP)** | Built-in outbound WebSocket bridge + local MCP `stdio` server exposing **7 scoped tools** to Antigravity, Claude Desktop, Cursor, or Windsurf — with fail-closed phone-side permissions and `AI` origin badges on agent-created entries. |
| **Localized Alerts & Recurring Bills** | Daily reminders, recurring bill due alerts, low-balance floors, and project budget % warnings automatically translate into **English, Français, or العربية** with quiet-hours deferral. |
| **Security & Portable Encrypted Backups** | Dedicated 4-digit App PIN (PBKDF2-SHA256 100k iterations + exponential lockout) separate from your phone lock, plus portable cross-OS `.bdbackup.zip` export/import with optional AES-256 passphrase encryption. |
| **Exact BigInt Accounting** | Zero floating-point math anywhere in the ledger — verified across 10,000 randomized SQLite property-test sequences with 0 millime drift. |

---

## 🤖 Connect Your AI Agent (MCP)

BD Tracker ships with a **first-class Model Context Protocol (MCP) server** in [`mcp-server/`](mcp-server/) so your AI assistant can analyze your spending, check project budgets, or log transactions directly on your phone — **without ever giving up local ownership of your database**.

> 📖 **Full AI Setup & Pairing README:** [**`docs/MCP-AI-AGENT-GUIDE.md`**](docs/MCP-AI-AGENT-GUIDE.md)

### Architecture

```mermaid
flowchart LR
  Phone["📱 BD Tracker Mobile App<br/>Authoritative SQLite · Fail-Closed Permissions"]
  Tunnel["🔒 Cloudflare wss:// Tunnel<br/>(or Local LAN ws://)"]
  Bridge["⚡ mcp-server Bridge<br/>Port 8877 / 8878"]
  Client["🤖 AI Client<br/>Antigravity · Claude · Cursor · Windsurf"]

  Phone <-->|"Outbound WS"| Tunnel
  Tunnel <--> Bridge
  Bridge <-->|"MCP stdio (7 Tools)"| Client
```

### 3-Step Quick Connect

1. **Install & start the bridge** on your Mac/PC:
   ```bash
   pnpm mcp:install
   pnpm mcp:tunnel   # Works over both Wi-Fi & 5G (or `pnpm mcp:start` for LAN only)
   ```
2. **Register BD Tracker in your AI client** (`~/.gemini/config/mcp_config.json`, Claude Desktop, or Cursor):
   ```json
   {
     "mcpServers": {
       "bd-tracker": {
         "command": "/path/to/Budget-Tracker/mcp-server/node_modules/.bin/tsx",
         "args": ["/path/to/Budget-Tracker/mcp-server/src/stdio.ts"],
         "env": {}
       }
     }
   }
   ```
3. **Pair your phone in 10 seconds**:
   - Ask your AI: **"Give me my BD Tracker pairing code"** (or read `activeTunnelUrl` from `http://127.0.0.1:8877/health` + `deviceKey` from `mcp-server/.data/config.json`).
   - On your phone, open **Settings → AI Agent Connection (MCP)**, paste the 1-line JSON, tap **Connect AI**, and pick **Read-Only** or **Full Assistant**.

### 7 Scoped MCP Tools

| MCP Tool | Required Phone Permission | What Your AI Can Do |
|---|---|---|
| `bd_get_overview` | `readOverview` | Read main balance, combined net, all `@project` budgets, bills & FX rates. |
| `bd_get_analytics` | `readAnalytics` | Inspect spend, income streams, daily burn rate, categories, suppliers & places. |
| `bd_list_transactions` | `readHistory` | Search & paginate full transaction history by date, type, account, or keyword. |
| `bd_add_entry` | `writeEntries` | Log expenses or income via structured fields or natural-language `chatText`. |
| `bd_transfer_funds` | `writeTransfers` | Transfer funds cleanly between `main` and any `@project` account. |
| `bd_manage_projects_and_bills` | `manageEntities` | Create new `@project` budgets or mark recurring bills as paid. |
| `bd_update_or_delete_entry` | `destructiveOps` | Edit or delete an entry by ID (**live-only** — never queued offline). |

See [**`docs/MCP-AI-AGENT-GUIDE.md`**](docs/MCP-AI-AGENT-GUIDE.md) for permanent Cloudflare Named Tunnel / Tailscale Funnel setup and macOS autostart commands.

---

## 🧭 How to Use BD Tracker

1. **Pick Your Default Currency (`TND`, `USD`, or `EUR`)**
   - On first open, choose your default currency. All balances, forms, alerts, and bare chat entries automatically adapt (changeable anytime in **Settings**).
2. **Record Money in 2 Seconds**
   - **Quick Chat**: Type `5 pizza`, `20 coffee chez Ali`, `+1500 salary`, or `120 hosting @4youth` in the floating bottom bar and hit send.
   - **Camera OCR / Voice**: Tap the Camera icon to scan a paper receipt or the Mic icon to dictate offline.
   - **Add Entry Button**: Tap **+ Add Entry** in the top card — it opens directly on the **Inflow** tab for incoming money (switch to **Spend** anytime).
3. **Organize Projects & Recurring Bills**
   - Open **Projects** to create isolated budget buckets (like `@4youth` or `@saving`) with low-balance floors and spending alert percentages, and fund them via **Transfer**.
   - Open **Alerts** to schedule up to 40 weekly/monthly/yearly bills, enable daily reminders, and set Quiet Hours.
4. **Stay Private in Public (Stealth Mode)**
   - Optional: Enable a **4-Digit App PIN** in **Settings → App Passcode (PIN)**.
   - Tap the **Eye icon** beside your balance on the Home card to instantly shield every balance, history name, chart, and receipt across the app. Tap it again (entering your PIN if configured) to reveal. You can still add expenses and income normally while hidden.
5. **Pair Your AI Assistant**
   - Open **Settings → AI Agent Connection (MCP)** and follow [**`docs/MCP-AI-AGENT-GUIDE.md`**](docs/MCP-AI-AGENT-GUIDE.md) to connect Antigravity, Claude, or Cursor.

---

## 🏗️ Architecture & Project Structure

```text
Budget-Tracker/
├── app/                         # Expo Router screens (tabs + project/tx detail + recovery)
├── src/
│   ├── domain/                  # Pure TypeScript domain (BigInt money, chat/OCR/voice parsers, alerts, analytics)
│   ├── application/useCases/    # Use-case orchestrators (commit, edit/delete, transfer, bills, FX, backups)
│   ├── infra/                   # SQLite/Drizzle repo, PIN PBKDF2 security, FX provider, MCP client, notifications
│   ├── i18n/                    # Full EN / FR / AR (RTL) translations & locale parity
│   └── ui/                      # Obsidian Vault theme tokens, charts, Stealth Privacy primitives, modals
├── modules/
│   ├── bd-ocr/                  # Native Expo module (Apple Vision / ML Kit / Arabic OCR)
│   └── bd-platform/             # Native Expo module (PBKDF2-SHA256 KDF, SHA-256 hashing, cloud backup exclusion)
├── mcp-server/                  # Standalone local MCP bridge & stdio server for AI agents
├── tests/                       # Vitest unit, golden corpus, locale parity & 10,000-op BigInt property tests
├── docs/
│   ├── MCP-AI-AGENT-GUIDE.md    # Complete AI Agent (MCP) setup & pairing README
│   ├── assets/banner.svg        # Custom Obsidian Vault GitHub hero banner
│   └── screenshots/             # Real iPhone app screenshots
└── releases/                    # Pre-built standalone iOS (.ipa) & Android (.apk) release binaries
```

---

## 🛠️ Build & Run from Source

### Prerequisites

- **Node.js 20+** and **pnpm**
- **iOS**: macOS + Xcode 16+ + CocoaPods
- **Android**: JDK 17/21 + Android SDK (API 33+)

### Local Setup & Quality Checks

```bash
# 1. Clone the repository
git clone git@github.com:baha-eddine-dachraoui/Budget-Tracker.git
cd Budget-Tracker

# 2. Install app & MCP server dependencies
pnpm install
pnpm mcp:install

# 3. Verify tests (45 tests incl. 10,000-sequence BigInt invariant suite), types & lint
pnpm test
pnpm typecheck
pnpm lint
```

### Build Native iOS & Android Apps

```bash
# Generate native iOS & Android projects via Expo Prebuild
pnpm prebuild

# Run on connected iPhone / iOS Simulator
pnpm ios

# Run on connected Android device / Emulator
pnpm android
```

---

## 📄 License

Released under the [MIT License](LICENSE). Built by [Baha Eddine Dachraoui](https://github.com/baha-eddine-dachraoui).
