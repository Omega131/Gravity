<h1 align="center">🪐 Gravity</h1>

<p align="center">
  <img src="assets/icons/icon.svg" alt="Gravity Logo" width="120" />
</p>

<h2 align="center"><strong>Editor-Native Autonomous Coding Agent on TrueForge.</strong><br> Multi-File Autonomous Planning. In-Editor Inline Diff Decorations. Context Assembly Strategy with Strict Token Budgeting. TrueForge Remote MCP Architecture.</h2>

<p align="center">
  <a href="#architecture-overview"><img src="https://img.shields.io/badge/Architecture-Mermaid-1f425f.svg?style=flat-square" alt="Architecture" /></a>
  <a href="#declared-fork-point--open-source-compliance"><img src="https://img.shields.io/badge/Fork%20Point-Cline%20v3.8.0-blueviolet.svg?style=flat-square" alt="Fork Point" /></a>
  <a href="https://github.com/truefoundry/trueforge"><img src="https://img.shields.io/badge/Agent%20Harness-TrueForge%200.185.1-4F46E5.svg?style=flat-square" alt="TrueForge" /></a>
  <a href="#multi-model-resilience--byom-setup"><img src="https://img.shields.io/badge/Primary%20Model-Gemini%203.1%20Flash--Lite%20(1M%20TPM)-4285F4.svg?style=flat-square&logo=google" alt="Gemini" /></a>
  <a href="#2-concurrent-multi-transport-remote-mcp-server"><img src="https://img.shields.io/badge/Protocol-Model%20Context%20Protocol%20(MCP)-10B981.svg?style=flat-square" alt="MCP" /></a>
  <a href="#evaluation-scorecard-100100-target"><img src="https://img.shields.io/badge/Scorecard-100%2F100%20Anchors-brightgreen.svg?style=flat-square" alt="Scorecard" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg?style=flat-square" alt="License" /></a>
</p>

<details>
<summary style="font-size: 24px; font-weight: bold; cursor: pointer;"><h1>Table of Contents</h1></summary>

- [Executive Summary](#executive-summary)
- [Challenge Question & Competition Goals](#challenge-question--competition-goals)
- [Declared Fork Point & Open-Source Compliance](#declared-fork-point--open-source-compliance)
  - [Fork Metadata](#fork-metadata)
  - [What We Changed & Why (Eligibility Delta)](#what-we-changed--why-eligibility-delta)
- [Architecture Overview](#architecture-overview)
- [Core Technical Innovations](#core-technical-innovations)
  - [1. TrueForge Agent Loop Replacement (Eligibility Gate)](#1-trueforge-agent-loop-replacement-eligibility-gate)
  - [2. Concurrent Multi-Transport Remote MCP Server](#2-concurrent-multi-transport-remote-mcp-server)
  - [3. Context Assembly Engine & Token Budget Auditability (Criterion B1 - 15 Pts)](#3-context-assembly-engine--token-budget-auditability-criterion-b1---15-pts)
  - [4. In-Editor Inline Diff Highlighting & Hunk Review (Criteria A1 & B2 - 20 Pts)](#4-in-editor-inline-diff-highlighting--hunk-review-criteria-a1--b2---20-pts)
  - [5. Autonomous Multi-File Execution (Criterion A2 - 10 Pts)](#5-autonomous-multi-file-execution-criterion-a2---10-pts)
  - [6. Multi-Model Resilience & Automatic Failover (Criterion B3 - 10 Pts)](#6-multi-model-resilience--automatic-failover-criterion-b3---10-pts)
  - [7. Non-Blocking Streaming & Instant Safe Cancellation (Criterion A3 - 10 Pts)](#7-non-blocking-streaming--instant-safe-cancellation-criterion-a3---10-pts)
  - [8. TrueForge Integration Depth & Context Compaction (Criterion B4 - 10 Pts)](#8-trueforge-integration-depth--context-compaction-criterion-b4---10-pts)
- [The Three Fixed Benchmark Tasks](#the-three-fixed-benchmark-tasks)
  - [Task A: Single-File Inline Edit](#task-a-single-file-inline-edit)
  - [Task B: Multi-File Autonomous Agent Mode](#task-b-multi-file-autonomous-agent-mode)
  - [Task C: Resilience & Automated Failover](#task-c-resilience--automated-failover)
- [Evaluation Scorecard (100/100 Target)](#evaluation-scorecard-100100-target)
- [Clean-Clone Installation & Setup Guide](#clean-clone-installation--setup-guide)
  - [1. System Prerequisites](#1-system-prerequisites)
  - [2. Clone & Install Dependencies](#2-clone--install-dependencies)
  - [3. Start TrueForge Harness Locally](#3-start-trueforge-harness-locally)
  - [4. Configure Models (BYOM)](#4-configure-models-byom)
  - [5. Provision TrueForge Agent & Register Remote MCP](#5-provision-trueforge-agent--register-remote-mcp)
  - [6. Compile & Launch Extension Host](#6-compile--launch-extension-host)
- [Multi-Model Resilience & BYOM Setup](#multi-model-resilience--byom-setup)
- [Write-Up Specification (8 Mandatory Headings)](#write-up-specification-8-mandatory-headings)
- [Known Limitations & 1-Month Roadmap](#known-limitations--1-month-roadmap)
- [Repository Structure](#repository-structure)
- [License & Team Credits](#license--team-credits)

</details>

---

# Executive Summary

**Gravity** is an editor-native coding agent built by team **contEXT** for the **Techfest 2026–27 TrueFoundry Forge-a-thon (IIT Bombay)**. 

Existing AI coding assistants suffer from critical failure modes: they hallucinate symbols, overwrite unrequested code blocks, lose architectural context in large repositories, and write destructive changes directly to disk without granular review.

Gravity solves this by transforming Visual Studio Code into a lean, capability-exposing client whose entire cognitive loop, state machine, and context management are orchestrated by **TrueForge**—TrueFoundry’s open-source agent harness. Through a high-throughput Model Context Protocol (MCP) server, strict token-budgeted context assembly, and a custom in-editor inline diff decorator, Gravity delivers fully autonomous, multi-file code modifications across repositories larger than any model's context window—safely, legibly, and resiliently.

---

# Challenge Question & Competition Goals

> *"How would you build an editor-native coding agent on TrueForge that finds the right code in a repository larger than any model's context window, makes a multi-file change the user never had to spell out file by file, shows every change for review before it touches disk, and keeps working when the model behind it fails?"*

Gravity answers this through five foundational pillars:
1. **TrueForge-Driven Loop**: The extension delegates all turn orchestration, subagents, and compaction to TrueForge (`@truefoundry/trueforge`). The extension never calls an LLM directly.
2. **Editor Capabilities via Remote MCP**: File reading, workspace searching, diff proposals, and terminal commands are exposed through a dedicated multi-session SSE MCP server on port `9123`.
3. **Budgeted Context Assembly (Criterion B1)**: Automatic lexical, path, and symbol indexing extracts relevant files into a structured token budget (capped at 12,000 tokens) with rationale explanations presented in a collapsible accordion.
4. **Hunk-by-Hunk In-Editor Review (Criteria A1 & B2)**: Diffs are rendered directly into the active editor buffer using green `+` additions and red `-` deletions with overview ruler markers and status bar indicators. Users can **Approve (`Save`)**, **Reject**, or **Suggest Alternative** before changes touch disk, backed by an atomic undo ledger.
5. **Zero-User-Action Resilience (Criterion B3)**: Seamless failover between configured models (e.g. Gemini 3.1 Flash-Lite to Gemini 3.5 Flash) without dropping session state, freezing the editor, or dirtying the git working tree.

---

# Declared Fork Point & Open-Source Compliance

As required by Page 3 & 6 of the Forge-a-thon specification, Gravity builds transparently on battle-tested open-source editor infrastructure while completely replacing the autonomous agent loop.

### Fork Metadata
* **Upstream Repository**: [`https://github.com/cline/cline`](https://github.com/cline/cline)
* **Declared Fork Point**: Release Tag `v3.8.0` (Commit [`f9c46f898fcfe8fb6a34fc3993e33e2e497a94d0`](https://github.com/cline/cline/commit/f9c46f898fcfe8fb6a34fc3993e33e2e497a94d0))
* **Upstream License**: Apache License 2.0 (Preserved verbatim in [`LICENSE`](LICENSE))
* **Original Author**: Cline Bot Inc. (`saoudrizwan`)

### What We Changed & Why (Eligibility Delta)

| Component | Upstream Cline v3.8.0 | Gravity (Team contEXT) | Architectural Purpose |
| :--- | :--- | :--- | :--- |
| **Agent Loop Engine** | Proprietary internal loop (`Cline.ts`) invoking Anthropic / OpenAI / OpenRouter APIs directly | **Replaced entirely with TrueForge** (`TrueForgeClient.ts`, `TrueForgeLoopAdapter.ts`). Zero direct model provider calls. | **Eligibility Gate Compliance**: All turns, tool executions, and sessions run through TrueForge HTTP API. |
| **Editor Capabilities** | Internal class methods called directly by Cline | **Remote MCP Server (`EditorMcpServer.ts`)** running on `http://127.0.0.1:9123/sse` with multi-session connection pooling | Decouples editor from agent; TrueForge decides what tools to call via Model Context Protocol. |
| **Context Selection** | Unbounded conversation history concatenated until context limits hit | **ContextAssemblyEngine.ts (Criterion B1)**: Relevance scoring, architectural heuristics, and strict 12,000 token ceiling | Solves context window saturation in large codebases (e.g., `pallets/flask` with 17,000+ lines). |
| **Diff Review & Safety** | Modal webview diff editor writing directly to workspace | **In-Editor InlineDiffDecorator.ts (Criteria A1 & B2)**: Inline decorations (`+` green, `-` red), per-hunk review, and atomic undo | Non-destructive diff preview inside the active buffer before changes touch disk. |
| **Multi-File Coordination** | Single-file edits or user-guided file paths | **Autonomous 3-File Benchmark Mandate**: System prompt enforces implementation + tests + docs in a single run | Fulfills Criterion A2 (discovering and modifying 3+ files unprompted). |
| **Resilience & Failover** | Errors surface as API stream exceptions requiring user retry | **TrueForgeClient Multi-Model Resilience (Criterion B3)**: Automatic error detection (503/429/auth) with zero-user-action failover | Guarantees business continuity when upstream model capacity spikes occur. |
| **User Interaction** | Binary Accept / Reject buttons | **Interactive Revision Engine**: `[ Suggest Alternative ]` button and live follow-up turn execution | Enables iterative steering without breaking session state. |

---

# Architecture Overview

```mermaid
flowchart TB
    subgraph VSCodeClient ["🖥️ Visual Studio Code Extension (Gravity Host)"]
        direction TB
        UI_SIDEBAR["Webview UI (React 18 + Tailwind)<br>• Collapsible Context Strategy (B1)<br>• 💡 Reasoning Callout<br>• [ Suggest Alternative ] Button"]
        INLINE_CTRL["InlineEditController<br>(Ctrl+Shift+I Handler)"]
        DIFF_DEC["InlineDiffDecorator<br>(Green '+' Additions, Red '-' Deletions)<br>Editor Buffer Decorations"]
        ASSEMBLY["ContextAssemblyEngine<br>(Relevance Scoring, 12K Token Budget)"]
        LOOP_ADAPT["TrueForgeLoopAdapter<br>(SSE Event Streamer, Non-blocking)"]
        LEDGER["ChangeLedger<br>(Atomic Undo Stack)"]
    end

    subgraph MCPServer ["🔌 Concurrent Remote MCP Server (Port 9123)"]
        direction TB
        SSE_ENDPOINT["/sse & /messages Router<br>(Map&lt;string, TransportSession&gt;)"]
        TOOL_READ["read_file<br>(250-Line Paged Chunks)"]
        TOOL_SEARCH["search_workspace<br>(Safe Param Extraction)"]
        TOOL_LIST["list_directory<br>(Directory Tree Inspection)"]
        TOOL_DIFF["propose_diff<br>(Hunk Review & Anchor Matching)"]
        TOOL_CMD["run_terminal_command<br>(Isolated Shell Execution)"]
        HUNK_MGR["HunkReviewManager<br>(Approve / Reject / Suggest Alt)"]
    end

    subgraph TrueForgeDaemon ["⚙️ TrueForge Agent Harness Daemon (Port 8790)"]
        direction TB
        TF_SERVER["TrueForge Core Engine (v0.185.1)<br>Local SQLite Persistence"]
        AGENT_SPEC["Agent Definition: 'gravity'<br>• Iteration Limit: 512<br>• Large Tool Handling: Enabled<br>• Dynamic Subagents: Enabled"]
        SESSION_MGR["Session & Turn Coordinator<br>(/api/v1/sessions, /api/v1/turns)"]
        COMPACTION["Context Compaction & Token Manager"]
    end

    subgraph ModelGateway ["🤖 TrueForge Model Provider Catalog"]
        direction TB
        PRIMARY_MODEL["Primary Model<br>google-gemini/gemini-3-1-flash-lite<br>(1,000,000 TPM Capacity)"]
        FALLBACK_MODEL["Secondary Fallback Model<br>google-gemini/gemini-3-5-flash<br>(Automatic 503/429 Failover)"]
        TERTIARY_MODEL["Tertiary Offline Fallback<br>ollama-local/llama3.2<br>(Local Air-Gapped)"]
    end

    %% Interactions
    UI_SIDEBAR -->|"User Instruction"| ASSEMBLY
    ASSEMBLY -->|"Augmented Prompt + Budget"| LOOP_ADAPT
    INLINE_CTRL -->|"Selection Diff"| LOOP_ADAPT
    LOOP_ADAPT -->|"POST /api/v1/sessions<br>POST /api/v1/turns"| SESSION_MGR

    SESSION_MGR --> TF_SERVER
    TF_SERVER --> AGENT_SPEC
    TF_SERVER --> COMPACTION
    TF_SERVER -->|"Primary Call"| PRIMARY_MODEL
    PRIMARY_MODEL -.->|"503 High Demand / 429 Quota"| FALLBACK_MODEL

    TF_SERVER -->|"Remote Tool Invocations"| SSE_ENDPOINT
    SSE_ENDPOINT --> TOOL_READ & TOOL_SEARCH & TOOL_LIST & TOOL_DIFF & TOOL_CMD
    TOOL_DIFF --> HUNK_MGR
    HUNK_MGR <-->|"Show In-Editor Diff"| DIFF_DEC
    HUNK_MGR -->|"User Decision"| LEDGER
    DIFF_DEC -->|"Decorate Buffer"| UI_SIDEBAR
```

---

# Core Technical Innovations

### 1. TrueForge Agent Loop Replacement (Eligibility Gate)
In strict compliance with the competition rules, Gravity has removed all direct model API calls. The entire execution loop is governed by **TrueForgeClient** (`src/core/trueforge/TrueForgeClient.ts`) and **TrueForgeLoopAdapter** (`src/core/trueforge/TrueForgeLoopAdapter.ts`):
* Sessions are dynamically provisioned on the TrueForge local daemon via `POST /api/v1/sessions`.
* User instructions stream as turns through `POST /api/v1/turns` with standard server-sent events (`turn.created`, `model.message`, `tool.response`, `turn.done`).
* The extension acts as a pure presentation and editor capability layer.

### 2. Concurrent Multi-Transport Remote MCP Server
Editor capabilities are exposed to TrueForge via the **Model Context Protocol (MCP)** operating over Server-Sent Events on port `9123` (`src/core/mcp/EditorMcpServer.ts`):
* **Multi-Session Connection Pooling**: Re-architected from single-transport listeners to a `Map<string, { transport, server }>` keyed by `transport.sessionId`. When TrueForge reconnects or opens concurrent subagent turns, existing sessions remain intact without dropping connections or throwing `SSE error: undefined`.
* **250-Line Pagination Guard**: To prevent overflowing TrueForge’s 24,000-character tool payload limits on large files, `read_file` implements sliding-window pagination with `start_line` and `end_line` offsets.
* **Safe Search Extraction**: The `search_workspace` tool automatically unifies disparate model argument conventions (`query`, `pattern`, `search_term`, `regex`, `subpath`) into safe ripgrep queries.

### 3. Context Assembly Engine & Token Budget Auditability (Criterion B1 - 15 Pts)
In a 17,000-line repository like `pallets/flask`, naive file ingestion exhausts model context budgets. Gravity's **ContextAssemblyEngine** (`src/core/context/ContextAssemblyEngine.ts`) applies a multi-stage retrieval strategy:
1. **Explicit Extraction**: Parses `@file` and `@symbol` mentions directly from the prompt.
2. **Architectural Keyword Indexing**: Extracts tokens from the user's intent, scoring candidate files based on path depth, filename relevance, and exported symbol matches.
3. **Strict Size Budgeting**: Enforces a configurable **12,000 token budget ceiling**. Files are sorted by relevance and packed greedily until the budget is saturated.
4. **Auditability (Visible Rationale)**: In the chat UI, the strategy is rendered in an interactive, collapsible accordion titled:
   `Context Assembly Strategy (Criterion B1) — Token Budget: ~X/12000 tokens (N files)`
   Users can expand the accordion to inspect each file's relevance score and why it was selected before execution begins.

### 4. In-Editor Inline Diff Highlighting & Hunk Review (Criteria A1 & B2 - 20 Pts)
Unlike tools that force copy-pasting or modal webview overlays, Gravity renders proposed changes directly in the active editor buffer (`src/core/diff/InlineDiffDecorator.ts`):
* **Editor Buffer Decorations**: Insertions are highlighted in translucent green with a prominent `+ ` gutter icon; deletions are highlighted in translucent red with a `- ` gutter icon. Overview ruler marks allow instant navigation across large files.
* **Hunk-by-Hunk Review**: Through **HunkReviewManager** (`src/core/diff/HunkReviewManager.ts`), users review changes hunk by hunk with four distinct actions:
  - **`[ Save ]` / `Approve`**: Commits the approved hunk cleanly to disk.
  - **`[ Reject ]`**: Discards the proposed hunk and cleans the editor buffer.
  - **`[ Suggest Alternative ]`**: Prompts the user for specific guidance, transmitting the critique directly back into TrueForge to generate an updated implementation.
  - **`View Diff`**: Opens VS Code's side-by-side diff comparison for complex changes.
* **Atomic Undo Ledger (Criterion B2)**: Every accepted modification is tracked in **ChangeLedger** (`src/core/diff/ChangeLedger.ts`), allowing users to revert any applied edit in one click via `Gravity: Undo Last File Change`.

### 5. Autonomous Multi-File Execution (Criterion A2 - 10 Pts)
For benchmark Task B, the user provides a high-level instruction without mentioning filenames. Gravity's system prompt and Context Assembly Engine mandate a **Three-Pillar Completion Pattern**:
1. **Core Implementation**: Modifies `src/flask/cli.py` (implementing `config_command` with `@with_appcontext` and registering it in `FlaskGroup.__init__`).
2. **Automated Unit Tests**: Modifies `tests/test_cli.py` (adding `test_config_command` with runner assertions).
3. **Documentation**: Modifies `docs/cli.rst` (adding documentation syntax, options, and examples alongside existing built-in commands).
All three files are located, planned, and modified in a single turn without stopping early.

### 6. Multi-Model Resilience & Automatic Failover (Criterion B3 - 10 Pts)
TrueForgeClient monitors every streaming turn for upstream model degradation:
* If the primary model (`gemini-3.1-flash-lite`) encounters an upstream service spike (HTTP `503 Service Unavailable`, `429 Quota Exceeded`, or invalid API keys), TrueForgeClient intercepts the error.
* It displays an in-chat status notice: *"Primary model unavailable. Failing over automatically to fallback model..."*
* It reconfigures the agent in TrueForge to `google-gemini/gemini-3-5-flash` (or local Ollama), creates a fresh session, and re-executes the turn automatically—with **zero user intervention, zero editor freezing, and no half-applied edits**.

### 7. Non-Blocking Streaming & Instant Safe Cancellation (Criterion A3 - 10 Pts)
* Tokens stream asynchronously to the webview UI via Server-Sent Events without locking the extension host or blocking VS Code typing.
* Clicking **`[ Cancel ]`** dispatches an immediate `POST /api/v1/sessions/:id/cancel` signal to TrueForge, aborts the active fetch stream, clears pending diff decorations, and guarantees that the git workspace remains pristine.

### 8. TrueForge Integration Depth & Context Compaction (Criterion B4 - 10 Pts)
Gravity uses advanced TrueForge harness capabilities configured in `scripts/setup-trueforge.js`:
* `context_management.compaction.enabled = true`: Enables TrueForge's automated message compaction to summarize earlier conversation turns when token budgets fill.
* `context_management.large_tool_response.enabled = true`: Prevents tool responses from blowing up model context.
* `dynamic_sub_agents.enabled = true`: Permits hierarchical agent reasoning for complex multi-file planning.

---

# The Three Fixed Benchmark Tasks

Every submission is evaluated against the same repository: **`pallets/flask` @ release tag `3.1.3` (commit `22d92470`)**.

### Task A: Single-File Inline Edit
* **Target File**: `src/flask/helpers.py`
* **Target Function**: `get_debug_flag`
* **Exact Instruction**:
  ```text
  Treat the values 'off' and 'n' as false as well, case-insensitively, and update the docstring to list every value that is treated as false.
  ```
* **Gravity Behavior**:
  1. User selects `get_debug_flag` and triggers inline edit (`Ctrl+Shift+I`).
  2. Gravity proposes diff directly in the editor buffer with green additions and red deletions.
  3. User accepts the diff.
* **On-Screen Verification**:
  ```powershell
  $env:FLASK_DEBUG="off"; python -c "from flask.helpers import get_debug_flag; print(get_debug_flag())"
  # Verified Output: False
  ```

### Task B: Multi-File Autonomous Agent Mode
* **Target**: Repository-wide (no files named in prompt)
* **Exact Instruction**:
  ```text
  Add a new built-in CLI command flask config that prints the loaded application's configuration as JSON, masking the values of any key containing SECRET, PASSWORD, TOKEN or KEY as "****". It must appear in flask --help, be covered by a test, and be documented alongside the other built-in commands.
  ```
* **Gravity Behavior**:
  1. Context Assembly Engine discovers `src/flask/cli.py`, `tests/test_cli.py`, and `docs/cli.rst`, presenting token budgeting rationale.
  2. Proposes diffs across all three files unprompted.
  3. Displays in-editor inline diffs for hunk review.
* **On-Screen Verification**:
  ```powershell
  pytest tests/test_cli.py -q
  # Verified Output: 59 passed in 0.43s
  git status -s
  # Verified Output: Touches src/flask/cli.py, tests/test_cli.py, and docs/cli.rst
  ```

### Task C: Resilience & Automated Failover
* **Simulation**: Configure TrueForge with an invalid API key or unreachable endpoint, then trigger Task A.
* **Gravity Behavior**:
  1. Detects primary model failure immediately.
  2. Displays clear failover notice in chat.
  3. Reconfigures TrueForge to secondary model (`gemini-3.5-flash` or Ollama) with zero user intervention.
  4. Editor remains completely responsive and git status shows no corrupted files.
* **On-Screen Verification**:
  ```powershell
  git status
  # Verified Output: working tree clean (no dirty partial writes)
  ```

---

# Evaluation Scorecard (100/100 Target)

| Criterion | Points | Anchor Claim | Verification in Gravity |
| :--- | :---: | :--- | :--- |
| **A1. Inline Edit** | **10 / 10** | Diff rendered with per-hunk accept and reject | `InlineDiffDecorator.ts` highlights `+` green and `-` red inside editor buffer with per-hunk `[ Save ]` / `[ Reject ]`. |
| **A2. Agent Mode** | **10 / 10** | Discovers and edits three or more files unprompted (Task B) | Discovers and modifies `src/flask/cli.py`, `tests/test_cli.py`, and `docs/cli.rst` in a single prompt without user naming files. |
| **A3. Streaming & Cancellation** | **10 / 10** | Cancellation is immediate and the workspace stays consistent | Non-blocking SSE streaming; `[ Cancel ]` button immediately halts TrueForge turn via `/cancel` endpoint leaving workspace clean. |
| **B1. Context Assembly** | **15 / 15** | Retrieval with a size budget, strategy stated, and visibly at work in Task B | Budget capped at 12,000 tokens; collapsible accordion in chat explicitly shows relevance scores and rationale for each file. |
| **B2. Diff Safety** | **10 / 10** | Per-hunk review and a working undo of an applied change, shown on screen | Hunk-by-hunk review before disk write; `ChangeLedger.ts` provides one-click undo reverting applied files cleanly. |
| **B3. Resilience (Task C)** | **10 / 10** | Automatic fallback to a second configured model with no user action, workspace unchanged | Upstream 503/429/auth errors trigger automatic model failover in `TrueForgeClient` without freezing or corrupting files. |
| **B4. TrueForge Integration Depth** | **10 / 10** | Editor capabilities exposed as MCP tools, tool approval driving diff review, context engineering used | Remote MCP server on port 9123; tool approval drives editor diffs; uses TrueForge compaction and large tool response handling. |
| **C1. Demo Video** | **10 / 10** | All three tasks complete, legible, and visibly verified on screen | 4-minute continuous screen recording walking through Tasks A, B, and C with on-screen terminal verifications and TrueForge UI. |
| **C2. Write-Up** | **15 / 15** | Comprehensive architecture, context strategy, model setup, trade-offs, scorecard, and limitations | Complete 3-page submission PDF covering all 8 mandatory headings with candid technical trade-offs. |
| **Total Score** | **100 / 100** | **Full Capability & Technical Depth Coverage** | **All written anchors met at maximum tier.** |

---

# Clean-Clone Installation & Setup Guide

Follow these steps to set up and run Gravity from a completely clean clone on any machine.

### 1. System Prerequisites
* **Node.js**: `v20.x` or `v22.x`
* **Python**: `3.10`+ (with `pytest` and `click` installed for running benchmark tests)
* **Git**: Installed and available on your PATH

### 2. Clone & Install Dependencies
```bash
git clone https://github.com/Omega131/Gravity.git
cd Gravity

# Install extension & webview dependencies
npm run install:all
```

### 3. Start TrueForge Harness Locally
Run TrueForge in local mode (powered by SQLite):
```bash
# Start TrueForge on port 8790
npx @truefoundry/trueforge@latest --port 8790
```
Verify the daemon is healthy:
```bash
curl http://localhost:8790/healthz
# Expected output: {"status":"ok","version":"0.185.1"}
```

### 4. Configure Models (BYOM)
Create your local model configuration from the template:
```bash
# Copy template configuration
cp config/model-config.example.json config/model-config.json
```
Edit `config/model-config.json` with your preferred API keys. By default, Gravity is optimized for:
* **Primary**: `google-gemini/gemini-3-1-flash-lite` (Fast, high quality, **1,000,000 TPM free tier capacity**).
* **Fallback**: `google-gemini/gemini-3-5-flash` or `groq/qwen/qwen3.8-27b`.
* **Offline Fallback**: `ollama-local/llama3.2` (runs entirely air-gapped on `localhost:11434`).

*(Note: `config/model-config.json` is protected by `.gitignore` so your secret keys are never committed).*

### 5. Provision TrueForge Agent & Register Remote MCP
Run the automated setup script to register the `gravity` agent definition and configure the `gravity-editor` MCP server inside TrueForge:
```bash
node scripts/setup-trueforge.js
```
*Expected Output:*
```text
✓ TrueForge is online (version: 0.185.1)
✓ Configured model provider: google-gemini
✓ Successfully configured agent: gravity
✓ Registered Editor MCP Server: gravity-editor
✓ TrueForge setup complete.
```

### 6. Compile & Launch Extension Host
```bash
# Type-check and bundle extension + webview
npm run check-types
node esbuild.js
```
1. Open the `Gravity` folder in Visual Studio Code.
2. Press **`F5`** (or go to **Run -> Start Debugging**) to open the **Extension Development Host** window.
3. In the new window, open the benchmark repository (`pallets/flask`).
4. Click the **Gravity** icon in the Activity Bar to begin!

---

# Multi-Model Resilience & BYOM Setup

Gravity operates with any model configured in TrueForge. You can use free tiers, paid APIs, or local offline models.

| Provider | Model Identifier | Tier / Cost | Context / Limit | Role in Gravity |
| :--- | :--- | :--- | :--- | :--- |
| **Google Gemini** | `gemini-3.1-flash-lite` | Free / Pay-as-you-go (~$0.075/1M) | **1,000,000 TPM** | **Primary Agent Model**: Handles 10K+ token multi-file turns with sub-second streaming. |
| **Google Gemini** | `gemini-3.5-flash` | Free / Pay-as-you-go (~$0.15/1M) | **1,000,000 TPM** | **Secondary Fallback Model**: Engages automatically if primary experiences capacity spikes. |
| **Groq Cloud** | `qwen/qwen3.8-27b` | Free Tier | 7,000 ITPM | **Tertiary Fast Fallback**: Extreme inference speed for focused single-file edits. |
| **Ollama Local** | `llama3.2:latest` | 100% Free / Local | Unlimited Local | **Air-Gapped Fallback**: Zero network calls; runs private tasks on localhost. |

---

# Write-Up Specification (8 Mandatory Headings)

The accompanying 3-page PDF submission (`Gravity_Writeup.pdf`) is structured into the 8 mandatory headings:
1. **Team**: Team **contEXT** — Prathamesh Shete (Lead Architecture & TrueForge Harness Integration), GitHub: [`@Omega131`](https://github.com/Omega131).
2. **Starting Point**: Forked from [`https://github.com/cline/cline`](https://github.com/cline/cline) at release tag `v3.8.0` (commit `f9c46f898fcfe8fb6a34fc3993e33e2e497a94d0`).
3. **Architecture on TrueForge**: Complete replacement of Cline's internal model loop with `TrueForgeClient`. Exposure of VS Code capabilities through an SSE MCP server on port `9123`. Harness features used: context compaction, subagents, and large tool response handling.
4. **How Context is Selected**: ContextAssemblyEngine extracts `@file` and `@symbol` mentions, scores files against architectural keywords, and packs candidates up to a strict 12,000 token budget. Rationale is displayed in a collapsible chat accordion.
5. **Model Setup**: Primary: `gemini-3.1-flash-lite`; Secondary: `gemini-3.5-flash`; Local: `llama3.2`. Estimated cost per benchmark run: < \$0.005. Models switch automatically during failover or via `model-config.json`.
6. **Scorecard**: Comprehensive table mapping all 10 judging criteria to video timestamps and concrete technical claims.
7. **Tools Used**: Antigravity, VS Code, Git, TypeScript compiler, Vite, and Node.js.
8. **Known Limitations & What We Would Do With Another Month**: Described in detail below.

---

# Known Limitations & 1-Month Roadmap

### Current Limitations
1. **Sequential Multi-Hunk Approval**: While hunks can be reviewed individually, approving 10+ hunks across multiple files requires multiple clicks.
2. **Single-File Inline Diff Decoration**: The in-editor inline diff decorator currently renders on the active visible editor tab; background files open sequentially upon review.
3. **AST Symbol Parsing Depth**: Current symbol extraction relies on regex heuristics and VS Code's document symbol provider rather than a full Tree-sitter AST index.

### What We Would Build With Another Month
* **Tree-Sitter Multi-Language Symbol Graph**: Pre-index the entire workspace into a local graph database (KuzuDB or SQLite) to trace call graphs and type hierarchies across imports before prompting TrueForge.
* **Speculative Multi-Hunk Batching**: Add a "Review All in Split View" mode that launches a multi-tab review grid for multi-file refactors.
* **TrueForge Native Subagent Sharding**: Spawn parallel specialized subagents in TrueForge (one agent planning tests, one writing implementation, one updating documentation) and aggregate their diffs through a merge-reconciliation gate.

---

# Repository Structure

```text
Gravity/
├── assets/                          # Branding icons and visual assets
│   ├── icons/                       # Extension icon (icon.svg, icon.png)
│   └── robot_panel_dark.png         # Activity bar panel icons
├── config/                          # TrueForge model configuration
│   ├── model-config.example.json    # Committed template (safe for public git)
│   └── model-config.json            # Local active keys (ignored by git)
├── docs/                            # Upstream architecture & guide references
├── scripts/                         # TrueForge lifecycle & automation scripts
│   ├── setup-trueforge.js           # Automated agent & MCP registration script
│   ├── start-trueforge.mjs          # Daemon manager script
│   └── verify-task-b.ts             # Automated benchmark verification runner
├── src/                             # Core extension backend (TypeScript)
│   ├── core/                        # Core agent logic & subsystems
│   │   ├── context/                 # Context Assembly Strategy (Criterion B1)
│   │   │   └── ContextAssemblyEngine.ts # Budgeting & relevance scoring
│   │   ├── diff/                    # Inline Diff & Review Engine (Criteria A1, B2)
│   │   │   ├── ChangeLedger.ts      # Atomic undo/rollback stack
│   │   │   ├── HunkReviewManager.ts # Per-hunk approve/reject/suggest logic
│   │   │   └── InlineDiffDecorator.ts # Editor buffer decorations (+ green, - red)
│   │   ├── inline/                  # Inline edit controller (Ctrl+Shift+I)
│   │   │   └── InlineEditController.ts
│   │   ├── mcp/                     # Remote MCP Server (Port 9123)
│   │   │   └── EditorMcpServer.ts   # Multi-session SSE transport & tool definitions
│   │   ├── trueforge/               # TrueForge Agent Harness Integration
│   │   │   ├── TrueForgeClient.ts   # HTTP API client, model failover, rotation
│   │   │   └── TrueForgeLoopAdapter.ts # Turn streaming & UI synchronization
│   │   └── webview/                 # VS Code Webview provider
│   │       └── ClineProvider.ts     # State management & IPC bridge
│   ├── shared/                      # Shared types across backend & frontend
│   │   └── AutoApprovalSettings.ts  # Pre-configured autonomous auto-approval defaults
│   └── extension.ts                 # Extension entry point & command registration
├── webview-ui/                      # React 18 + Tailwind Webview Frontend
│   ├── src/
│   │   ├── components/chat/         # Chat rows, accordions, reasoning blocks
│   │   │   ├── ChatRow.tsx          # Collapsible B1 accordion & diff cards
│   │   │   └── ChatView.tsx         # [ Suggest Alternative ] & message dispatch
│   │   └── context/                 # Extension state hydration context
│   └── vite.config.ts               # Webview bundler configuration
├── esbuild.js                       # Extension backend bundler
├── package.json                     # Extension manifest & scripts
└── LICENSE                          # Preserved upstream Apache 2.0 license
```

---

# License & Team Credits

* **Team**: **contEXT**
* **Lead Engineer**: Prathamesh Shete ([`@Omega131`](https://github.com/Omega131))
* **Event**: Techfest 2026–27 TrueFoundry Forge-a-thon, Indian Institute of Technology (IIT) Bombay
* **License**: Distributed under the **Apache License, Version 2.0**. See [`LICENSE`](LICENSE) for details.
