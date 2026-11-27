import * as assert from "assert"
import { describe, it, beforeEach, afterEach } from "node:test"
import * as fs from "fs/promises"
import * as path from "path"
import * as os from "os"
import { ChangeLedger } from "./ChangeLedger"

describe("ChangeLedger", () => {
	let tempDir: string

	beforeEach(async () => {
		tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "gravity-ledger-test-"))
	})

	afterEach(async () => {
		await fs.rm(tempDir, { recursive: true, force: true })
	})

	it("records file modifications and rolls them back on undo", async () => {
		const ledger = new ChangeLedger(tempDir)
		const filePath = path.join(tempDir, "sample.txt")

		// Create initial file
		await fs.writeFile(filePath, "original content\n", "utf-8")

		// Record and apply change
		await ledger.recordChange(filePath, "modified content\n", "Update sample.txt")
		await fs.writeFile(filePath, "modified content\n", "utf-8")

		let content = await fs.readFile(filePath, "utf-8")
		assert.strictEqual(content, "modified content\n")

		// Undo change
		const undone = await ledger.undoLastChange()
		assert.ok(undone)
		assert.strictEqual(undone.filePath, filePath)

		content = await fs.readFile(filePath, "utf-8")
		assert.strictEqual(content, "original content\n")
	})

	it("removes newly created files on undo", async () => {
		const ledger = new ChangeLedger(tempDir)
		const filePath = path.join(tempDir, "newfile.txt")

		// Record change for non-existing file
		await ledger.recordChange(filePath, "fresh content", "Created new file")
		await fs.writeFile(filePath, "fresh content", "utf-8")

		assert.strictEqual(await fs.readFile(filePath, "utf-8"), "fresh content")

		// Undo
		await ledger.undoLastChange()
		try {
			await fs.access(filePath)
			assert.fail("File should have been deleted on undo")
		} catch {
			// Success: file was removed
		}
	})
})
