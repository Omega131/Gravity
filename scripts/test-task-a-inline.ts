import * as path from "path"
import * as fs from "fs/promises"
import { ChangeLedger } from "../src/core/diff/ChangeLedger"
import { HunkReviewManager } from "../src/core/diff/HunkReviewManager"
import { EditorMcpServer } from "../src/core/mcp/EditorMcpServer"

async function run() {
	const flaskCwd = "D:/Projects/flask"
	const helpersRel = "src/flask/helpers.py"
	const helpersAbs = path.resolve(flaskCwd, helpersRel)

	console.log("=== Testing Inline Edit & Diff Safety Enhancements ===")
	const ledger = new ChangeLedger(flaskCwd)
	const hunkManager = new HunkReviewManager(flaskCwd, ledger)
	const mcp = new EditorMcpServer(flaskCwd, hunkManager)

	const original = await fs.readFile(helpersAbs, "utf-8")
	const totalOriginalLines = original.split("\n").length
	console.log(`[File Info] ${helpersRel} has ${totalOriginalLines} lines.`)

	// ----------------------------------------------------
	// Test 1: Explicit line range (28 to 33)
	// ----------------------------------------------------
	console.log("\n--- Test 1: propose_diff with start_line: 28, end_line: 33 ---")
	let capturedHunks: any[] = []
	hunkManager.setApprovalCallback(async (review) => {
		capturedHunks = review.hunks
		console.log(`[Review Callback] Received ${review.hunks.length} hunk(s).`)
		for (const h of review.hunks) {
			console.log(`Hunk header: ${h.header}`)
			console.log(`Hunk lines:\n${h.lines.join("\n")}`)
		}
		return false // Do not write to disk for test
	})

	const updatedFunction = `def get_debug_flag() -> bool:
    """Get whether debug mode should be enabled for the app, indicated by the
    :envvar:\`FLASK_DEBUG\` environment variable. The default is \`\`False\`\`.
    """
    val = os.environ.get("FLASK_DEBUG")
    return bool(val and val.lower() not in {"0", "false", "no", "off", "n"})`

	// Access private handleProposeDiff via typecast
	const mcpAny = mcp as any
	const res1 = await mcpAny.handleProposeDiff(
		helpersRel,
		updatedFunction,
		"Treat 'off' and 'n' as false",
		28,
		33,
	)

	console.log("Result 1:", res1.content[0].text)
	if (capturedHunks.length === 1 && capturedHunks[0].lines.some((l: string) => l.includes("off"))) {
		// Verify that line 1 was NOT deleted
		const hasLine1Deletion = capturedHunks.some((h: any) => h.lines.some((l: string) => l.includes("from __future__ import annotations")))
		if (!hasLine1Deletion) {
			console.log("✅ Test 1 PASSED: Single hunk diff, imports untouched, precisely updated get_debug_flag().")
		} else {
			console.error("❌ Test 1 FAILED: Diff unexpectedly touched line 1!")
		}
	} else {
		console.error("❌ Test 1 FAILED: Expected 1 hunk.")
	}

	// ----------------------------------------------------
	// Test 2: Omitted start_line & end_line (Intelligent Anchor Matching)
	// ----------------------------------------------------
	console.log("\n--- Test 2: propose_diff with omitted line numbers (Auto-Anchor on def get_debug_flag) ---")
	capturedHunks = []
	const res2 = await mcpAny.handleProposeDiff(
		helpersRel,
		updatedFunction,
		"Treat 'off' and 'n' as false",
		undefined,
		undefined,
	)

	console.log("Result 2:", res2.content[0].text)
	if (capturedHunks.length === 1 && capturedHunks[0].lines.some((l: string) => l.includes("off"))) {
		const hasLine1Deletion = capturedHunks.some((h: any) => h.lines.some((l: string) => l.includes("from __future__ import annotations")))
		if (!hasLine1Deletion) {
			console.log("✅ Test 2 PASSED: Successfully anchored to def get_debug_flag without line numbers! Line 1 untouched.")
		} else {
			console.error("❌ Test 2 FAILED: Diff touched line 1!")
		}
	} else {
		console.error("❌ Test 2 FAILED: Auto-anchoring did not produce 1 clean hunk.")
	}

	// ----------------------------------------------------
	// Test 3: Catastrophic Deletion Guard (Snippet with no match and no line numbers)
	// ----------------------------------------------------
	console.log("\n--- Test 3: Catastrophic Deletion Guard ---")
	const badSnippet = `def non_existent_dummy_func():\n    return 42`
	const res3 = await mcpAny.handleProposeDiff(
		helpersRel,
		badSnippet,
		"Bad snippet",
		undefined,
		undefined,
	)

	console.log("Result 3:", res3.content[0].text)
	if (res3.isError && res3.content[0].text.includes("Safety Rejection")) {
		console.log("✅ Test 3 PASSED: Catastrophic Deletion Guard prevented full-file wipeout!")
	} else {
		console.error("❌ Test 3 FAILED: Guard failed to reject destructive edit.")
	}
}

run().catch(console.error)
