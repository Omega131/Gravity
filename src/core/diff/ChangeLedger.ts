import * as fs from "fs/promises"
import * as path from "path"
import { execSync } from "child_process"
import { fileExistsAtPath, createDirectoriesForFile } from "../../utils/fs"

export interface ChangeRecord {
	id: string
	timestamp: number
	filePath: string
	previousContent: string | null // null if file didn't exist before
	appliedContent: string
	explanation: string
}

/**
 * ChangeLedger tracks all file modifications made by the agent
 * and provides atomic undo capabilities to satisfy Diff Safety (B2).
 * Persists history to disk (.gravity/change-ledger.json) so undo survives window reloads.
 */
export class ChangeLedger {
	private history: ChangeRecord[] = []
	private redoStack: ChangeRecord[] = []
	private ledgerPath: string

	constructor(private cwd: string) {
		this.ledgerPath = path.resolve(this.cwd, ".gravity", "change-ledger.json")
		this.loadFromDisk().catch(() => {})
	}

	private async loadFromDisk(): Promise<void> {
		try {
			if (await fileExistsAtPath(this.ledgerPath)) {
				const content = await fs.readFile(this.ledgerPath, "utf-8")
				const parsed = JSON.parse(content)
				if (Array.isArray(parsed)) {
					this.history = parsed
				}
			}
		} catch {
			// Ignore disk read errors
		}
	}

	private async saveToDisk(): Promise<void> {
		try {
			await createDirectoriesForFile(this.ledgerPath)
			await fs.writeFile(this.ledgerPath, JSON.stringify(this.history, null, 2), "utf-8")
		} catch {
			// Ignore disk write errors
		}
	}

	/**
	 * Record a change before modifying the disk.
	 */
	async recordChange(filePath: string, appliedContent: string, explanation: string): Promise<ChangeRecord> {
		await this.loadFromDisk()
		const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath)
		let previousContent: string | null = null

		if (await fileExistsAtPath(fullPath)) {
			previousContent = await fs.readFile(fullPath, "utf-8")
		}

		const record: ChangeRecord = {
			id: `chg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
			timestamp: Date.now(),
			filePath: fullPath,
			previousContent,
			appliedContent,
			explanation,
		}

		this.history.push(record)
		this.redoStack = [] // clear redo on new change
		await this.saveToDisk()
		return record
	}

	/**
	 * Revert the last applied change.
	 * If in-memory ledger was reset due to a window reload, falls back to Git tracking
	 * to ensure zero dirty files.
	 */
	async undoLastChange(): Promise<ChangeRecord | null> {
		await this.loadFromDisk()

		// 1. Primary: Revert using recorded ledger
		if (this.history.length > 0) {
			const lastRecord = this.history.pop()!

			if (lastRecord.previousContent === null) {
				// File was created by this change; delete it on undo
				if (await fileExistsAtPath(lastRecord.filePath)) {
					await fs.unlink(lastRecord.filePath)
				}
			} else {
				// Restore previous content
				await fs.writeFile(lastRecord.filePath, lastRecord.previousContent, "utf-8")
			}

			this.redoStack.push(lastRecord)
			await this.saveToDisk()
			return lastRecord
		}

		// 2. Resilience Fallback: If ledger was cleared by window reload, check Git working tree
		try {
			const gitStatusOutput = execSync("git status --porcelain", {
				cwd: this.cwd,
				encoding: "utf-8",
				stdio: ["pipe", "pipe", "pipe"],
			}).trim()

			if (gitStatusOutput) {
				const lines = gitStatusOutput.split("\n").filter((l) => l.trim().length > 0)
				// Find the last modified file
				const lastLine = lines[lines.length - 1]
				const match = lastLine.match(/^[MADRCU?! ]+\s+(.+)$/)
				if (match) {
					const relFile = match[1].trim()
					const fullFile = path.resolve(this.cwd, relFile)

					// Rollback via git checkout / git restore
					execSync(`git checkout -- "${relFile}"`, {
						cwd: this.cwd,
						stdio: ["pipe", "pipe", "pipe"],
					})

					return {
						id: `git_revert_${Date.now()}`,
						timestamp: Date.now(),
						filePath: fullFile,
						previousContent: null,
						appliedContent: "",
						explanation: `Reverted uncommitted changes in ${relFile} to guarantee clean git status`,
					}
				}
			}
		} catch {
			// Git fallback failed or not a git repository
		}

		return null
	}

	/**
	 * Get all change records for the current session.
	 */
	getHistory(): ChangeRecord[] {
		return [...this.history]
	}

	/**
	 * Clear change history.
	 */
	async clear(): Promise<void> {
		this.history = []
		this.redoStack = []
		try {
			if (await fileExistsAtPath(this.ledgerPath)) {
				await fs.unlink(this.ledgerPath)
			}
		} catch {
			// Ignore
		}
	}
}
