import * as assert from "assert"
import { describe, it, beforeEach, afterEach } from "node:test"
import * as fs from "fs/promises"
import * as path from "path"
import * as os from "os"
import { HunkReviewManager } from "./HunkReviewManager"
import { ChangeLedger } from "./ChangeLedger"

describe("HunkReviewManager", () => {
	let tempDir: string
	let ledger: ChangeLedger
	let manager: HunkReviewManager

	beforeEach(async () => {
		tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "gravity-hunk-test-"))
		ledger = new ChangeLedger(tempDir)
		manager = new HunkReviewManager(tempDir, ledger)
	})

	afterEach(async () => {
		await fs.rm(tempDir, { recursive: true, force: true })
	})

	it("applies accepted diff hunks cleanly to a file", async () => {
		const filePath = path.join(tempDir, "test.py")
		const initialCode = "def get_flag():\n    return True\n"
		const updatedCode = "def get_flag():\n    # returns boolean flag\n    return False\n"
		await fs.writeFile(filePath, initialCode, "utf-8")

		manager.setApprovalCallback(async () => true) // Accept all

		const result = await manager.proposeAndReviewDiff(filePath, updatedCode, "Update get_flag")
		assert.strictEqual(result.success, true)
		assert.strictEqual(result.appliedHunksCount, 1)

		const content = await fs.readFile(filePath, "utf-8")
		assert.strictEqual(content, updatedCode)
	})

	it("leaves file unchanged when user rejects hunks", async () => {
		const filePath = path.join(tempDir, "test.py")
		const initialCode = "def original():\n    pass\n"
		const updatedCode = "def original():\n    print('dangerous')\n"
		await fs.writeFile(filePath, initialCode, "utf-8")

		manager.setApprovalCallback(async () => false) // Reject all

		const result = await manager.proposeAndReviewDiff(filePath, updatedCode, "Unwanted change")
		assert.strictEqual(result.success, false)
		assert.strictEqual(result.appliedHunksCount, 0)

		const content = await fs.readFile(filePath, "utf-8")
		assert.strictEqual(content, initialCode)
	})
})
