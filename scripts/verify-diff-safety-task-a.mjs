import * as path from "path";
import * as fs from "fs/promises";
import { execa } from "execa";
import { ChangeLedger } from "../dist/core/diff/ChangeLedger.js";
import { HunkReviewManager } from "../dist/core/diff/HunkReviewManager.js";

async function verify() {
  const flaskCwd = "D:/Projects/flask";
  console.log("=== Verifying Task A & Diff Safety (ChangeLedger & HunkReviewManager) ===");

  const ledger = new ChangeLedger(flaskCwd);
  const manager = new HunkReviewManager(flaskCwd, ledger);

  const helpersPath = "src/flask/helpers.py";
  const fullPath = path.resolve(flaskCwd, helpersPath);
  const original = await fs.readFile(fullPath, "utf-8");

  // Simulate accepted edit
  const proposed = original.replace(
    'return bool(val and val.lower() not in {"0", "false", "no"})',
    'return bool(val and val.lower() not in {"0", "false", "no", "n", "off"})'
  );

  console.log("[1] Proposing hunk to helpers.py...");
  manager.setApprovalCallback(async (review) => {
    console.log(`[ApprovalCallback] Received ${review.hunks.length} hunk(s) for ${review.filePath}`);
    return true; // Approve
  });

  const res = await manager.proposeAndReviewDiff(helpersPath, proposed, "Treat 'off' and 'n' as false");
  console.log("[1] Propose result:", res);

  // Run python verification
  console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='off'...");
  const pyOff = await execa("python", [
    "-c",
    "import os, sys; os.environ['FLASK_DEBUG']='off'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())"
  ]);
  console.log("FLASK_DEBUG='off' ->", pyOff.stdout.trim(), pyOff.stdout.trim() === "False" ? "✅ PASS" : "❌ FAIL");

  console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='n'...");
  const pyN = await execa("python", [
    "-c",
    "import os, sys; os.environ['FLASK_DEBUG']='n'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())"
  ]);
  console.log("FLASK_DEBUG='n' ->", pyN.stdout.trim(), pyN.stdout.trim() === "False" ? "✅ PASS" : "❌ FAIL");

  console.log("[2] Verifying get_debug_flag with FLASK_DEBUG='1' (should still be True)...");
  const py1 = await execa("python", [
    "-c",
    "import os, sys; os.environ['FLASK_DEBUG']='1'; sys.path.insert(0, 'D:/Projects/flask/src'); from flask.helpers import get_debug_flag; print(get_debug_flag())"
  ]);
  console.log("FLASK_DEBUG='1' ->", py1.stdout.trim(), py1.stdout.trim() === "True" ? "✅ PASS" : "❌ FAIL");

  // Check git status dirty before undo
  const statusBefore = await execa("git", ["status", "--porcelain"], { cwd: flaskCwd });
  console.log("[3] Git status before undo (expected 1 dirty file):", statusBefore.stdout.trim());

  // Test atomic undo
  console.log("[4] Performing atomic undo via ChangeLedger.undoLastChange()...");
  const undone = await ledger.undoLastChange();
  console.log("Undone record:", undone?.filePath);

  // Check git status dirty after undo
  const statusAfter = await execa("git", ["status", "--porcelain"], { cwd: flaskCwd });
  console.log("[5] Git status after undo (expected 0 dirty files):", statusAfter.stdout.trim() || "(Clean 0 dirty files)");
  console.log("Atomic Rollback Status:", statusAfter.stdout.trim() === "" ? "✅ PERFECT 0 DIRTY FILES" : "❌ FAILED");
}

verify().catch(console.error);
