<div align="center">

<img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=700&size=40&pause=1000&color=CB32EA&center=true&vCenter=true&width=700&height=80&lines=Inspectra+%F0%9F%A4%96;Your+AI+Coding+Agent;CLI+%2B+Telegram+Powered" alt="Inspectra Typing SVG" />

<br/>

<p align="center">
  <strong>An agentic AI assistant that works directly in your codebase — from the terminal or your Telegram chat.</strong><br/>
  Powered by <a href="https://bun.sh">Bun</a> · <a href="https://openrouter.ai">OpenRouter</a> · <a href="https://vercel.com/blog/introducing-the-vercel-ai-sdk">Vercel AI SDK</a>
</p>

<br/>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white"/>
  <img alt="Bun" src="https://img.shields.io/badge/Bun-000000?style=for-the-badge&logo=bun&logoColor=white"/>
  <img alt="OpenRouter" src="https://img.shields.io/badge/OpenRouter-6C47FF?style=for-the-badge&logo=openai&logoColor=white"/>
  <img alt="Telegram" src="https://img.shields.io/badge/Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white"/>
  <img alt="License" src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge"/>
</p>

<p align="center">
  <img src="https://img.shields.io/github/stars/Sarthak-Jadhav-Dev/Inspectra?style=social" alt="GitHub Stars"/>
  &nbsp;
  <img src="https://img.shields.io/github/forks/Sarthak-Jadhav-Dev/Inspectra?style=social" alt="GitHub Forks"/>
</p>

</div>

---

## 📋 Table of Contents

- [✨ What is Inspectra?](#-what-is-inspectra)
- [🚀 Features](#-features)
- [🏗️ Architecture](#️-architecture)
- [⚙️ Prerequisites](#️-prerequisites)
- [📦 Installation](#-installation)
- [🔧 Configuration](#-configuration)
- [▶️ Usage](#️-usage)
  - [CLI Mode](#cli-mode)
  - [Telegram Mode](#telegram-mode)
- [🤖 Agent Tools](#-agent-tools)
- [📁 Project Structure](#-project-structure)
- [🗄️ VSAM Record Architecture](#️-vsam-record-architecture)
- [🛠️ Tech Stack](#️-tech-stack)
- [🌉 3270 TSO Panel Mode](#3270-tso-panel-mode-inspanel--bridge)
- [🤝 Contributing](#-contributing)

---

## ✨ What is Inspectra?

**Inspectra** is an AI-powered agentic coding assistant that runs directly in your terminal or via Telegram. Point it at any codebase, give it a goal, and it will reason, read files, search the codebase, write code, and apply changes — all with your approval before anything is committed to disk.

Think of it as an autonomous developer that lives inside your project, accessible 24/7 from your phone via Telegram.

---

## 🚀 Features

<table>
<tr>
<td width="50%">

### 🖥️ Mainframe Codebase Audit
Deep enterprise authenticity verification:
- AST & regex scanner across 40+ technologies
- AI heuristic pass (genuine vs. pseudo framework usage)
- Fixed-width 80-byte card serialization (RECFM=FB)
- Real Hercules TK5 MVS batch pipeline (JCL SORT, COBOL match-merge, REXX deduplication, integrity check)
- Generates normal & AI-enhanced executive audit reports

</td>
<td width="50%">

### 📋 Student Assignment Audit
Automated grading & document evaluation:
- Ingests **PDF** and **Word (DOCX)** submissions
- High-res page rendering via `@napi-rs/canvas` (144 DPI)
- AI Vision OCR to extract code from screenshots
- Multi-page student `Z_ID` consistency checks
- Code optimization grading & pedagogical suggestions
- TK5 verification & 5-section boxed report export

</td>
</tr>
<tr>
<td width="50%">

### 🔍 Ask Mode
Interactive codebase question answering:
- Read-only — never mutates files
- Deep semantic understanding of project architecture
- Great for onboarding and code exploration

</td>
<td width="50%">

### 📊 Stats & 📱 Telegram Modes
- **Stats**: Live OpenRouter token usage, credit consumption, and cost tracking
- **Telegram**: Remote control and notifications via Telegram bot (`/audit`, `/ask`, `/start`)

</td>
</tr>
<tr>
<td width="50%">

### 🗄️ VSAM Database & Execution History
Persistent audit telemetry & mainframe storage:
- Dual-persistence: JSON store + physical fixed-width VSAM records
- Live sync to Hercules TK5 dataset `HERC01.AUDIT.HIST.DATA` (DASD: `WORK01`)
- Detailed stage telemetry: real JCL job names, return codes, and timestamps
- Interactive query engine: filter by Type, Status (`PASS`/`FAIL`), Z_ID, or Keyword
- Export histories to JSON, physical VSAM `.dat`, or CSV

</td>
<td width="50%">

### 🎨 Vibrant Terminal UI & Theming
Modern developer console aesthetics:
- Harmonious curated theme (Cyan, Purple, Green, Yellow, Blue, Red)
- Dynamic ASCII progress bars (`[████████░░░░]`) and status pills
- Double-line styled inspection cards with ANSI colorizer
- Formatted metrics, priority badges, and complexity breakdowns

</td>
</tr>
</table>

---

## 🏗️ Architecture

```
bun run index.ts wakeup
       │
       ▼
  ┌─────────────────────────┐
  │       wakeup.ts         │  ← Mode selector (CLI / Telegram)
  └────────────┬────────────┘
               │
       ┌───────┴────────┐
       ▼                ▼
  ┌─────────┐     ┌───────────────┐
  │  CLI    │     │   Telegram    │
  │  Mode   │     │     Mode      │
  └────┬────┘     └──────┬────────┘
       │                 │
  ┌────┴──────────────────┴───────────────────────────────────────┐
  │                          Core Modes                           │
  ├───────────────────────────────────────────────────────────────┤
  │  🖥️ Mainframe Mode                                            │
  │     ├── 📁 Codebase Audit   (AST + AI + TK5 MVS Batch)        │
  │     ├── 📋 Assignment Audit (PDF/DOCX/OCR + AI + TK5 MVS)     │
  │     ├── 🗄️ Database / VSAM  (160-byte KSDS + TK5 Storage Sync)│
  │     └── 🌉 3270 Panel Bridge(MVS WTO <-> EBCDIC <-> INSP.OUT) │
  │  🔍 Ask Mode                 (Read-only Code Q&A)             │
  │  📊 Stats Mode               (OpenRouter Usage & Analytics)   │
  └───────────────────────────────────────────────────────────────┘
               │
  ┌────────────▼───────────────┐
  │  OpenRouter / AI SDK       │  ← LLMs & AI Vision OCR (default: openrouter/free)
  ├────────────────────────────┤
  │  Hercules TK5 (3505/8038)  │  ← MVS 3.8j Batch + TSO 3270 Bridge
  └────────────────────────────┘
```

---

## ⚙️ Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| [Node.js](https://nodejs.org) or [Bun](https://bun.sh) | `Node >= 20` / `Bun >= 1.1` | Node-compatible production bundle (`dist/index.js`) |
| [OpenRouter API Key](https://openrouter.ai/keys) | — | Configured interactively during First-Time Setup |
| Telegram Bot Token | — | Optional — configure anytime in Setup or Settings |

---

## 📦 Installation

### Option 1: Production Install via npm (Recommended)

```bash
npm install -g inspectra-mainframe
inspectra
```

On first launch, the **First-Time Setup Wizard** will prompt you cleanly for your OpenRouter API key (`defaultModel` defaults to `openrouter/free`), Hercules MVS TK5 host/ports (`3505`, `8038`, `3270`), Assignment Mode timeout budget, and optional Telegram credentials, saving them persistently to `~/.inspectra/config.json`.

### Option 2: From Source (Bun / Dev)

```bash
git clone https://github.com/Sarthak-Jadhav-Dev/Inspectra.git
cd Inspectra/CLI-Tool
bun install
bun run build
bun link
```

---

## 🔧 Configuration & Settings

Inspectra manages persistent configuration in `~/.inspectra/config.json` (and central VSAM execution data in `~/.inspectra/data` when run globally, or `./data` inside the dev repo).

You can edit your API keys, models, Hercules TK5 connection ports, Assignment timeout limits, or Telegram credentials at any time via:
- Choosing **`⚙️ Settings`** inside the CLI or startup menu
- Running **`inspectra settings`** directly from your terminal
- Re-running the setup wizard with **`inspectra setup`**

> Environment variables or a local `.env` file (`OPENROUTER_API_KEY` / `api_Key`, `TK5_HOST`, `TK5_CARD_READER_PORT`, `TK5_HTTP_PORT`, `TK5_TN3270_PORT`, `ASSIGNMENT_TIMEOUT_MS`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_ID`) are also supported seamlessly.

---

## ▶️ Usage

### Start Inspectra

```bash
inspectra          # Launches startup experience & First-Time Setup
inspectra bridge   # Starts 3270 TSO Panel Bridge (--install-panel deploys INSPANEL)
inspectra settings # Opens API Keys & MVS TK5 Connection Manager
inspectra setup    # Re-runs First-Time Setup Wizard
inspectra telegram # Starts Telegram bot remote control
```

---

### CLI Mode

After selecting **CLI**, you get an interactive menu:

```
? What do you want to do?
  ❯ 🔍 Ask       - read-only Q&A about codebase
    📊 Stats     - OpenRouter API key usage
    🖥️ Mainframe - Codebase, Assignment Audit & VSAM DB
    ⚙️ Settings  - API keys, MVS TK5 ports, timeouts & Telegram
    🚪 Exit
```

#### 🖥️ Mainframe Mode (Sub-Modes)
When selecting **Mainframe**, choose between:
1. **`🖥️ Codebase Audit`**: Audits a repository folder. Scans 40+ technologies, runs an AI authenticity pass (genuine vs. pseudo usage), serializes into 80-byte FB card records, and streams through the Hercules TK5 MVS batch pipeline (JCL SORT, COBOL match-merge, REXX deduplication, Step 4 Integrity).
2. **`📋 Assignment Audit`**: Evaluates a student assignment submission (`.pdf` or `.docx`) under a configurable fixed time limit (default `90s`). Uses single-pass PDF extraction & compact JPEG compression via `@napi-rs/canvas`, concurrent Vision OCR with fast error short-circuiting, student `Z_ID` checks, static heuristic fallback if offline/timed out, and guaranteed report generation + clean exit if the time budget expires.
3. **`🗄️ Database / VSAM History`**: Browses, inspects, and queries the persistent execution history stored in the VSAM database and synchronized to Hercules TK5.
   - **Browse Execution History**: View past runs with color-coded status badges (`PASS`/`SIMU`/`FAIL`), Julian timestamps (`YY.DDD`), grades (`[A+]`), score percentages, and condition codes (`RC=0000`).
   - **Filter & Query Records**: Search runs by Execution Type, Status, Student Z_ID, or Keyword.
   - **Deep Record Inspection**: Multi-card dashboard rendering Execution Overview, Pipeline Telemetry, Detailed Metrics, and Physical 160-byte VSAM record layout with offset breakdown.
   - **Export History**: Export records to JSON, fixed-width VSAM `.dat`, or CSV.
4. **`🌉 3270 TSO Panel Bridge`**: Runs the real-time MVS WTO listener & output uploader so Inspectra can be driven natively from a live 3270 TSO terminal (`RX 'HERC01.EXEC(INSPANEL)'`).

#### 3270 TSO Panel Mode (`INSPANEL` + Bridge)
Run `inspectra bridge` (pass `--install-panel` on first setup to catalog `HERC01.EXEC(INSPANEL)` and `HERC01.INSP.OUT` on TK5), connect any TN3270 client (`127.0.0.1:3270`) as `HERC01`, and execute `RX 'HERC01.EXEC(INSPANEL)'` in ISPF Option `6` (or `READY`):
- **`1 CODEBASE`**: Audits local repository path (`TARGET PATH (1)/(2)`) + optional subfolder (`SCOPE/PROBLEM 1/2`).
- **`2 ASSIGNMENT`**: Audits `.pdf`/`.docx` file (auto-resolves omitted extension) + optional problem statement.
- **`3 HISTORY`**: Queries VSAM ledger (`VSAM KEY` optional for single 160-byte record detail).
- **`4 STATUS`** / **`5 VIEW LAST`** (`PF5`): Pings live bridge status or opens `HERC01.INSP.OUT` in BREXX `FMTLIST`.

#### 🔍 Ask Mode
```
? What would you like to know about the codebase?
> How does the 80-byte FB card serialization work?
```
Get a detailed answer with architecture and code references.

#### 📊 Stats Mode
Inspect real-time OpenRouter token usage, credit balance, and API expenditures.

---

### Telegram Mode

Run `inspectra telegram` or choose **Telegram** from the startup menu (exit cleanly anytime via `Ctrl+C` or typing `exit`):

| Command | Description |
|---------|-------------|
| `/start` | Shows the welcome message & commands |
| `/audit [path]` | Runs Mainframe Codebase Audit & saves to VSAM DB |
| `/assignment [path]` | Audits uploaded `.pdf`/`.docx` or path under configured timeout & sends `.txt` report |
| `/history [filter\|key]` | Browses, filters & inspects VSAM execution database records |
| `/status` | Views MVS TK5 ports, live reachability, AI config & DB count |
| `/ask <question>` | Asks a question about the codebase |
| `/stats` | Checks OpenRouter API key usage & credits |
| `/dir` | Views current/last audit directory |
| `/cancel` | Cancels an active prompt |

> **Security:** Only messages from `TELEGRAM_OWNER_ID` are processed. All other users are silently ignored.

---

## 📁 Project Structure

```
CLI-Tool/
├── index.ts                    # Node & Bun CLI entry point (Commander)
├── package.json                # npm-ready package manifest (bin -> dist/index.js)
├── dist/                       # Compiled Node.js production bundle
├── config/
│   └── settings.ts             # First-time Setup Wizard, ~/.inspectra/config.json & Settings UI
│
├── data/                       # Persistent database store (uses ~/.inspectra/data globally)
│   ├── mainframe-vsam-history.json # Structured telemetry JSON store
│   └── HERC01.AUDIT.HIST.KSDS.dat  # Physical 160-byte fixed-width VSAM records
│
├── ai/
│   ├── ai.config.ts            # OpenRouter model & live config resolver
│   └── index.ts
│
├── terminal_ui/
│   ├── wakeup.ts               # Startup banner & mode selector
│   ├── icons.ts                # Terminal icons & unicode fallbacks
│   └── terminal_md.ts          # Markdown renderer for terminal
│
└── modes/
    ├── cli.ts                  # CLI mode menu loop (Ask, Stats, Mainframe, Settings)
    │
    ├── mainframe/              # Mainframe batch auditor engine
    │   ├── assignment/         # 📋 Student Assignment Audit Engine
    │   │   ├── assignment-analyzer.ts # Completion, Z_ID, optimization AI
    │   │   ├── code-extractor.ts # AI Vision OCR from screenshots
    │   │   ├── document-parser.ts # PDF page rendering & DOCX unpacker
    │   │   ├── orchestrator.ts    # Assignment mode pipeline orchestrator
    │   │   ├── report-builder.ts  # 5-section boxed report generator & export
    │   │   └── types.ts           # Types & schemas
    │   ├── database/           # 🗄️ VSAM Database & Execution History Engine
    │   │   ├── index.ts        # Module exports
    │   │   ├── types.ts        # Database records & query filter schemas
    │   │   ├── viewer.ts       # Interactive database browser, filters & export
    │   │   ├── vsam-jcl.ts     # IDCAMS & upload JCL templates
    │   │   ├── vsam-serializer.ts # 160-byte fixed-width record serializer
    │   │   └── vsam-storage.ts # Storage manager & Hercules TK5 sync driver
    │   ├── bridge.ts           # 3270 TSO Panel Bridge (WTO listener, EBCDIC hex decoder, INSPANEL installer)
    │   ├── flat-file-writer.ts # 80-byte card serializer (RECFM=FB)
    │   ├── hercules-client.ts  # Hercules TCP 3505 & raw-socket HTTP 8038 driver (Node + Bun safe)
    │   ├── jcl-templates.ts    # JCL generator (SORT, COBOL, REXX, Integrity)
    │   ├── orcharstrator.ts    # Mainframe audit orchestrator & sub-mode router
    │   ├── partitioner.ts      # AI-powered audit scope partitioner
    │   ├── scanner.ts          # Fast AST & regex tech detector (40+ libs)
    │   └── types.ts            # Mainframe interfaces
    │
    ├── ask/
    │   └── orcharstrator.ts    # Read-only code Q&A
    │
    ├── stats/
    │   └── orcharstrator.ts    # OpenRouter token usage & analytics
    │
    └── telegram/
        └── index.ts            # Telegram bot integration
```

---

## 🗄️ VSAM Record Architecture (160 Bytes Fixed, RECFM=FB, LRECL=160)

Every execution audit (both Codebase and Assignment) is automatically saved into a fixed-width 160-byte layout mirroring MVS VSAM Key-Sequenced Data Set (KSDS) specifications:

```text
  0       28   32      40      48      56  60   64      72      80                  120                 140    160
  ├────────┼────┼───────┼───────┼───────┼───┼────┼───────┼───────┼───────────────────┼───────────────────┼──────┤
  │VSAM_KEY│TYPE│JULIAN │ TIME  │RETCODE│GRD│SCOR│REC_CNT│STATUS │    TARGET_NAME    │    SCOPE_OR_ZID   │RESRVD│
  ├────────┼────┼───────┼───────┼───────┼───┼────┼───────┼───────┼───────────────────┼───────────────────┼──────┤
  │AS-...  │ASGN│26.299 │15:24:57│RC=0000│A  │0085│0000004│PASS   │TYCS-E-SARTHAK_... │12413357           │      │
  │CP-...  │CODE│26.299 │10:42:56│RC=0000│B  │0075│0000026│PASS   │CLI-Tool           │Entire Project     │      │
  └────────┴────┴───────┴───────┴───────┴───┴────┴───────┴───────┴───────────────────┴───────────────────┴──────┘
```

| Field Name | Offset | Length | Description |
| :--- | :---: | :---: | :--- |
| **`VSAM_KEY`** | `0–27` | 28 bytes | Unique primary key (`TYPE-YYYYMMDD-HHMMSS-XXXXXXXX`) |
| **`EXEC_TYPE`** | `28–31` | 4 bytes | `CODE` (Codebase Project) or `ASGN` (Assignment) |
| **`JULIAN_DATE`** | `32–39` | 8 bytes | MVS Julian date format `YY.DDD` (e.g. `26.299`) |
| **`TIME`** | `40–47` | 8 bytes | Wall clock timestamp `HH:MM:SS` |
| **`RETCODE`** | `48–55` | 8 bytes | Final pipeline condition code (`RC=0000` or `RC=0012`) |
| **`GRADE`** | `56–59` | 4 bytes | Calculated letter grade (`A+`, `A`, `B`, `C`, `D`, `F`) |
| **`SCORE`** | `60–63` | 4 bytes | 4-digit zero-padded percentage score (`0000`–`0100`) |
| **`REC_COUNT`** | `64–71` | 8 bytes | 8-digit zero-padded records/blocks count |
| **`STATUS`** | `72–79` | 8 bytes | `PASS`, `SIMULATED`, or `FAIL` |
| **`TARGET_NAME`** | `80–119` | 40 bytes | Normalized repository or document name |
| **`SCOPE_OR_ZID`** | `120–139` | 20 bytes | Student Z_ID or audit scope path |
| **`RESERVED`** | `140–159` | 20 bytes | Spaces ensuring 160-byte record alignment |

---

## 🛠️ Tech Stack

| Technology | Purpose |
|------------|---------|
| **[Bun](https://bun.sh)** | High-speed JavaScript/TypeScript runtime & package manager |
| **[Vercel AI SDK](https://sdk.vercel.ai)** | `generateText`, model primitives, and structured AI calls |
| **[OpenRouter](https://openrouter.ai)** | Unified gateway for LLMs and AI Vision models |
| **[@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)** | High-performance prebuilt canvas for rendering PDF pages to PNG (no C++ build tools needed) |
| **[pdfjs-dist](https://mozilla.github.io/pdf.js/)** | Mozilla PDF parsing and page-to-canvas rendering engine |
| **[pdf-parse](https://www.npmjs.com/package/pdf-parse)** | High-speed PDF text extraction |
| **[mammoth](https://www.npmjs.com/package/mammoth)** | DOCX document and HTML converter |
| **[adm-zip](https://www.npmjs.com/package/adm-zip)** | ZIP archive extraction for embedded DOCX screenshots |
| **[Telegraf](https://telegraf.js.org)** | Telegram bot framework |
| **[Commander.js](https://github.com/tj/commander.js)** | CLI argument/subcommand parsing |
| **[@clack/prompts](https://github.com/bombshell-dev/clack)** | Interactive terminal UI prompts & spinners |
| **[Chalk](https://github.com/chalk/chalk)** | Terminal colors & ANSI styling |

---

## 🤝 Contributing

Contributions are welcome! Here's how to get started:

```bash
# Fork the repo, then:
git clone https://github.com/<your-username>/Inspectra.git
cd Inspectra
bun install
bun link

# Create a feature branch
git checkout -b feat/your-feature-name

# Make changes, then
git commit -m "feat: describe your change"
git push origin feat/your-feature-name
# Open a Pull Request 🎉
```

---

<div align="center">

<br/>

**Built with ❤️ by [Sarthak Jadhav](https://github.com/Sarthak-Jadhav-Dev)**

<img src="https://readme-typing-svg.demolab.com?font=Fira+Code&size=14&pause=2000&color=2E97F3&center=true&vCenter=true&width=400&lines=Star+⭐+if+this+helped+you!;Feedback+welcome+via+Issues." alt="Footer Typing SVG" />

</div>