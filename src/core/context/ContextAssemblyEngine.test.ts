import * as assert from "assert"
import { describe, it, beforeEach, afterEach } from "node:test"
import * as fs from "fs/promises"
import * as path from "path"
import * as os from "os"
import { ContextAssemblyEngine } from "./ContextAssemblyEngine"

describe("ContextAssemblyEngine", () => {
	let tempDir: string

	beforeEach(async () => {
		tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "gravity-context-test-"))
	})

	afterEach(async () => {
		await fs.rm(tempDir, { recursive: true, force: true })
	})

	it("retrieves explicitly mentioned files via @-mention", async () => {
		const helperPath = path.join(tempDir, "helpers.py")
		await fs.writeFile(helperPath, "def helper(): pass\n", "utf-8")

		const engine = new ContextAssemblyEngine(tempDir, 5000)
		const prompt = "Please check @helpers.py and update it."

		const result = await engine.assembleContext(prompt)
		assert.strictEqual(result.items.length, 1)
		assert.strictEqual(result.items[0].filePath, "helpers.py")
		assert.strictEqual(result.items[0].isExplicitMention, true)
		assert.ok(result.rationaleSummary.includes("helpers.py"))
	})

	it("automatically discovers unprompted files matching technical keywords (Task B)", async () => {
		// Setup mock flask directory structure
		const srcDir = path.join(tempDir, "src", "flask")
		const testsDir = path.join(tempDir, "tests")
		const docsDir = path.join(tempDir, "docs")
		await fs.mkdir(srcDir, { recursive: true })
		await fs.mkdir(testsDir, { recursive: true })
		await fs.mkdir(docsDir, { recursive: true })

		await fs.writeFile(path.join(srcDir, "cli.py"), "# Flask CLI group\ndef cli(): pass\n", "utf-8")
		await fs.writeFile(path.join(testsDir, "test_cli.py"), "# CLI tests\ndef test_cli(): pass\n", "utf-8")
		await fs.writeFile(path.join(docsDir, "cli.rst"), "CLI Documentation\n", "utf-8")
		await fs.writeFile(path.join(srcDir, "unrelated.py"), "# Unrelated\n", "utf-8")

		const engine = new ContextAssemblyEngine(tempDir, 10000)
		const prompt = "Add a new built-in CLI command flask config that prints the loaded configuration as JSON."

		const result = await engine.assembleContext(prompt)
		const retrievedPaths = result.items.map((it) => it.filePath.replace(/\\/g, "/"))

		assert.ok(retrievedPaths.some((p) => p.includes("cli.py")), "Should retrieve cli.py")
		assert.ok(retrievedPaths.some((p) => p.includes("test_cli.py")), "Should retrieve test_cli.py")
		assert.ok(result.rationaleSummary.includes("Rationale"), "Should provide rationale summary")
	})
})
