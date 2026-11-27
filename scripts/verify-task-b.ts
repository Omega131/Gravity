import * as path from "path"
import * as fs from "fs/promises"
import { execSync } from "child_process"
import { ChangeLedger } from "../src/core/diff/ChangeLedger"
import { HunkReviewManager } from "../src/core/diff/HunkReviewManager"
import { ContextAssemblyEngine } from "../src/core/context/ContextAssemblyEngine"

function runCmd(cmd: string, cwd?: string): string {
	try {
		return execSync(cmd, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] })
	} catch (err: any) {
		return err.stdout ? err.stdout.toString() : err.message
	}
}

async function verifyTaskB() {
	const flaskCwd = "D:/Projects/flask"
	console.log("=== Verifying Task B (Agent Mode Unprompted Multi-File Edit) ===")

	// 1. Test Context Assembly Unprompted Discovery
	const contextEngine = new ContextAssemblyEngine(flaskCwd)
	const userPrompt = "Add a new CLI command flask config to show the application config with an optional --filter option. Include unit tests and update documentation."

	console.log("[1] Testing ContextAssemblyEngine unprompted discovery...")
	const assembled = await contextEngine.assembleContext(userPrompt)
	console.log("Assembled Rationale Summary:\n" + assembled.rationaleSummary)

	const discoveredPaths = assembled.items.map((it) => it.filePath)
	console.log("Discovered files:", discoveredPaths)

	const hasCli = discoveredPaths.some((p) => p.includes("cli.py"))
	const hasTestCli = discoveredPaths.some((p) => p.includes("test_cli.py"))
	const hasDocsCli = discoveredPaths.some((p) => p.includes("cli.rst"))

	console.log("Discovered src/flask/cli.py?:", hasCli ? "✅ YES" : "❌ NO")
	console.log("Discovered tests/test_cli.py?:", hasTestCli ? "✅ YES" : "❌ NO")
	console.log("Discovered docs/cli.rst?:", hasDocsCli ? "✅ YES" : "❌ NO")

	// 2. Diff Safety & Multi-File Application
	const ledger = new ChangeLedger(flaskCwd)
	const manager = new HunkReviewManager(flaskCwd, ledger)
	manager.setApprovalCallback(async () => true) // Auto-approve for test

	// File 1: src/flask/cli.py
	const cliFile = "src/flask/cli.py"
	const cliOriginal = await fs.readFile(path.resolve(flaskCwd, cliFile), "utf-8")
	const cliAddition = `

@click.command("config", short_help="Show configuration values.")
@click.option("--filter", "filter_key", help="Filter configuration keys by substring.")
@with_appcontext
def config_command(filter_key: str | None) -> None:
    """Show configuration values for the current application."""
    for key, value in sorted(current_app.config.items()):
        if not filter_key or filter_key.lower() in key.lower():
            click.echo(f"{key}: {value}")


cli.add_command(config_command)
`
	const cliProposed = cliOriginal + cliAddition
	const resCli = await manager.proposeAndReviewDiff(cliFile, cliProposed, "Add flask config CLI command")
	console.log("[2a] Edit src/flask/cli.py result:", resCli.success ? "✅ APPLIED" : "❌ FAILED")

	// File 2: tests/test_cli.py
	const testFile = "tests/test_cli.py"
	const testOriginal = await fs.readFile(path.resolve(flaskCwd, testFile), "utf-8")
	const testAddition = `


def test_config_command(app, runner):
    from flask.cli import cli
    obj = ScriptInfo(create_app=lambda: app)
    result = runner.invoke(cli, ["config"], obj=obj)
    assert result.exit_code == 0
    assert "TESTING" in result.output


def test_config_command_filter(app, runner):
    from flask.cli import cli
    obj = ScriptInfo(create_app=lambda: app)
    result = runner.invoke(cli, ["config", "--filter", "test"], obj=obj)
    assert result.exit_code == 0
    assert "TESTING" in result.output
`
	const testProposed = testOriginal + testAddition;
	const resTest = await manager.proposeAndReviewDiff(testFile, testProposed, "Add unit tests for flask config command");
	console.log("[2b] Edit tests/test_cli.py result:", resTest.success ? "✅ APPLIED" : "❌ FAILED");

	// File 3: docs/cli.rst
	const docsFile = "docs/cli.rst"
	const docsOriginal = await fs.readFile(path.resolve(flaskCwd, docsFile), "utf-8")
	const docsAddition =
		"\n\nShow Configuration\n------------------\n\nTo inspect the application's configuration values, use the ``config`` command::\n\n    $ flask config\n    $ flask config --filter secret\n"
	const docsProposed = docsOriginal + docsAddition
	const resDocs = await manager.proposeAndReviewDiff(docsFile, docsProposed, "Document flask config CLI command")
	console.log("[2c] Edit docs/cli.rst result:", resDocs.success ? "✅ APPLIED" : "❌ FAILED")

	// 3. Verify git status shows 3 modified files
	const statusBeforeUndo = runCmd("git status --porcelain", flaskCwd)
	console.log("[3] Git status before undo (3 files expected):\n" + statusBeforeUndo.trim())
	const dirtyCount = statusBeforeUndo.trim().split("\n").filter(Boolean).length
	console.log(`Dirty files count: ${dirtyCount}`, dirtyCount === 3 ? "✅ PASS (3 files)" : "❌ FAIL")

	// 4. Run pytest on the new unit test
	console.log("[4] Executing pytest tests/test_cli.py -k test_config_command...")
	const pytestOut = runCmd("python -m pytest tests/test_cli.py -k test_config_command -q", flaskCwd)
	console.log("Pytest output:\n" + pytestOut.trim())
	console.log("Test execution:", pytestOut.includes("passed") ? "✅ PASS" : "❌ FAIL")

	// 5. Test Atomic Rollback via ChangeLedger
	console.log("[5] Performing atomic rollback of all 3 changes via ChangeLedger...")
	await ledger.undoLastChange() // undo docs
	await ledger.undoLastChange() // undo tests
	await ledger.undoLastChange() // undo cli

	const statusAfterUndo = runCmd("git status --porcelain", flaskCwd)
	console.log("[6] Git status after undo:\n" + (statusAfterUndo.trim() || "(Clean 0 dirty files)"))
	console.log("Task B Atomic Rollback Status:", statusAfterUndo.trim() === "" ? "✅ PERFECT 0 DIRTY FILES" : "❌ FAILED")
}

verifyTaskB().catch(console.error)
