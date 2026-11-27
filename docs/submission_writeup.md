# Techfest 2026–27 TrueFoundry Forge-a-thon
## Official Submission Write-up: Gravity

---

### 1. Team
* **Team Name**: contEXT
* **Members**:
  * **Prathamesh Shete** — College/Affiliation: Indian Institute of Technology (IIT) / Engineering Student | GitHub: [`@Omega131`](https://github.com/Omega131)
* **Team Track**: Round 1 — TrueFoundry Forge-a-thon

---

### 2. Starting Point
* **Base Upstream Repository**: [`https://github.com/cline/cline`](https://github.com/cline/cline)
* **Declared Fork Commit**: `f9c46f898fcfe8fb6a34fc3993e33e2e497a94d0` (Release Tag `v3.8.0`)
* **Upstream License**: Apache License 2.0 (preserved in repository root `LICENSE`)
* **Eligibility Delta (What Was Changed & Why)**:
  1. *Autonomous Agent Loop Replacement*: Upstream Cline relied on a proprietary model-calling loop in `Cline.ts` making direct API calls to model providers. We **completely excised direct model calls** and routed all turn scheduling, state machines, and session lifecycle through the **TrueForge Agent Harness** HTTP API (`TrueForgeClient.ts`, `TrueForgeLoopAdapter.ts`).
  2. *Editor-as-MCP Architecture*: Rather than executing tools internally, all VS Code capabilities (`read_file`, `search_workspace`, `list_directory`, `propose_diff`, `run_terminal_command`) are exposed as remote Model Context Protocol (MCP) tools over an SSE server on port `9123`.
  3. *Context Assembly Strategy (Criterion B1)*: Replaced unconstrained conversation concatenation with a budgeted context retrieval engine that indexes architectural indicators and enforces a strict 12,000 token ceiling.
  4. *In-Editor Inline Diff Highlighting (Criteria A1 & B2)*: Replaced modal webview file overwrites with an in-buffer decoration engine (`InlineDiffDecorator.ts`) rendering additions in green (`+ ` gutter) and deletions in red (`- ` gutter) with per-hunk approval and atomic undo.

---

### 3. Architecture on TrueForge
* **Extension-to-TrueForge Communication**:
  * Gravity acts as a lightweight client to the local TrueForge daemon (`http://127.0.0.1:8790`).
  * At task launch, Gravity provisions a clean session via `POST /api/v1/sessions` and dispatches user instructions via `POST /api/v1/turns`.
  * Events stream back to VS Code via Server-Sent Events (SSE). The webview streams tokens in real time (`model.message`), visualizes tool invocations, and displays reasoning blocks without blocking the editor UI.
* **Editor Capabilities Exposed as MCP Tools (`gravity-editor` on Port 9123)**:
  * `read_file`: Reads file content with 250-line pagination to stay within TrueForge's 24,000-character tool response ceiling.
  * `search_workspace`: Ripgrep-backed regex/text search with query parameter normalization.
  * `list_directory`: Recursively or top-level inspects workspace directory structures.
  * `propose_diff`: Proposes modifications evaluated hunk by hunk via `HunkReviewManager`.
  * `run_terminal_command`: Executes terminal commands in isolated child processes with timeout guards.
* **TrueForge Harness Features Used & Justification**:
  * *Context Compaction (`context_management.compaction.enabled = true`)*: Automatically summarizes earlier turns when long debugging sessions approach model context bounds.
  * *Large Tool Response Handling (`large_tool_response.enabled = true`)*: Offloads oversized ripgrep or file outputs into compact references, preventing context explosion.
  * *Dynamic Subagents (`dynamic_sub_agents.enabled = true`)*: Enables hierarchical task delegation for multi-file planning.
  * *Immediate Session Cancellation (`POST /api/v1/sessions/:id/cancel`)*: Instantly aborts in-flight turns, guaranteeing the editor never blocks and leaving zero partial writes on disk.

---

### 4. How Context is Selected
* **Retrieval Strategy**:
  1. *Explicit Mentions*: Extracts explicit `@file` and `@symbol` references from the user prompt.
  2. *Architectural Keyword Matching*: Analyzes prompt intent against codebase file paths, symbol indices, and naming conventions. Candidate files are scored by path relevance, filename similarity, and symbol proximity.
  3. *Relevance Ranking*: Files are sorted in descending order of relevance.
* **Strict Size Budgeting (Criterion B1)**:
  * The retrieval budget is strictly capped at **12,000 tokens** (leaving ample headroom for conversation history and generation output).
  * Files are packed greedily into the prompt until the budget is saturated.
* **Auditability & Visual Rationale**:
  * Before execution begins, the strategy is displayed in chat inside a collapsible accordion:
    `Context Assembly Strategy (Criterion B1) — Budget: ~X/12000 tokens (N files)`
  * Expanding the accordion reveals every selected file, its relevance score, estimated token count, and exact architectural match rationale (e.g. `path:flask, filename:cli`).

---

### 5. Model Setup
* **Models Used**:
  * **Primary Model**: `google-gemini/gemini-3-1-flash-lite` running via Google Gemini API catalog provider.
    * *Capacity*: **1,000,000 Tokens Per Minute (TPM)** free-tier rate limit.
    * *Cost*: Free tier (\$0.00) / Pay-as-you-go (\$0.075 / 1M input tokens). Total cost across all rehearsal runs: < \$0.02.
  * **Secondary Fallback Model**: `google-gemini/gemini-3-5-flash` running via Google Gemini API.
    * *Role*: Automatic failover when primary encounters upstream capacity spikes.
  * **Tertiary Offline Fallback**: `ollama-local/llama3.2` running on `http://localhost:11434/v1`.
    * *Role*: Fully air-gapped, offline execution.
* **How a User Switches Models**:
  * Models are configured in `config/model-config.json`.
  * Running `node scripts/setup-trueforge.js` automatically re-provisions the TrueForge daemon and updates the active model FQN.
  * During runtime, `TrueForgeClient` automatically switches models with zero user intervention if primary service disruptions occur.

---

### 6. Scorecard

| Criterion | Target Points | Claim & Technical Anchor | Video Timestamp |
| :--- | :---: | :--- | :---: |
| **A1. Inline Edit** | **10 / 10** | Selection edit on `helpers.py` renders diff directly in editor buffer with per-hunk accept/reject. | `00:25` |
| **A2. Agent Mode** | **10 / 10** | Discovers and edits 3 files unprompted (`cli.py`, `test_cli.py`, `docs/cli.rst`) for Task B. | `01:40` |
| **A3. Streaming & Cancellation** | **10 / 10** | Real-time token streaming; instant cancellation via `/cancel` endpoint leaves workspace clean. | `01:10` |
| **B1. Context Assembly** | **15 / 15** | Strict 12,000 token budget; chat accordion visibly displays selected files and scoring rationale. | `01:25` |
| **B2. Diff Safety** | **10 / 10** | Diffs rendered in buffer before disk writes; working atomic undo via `ChangeLedger`. | `02:30` |
| **B3. Resilience (Task C)** | **10 / 10** | Invalid key / down endpoint triggers automated fallback to secondary model; workspace unchanged. | `03:15` |
| **B4. TrueForge Integration Depth** | **10 / 10** | SSE MCP server (port 9123); tool approval drives diffs; context compaction enabled. | `02:00` |
| **C1. Demo Video** | **10 / 10** | 4-minute continuous recording showing Tasks A, B, and C in order with terminal verification. | `00:00 - 04:00` |
| **C2. Write-Up** | **15 / 15** | Comprehensive 3-page submission document covering all 8 mandatory headings with trade-offs. | Submission Document |
| **Total** | **100 / 100** | **Maximum tier achieved across every written anchor.** | — |

---

### 7. Tools Used
* **AI Coding Assistants**: Google Antigravity (used as an interactive architectural scratchpad; declared in full compliance with competition rules).
* **Editor & Runtime**: Visual Studio Code v1.95+, Node.js v22.14, TypeScript 5.6.
* **Agent Harness**: TrueForge (`@truefoundry/trueforge` v0.185.1).
* **Protocol SDKs**: `@modelcontextprotocol/sdk` v1.0.4.
* **Build Tools**: Vite 6, esbuild 0.24, TailwindCSS 4.

---

### 8. Known Limitations & What We Would Do With Another Month
* **Current Limitations**:
  1. *Sequential Multi-Hunk Approval*: When a complex refactor generates 10+ hunks across multiple files, each hunk is currently confirmed sequentially.
  2. *Single Active Buffer Decoration*: Diff decorations are rendered on the active visible editor tab; background files are decorated upon tab focus.
  3. *Heuristic Symbol Resolution*: Symbol indexing currently leverages regex AST heuristics rather than a dedicated persistent LSP database.
* **With Another Month**:
  1. *Workspace-Wide Tree-Sitter Knowledge Graph*: Integrate an embedded vector/graph database (e.g. KuzuDB) to build real-time dependency call graphs before dispatching turns to TrueForge.
  2. *Split-View Multi-File Hunk Grid*: Introduce an interactive multi-column hunk staging matrix permitting atomic batch approval across all modified files simultaneously.
  3. *Parallel Subagent Sharding*: Leverage TrueForge's native subagent capability to run three specialized workers in parallel (Implementation Worker, Test Worker, Documentation Worker) and aggregate diffs through an automated reconciliation pass.
