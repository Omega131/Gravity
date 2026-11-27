import * as path from "path"
import * as fs from "fs/promises"
import { execSync } from "child_process"
import { ChangeLedger } from "../src/core/diff/ChangeLedger"
import { HunkReviewManager } from "../src/core/diff/HunkReviewManager"

function runCmd(cmd: string, cwd?: string): string {
	try {
		return execSync(cmd, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] })
	} catch (err: any) {
		return err.stdout ? err.stdout.toString() : err.message
	}
}

async function verify() {
	const flaskCwd = "D:/Projects/flask"
	console.log("=== Verifying Task A & Diff Safety (ChangeLedger & HunkReviewManager) ===")

	const ledger = new ChangeLedger(flaskCwd)
	const manager = new HunkReviewManager(flaskCwd, ledger)

	const helpersPath = "src/flask/helpers.py"
	const fullPath = path.resolve(flaskCwd, helpersPath)
	const original = await fs.readFile(fullPath, "utf-8")

	// Verify initial git status is clean
	const statusInitial = runCmd("git status --porcelain", flaskCwd)
	console.log("[0] Initial git status:", statusInitial.trim() || "(Clean)")

	// Simulate accepted edit
	const proposed = original.replace(
		'return bool(val and val.lower() not in {"0", "false", "no"})',
		'return bool(val and val.lower() not in {"0", "false", "no", "n", "off"})',
	)

	console.log("[1] Proposing hunk to helpers.py via HunkReviewManager...")
	manager.setApprovalCallback(async (review) => {
		console.log(`[ApprovalCallback] Received ${review.hunks.length} hunk(s) for ${review.filePath}`)
		console.log(`[ApprovalCallback] Hunk lines:\n${review.hunks[0].lines.join("\n")}`)
		return true // Approve
	})

	const res = await manager.proposeAndReviewDiff(helpersPath, proposed, "Treat 'off' and 'n' as false")
	console.log("[1] Propose result:", res)

	// Run python verification
	console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='off'...")
	const pyOff = runCmd("python -c \"import os, sys; os.environ['FLASK_DEBUG']='off'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())\"", flaskCwd)
	console.log("FLASK_DEBUG='off' ->", pyOff.trim(), pyOff.trim() === "False" ? "✅ PASS" : "❌ FAIL")

	console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='n'...")
	const pyN = runCmd("python -c \"import os, sys; os.environ['FLASK_DEBUG']='n'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())\"", flaskCwd)
	console.log("FLASK_DEBUG='n' ->", pyN.trim(), pyN.trim() === "False" ? "✅ PASS" : "❌ FAIL")

	console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='1' (should still be True)...")
	const py1 = runCmd("python -c \"import os, sys; os.environ['FLASK_DEBUG']='1'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())\"", flaskCwd)
	console.log("FLASK_DEBUG='1' ->", py1.trim(), py1.trim() === "True" ? "✅ PASS" : "❌ FAIL")

	// Check git status dirty before undo
	const statusBefore = runCmd("git status --porcelain", flaskCwd)
	console.log("[3] Git status before undo (expected 1 dirty file):", statusBefore.trim())

	// Test atomic undo
	console.log("[4] Performing atomic undo via ChangeLedger.undoLastChange()...")
	const undone = await ledger.undoLastChange()
	console.log("Undone record:", undone?.filePath)

	// Check git status dirty after undo
	const statusAfter = runCmd("git status --porcelain", flaskCwd)
	console.log("[5] Git status after undo (expected 0 dirty files):", statusAfter.trim() || "(Clean 0 dirty files)")
	console.log("Atomic Rollback Status:", statusAfter.trim() === "" ? "✅ PERFECT 0 DIRTY FILES" : "❌ FAILED")

	// Re-verify python after undo returns True with 'off'
	const pyReverted = runCmd("python -c \"import os, sys; os.environ['FLASK_DEBUG']='off'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())\"", flaskCwd)
	console.log("Post-undo FLASK_DEBUG='off' ->", pyReverted.trim(), pyReverted.trim() === "True" ? "✅ REVERTED TO ORIGINAL" : "❌ FAILED")
}

verify().catch(console.error)
