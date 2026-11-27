import * as diff from "diff"
import * as path from "path"
import * as fs from "fs/promises"
import { fileExistsAtPath, createDirectoriesForFile } from "../../utils/fs"
import { ChangeLedger } from "./ChangeLedger"

export interface DiffHunkInfo {
	index: number
	oldStart: number
	oldLines: number
	newStart: number
	newLines: number
	lines: string[]
	header: string
	accepted?: boolean
}

export interface ProposedDiffReview {
	filePath: string
	explanation: string
	originalContent: string
	proposedContent: string
	hunks: DiffHunkInfo[]
	isNewFile: boolean
}

export type HunkApprovalResult =
	| boolean
	| boolean[]
	| { approved: boolean; feedback?: string }

export type HunkApprovalCallback = (review: ProposedDiffReview) => Promise<HunkApprovalResult>

export class HunkReviewManager {
	private approvalCallback?: HunkApprovalCallback

	constructor(
		private cwd: string,
		private changeLedger: ChangeLedger,
	) {}

	/**
	 * Register a callback to prompt the user (or webview UI) for per-hunk decisions.
	 */
	setApprovalCallback(callback: HunkApprovalCallback) {
		this.approvalCallback = callback
	}

	/**
	 * Propose a diff for a file, split it into hunks, request review, and apply approved hunks.
	 * Returns a summary message for the agent harness.
	 */
	async proposeAndReviewDiff(
		filePath: string,
		proposedContent: string,
		explanation: string,
	): Promise<{ success: boolean; message: string; appliedHunksCount: number }> {
		const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath)
		const relPath = path.relative(this.cwd, fullPath)
		const exists = await fileExistsAtPath(fullPath)
		const rawOriginal = exists ? await fs.readFile(fullPath, "utf-8") : ""
		const isCRLF = rawOriginal.includes("\r\n")
		const originalContent = rawOriginal.replace(/\r\n/g, "\n")
		const normalizedProposed = proposedContent.replace(/\r\n/g, "\n")

		const patch = diff.structuredPatch(relPath, relPath, originalContent, normalizedProposed)

		if (!patch.hunks || patch.hunks.length === 0) {
			return {
				success: true,
				message: `No changes detected for ${relPath}.`,
				appliedHunksCount: 0,
			}
		}

		const hunksInfo: DiffHunkInfo[] = patch.hunks.map((h, i) => ({
			index: i,
			oldStart: h.oldStart,
			oldLines: h.oldLines,
			newStart: h.newStart,
			newLines: h.newLines,
			lines: h.lines,
			header: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`,
		}))

		const review: ProposedDiffReview = {
			filePath: relPath,
			explanation,
			originalContent,
			proposedContent,
			hunks: hunksInfo,
			isNewFile: !exists,
		}

		// Await user review decision (either boolean for accept-all/reject-all, boolean[] per-hunk, or object with feedback)
		let userFeedback = ""
		let decisions: boolean[] = []
		if (this.approvalCallback) {
			const res = await this.approvalCallback(review)
			if (typeof res === "boolean") {
				decisions = hunksInfo.map(() => res)
			} else if (Array.isArray(res)) {
				decisions = res
			} else if (res && typeof res === "object") {
				decisions = hunksInfo.map(() => res.approved)
				if (res.feedback) {
					userFeedback = res.feedback
				}
			}
		} else {
			// Default to accept all if no UI hook is registered
			decisions = hunksInfo.map(() => true)
		}

		const approvedHunks = patch.hunks.filter((_, idx) => decisions[idx])
		const approvedCount = approvedHunks.length

		if (approvedCount === 0) {
			const rejectMsg = userFeedback
				? `User requested changes / alternative for ${relPath}: "${userFeedback}". Please revise your implementation according to this user feedback and propose an updated diff.`
				: `User rejected all changes for ${relPath}.`
			return {
				success: false,
				message: rejectMsg,
				appliedHunksCount: 0,
			}
		}

		let finalContent: string
		if (approvedCount === patch.hunks.length) {
			finalContent = normalizedProposed
		} else {
			try {
				const partialPatch = { ...patch, hunks: approvedHunks }
				const applied = diff.applyPatch(originalContent, partialPatch)
				if (typeof applied !== "string") {
					return {
						success: false,
						message: `Failed to merge partial hunks cleanly into ${relPath}.`,
						appliedHunksCount: 0,
					}
				}
				finalContent = applied
			} catch (err: any) {
				return {
					success: false,
					message: `Failed to merge partial hunks cleanly into ${relPath}: ${err.message}`,
					appliedHunksCount: 0,
				}
			}
		}

		if (isCRLF) {
			finalContent = finalContent.replace(/\n/g, "\r\n")
		}

		// Ensure directory exists
		await createDirectoriesForFile(fullPath)

		// Record in ChangeLedger for undo capability
		await this.changeLedger.recordChange(fullPath, finalContent, explanation)

		// Safely write to disk
		await fs.writeFile(fullPath, finalContent, "utf-8")

		return {
			success: true,
			message: `Successfully applied ${approvedCount} of ${patch.hunks.length} hunks to ${relPath}.`,
			appliedHunksCount: approvedCount,
		}
	}
}
