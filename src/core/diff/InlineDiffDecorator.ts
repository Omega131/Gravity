import * as vscode from "vscode"
import * as diff from "diff"
import * as path from "path"
import { ProposedDiffReview } from "./HunkReviewManager"

export class InlineDiffDecorator {
	private addedDecorationType: vscode.TextEditorDecorationType
	private removedDecorationType: vscode.TextEditorDecorationType
	private activeReview?: {
		review: ProposedDiffReview
		doc: vscode.TextDocument
		editor: vscode.TextEditor
		originalContent: string
		proposedContent: string
		listener: vscode.Disposable
		statusBarItem: vscode.StatusBarItem
	}

	constructor() {
		this.addedDecorationType = vscode.window.createTextEditorDecorationType({
			isWholeLine: true,
			backgroundColor: "rgba(46, 160, 67, 0.25)",
			overviewRulerColor: "#2ea44f",
			overviewRulerLane: vscode.OverviewRulerLane.Full,
			border: "1px solid rgba(46, 160, 67, 0.4)",
			before: {
				contentText: "+ ",
				color: "#2ea44f",
				fontWeight: "bold",
				margin: "0 6px 0 0",
			},
		})

		this.removedDecorationType = vscode.window.createTextEditorDecorationType({
			isWholeLine: true,
			backgroundColor: "rgba(248, 81, 73, 0.25)",
			overviewRulerColor: "#f85149",
			overviewRulerLane: vscode.OverviewRulerLane.Full,
			border: "1px solid rgba(248, 81, 73, 0.4)",
			textDecoration: "line-through",
			before: {
				contentText: "- ",
				color: "#f85149",
				fontWeight: "bold",
				margin: "0 6px 0 0",
			},
		})
	}

	/**
	 * Render inline diff highlighting (+ in green, - in red) directly in the active editor.
	 */
	async showInlineDiff(
		review: ProposedDiffReview,
		cwd: string,
	): Promise<vscode.TextEditor | undefined> {
		// Clean up any previous diff decoration
		await this.clearCurrentDiff(false)

		const effectiveCwd = cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ""
		const fullPath = path.isAbsolute(review.filePath) ? review.filePath : path.resolve(effectiveCwd, review.filePath)
		const doc = await vscode.workspace.openTextDocument(fullPath)
		const editor = await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: false })

		// Compute line-by-line diff
		const diffs = diff.diffLines(review.originalContent, review.proposedContent)
		const previewLines: string[] = []
		const addedRanges: vscode.Range[] = []
		const removedRanges: vscode.Range[] = []

		let lineIdx = 0
		for (const part of diffs) {
			const rawLines = part.value.split("\n")
			if (rawLines.length > 1 && rawLines[rawLines.length - 1] === "") {
				rawLines.pop()
			}
			for (const line of rawLines) {
				if (part.added) {
					addedRanges.push(new vscode.Range(lineIdx, 0, lineIdx, line.length))
				} else if (part.removed) {
					removedRanges.push(new vscode.Range(lineIdx, 0, lineIdx, line.length))
				}
				previewLines.push(line)
				lineIdx++
			}
		}

		const isCRLF = review.originalContent.includes("\r\n")
		let previewText = previewLines.join(isCRLF ? "\r\n" : "\n")
		if (review.originalContent.endsWith("\n") && !previewText.endsWith("\n")) {
			previewText += isCRLF ? "\r\n" : "\n"
		}

		// Replace document content with preview text
		const edit = new vscode.WorkspaceEdit()
		const lastLine = doc.lineCount > 0 ? doc.lineAt(doc.lineCount - 1) : null
		const fullRange = lastLine
			? new vscode.Range(0, 0, lastLine.lineNumber, lastLine.text.length)
			: new vscode.Range(0, 0, 0, 0)
		edit.replace(doc.uri, fullRange, previewText)
		await vscode.workspace.applyEdit(edit)

		// Set decorations across all editors viewing this document
		const applyDecorations = (targetEd: vscode.TextEditor) => {
			if (targetEd.document.uri.fsPath === doc.uri.fsPath) {
				targetEd.setDecorations(this.addedDecorationType, addedRanges)
				targetEd.setDecorations(this.removedDecorationType, removedRanges)
			}
		}

		for (const ed of vscode.window.visibleTextEditors) {
			applyDecorations(ed)
		}
		applyDecorations(editor)

		setTimeout(() => {
			for (const ed of vscode.window.visibleTextEditors) {
				applyDecorations(ed)
			}
			applyDecorations(editor)
		}, 80)

		// Scroll directly to the first diff location and place cursor
		const firstDiff = addedRanges[0] || removedRanges[0]
		if (firstDiff) {
			editor.revealRange(firstDiff, vscode.TextEditorRevealType.InCenter)
			editor.selection = new vscode.Selection(firstDiff.start, firstDiff.start)
		}

		// Persistent re-application if active editor tab toggles
		const listener = vscode.window.onDidChangeActiveTextEditor((activeEd) => {
			if (activeEd) {
				applyDecorations(activeEd)
			}
		})

		// Add status bar indicator
		const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000)
		statusBarItem.text = `$(git-compare) Gravity Diff: ${path.basename(review.filePath)} (+${addedRanges.length}/-${removedRanges.length})`
		statusBarItem.tooltip = "Click to View Side-by-Side Diff"
		statusBarItem.command = "gravity.viewActiveDiff"
		statusBarItem.show()

		this.activeReview = {
			review,
			doc,
			editor,
			originalContent: review.originalContent,
			proposedContent: review.proposedContent,
			listener,
			statusBarItem,
		}

		return editor
	}

	/**
	 * Finalize the review decision: apply proposed changes if approved, or revert if rejected.
	 */
	async finalize(approved: boolean): Promise<void> {
		if (!this.activeReview) {
			return
		}

		const { doc, editor, originalContent, proposedContent, listener, statusBarItem } = this.activeReview

		listener.dispose()
		statusBarItem.dispose()

		// Clear decorations
		for (const ed of vscode.window.visibleTextEditors) {
			if (ed.document.uri.fsPath === doc.uri.fsPath) {
				try {
					ed.setDecorations(this.addedDecorationType, [])
					ed.setDecorations(this.removedDecorationType, [])
				} catch {}
			}
		}

		// Apply final content to document
		const targetContent = approved ? proposedContent : originalContent
		const edit = new vscode.WorkspaceEdit()
		const lastLine = doc.lineCount > 0 ? doc.lineAt(doc.lineCount - 1) : null
		const fullRange = lastLine
			? new vscode.Range(0, 0, lastLine.lineNumber, lastLine.text.length)
			: new vscode.Range(0, 0, 0, 0)
		edit.replace(doc.uri, fullRange, targetContent)
		await vscode.workspace.applyEdit(edit)
		await doc.save()

		this.activeReview = undefined
	}

	async clearCurrentDiff(revertToOriginal = true): Promise<void> {
		if (this.activeReview) {
			await this.finalize(!revertToOriginal)
		}
	}

	getActiveReview() {
		return this.activeReview?.review
	}

	dispose() {
		this.addedDecorationType.dispose()
		this.removedDecorationType.dispose()
		if (this.activeReview) {
			this.activeReview.listener.dispose()
			this.activeReview.statusBarItem.dispose()
		}
	}
}
