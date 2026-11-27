import * as vscode from "vscode"
import * as path from "path"
import { TrueForgeClient } from "../trueforge/TrueForgeClient"
import { HunkReviewManager, ProposedDiffReview } from "../diff/HunkReviewManager"
import { InlineDiffDecorator } from "../diff/InlineDiffDecorator"

export class InlineEditController {
	private inlineDiffDecorator: InlineDiffDecorator

	constructor(
		private trueForgeClient: TrueForgeClient,
		private hunkReviewManager: HunkReviewManager,
		inlineDiffDecorator?: InlineDiffDecorator,
	) {
		this.inlineDiffDecorator = inlineDiffDecorator || new InlineDiffDecorator()
	}

	/**
	 * Register the inline edit command with VS Code.
	 */
	register(context: vscode.ExtensionContext) {
		const disposable = vscode.commands.registerCommand("gravity.inlineEdit", async () => {
			await this.triggerInlineEdit()
		})
		context.subscriptions.push(disposable)
	}

	/**
	 * Intelligently resolve the code context to edit.
	 * If user selects a partial line, just the function signature, or places cursor inside a function,
	 * automatically expands to the entire enclosing function block so the model receives complete code.
	 */
	private resolveCodeBlock(
		doc: vscode.TextDocument,
		selection: vscode.Selection,
	): { startLine: number; endLine: number; codeSnippet: string } {
		const selectedText = doc.getText(selection)
		const startLine0 = selection.start.line
		const endLine0 = selection.end.line
		const totalLines = doc.lineCount
		const selectedLineCount = endLine0 - startLine0 + 1

		// If user selected a large explicit multi-line block (> 15 lines), respect explicit selection
		if (!selection.isEmpty && selectedText.trim() && selectedLineCount > 15) {
			return {
				startLine: startLine0 + 1,
				endLine: endLine0 + 1,
				codeSnippet: selectedText,
			}
		}

		// Otherwise, attempt to detect enclosing function/class definition
		const currentLine0 = selection.active.line
		let fnStart0 = -1
		let fnIndent = 0

		// Scan upward to find enclosing def / class / function
		for (let i = currentLine0; i >= 0 && i >= currentLine0 - 80; i--) {
			const lineText = doc.lineAt(i).text
			const match = lineText.match(/^(\s*)(def|class|async\s+def|function)\s+([a-zA-Z0-9_]+)/)
			if (match) {
				fnStart0 = i
				fnIndent = match[1].length
				break
			}
		}

		if (fnStart0 !== -1) {
			// Scan downward to find the end of this function/class body
			let fnEnd0 = fnStart0
			for (let j = fnStart0 + 1; j < totalLines; j++) {
				const lineText = doc.lineAt(j).text
				if (!lineText.trim()) {
					// Blank line within function; keep tracking
					continue
				}
				const indent = lineText.match(/^(\s*)/)?.[1]?.length || 0
				if (indent <= fnIndent) {
					// Reached next declaration or outer scope; function ends before this line
					break
				}
				fnEnd0 = j
			}

			// If selection is within or immediately adjacent to this function, expand to encompass it
			if (startLine0 >= fnStart0 && startLine0 <= fnEnd0 + 2) {
				const range = new vscode.Range(fnStart0, 0, fnEnd0, doc.lineAt(fnEnd0).text.length)
				return {
					startLine: fnStart0 + 1,
					endLine: fnEnd0 + 1,
					codeSnippet: doc.getText(range),
				}
			}
		}

		// Fallback: if selection is empty, use surrounding 10 lines
		if (selection.isEmpty || !selectedText.trim()) {
			const blockStart = Math.max(0, currentLine0 - 5)
			const blockEnd = Math.min(totalLines - 1, currentLine0 + 10)
			const range = new vscode.Range(blockStart, 0, blockEnd, doc.lineAt(blockEnd).text.length)
			return {
				startLine: blockStart + 1,
				endLine: blockEnd + 1,
				codeSnippet: doc.getText(range),
			}
		}

		// Default: return user selection
		return {
			startLine: startLine0 + 1,
			endLine: endLine0 + 1,
			codeSnippet: selectedText,
		}
	}

	/**
	 * Main execution flow for Inline Edit (Mandatory Capability #1 / Task A).
	 */
	async triggerInlineEdit(): Promise<void> {
		const editor = vscode.window.activeTextEditor
		if (!editor) {
			vscode.window.showWarningMessage("Gravity: No active editor found for inline edit.")
			return
		}

		const filePath = editor.document.uri.fsPath
		const { startLine, endLine, codeSnippet } = this.resolveCodeBlock(editor.document, editor.selection)

		const instruction = await vscode.window.showInputBox({
			title: "Gravity: Inline Edit",
			prompt: "Describe instructions to edit selected code",
			placeHolder: "e.g. Treat the values 'off' and 'n' as false as well, case-insensitively...",
		})

		if (!instruction) {return} // user dismissed

		// Formulate the prompt for TrueForge
		const prompt = `INLINE EDIT REQUEST:
Target File: ${filePath}
Target Lines: ${startLine} to ${endLine}
Current Code (lines ${startLine}-${endLine}):
\`\`\`
${codeSnippet}
\`\`\`

User Instruction:
${instruction}

CRITICAL EXECUTION INSTRUCTIONS:
1. The code snippet for lines ${startLine} to ${endLine} is already provided above. Do NOT call read_file.
2. Directly call the propose_diff tool with:
   - path: "${filePath}"
   - start_line: ${startLine}
   - end_line: ${endLine}
   - new_content: the complete updated code snippet replacing lines ${startLine} to ${endLine}
   - explanation: clear explanation of changes made to satisfy the user instruction`

		await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Notification,
				title: "Gravity: Processing inline edit with TrueForge...",
				cancellable: true,
			},
			async (progress, token) => {
				token.onCancellationRequested(async () => {
					await this.trueForgeClient.cancelCurrentSession()
				})

				try {
					const sessionId = await this.trueForgeClient.createSession("gravity")
					await this.trueForgeClient.executeTurnStream(sessionId, prompt, {
						onToken: (tok) => {
							progress.report({ message: tok.slice(0, 50) })
						},
						onStatusUpdate: (status) => {
							progress.report({ message: status })
						},
					})
				} catch (err: any) {
					vscode.window.showErrorMessage(`Gravity Inline Edit error: ${err.message}`)
				}
			},
		)
	}

	/**
	 * Setup interactive in-editor per-hunk diff review prompt.
	 */
	setupHunkReviewHook(cwd: string = "") {
		this.hunkReviewManager.setApprovalCallback(async (review: ProposedDiffReview) => {
			const effectiveCwd = cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ""

			// 1. Render in-editor inline diff highlighting (+ in green, - in red) on the snippet itself!
			try {
				await this.inlineDiffDecorator.showInlineDiff(review, effectiveCwd)
			} catch (err: any) {
				console.warn("[InlineEditController] Could not show inline diff:", err.message)
			}

			const openSideBySideDiff = async () => {
				try {
					const doc = await vscode.workspace.openTextDocument(review.filePath)
					const proposedDoc = await vscode.workspace.openTextDocument({
						content: review.proposedContent,
						language: doc.languageId,
					})
					await vscode.commands.executeCommand(
						"vscode.diff",
						doc.uri,
						proposedDoc.uri,
						`Gravity Inline Diff: ${review.filePath}`,
					)
				} catch (err: any) {
					console.warn("Could not open diff view:", err.message)
				}
			}

			// Non-modal notification (gentle toast, zero blocking OS modals)
			let approved = false
			if (review.hunks.length === 1) {
				const choice = await vscode.window.showInformationMessage(
					`Gravity Proposed Diff for ${review.filePath}: ${review.explanation}`,
					"Accept Hunk",
					"Reject Hunk",
					"View Diff",
				)

				if (choice === "View Diff") {
					await openSideBySideDiff()
					const followUp = await vscode.window.showInformationMessage(
						`Accept changes to ${review.filePath}?`,
						"Accept Hunk",
						"Reject Hunk",
					)
					approved = followUp === "Accept Hunk"
				} else {
					approved = choice === "Accept Hunk"
				}
			} else {
				// Multi-hunk diff review
				const choice = await vscode.window.showInformationMessage(
					`Gravity: ${review.hunks.length} hunks proposed for ${review.filePath}. Review and accept?`,
					"Accept All Hunks",
					"View Diff",
					"Reject All",
				)

				if (choice === "View Diff") {
					await openSideBySideDiff()
					const followUp = await vscode.window.showInformationMessage(
						`Accept all ${review.hunks.length} hunks for ${review.filePath}?`,
						"Accept All Hunks",
						"Reject All",
					)
					approved = followUp === "Accept All Hunks"
				} else {
					approved = choice === "Accept All Hunks"
				}
			}

			// Finalize in-editor decorations: save if approved, revert if rejected!
			await this.inlineDiffDecorator.finalize(approved)
			return approved
		})
	}
}
