# Mainframe Project — Viva & Technical Architecture Guide

This document provides complete, rigorous, and viva-ready explanations for the Inspectra Mainframe Integration project, covering AI verification parameters, Hercules TK5 interaction, proof of execution, mainframe source code breakdowns, the 4 course requirements, and the 3270 Bridge architecture.

---

## Table of Contents
1. [Question 1: How AI Checks Code Authenticity (Genuine vs Pseudo) in Codebase Mode](#question-1-how-ai-checks-code-authenticity-genuine-vs-pseudo-in-codebase-mode)
2. [Question 2: How AI Evaluates Student Code in Assignment Mode](#question-2-how-ai-evaluates-student-code-in-assignment-mode)
3. [Question 3: How to Prove and Demonstrate Real Hercules TK5 Usage](#question-3-how-to-prove-and-demonstrate-real-hercules-tk5-usage)
4. [Question 4: How All 4 Course Requirements Are Satisfied & IBM Utilities Used](#question-4-how-all-4-course-requirements-are-satisfied--ibm-utilities-used)
5. [Question 5: Common File Explainers for Mainframe Programs](#question-5-common-file-explainers-for-mainframe-programs)
6. [Question 6: How the 3270 TSO Panel Bridge Works](#question-6-how-the-3270-tso-panel-bridge-works)

---

## Question 1: How AI Checks Code Authenticity (Genuine vs Pseudo) in Codebase Mode

### Core Purpose
When auditing a software repository, developers frequently include dependencies in configuration files (like `package.json`, `pom.xml`, or `requirements.txt`) or insert stub imports without actually utilizing the technology in core application workflows. Inspectra determines whether each detected technology is **GENUINE** (meaningfully integrated) or **PSEUDO** (cosmetic, unused, or dead).

### Step-by-Step Architecture
```
┌────────────────────────┐      ┌──────────────────────────┐      ┌─────────────────────────┐
│ Code Repository Files  │ ───► │ Scanner (AST & Regex)    │ ───► │ AI Judgment Engine      │
│ (.py, .ts, .cbl, etc.) │      │ Matches TECHREF (96 Tech)│      │ Evaluates Active Logic  │
└────────────────────────┘      └──────────────────────────┘      └─────────────────────────┘
                                                                               │
                                                                               ▼
                                                                  ┌─────────────────────────┐
                                                                  │ Classification & JCL:   │
                                                                  │ GENUINE  /  PSEUDO      │
                                                                  └─────────────────────────┘
```

### Parameters & Evaluation Criteria
1. **Active Invocation vs Passive Declaration:**
   - **GENUINE:** The imported symbol or module is actively called, instantiated, or chained in business logic (e.g., Express router endpoints, Mongoose schema definitions, Django models, Kafka message producers, or CICS EXEC blocks).
   - **PSEUDO:** The package is imported at the top of a file but never invoked in any function body, or is commented out.

2. **Context and Location Analysis:**
   - If a technology keyword only appears within code comments (`//`, `/* ... */`, `#`, or COBOL column 7 `*`), it is immediately tagged as **PSEUDO**.
   - If an import is confined entirely to auto-generated test stubs, empty boilerplate templates, or mock files that have no executable statements, it is classified as **PSEUDO**.

3. **Reference Verification against Mainframe TECHREF:**
   - The scanner extracts imports and hashes their content against `HERC01.AUDIT.TECHREF`, a reference database containing 96 standardized enterprise technologies across Frontend, Backend, Database, Cloud, Testing, Middleware, and JCL utilities.

4. **Resilient Fallback (Static AST Heuristics):**
   - If the AI API is offline or token budgets are exhausted, Inspectra falls back to static AST heuristics:
     - Calculates non-empty line count.
     - Scans for variable references and call expressions matching the import.
     - Scans for code-smell indicators (such as unused variable warnings).

---

## Question 2: How AI Evaluates Student Code in Assignment Mode

### Core Purpose
Assignment Mode ingests student submissions (PDF / DOCX files) and performs automated code auditing, grading, and plagiarism/structural integrity analysis.

### Evaluation Parameters

| Parameter | Weight / Metric | What the AI Analyzes |
|---|---|---|
| **Problem Statement Match** | 0% – 100% | Extracts domain keywords from the assignment problem prompt and measures keyword coverage and algorithmic alignment in the student's code. |
| **Completion Verdict** | Discrete Status | `COMPLETED` ($\ge 75\%$ match), `PARTIALLY_COMPLETED` ($50\% - 74\%$), or `INCOMPLETE` ($< 50\%$). |
| **Time Complexity** | Big-O Notation | Detects loop patterns: `O(1)` (sequential logic), `O(n)` (single `PERFORM VARYING/UNTIL`, `for`, `while`), `O(n^2)` (nested loops/nested `PERFORM`). |
| **Space Complexity** | Big-O Notation | Analyzes data structures: `O(1)` (fixed scalar working-storage fields) vs `O(n)` (dynamic arrays, tables, COBOL `OCCURS` clauses). |
| **Code Smells & Hygiene** | Numeric Score + Issues | Flags unstructured control flows like unconstrained `GO TO` jumps, lack of structured paragraphs, missing inline documentation, or truncated snippets. |
| **MVS JCL Card Validation** | Strict Syntax Rules | Verifies 72-column margin compliance, sequence area (cols 73-80), valid `//` prefixes, proper `JOB`, `EXEC`, `DD` cards, and dataset naming rules (`HERC01.*`). |
| **Optimization Grade** | `A` to `F` | Weighted composite score based on algorithmic efficiency, clean coding conventions, and complete requirement coverage. |

### Multimodal Document Extraction Pipeline
- **Document Text Parser:** Extracts raw narrative, question descriptions, and code blocks.
- **Embedded Screenshot OCR:** Extracts embedded terminal screenshots (e.g., 3270 green-screen captures or IDE clips) using visual image processing so handwritten or screenshotted code is also audited.

---

## Question 3: How to Prove and Demonstrate Real Hercules TK5 Usage

Sir may ask: *"How do I know this is actually running on a real mainframe emulator and not just generating fake text locally?"*

You can prove physical execution through **3 independent mechanisms**:

### Proof 1: Interactive Live VSAM Cluster Verification (Fastest Demo)
From the CLI Database Viewer:
1. Select **"Verify Live TK5 VSAM Cluster (LISTCAT + PRINT)"**.
2. The CLI submits job `AUVLxxxx` to Hercules port `3505`.
3. Hercules executes `IDCAMS` on MVS and returns live sysout:
   - `CLUSTER ------- HERC01.AUDIT.HIST.KSDS`
   - `IN-CAT --- SYS1.UCAT.TSO`
   - `DATA ------- HERC01.AUDIT.HIST.KSDS.DATA` (Volume: `TSO001`, `KEYLEN=28`, `MAXLRECL=160`)
   - `INDEX ------ HERC01.AUDIT.HIST.KSDS.INDEX` (Volume: `TSO001`)
   - `REC-TOTAL` showing exact stored audit records.
   - `IDCAMS PRINT` showing exact 160-byte records with their keys (`CP-YYYYMMDD-...`).

### Proof 2: Hercules Web Console (Live Operating System Log)
1. Open browser to: `http://127.0.0.1:8038/cgi-bin/tasks/syslog`
2. Show sir the real-time MVS 3.8j operator console:
   - Card reader submission: `HHC01040I COMM: client 127.0.0.1 connected to device 3505`
   - JES2 job start: `$HASP373 <JOBNAME> STARTED - INIT 1 - CLASS A - SYS TK5R`
   - Step completions: `IEF142I <STEPNAME> - STEP WAS EXECUTED - COND CODE 0000`
   - Dataset catalog actions: `IEF285I HERC01.AUDIT.* CATLGD`
   - Spool output: `$HASP150 <JOBNAME> ON PRINTER1 xxx LINES`

### Proof 3: Hercules Spool / Printer File on Disk
Every job submitted generates a physical batch spool file on your Windows disk:
- **Location:** `...\TK5\prt\prt00e.txt` (or your TK5 spool folder).
- Open this file in Notepad or VS Code:
  - Contains standard IBM 1403 printer form feeds and carriage control characters (`1`, `0`, `-`).
  - Contains IBM banner pages with large ASCII-art letter blocks showing job name and user ID (`HERC01`).
  - Contains the OS/VS COBOL compiler source listing, memory maps, and step execution summaries.

### Proof 4: From 3270 Terminal (TSO Command Line)
Log into TSO via CryptoTerm or c3270 (`HERC01` / `CUL8TR`) and run:
```tso
LISTC ENT('HERC01.AUDIT.HIST.KSDS') ALL
```
or
```tso
LISTDS 'HERC01.INSP.OUT'
```
This demonstrates dataset existence directly within the MVS catalog.

---

## Question 4: How All 4 Course Requirements Are Satisfied & IBM Utilities Used

Our mainframe pipeline is engineered specifically to demonstrate all 4 enterprise mainframe requirements:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                 MAINFRAME PIPELINE                                     │
├─────────────────────┬─────────────────────┬─────────────────────┬──────────────────────┤
│    Requirement 1    │    Requirement 2    │    Requirement 3    │    Requirement 4     │
│ Dataset Alloc/Upload│ Sort & COBOL Merge  │ REXX Deduplication  │  SORT & COND Verify  │
├─────────────────────┼─────────────────────┼─────────────────────┼──────────────────────┤
│ Utility:            │ Utility:            │ Utility:            │ Utility:             │
│ IEFBR14 + IEBGENER  │ PGM=SORT + COBUCG   │ IKJEFT01 (TSO Batch)│ PGM=SORT + AUDCOUNT  │
│                     │ (AUDCOBOL)          │ (AUDRXXX)           │ (COND logic)         │
└─────────────────────┴─────────────────────┴─────────────────────┴──────────────────────┘
```

### Requirement 1: Dataset Allocation & Upload
- **IBM Utilities Used:** `IEFBR14`, `IEBGENER`
- **JCL Actions:**
  - `IEFBR14` pre-deletes existing datasets using `DISP=(MOD,DELETE,DELETE)` so jobs never fail with duplicate dataset abends.
  - `IEBGENER` copies flat-file card streams from `//SYSUT1 DD DATA` into a standard cataloged sequential dataset: `HERC01.AUDIT.INPUT.D<timestamp>` with `DCB=(RECFM=FB,LRECL=80,BLKSIZE=800)`.

### Requirement 2: Primary Key Sort & COBOL Master-Transaction Match-Merge
- **IBM Utilities / Compilers Used:** `PGM=SORT`, `COBUCG` (OS/VS COBOL compiler & loader)
- **Mainframe Program:** `AUDCOBOL.cbl` (in `HERC01.LOADLIB(AUDCOBOL)`)
- **JCL Actions:**
  - Input records are sorted by technology name using `PGM=SORT`.
  - COBOL reads the sorted transaction file (`AUDIN`) alongside master reference file `HERC01.AUDIT.TECHREF` (`TECHREF`).
  - Implements classic mainframe two-file balance line / match-merge algorithm:
    - If `TRANS-KEY = MASTER-KEY`: technology authorized, category mapped, compliance score incremented.
    - If `TRANS-KEY > MASTER-KEY`: advance master reference file.
    - If `TRANS-KEY < MASTER-KEY`: unrecognized technology flagged as `UNVERIFIED`.

### Requirement 3: REXX Deduplication & Statistical Aggregation
- **IBM Utility Used:** `IKJEFT01` (TSO Terminal Monitor Program in Batch)
- **Mainframe Program:** `AUDRXXX.rexx` (in `HERC01.EXEC(AUDRXXX)`)
- **JCL Actions:**
  - Reads output from the COBOL step (`AUDRPT`) using `EXECIO * DISKR`.
  - Uses REXX associative stem arrays (`seen.hash = 1`) to eliminate duplicate occurrences of identical records with the same `CONTENT_HASH`.
  - Computes compliance ratio, category breakdown, and formats enriched audit report written to `AUDOUT`.

### Requirement 4: IBM SORT Descending + Count Integrity Check & Conditional Execution
- **IBM Utilities Used:** `PGM=SORT`, `IKJEFT01` (running `AUDCOUNT.rexx`), and JCL `COND` parameter branching
- **JCL Architecture:**
  ```jcl
  //STEPSORT EXEC PGM=SORT
  //STEPCOMP EXEC PGM=IKJEFT01                      <- Runs AUDCOUNT
  //STEPKEEP EXEC PGM=IEFBR14,COND=(0,NE,STEPCOMP)  <- Catalogs output ONLY if RC=0000
  //STEPERR  EXEC PGM=IKJEFT01,COND=(0,EQ,STEPCOMP) <- Discards & alerts if count mismatched
  ```
- **How it Works:**
  - `STEPSORT` sorts records in descending order of primary key.
  - `AUDCOUNT.rexx` reads both the pre-sort dataset and the post-sort dataset using `EXECIO`.
  - If `countBeforeSort == countAfterSort`: script terminates with `EXIT 0` (`RC=0000`).
  - If records were lost or tampered with: script terminates with `EXIT 12` (`RC=0012`).
  - `STEPKEEP` uses `COND=(0,NE,STEPCOMP)`: if return code is NOT zero, this step is **BYPASSED** and output is discarded.
  - `STEPERR` uses `COND=(0,EQ,STEPCOMP)`: if return code IS zero, this step is **BYPASSED**; if non-zero, it triggers an audit failure alert.

### Complete List of IBM Utilities Used
1. **`IEFBR14`**: System dummy utility for dataset allocation, deletion, and conditional bypass steps.
2. **`IEBGENER`**: Sequential dataset copy and card-image loader utility.
3. **`COBUCG`**: IBM OS/VS COBOL two-step cataloged procedure (Compile + Load/Go).
4. **`IKJEFT01`**: IBM TSO Terminal Monitor Program, enabling batch execution of REXX scripts.
5. **`PGM=SORT`**: Standard OS/360 DFSORT utility for ascending/descending record ordering.
6. **`IDCAMS`**: Integrated Data Cluster Access Method Services for VSAM (`DEFINE CLUSTER`, `REPRO`, `LISTCAT`, `PRINT`, `DELETE`).

---

## Question 5: Common File Explainers for Mainframe Programs

| File Name | Language / Type | What It Does & Key Logic |
|---|---|---|
| **`AUDCOBOL.cbl`** | OS/VS COBOL | The core batch engine. Implements sequential match-merge logic between input audit records (`AUDIN`) and technology master reference (`TECHREF`). Allocates working-storage accumulators for Genuine vs Pseudo occurrences and formats structured output records. |
| **`AUDRXXX.rexx`** | BREXX / TSO REXX | Mainframe deduplication and reporting tool. Uses associative stems (`seen.hash`) to filter duplicate hashes in $O(n)$ time. Formats tabular summaries and writes final statistics to dataset `AUDOUT`. |
| **`AUDCOUNT.rexx`** | BREXX / TSO REXX | Integrity verification executive. Uses `EXECIO` to count records in pre-sort and post-sort datasets. Returns `RC=0000` on parity, or `RC=0012` on mismatch to trigger JCL conditional error handlers. |
| **`INSPANEL.rexx`** | BREXX Full-Screen (FSS) | Interactive 3270 full-screen application. Uses `ADDRESS FSS` APIs (`FSSINIT`, `FSSTEXT`, `FSSFIELD`, `FSSREFRESH`, `FSSGET`) to render green-screen forms on IBM 3270 terminals. Encodes user requests into EBCDIC hex and transmits them via `WTO` (Write-To-Operator). |
| **`INSTALL_TK5.jcl`** | MVS JCL | Master deployment script. Allocates `HERC01.LOADLIB`, `HERC01.EXEC`, and `HERC01.AUDIT.TECHREF`. Populates 96 reference technologies via `IEBGENER`, copies REXX scripts, and compiles `AUDCOBOL.cbl` into executable load module format. |
| **`vsam-jcl.ts`** | TypeScript / JCL | JCL generator for VSAM operations. Builds multi-step JCL that takes 160-byte audit records, splits them into 80-byte card pairs to bypass JES2 truncation, reblocks them using a dynamic COBOL helper (`REBLK160`), defines the KSDS cluster (`KEYS(28 0)`, `RECORDSIZE(160 160)` on `TSO001`), and loads them via `IDCAMS REPRO`. |
| **`vsam-storage.ts`** | TypeScript | Database manager. Maintains local JSON history, local physical `.dat` file, sorts records in ascending primary key order (`localeCompare`), and synchronizes to live TK5 via `submitJcl()` and `pollJobUntilComplete()`. |

---

## Question 6: How the 3270 TSO Panel Bridge Works

### The Challenge
A user working inside a native IBM 3270 terminal (CryptoTerm, x3270) cannot directly invoke modern Node/Bun CLI commands or talk to AI APIs.

### The Solution: Two-Way WTO / Syslog Bridge
Inspectra bridges the 1970s MVS operating system with a modern AI runtime over an asynchronous EBCDIC socket protocol:

```
┌────────────────────────┐
│ IBM 3270 Terminal      │
│ (INSPANEL.rexx)        │
└──────────┬─────────────┘
           │ 1. User enters repo path & presses ENTER
           ▼
┌────────────────────────┐
│ MVS Operating System   │
│ WTO 'INSP:REQ:...'     │
└──────────┬─────────────┘
           │ 2. Broadcasts EBCDIC hex frame to Operator Console
           ▼
┌────────────────────────┐
│ Hercules HTTP Console  │ ◄─── 3. Net socket polls port 8038
└──────────┬─────────────┘
           │ 4. Decodes EBCDIC (IBM-037) to ASCII
           ▼
┌────────────────────────┐
│ Inspectra Bridge       │
│ (bridge.ts / Bun)      │ ───► Runs AI Evaluation & Mainframe Pipeline
└──────────┬─────────────┘
           │ 5. Submits IEBGENER JCL via Card Reader (Port 3505)
           ▼
┌────────────────────────┐
│ MVS Dataset            │
│ HERC01.INSP.OUT        │
└──────────┬─────────────┘
           │ 6. User presses ENTER / PF3 to refresh screen
           ▼
┌────────────────────────┐
│ IBM 3270 Terminal      │
│ Full Green-Screen View │
└────────────────────────┘
```

### Detailed Workflow

1. **User Interaction on 3270:**
   - The user opens TSO and runs `EXEC 'HERC01.EXEC(INSPANEL)'`.
   - A full-screen 80x24 green-screen interface displays options:
     - `1. CODEBASE AUDIT`
     - `2. ASSIGNMENT AUDIT`
     - `3. QUERY VSAM KEY`
     - `4. EXIT`
   - User inputs target path (e.g. `D:\Assignment-7.docx`) and problem description, then presses **ENTER**.

2. **Frame Encoding & Transmission:**
   - Because standard TSO cannot open external TCP connections, `INSPANEL.rexx` converts the ASCII text into EBCDIC hex using `C2X()`.
   - It chunks long strings into 32-byte segments: `INSP:REQ:<REQ_ID>:<CHUNK_INDEX>:<TOTAL_CHUNKS>:<HEX_PAYLOAD>`.
   - Transmits them to the MVS operator console using the `WTO` (Write-To-Operator) supervisor call.

3. **Interception & EBCDIC-037 Decoding:**
   - The Inspectra Bridge daemon connects to Hercules port `8038` via raw TCP socket.
   - It captures the syslog stream, filters for `INSP:REQ` tags, and reassembles multi-frame payloads.
   - Converts EBCDIC hex back into readable Windows paths and text using the **IBM-037 code page conversion table**.

4. **Execution & AI Processing:**
   - If Option 1: Executes Codebase audit pipeline on TK5.
   - If Option 2: Locates assignment file (.pdf/.docx), parses text and screenshots, runs AI evaluation, and computes compliance grades.
   - If Option 3: Queries VSAM record by primary key.

5. **Writing Output Back to Mainframe:**
   - The bridge formats the final audit report into 80-column fixed-width card format (`RECFM=FB,LRECL=80`).
   - Generates an `IEBGENER` job and sends it to Hercules card reader port `3505`.
   - Hercules executes the job and overwrites dataset `HERC01.INSP.OUT`.

6. **Viewing Result in 3270:**
   - In the 3270 terminal, the user presses **ENTER** or **PF3**.
   - `INSPANEL.rexx` reads `HERC01.INSP.OUT` and displays the formatted audit report in native green-screen characters directly on the terminal.

---

*This guide contains all details required to demonstrate, defend, and explain every component of the Inspectra Mainframe Integration.*
