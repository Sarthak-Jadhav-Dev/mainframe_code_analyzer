<div align="center">

# ⚡ MAINFRAME CODEBASE AUDITOR ⚡
### *Next-Gen Enterprise Codebase Authenticity & Dependency Verification Engine*

<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=24&pause=1000&color=00D4FF&center=true&vCenter=true&width=750&lines=IBM+z%2FOS+%2B+MVS+3.8j+Hercules+TK5+Batch+Pipeline;COBOL+Match-Merge+%2B+REXX+Primary-Key+Deduplication;AI-Powered+Genuine+vs.+Pseudo+Framework+Detection;True+Mainframe+JCL+Conditional+Integrity+Orchestration" alt="Typing SVG" />
</p>

[![Mainframe MVS](https://img.shields.io/badge/Mainframe-IBM%20z%2FOS%20%2F%20MVS%203.8j-blue?style=for-the-badge&logo=ibm&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Documentation/MAINFRAME_AUDITOR_USER_MANUAL.md)
[![Hercules TK5](https://img.shields.io/badge/Emulator-Hercules%20TK5%20(Ports%203505%2C%208038%2C%203270)-00599C?style=for-the-badge&logo=serverfault&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Documentation/HERCULES_PORTS_GUIDE.md)
[![3270 TSO Panel](https://img.shields.io/badge/3270%20Panel-BREXX%20FSS%20(%20INSPANEL%20)-teal?style=for-the-badge)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/INSPANEL.rexx)
[![COBOL](https://img.shields.io/badge/Core-COBOL%2074%2F85-darkblue?style=for-the-badge&logo=gnubash&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/AUDCOBOL.cbl)
[![REXX](https://img.shields.io/badge/Scripting-TSO%2FE%20REXX-purple?style=for-the-badge)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/AUDRXXX.rexx)
[![VSAM](https://img.shields.io/badge/Storage-VSAM%20KSDS%20(LRECL=160)-orange?style=for-the-badge&logo=databricks&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/modes/mainframe/database/vsam-serializer.ts)
[![AI Vision OCR](https://img.shields.io/badge/Vision%20AI-Screenshot%20OCR-8A2BE2?style=for-the-badge&logo=openai&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/Documentation/assignment_mode_plan.md)
[![Document Audit](https://img.shields.io/badge/Audit-PDF%20%26%20DOCX-darkgreen?style=for-the-badge&logo=adobeacrobatreader&logoColor=white)](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/modes/mainframe/assignment/orchestrator.ts)
[![Bun](https://img.shields.io/badge/Runtime-Bun%20v1.1+-black?style=for-the-badge&logo=bun&logoColor=white)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)

<br/>

```text
 ╔═══════════════════════════════════════════════════════════════════════════════════════════════╗
 ║  [3270 TSO] BREXX FSS PANEL (INSPANEL) ──► MVS WTO (Port 8038) ──► inspectra bridge (PC)     ║
 ║                                                                          │                    ║
 ║  [TRACK A] REPO AST SCAN       ──► AI AUTHENTICITY ──┐                   │                    ║
 ║  [TRACK B] PDF/DOCX + OCR SCAN ──► AI VISION OCR   ──┴──► [03] 80-BYTE FB CARD SERIALIZER     ║
 ║                                                                       │                       ║
 ║                                                                       ▼                       ║
 ║  [06] REPORT (CLI / TG / HERC01.INSP.OUT FMTLIST) ◄── [05] TK5 BATCH ◄── [04] TCP PORT 3505  ║
 ║                         │                                                                     ║
 ║                         ▼                                                                     ║
 ║  [TRACK C] VSAM DATABASE & TELEMETRY ENGINE ──► HERC01.AUDIT.HIST.DATA (160-BYTE KSDS)        ║
 ╚═══════════════════════════════════════════════════════════════════════════════════════════════╝
```

---

</div>

## 🌌 Overview

The **Mainframe Codebase Auditor** is a hybrid enterprise system coupling modern agentic developer tooling with enterprise mainframe batch architecture. It provides three operational auditing and telemetry engines:

1. **📁 Track A: Codebase Audit**  
   Inspects any target repository, scans 40+ technology signatures via fast AST/regex analysis, validates genuine vs. pseudo framework usage with an AI pass, serializes metadata into strict **80-byte fixed-width (FB) card records**, and executes an authentic 4-stage **IBM MVS 3.8j / Hercules TK5** batch pipeline (**JCL SORT → COBOL Match-Merge → REXX Stem Deduplication → IBM SORT & Count Integrity**).

2. **📋 Track B: Student Assignment Audit**  
   Evaluates student assignment submissions submitted as **PDF** or **DOCX** documents. Solves the critical real-world problem where students embed screenshots of terminal outputs or IDEs rather than selectable text. By rendering PDF pages to high-res images via `@napi-rs/canvas` and unpacking embedded media via `adm-zip`, it passes images to an **AI Vision OCR** model to extract code, runs student **Z_ID consistency checks** across pages, grades code optimization & smells against the instructor's problem statement, formats code blocks into 80-byte FB records for TK5 verification, and compiles a comprehensive **5-Section Boxed Audit Report**.

3. **🗄️ Track C: VSAM Database & Execution Telemetry Engine**  
   Persists detailed historical audit telemetry for every Codebase and Assignment execution. Features a dual-persistence architecture combining local structured JSON with physical **160-byte fixed-width (FB) VSAM KSDS records** synchronized directly to Hercules TK5 dataset `HERC01.AUDIT.HIST.DATA` on DASD volume `WORK01`. Offers an interactive terminal console with dynamic query filtering (by Type, Status, Z_ID, or Keyword), deep inspection of live MVS condition codes and JCL steps, and multi-format exports (JSON, physical VSAM `.dat`, CSV).

4. **🖥️ Native MVS 3270 TSO Panel & PC Bridge (`INSPANEL` + `inspectra bridge`)**  
   Operate the entire platform directly from a live **3270 TSO terminal** (`RX 'HERC01.EXEC(INSPANEL)'`) inside Hercules TK5 using BREXX V2R5M3 **FSS (`FSSAPI`)** full-screen panels and **`FMTLIST`** scrollable report browsing. TSO requests are hex-encoded (`C2X` EBCDIC) over MVS `WTO` console messages (`Port 8038`), decoded in IBM-037 EBCDIC-to-ASCII by `inspectra bridge`, executed through Codebase/Assignment/VSAM workflows, and streamed back via `IEBGENER` into `HERC01.INSP.OUT`.

> **Zero-Decorations Guarantee**: JCL condition codes, COBOL two-file sequential match-merge, REXX stem hash-tables, and VSAM dataset allocations are executed for real system integrity verification—not ornamental wrappers.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph PreprocessingA ["📁 Track A: Codebase Audit (Local Bun Runtime)"]
        Repo["📂 Target Repository<br/>(JS/TS/React/Vue/Node)"] --> Scanner["⚡ High-Speed AST/Regex Scanner<br/>(40+ Tech Signatures)"]
        Scanner --> MD5_A["🔑 MD5 Content Hasher<br/>(Primary Key Generation)"]
        MD5_A --> AI_A["🤖 OpenRouter AI Pass<br/>(Genuine vs. Pseudo Heuristic)"]
        AI_A --> FlatFile_A["📄 80-Byte FB Card Serializer<br/>(FILE_PATH + TECH_NAME)"]
    end

    subgraph PreprocessingB ["📋 Track B: Assignment Audit (AI Vision OCR)"]
        Doc["📄 Assignment Document<br/>(PDF or DOCX)"] --> DocParser["🔍 Document Parser<br/>(pdf-parse + mammoth)"]
        DocParser --> PageRender["🖼️ PDF Page Renderer<br/>(@napi-rs/canvas @ 144 DPI)"]
        DocParser --> UnpackMedia["📦 Embedded Media Unpacker<br/>(adm-zip DOCX extraction)"]
        PageRender --> VisionAI["👁️ AI Vision OCR Engine<br/>(Transcribes Code from Screenshots)"]
        UnpackMedia --> VisionAI
        VisionAI --> AI_Analysis["🧠 AI Assignment Engine<br/>(Completion, Z_ID, Optimization)"]
        AI_Analysis --> FlatFile_B["📄 80-Byte FB Card Serializer<br/>(CODE_LABEL + LANG_NAME)"]
    end

    subgraph Mainframe ["🏛️ Mainframe Batch Pipeline (Hercules TK5 / MVS 3.8j)"]
        FlatFile_A -->|TCP Port 3505 Socket| JES2["📥 JES2 Card Reader Queue"]
        FlatFile_B -->|TCP Port 3505 Socket| JES2
        JES2 --> Step1["1️⃣ Req 1: JCL SORT (PGM=SORT)<br/>Sort by TECH/LANG & FILE/LABEL"]
        Step1 -->|STUDENT.AUDIT.SORTED| Step2["2️⃣ Req 2: COBOL (PGM=AUDCOBOL)<br/>Sequential Match-Merge vs TECHREF"]
        TechRef[("📚 STUDENT.AUDIT.TECHREF<br/>Authorized Tech Reference")] --> Step2
        Step2 -->|STUDENT.AUDIT.COBOL| Step3["3️⃣ Req 3: REXX (AUDRXXX)<br/>Deduplication via CONTENT_HASH Stem"]
        Step3 -->|STUDENT.AUDIT.REXX| Step4["4️⃣ Req 4: IBM SORT Descending<br/>+ AUDCOUNT Record Integrity Check"]
        Step4 -->|RC=0000 Counts Match| Keep["✅ STEPKEEP (IEBGENER)<br/>Catalog Final Report"]
        Step4 -->|RC=0012 Mismatch| Err["❌ STEPERR (IKJEFT01)<br/>Discard Dataset & Emit Alert"]
    end

    subgraph Ingestion ["📊 Report Delivery & Consumption"]
        Keep --> Syslog["📡 Port 8038 HTTP Console<br/>JES2 Syslog Scraper"]
        Syslog --> Term["💻 Interactive Terminal UI<br/>(Codebase / 5-Section Boxed Assignment)"]
        Syslog --> Export["💾 Report File Exporter<br/>(Enhanced AI / Standard / Assignment .txt)"]
        Syslog --> TG["📱 Telegram Bot (/audit)"]
    end

    subgraph Storage ["🗄️ Track C: VSAM Database & Telemetry Engine"]
        Syslog --> Sync["💾 Dual-Storage Manager<br/>(JSON + 160-Byte VSAM Serializer)"]
        Sync --> LocalKSDS[("📄 HERC01.AUDIT.HIST.KSDS.dat<br/>Local 160-Byte FB Mirror")]
        Sync --> MVS_VSAM[("🏛️ HERC01.AUDIT.HIST.DATA<br/>Hercules TK5 DASD: WORK01")]
        Sync --> VSAM_UI["🔍 Interactive Database Viewer<br/>(Filter, Inspect & Export JSON/VSAM/CSV)"]
    end

    style PreprocessingA fill:#111827,stroke:#3b82f6,stroke-width:2px,color:#fff
    style PreprocessingB fill:#1e1b4b,stroke:#8b5cf6,stroke-width:2px,color:#fff
    style Mainframe fill:#0f172a,stroke:#06b6d4,stroke-width:2px,color:#fff
    style Ingestion fill:#14291f,stroke:#10b981,stroke-width:2px,color:#fff
    style Storage fill:#2d1537,stroke:#ec4899,stroke-width:2px,color:#fff
```

---

## 🎯 The Four Mandatory Course Requirements

| Requirement | Mainframe Tech | Implementation Asset | Architectural Role & Genuine Strength |
| :---: | :---: | :---: | :--- |
| **Requirement 1** | **JCL SORT** | [`jcl-templates.ts`](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/modes/mainframe/jcl-templates.ts) (`PGM=SORT`) | Dynamically generates TK5 JCL to sort flat-file records by `TECH_NAME` (cols 41–50) and `FILE_PATH` (cols 1–40). |
| **Requirement 2** | **COBOL Match-Merge** | [`AUDCOBOL.cbl`](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/AUDCOBOL.cbl) | Reads two sequential files (`AUDREC` and reference table `TECHREF`), executes match-merge logic, maps canonical tech categories, and records audit metrics. |
| **Requirement 3** | **REXX Deduplication** | [`AUDRXXX.rexx`](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/AUDRXXX.rexx) | Utilizes associative stems (`seen_hash.hash`) on the 8-character `CONTENT_HASH` primary key to isolate and prune duplicate source files, followed by primary-key sort. |
| **Requirement 4** | **IBM SORT Descending & Integrity Check** | [`AUDCOUNT.rexx`](file:///d:/Projects_Extended/Mainframe-Mega-Project/Mainframe-Programs/AUDCOUNT.rexx) + [`jcl-templates.ts`](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/modes/mainframe/jcl-templates.ts) | Copies and sorts records in descending order (`SORT FIELDS=(1,80,CH,D)`), verifies pre/post record counts via `AUDCOUNT.rexx`, and branches using JCL conditional execution (`COND=(0,NE)` keeps dataset, `COND=(0,EQ)` aborts and warns). **Tests both success & failure cases**. |

---

## 📜 Fixed-Width Record Layouts (80-Byte Card & 160-Byte VSAM)

Every record transmitted to MVS complies with standard punched card (80-byte) and VSAM KSDS (160-byte) fixed-width specifications across all three audit tracks:

### Track A: Codebase Audit Record Layout (RECFM=FB, LRECL=80)
```text
  1                                     41        51       59        69  73      80
  ├──────────────────────────────────────┼─────────┼────────┼─────────┼───┼───────┤
  │              FILE_PATH               │TECH_NAME│  HASH  │USAGE_TYP│CNT│RESRVD │
  ├──────────────────────────────────────┼─────────┼────────┼─────────┼───┼───────┤
  │ SRC/COMPONENTS/USERPROFILE.TSX       │ REACT   │B9560F26│GENUINE  │002│       │
  │ SRC/LEGACY/FAKE-STORE.TS             │ REDUX   │E559B9A2│PSEUDO   │001│       │
  └──────────────────────────────────────┴─────────┴────────┴─────────┴───┴───────┘
```

### Track B: Assignment Audit Record Layout (RECFM=FB, LRECL=80)
```text
  1                                     41        51       59        69  73      80
  ├──────────────────────────────────────┼─────────┼────────┼─────────┼───┼───────┤
  │              CODE_LABEL              │LANG_NAME│  HASH  │BLOCK_TYP│CNT│RESRVD │
  ├──────────────────────────────────────┼─────────┼────────┼─────────┼───┼───────┤
  │ BLOCK_001_PYTHON                     │ PYTHON  │A7F3901B│OCR      │042│       │
  │ BLOCK_002_COBOL                      │ COBOL   │32C8E190│TEXT     │085│       │
  └──────────────────────────────────────┴─────────┴────────┴─────────┴───┴───────┘
```
- **Cols 1–40 (`CODE_LABEL`)**: Block identifier (e.g. `BLOCK_001_PYTHON`)
- **Cols 41–50 (`LANG_NAME`)**: Detected language matched against authorized `TECHREF` table
- **Cols 51–58 (`HASH`)**: 8-character MD5 checksum for duplicate block detection in REXX
- **Cols 59–68 (`BLOCK_TYP`)**: Extraction provenance (`TEXT`, `OCR`, or `UNKNOWN`)
- **Cols 69–72 (`CNT`)**: Total source line count (zero-padded 4 digits)
- **Cols 73–80 (`RESRVD`)**: Reserved spacing ensuring strict 80-byte alignment

### Track C: VSAM Audit & Execution History Record Layout (RECFM=FB, LRECL=160)

Every execution audit (both Codebase and Assignment) is automatically saved into a fixed-width 160-byte layout mirroring MVS VSAM Key-Sequenced Data Set (KSDS) specifications and synchronized to `HERC01.AUDIT.HIST.DATA` on DASD volume `WORK01`:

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
| **`RESERVED`** | `140–159` | 20 bytes | Spaces ensuring strict 160-byte alignment |

---

## 📋 Student Assignment Audit Mode (PDF / DOCX + Vision AI)

The **Student Assignment Audit** is a specialized hybrid evaluation engine designed for educators, teaching assistants, and automated grading pipelines to thoroughly audit student assignments submitted as **PDF** or **Word (DOCX)** documents.

### 💡 The Real-World Student Screenshot Problem
In programming and mainframe courses, students rarely submit clean text files. Instead, they capture **screenshots of terminal emulators (TN3270), IDEs, or batch outputs** and paste them into documents.
- Standard text extractors (`pdf-parse`, `pdftotext`) completely miss rasterized screenshot images, reporting "no code found".
- Plagiarism and integrity issues—such as students sharing screenshots from classmates with differing Student IDs (`Z_IDs`)—frequently evade manual grading.

### 🔬 The Dual-Engine Ingestion & OCR Pipeline
1. **High-Resolution Page Rendering**:
   - **PDFs**: Renders every page to a 144 DPI PNG buffer using `pdfjs-dist` and `@napi-rs/canvas`. Leveraging prebuilt native binaries, this runs seamlessly on Windows with **zero C++ compiler or Visual Studio dependencies**.
   - **DOCXs**: Extracts structured body text via `mammoth` and unpacks all embedded raster images (`word/media/*`) using `adm-zip`.
2. **AI Vision OCR & Language Classification**:
   - Dispatches page images and embedded screenshots to an AI vision model (OpenRouter) to transcribe source code from terminal windows and IDE screenshots.
   - Detects and categorizes code blocks across languages (`COBOL`, `JCL`, `REXX`, `Python`, `Java`, `C/C++`, `JavaScript`, `TypeScript`, `SQL`).
3. **Z_ID Multi-Page Consistency Verification**:
   - Automatically scans all pages and document headers for student identification numbers matching the z-ID format (`\bZ[\s-]?[0-9]{7,10}\b`).
   - Flags discrepancies where multiple student IDs appear across different pages—instantly catching spliced or borrowed assignment pages.
4. **AI Problem Alignment & Pedagogical Evaluation**:
   - Evaluates extracted code against the instructor's **Problem Statement**.
   - Calculates problem statement match percentage and checks requirements coverage.
   - Analyzes algorithmic time and space complexity, detects code smells, and assigns an overall optimization grade (A+ to F).
   - Generates actionable, pedagogical suggestions for student improvement.
5. **Mainframe Batch Pipeline Verification (TK5)**:
   - Serializes the extracted code blocks into 80-byte FB card records (`CODE_LABEL`, `LANG_NAME`, `HASH`, `BLOCK_TYP`, `LINE_COUNT`).
   - Streams the records through the Hercules TK5 batch pipeline:
     - **Stage 1 (SORT)**: Sorts extracted code blocks by programming language.
     - **Stage 2 (COBOL)**: Validates detected languages against the authorized `TECHREF` reference dataset.
     - **Stage 3 (REXX)**: Uses associative stem hashing to detect duplicate code blocks across submissions.
     - **Stage 4 (Integrity)**: Verifies that zero records were lost or corrupted during batch processing.

### 📊 5-Section Boxed Audit Report
The evaluation output is displayed in a structured terminal box and can be exported directly as a `.txt` file:

```text
════════════════════════════════════════════════════════════════════════
  MAINFRAME ASSIGNMENT AUDITOR — ASSIGNMENT EVALUATION REPORT
════════════════════════════════════════════════════════════════════════
  ┌──────────────────────────────────────────────────────────────────┐
  │ SECTION 1: ASSIGNMENT COMPLETION STATUS                          │
  ├──────────────────────────────────────────────────────────────────┤
  │ Verdict             : ✓ COMPLETED                                │
  │ Problem Match       : 92%                                        │
  │ Requirements Met    : 4 / 4                                      │
  └──────────────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────────────┐
  │ SECTION 2: Z_ID CONSISTENCY CHECK                                │
  ├──────────────────────────────────────────────────────────────────┤
  │ Z_IDs Found         : Z12345678                                  │
  │ Consistency         : ✓ CONSISTENT                               │
  │ Details             : Single student ID detected across all page │
  └──────────────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────────────┐
  │ SECTION 3: CODE OPTIMIZATION ANALYSIS                            │
  ├──────────────────────────────────────────────────────────────────┤
  │ Overall Grade       : A-                                         │
  │ Code Blocks Analyzed: 2                                          │
  │   [Block 1] COBOL                                                │
  │     Grade           : A                                          │
  │     Time Complexity : O(n)                                       │
  │     Space Complexity: O(1)                                       │
  │     Code Smells     : None                                       │
  └──────────────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────────────┐
  │ SECTION 4: SUGGESTIONS FOR IMPROVEMENT                           │
  ├──────────────────────────────────────────────────────────────────┤
  │ 1. [COBOL] Add EVALUATE statement for cleaner status branching.  │
  │ 2. [ERROR HANDLING] Add explicit ON SIZE ERROR to COMPUTE verbs. │
  └──────────────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────────────┐
  │ SECTION 5: MAINFRAME PIPELINE VERIFICATION (TK5)                 │
  ├──────────────────────────────────────────────────────────────────┤
  │ [STAGE 1] JCL SORT (by LANG_NAME)     : RC=0000 PASS             │
  │ [STAGE 2] COBOL Match-Merge           : RC=0000 PASS             │
  │ [STAGE 3] REXX Deduplication          : RC=0000 PASS             │
  │ [STAGE 4] Integrity Check             : RC=0000 PASS             │
  └──────────────────────────────────────────────────────────────────┘
════════════════════════════════════════════════════════════════════════
```

---

## 🗄️ VSAM Database & Execution History Mode

The **Database / VSAM History Mode** provides an enterprise audit repository, live execution telemetry inspection, and mainframe storage synchronization for all historical runs across Track A (Codebase) and Track B (Assignment).

### 💾 Dual-Persistence Storage Architecture
1. **Local Structured JSON Repository**:
   - Persisted at [`CLI-Tool/data/mainframe-vsam-history.json`](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/data/mainframe-vsam-history.json).
   - Captures rich audit payloads: AST tech signatures, genuine vs. pseudo classifications, per-page OCR code extractions, student Z_ID consistency logs, pedagogical grading, and exact step-by-step JCL return codes.
2. **Physical 160-Byte Fixed-Width VSAM Mirror**:
   - Persisted at [`CLI-Tool/data/HERC01.AUDIT.HIST.KSDS.dat`](file:///d:/Projects_Extended/Mainframe-Mega-Project/CLI-Tool/data/HERC01.AUDIT.HIST.KSDS.dat).
   - Directly serializes all executions into 160-byte fixed-width records (`RECFM=FB, LRECL=160`) formatted with authentic MVS Julian timestamps (`YY.DDD`).
3. **Live Hercules TK5 DASD Dataset Synchronization**:
   - Direct JCL batch allocation and record streaming into `HERC01.AUDIT.HIST.DATA` on DASD volume `WORK01`.
   - Captures live job execution timestamps and spool telemetry via Port 3505 socket and Port 8038 HTTP console.

### 🔍 Interactive Terminal Viewer & Query Engine
Access the database directly from the Mainframe mode selector:
- **Browse All Audit Records**: Chronological scrollable overview with color-coded status badges (`PASS`, `SIMULATED`, `FAIL`), Julian dates, target names, and letter grades.
- **Dynamic Filter & Query Engine**:
  - Filter by Execution Type: `Codebase Audit` or `Assignment Audit`.
  - Filter by Status: `PASS`, `FAIL`, or `SIMULATED`.
  - Search by Student `Z_ID`: Instantly locate all assignment submissions for a specific student ID.
  - Search by Keyword: Substring search across repository directories, problem statements, and filenames.
- **Deep Execution Inspection**:
  - Drill into any historical record for a granular multi-panel breakdown.
  - Inspect live pipeline condition codes (JCL SORT, COBOL match-merge, REXX deduplication, integrity check).
  - Review student code snippets, pedagogical recommendations, and technology stacks.
- **Multi-Format Export**:
  - Export filtered queries or entire audit histories to **JSON**, physical fixed-width **VSAM (.dat)**, or **CSV** spreadsheets.

---

## 🚀 Quick Start & Usage

### 1. Prerequisites
- **Runtime**: [Node.js](https://nodejs.org) (v20+) or [Bun](https://bun.sh) (v1.1+)
- **AI Gateway**: OpenRouter API key (collected interactively on first run via Setup Wizard & saved to `~/.inspectra/config.json`)
- **PDF Page Renderer**: `@napi-rs/canvas` prebuilt binary (automatically installed, no C++ build tools required)
- **Mainframe**: Hercules TK5 (MVS 3.8j) — *Optional (Simulated fallback active when offline; ports configurable in Settings)*

### 2. Installation & First-Time Setup
```bash
# Option A: Install production CLI globally via npm
npm install -g inspectra-mainframe
inspectra        # Automatically launches First-Time Setup Wizard

# Option B: Run from source (Bun / Dev)
git clone https://github.com/Sarthak-Jadhav-Dev/mainframe_code_analyzer.git
cd mainframe_code_analyzer/CLI-Tool
bun install && bun run build
node ./dist/index.js
```

### 3. Launching & Settings
```bash
inspectra          # Interactive startup (CLI / Telegram / Settings)
inspectra bridge   # Start 3270 TSO Panel Bridge daemon (--install-panel deploys INSPANEL)
inspectra settings # Edit API keys, MVS TK5 host/ports, timeouts & Telegram
inspectra setup    # Re-run First-Time Setup Wizard
inspectra telegram # Start remote Telegram bot (/audit, /assignment, /history, /status)
```
1. Select **`🖥️ Mainframe`** from the CLI mode selector (or **`⚙️ Settings`** at any time to update API keys — defaults to free `openrouter/free` — TK5 ports `3505`/`8038`/`3270`, Assignment time budget, or Telegram token).
2. Choose your **Mainframe Audit Sub-Mode**:

```text
? Select Mainframe Mode:
  ❯ 🖥️ Codebase Audit          - Scan a code repository via TK5 pipeline
    📋 Assignment Audit        - Evaluate a PDF/DOCX student submission
    🗄️ Database / VSAM History - View, query & export historical execution audits
    🌉 3270 TSO Panel Bridge   - Operate Inspectra from live MVS 3270 TSO
```

#### Option A: Running a Codebase Audit
1. Select **`🖥️ Codebase Audit`**.
2. Provide the repository path (e.g. `../demo-student-repo`).
3. Select audit scope (Entire Project or AI-recommended sub-folder).
4. Select your **Requirement 4 Test Mode**:
   - `Normal Verification (Success Case)`: Verifies zero records dropped and catalogs dataset.
   - `Simulate Failure Case`: Simulates dropped record, triggering Condition Code `0012` and automatic dataset discard.
5. Review the terminal output and choose to export an **Enhanced AI Executive Report** or **Normal Report** to `.txt`.

#### Option B: Running an Assignment Audit
1. Select **`📋 Assignment Audit`**.
2. Enter the path to the student assignment (e.g. `./submissions/Assignment1.pdf` or `./submissions/Assignment1.docx`).
3. Enter the assignment's **Problem Statement** (e.g. *"Implement a sequential match-merge program in COBOL to reconcile account transactions"*).
4. The system automatically:
   - Renders each page and extracts text & embedded screenshot images.
   - Runs AI Vision OCR to extract code blocks and classify languages.
   - Performs student Z-ID consistency checks across all pages.
   - Evaluates code against requirements, checks optimization, and generates pedagogical suggestions.
   - Serializes code blocks to 80-byte FB card records and runs them through the TK5 batch pipeline.
5. Review the comprehensive **5-Section Boxed Report** and save it directly to a `.txt` file.

#### Option C: Browsing & Querying Database / VSAM History
1. Select **`🗄️ Database / VSAM History`**.
2. Select an action from the interactive console:
   - **`Browse All Audit Records`**: View historical runs with status badges, Julian dates, and target summaries.
   - **`Filter & Query Records`**: Slice audits by Type, Status (`PASS`/`FAIL`/`SIMULATED`), Student `Z_ID`, or keyword.
   - **`Deep Inspection`**: Drill down into an audit to view full pipeline steps, JCL condition codes (`RC=0000`), tech stacks, and grading.
   - **`Export History`**: Export records to JSON, physical fixed-width VSAM `.dat`, or CSV.

#### Option D: Operating from the Live 3270 TSO Panel (`INSPANEL` + `inspectra bridge`)
1. Start Hercules TK5 (`mvs.bat`).
2. Start the PC Bridge daemon (pass `--install-panel` the first time to upload `HERC01.EXEC(INSPANEL)` and seed `HERC01.INSP.OUT`):
   ```bash
   inspectra bridge --install-panel
   ```
3. Connect any TN3270 client (e.g. CryptoTerm, x3270, Vista) to **`127.0.0.1:3270`**, log onto TSO (`HERC01` / `CUL8TR`), open ISPF Option **`6`** *(or `READY`)*, and run:
   ```text
   RX 'HERC01.EXEC(INSPANEL)'
   ```
4. Inside the ISPF-style panel, use **Tab** to fill fields and choose an option:
   - **`1 CODEBASE`**: Enter local PC repo path in `TARGET PATH (1)/(2)` *(55 chars per line = 110 chars total)* + optional subfolder in `SCOPE/PROBLEM 1/2`.
   - **`2 ASSIGNMENT`**: Enter `.pdf`/`.docx` path *(auto-resolves omitted `.pdf`/`.docx` extension)* + optional problem statement in `SCOPE/PROBLEM 1/2`.
   - **`3 HISTORY`**: Leave `VSAM KEY` blank for the latest 25 runs, or enter a specific VSAM key for full detail + 160-byte KSDS dump.
   - **`4 STATUS`**: Ping bridge PID, TK5 ports, model config, and VSAM count.
   - **`5 VIEW LAST`** *(or `PF5`)*: Re-open `HERC01.INSP.OUT` in BREXX `FMTLIST` (`PF7`/`PF8` scroll, `PF3` back, `PF12` clear, `PF1` help).

---

## 🧪 Built-In Test Repository (`demo-student-repo`)

A dedicated student portfolio demo is provided at [`demo-student-repo/`](file:///d:/Projects_Extended/Mainframe-Mega-Project/demo-student-repo):

```text
demo-student-repo/
├── package.json
└── src/
    ├── components/
    │   └── UserProfile.tsx      <-- GENUINE React & Axios active usage
    ├── server.ts                <-- GENUINE Express backend API
    ├── db/
    │   └── client.ts            <-- GENUINE Prisma client
    ├── legacy/
    │   └── fake-store.ts        <-- PSEUDO / Superficial unused imports
    ├── utils/
    │   └── math-helper.ts       <-- Original file (Hash: 6691298E)
    └── helpers/
        └── calc-copy.ts         <-- EXACT DUPLICATE (Hash: 6691298E)
```

---

## 📡 Hercules Port Configuration

| Port | Service | Protocol | Function |
| :---: | :---: | :---: | :--- |
| **`3505`** | **Card Reader** | TCP Socket | Raw JCL submission directly into the JES2 reader queue |
| **`8038`** | **HTTP Console** | Raw Socket HTTP GET/POST | Tolerant Hercules HTTP parser (`net.Socket`, Node v20+ & Bun compatible) for syslog job polling, operator commands & `INSPREQ` WTO frames |
| **`3270`** | **TN3270 Terminal** | Telnet | Interactive TSO/E ISPF-style `INSPANEL` (`BREXX` FSS) & operator console |

---

## 📁 Repository Structure

```text
mainframe_code_analyzer/
├── CLI-Tool/                     # Inspectra production CLI (Node >=20 / Bun + TypeScript)
│   ├── dist/                     # Compiled Node.js bundle (bin -> inspectra)
│   ├── config/
│   │   └── settings.ts           # First-Time Setup Wizard, ~/.inspectra/config.json & Settings UI
│   ├── data/                     # 🗄️ Local dev VSAM audit storage (uses ~/.inspectra/data globally)
│   │   ├── HERC01.AUDIT.HIST.KSDS.dat # Physical 160-byte VSAM records
│   │   └── mainframe-vsam-history.json # JSON database store
│   ├── modes/mainframe/          # Mainframe orchestration, scanner & JCL engines
│   │   ├── assignment/           # 📋 Fast time-bounded Assignment Audit engine (PDF/DOCX/OCR)
│   │   │   ├── assignment-analyzer.ts # Bounded AI analysis + static heuristic fallback
│   │   │   ├── code-extractor.ts # Worker-pooled AI Vision OCR with abort/short-circuiting
│   │   │   ├── document-parser.ts # Single-pass PDF JPEG renderer + DOCX unpacker
│   │   │   ├── orchestrator.ts    # Fixed-timeout Assignment pipeline (CLI + Telegram)
│   │   │   ├── report-builder.ts  # 5-section boxed report builder & file export
│   │   │   └── types.ts           # Type definitions & data interfaces
│   │   ├── database/             # 🗄️ VSAM Database & Execution History Engine
│   │   │   ├── index.ts          # Module exports
│   │   │   ├── types.ts          # VSAM records & query filter schemas
│   │   │   ├── viewer.ts         # Interactive terminal browser, filters & export
│   │   │   ├── vsam-jcl.ts       # IDCAMS & upload JCL templates
│   │   │   ├── vsam-serializer.ts# 160-byte fixed-width record serializer
│   │   │   └── vsam-storage.ts   # Dual-storage manager & Hercules TK5 sync driver
│   │   ├── bridge.ts             # 🌉 3270 TSO Panel Bridge (WTO listener, EBCDIC decoder, IEBGENER uploader)
│   │   ├── flat-file-writer.ts   # 80-byte card serializer/deserializer
│   │   ├── hercules-client.ts    # TCP port 3505 & raw-socket HTTP port 8038 driver (Node + Bun safe)
│   │   ├── jcl-templates.ts      # Dynamic MVS JCL generator (SORT, COBOL, REXX, Integrity)
│   │   ├── orcharstrator.ts      # Mainframe audit orchestrator & sub-mode router
│   │   ├── partitioner.ts        # AI-powered scope & partition selector
│   │   ├── scanner.ts            # Fast AST & regex tech detector (40+ libs)
│   │   └── types.ts              # Core data interfaces
│   └── modes/telegram/           # Telegram bot (/audit, /assignment, /history, /status)
├── Mainframe-Programs/           # Core MVS 3.8j assets (required files only)
│   ├── AUDCOBOL.cbl              # COBOL 74/85 two-file match-merge program
│   ├── AUDRXXX.rexx              # TSO/E REXX deduplicator & primary key sorter
│   ├── AUDCOUNT.rexx             # REXX record count integrity comparator
│   ├── INSPANEL.rexx             # Full-screen 3270 TSO Panel using BREXX FSSAPI + FMTLIST
│   ├── TECHREF.txt               # 80-byte reference table of authorized tech
│   └── INSTALL_TK5.jcl           # MVS library allocation, INSPANEL install & COBOL compile JCL
├── Documentation/                # Verified system manuals & technical guides
│   ├── assignment_mode_plan.md   # Architectural specification for Assignment Mode
│   ├── HERCULES_PORTS_GUIDE.md   # Port layout & verification notes
│   ├── HERCULES_INTEGRATION_GUIDE.md # Socket & HTTP API specifications
│   └── MAINFRAME_AUDITOR_USER_MANUAL.md # Step-by-step teacher demo manual
└── demo-student-repo/            # Evaluation test repo with genuine/pseudo code
```

---

<div align="center">

Developed with ❤️ for Advanced Enterprise Batch Systems Architecture.  
*Emulating 1970s Mainframe Power with 2026 Developer Agility.*

</div>
