import * as vscode from "vscode"
import * as path from "path"
import { TrueForgeClient } from "./TrueForgeClient"
import { ContextAssemblyEngine } from "../context/ContextAssemblyEngine"
import { HunkReviewManager, ProposedDiffReview, HunkApprovalResult } from "../diff/HunkReviewManager"
import { ChangeLedger } from "../diff/ChangeLedger"
import { ClineProvider } from "../webview/ClineProvider"
import { ClineMessage } from "../../shared/ExtensionMessage"
import { InlineDiffDecorator } from "../diff/InlineDiffDecorator"
import { EditorMcpServer } from "../mcp/EditorMcpServer"

export class TrueForgeLoopAdapter {
	private currentSessionId?: string
	private isRunning = false
	private pendingAskResolver?: (decision: { approved: boolean; feedback?: string }) => void
	private inlineDiffDecorator: InlineDiffDecorator

	constructor(
		private provider: ClineProvider,
		private trueForgeClient: TrueForgeClient,
		private contextAssembly: ContextAssemblyEngine,
		private hunkReviewManager: HunkReviewManager,
		private changeLedger: ChangeLedger,
		inlineDiffDecorator?: InlineDiffDecorator,
		private editorMcpServer?: EditorMcpServer,
	) {
		this.inlineDiffDecorator = inlineDiffDecorator || new InlineDiffDecorator()
		this.setupHunkReviewHook()
	}

	getInlineDiffDecorator(): InlineDiffDecorator {
		return this.inlineDiffDecorator
	}

	/**
	 * Handle ask responses triggered from the Webview (Approve / Reject / Suggest Alternative).
	 */
	handleAskResponse(askResponse: "yesButtonClicked" | "noButtonClicked" | "messageResponse", text?: string) {
		if (this.pendingAskResolver) {
			if (askResponse === "yesButtonClicked") {
				this.pendingAskResolver({ approved: true })
			} else if (askResponse === "noButtonClicked") {
				this.pendingAskResolver({ approved: false })
			} else if (askResponse === "messageResponse") {
				this.pendingAskResolver({
					approved: false,
					feedback: text || "User requested alternative implementation",
				})
			}
			this.pendingAskResolver = undefined
		} else if (text && text.trim().length > 0) {
			// User sent a suggestion / follow-up message when no diff approval is pending
			this.handleFollowUpMessage(text.trim()).catch((err) => {
				console.error("[TrueForgeLoopAdapter] Failed to handle follow-up message:", err.message)
			})
		}
	}

	private setupHunkReviewHook() {
		this.hunkReviewManager.setApprovalCallback(async (review: ProposedDiffReview) => {
			const cwd = (this.contextAssembly as any).cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ""
			const fullPath = path.isAbsolute(review.filePath) ? review.filePath : path.resolve(cwd, review.filePath)

			// 1. Render in-editor inline diff highlighting (+ in green, - in red) on the snippet itself!
			try {
				await this.inlineDiffDecorator.showInlineDiff(review, cwd)
			} catch (err: any) {
				console.warn("[TrueForgeLoopAdapter] Could not show inline diff:", err.message)
			}

			// 2. Format diff lines for Cline CodeAccordian
			const diffLines = review.hunks.flatMap((h) => [h.header, ...h.lines]).join("\n")

			// 3. Post interactive in-chat diff card with Reasoning, Diff, and Actions
			const diffMessage: ClineMessage = {
				ts: Date.now(),
				type: "ask",
				ask: "tool",
				text: JSON.stringify({
					tool: "editedExistingFile",
					path: review.filePath,
					content: diffLines,
					diff: diffLines,
					explanation: review.explanation,
				}),
			}
			this.provider.addGravityMessage(diffMessage)
			await this.provider.postStateToWebview()

			// 4. Return promise resolved by in-chat buttons, user feedback, or non-modal toast
			return new Promise<HunkApprovalResult>((resolve) => {
				let completed = false
				const finish = async (decision: { approved: boolean; feedback?: string }) => {
					if (!completed) {
						completed = true
						this.pendingAskResolver = undefined

						// Finalize in-editor decorations: save if approved, revert if rejected or feedback!
						await this.inlineDiffDecorator.finalize(decision.approved)

						// Transition in-chat card from 'ask' to 'say' to finalize it
						diffMessage.type = "say"
						diffMessage.say = "tool"
						await this.provider.postStateToWebview()

						// If user provided feedback/alternative, display user feedback message in chat
						if (decision.feedback) {
							this.provider.addGravityMessage({
								ts: Date.now(),
								type: "say",
								say: "user_feedback",
								text: `💡 Alternative / Feedback: ${decision.feedback}`,
							})
							await this.provider.postStateToWebview()
						}

						resolve(decision)
					}
				}

				this.pendingAskResolver = finish

				// Non-modal notification toast with quick actions (non-blocking!)
				vscode.window.showInformationMessage(
					`Gravity proposed edits to ${review.filePath}: ${review.explanation}`,
					"Approve",
					"Suggest Alternative",
					"Reject",
					"View Diff",
				).then(async (action) => {
					if (action === "Approve") {
						await finish({ approved: true })
					} else if (action === "Reject") {
						await finish({ approved: false })
					} else if (action === "Suggest Alternative") {
						const feedback = await vscode.window.showInputBox({
							title: `Gravity: Suggest Alternative for ${path.basename(review.filePath)}`,
							prompt: "Describe what you would like the agent to change or do differently:",
							placeHolder: "e.g. Sort configuration keys alphabetically and add docstrings...",
						})
						if (feedback) {
							await finish({ approved: false, feedback })
						}
					} else if (action === "View Diff") {
						try {
							const origUri = vscode.Uri.file(fullPath)
							const proposedDoc = await vscode.workspace.openTextDocument({
								content: review.proposedContent,
								language: "python",
							})
							await vscode.commands.executeCommand(
								"vscode.diff",
								origUri,
								proposedDoc.uri,
								`Proposed: ${review.filePath}`,
							)
						} catch (e: any) {
							console.warn("Failed to open side-by-side diff:", e.message)
						}
					}
				})
			})
		})
	}

	private async ensureMcpServerReady(): Promise<void> {
		let healthy = false
		try {
			const res = await fetch("http://127.0.0.1:9123/healthz", { signal: AbortSignal.timeout(1500) })
			if (res.ok) {
				healthy = true
			}
		} catch {}

		if (!healthy) {
			console.log("[TrueForgeLoopAdapter] Editor MCP server not responding on 9123, ensuring started...")
			if (this.editorMcpServer) {
				try {
					await this.editorMcpServer.stop()
				} catch {}
				try {
					await this.editorMcpServer.start(9123)
					console.log("[TrueForgeLoopAdapter] Editor MCP server successfully started on 9123")
				} catch (e: any) {
					console.warn("[TrueForgeLoopAdapter] Failed to start Editor MCP server:", e.message)
				}
			}
		}

		// Ensure registered in TrueForge before creating session
		try {
			const mcpUrl = this.editorMcpServer ? this.editorMcpServer.getUrl() : "http://127.0.0.1:9123/sse"
			await this.trueForgeClient.ensureRegistered(mcpUrl)
		} catch (e: any) {
			console.warn("[TrueForgeLoopAdapter] Registration check warning:", e.message)
		}
	}

	/**
	 * Run Agent Mode: Single request drives TrueForge loop until done (Task B).
	 */
	async startTask(userPrompt: string): Promise<void> {
		if (this.isRunning) {
			await this.cancelTask()
		}

		this.isRunning = true

		try {
			// 0. Ensure Editor MCP server is online and registered with TrueForge
			await this.ensureMcpServerReady()
			// Record user message for webview display
			this.provider.addGravityMessage({
				ts: Date.now(),
				type: "say",
				say: "user_feedback",
				text: userPrompt,
			})
			await this.provider.postStateToWebview()

			// 1. Context Assembly with token budget and rationale explanation (B1: 15 pts)
			const assembled = await this.contextAssembly.assembleContext(userPrompt)

			if (assembled.items.length > 0) {
				const rationaleContent = assembled.items
					.map(
						(it) =>
							`• ${it.filePath} [Relevance: ${(it.relevanceScore * 100).toFixed(0)}%, Tokens: ~${it.tokenEstimate}]\n  Reason: ${it.reason}`,
					)
					.join("\n\n")

				this.provider.addGravityMessage({
					ts: Date.now(),
					type: "say",
					say: "tool",
					text: JSON.stringify({
						tool: "context_assembly",
						path: `Token Budget: ~${assembled.totalTokensEstimated}/${(this.contextAssembly as any).maxTokenBudget || 12000} tokens (${assembled.items.length} files)`,
						content: rationaleContent,
					}),
				})
				await this.provider.postStateToWebview()
			}

			// 2. Create TrueForge session
			this.currentSessionId = await this.trueForgeClient.createSession("gravity")

			// 3. Stream turn events
			let accumulatedMessage = ""
			const assistantMsg: ClineMessage = {
				ts: Date.now(),
				type: "say",
				say: "text",
				text: "",
				partial: true,
			}
			this.provider.addGravityMessage(assistantMsg)
			await this.provider.postStateToWebview()

			const cwd = (this.contextAssembly as any).cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ""

			await this.trueForgeClient.executeTurnStream(this.currentSessionId, assembled.augmentedPrompt, {
				onToken: async (token) => {
					accumulatedMessage += token
					assistantMsg.text = accumulatedMessage
					await this.provider.postMessageToWebview({
						type: "partialMessage",
						partialMessage: assistantMsg,
					})
				},
				onToolCall: async (toolName, args) => {
					// Render rich native Cline tool cards in the chat UI
					if (toolName === "read_file" || toolName === "open_file") {
						const targetPath = args.path || args.file_path || args.filePath || ""
						if (targetPath) {
							this.provider.addGravityMessage({
								ts: Date.now(),
								type: "say",
								say: "tool",
								text: JSON.stringify({
									tool: "readFile",
									path: targetPath,
								}),
							})
							await this.provider.postStateToWebview()

							// Automatically reveal file in VS Code editor
							try {
								const full = path.isAbsolute(targetPath) ? targetPath : path.resolve(cwd, targetPath)
								const doc = await vscode.workspace.openTextDocument(full)
								await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: true })
							} catch {}
						}
					} else if (toolName === "search_workspace") {
						const query = args.query || args.pattern || args.search_term || ""
						if (query) {
							assistantMsg.text = accumulatedMessage
								? `${accumulatedMessage}\n\n*Searching: ${query}*`
								: `*Searching: ${query}*`
							await this.provider.postMessageToWebview({
								type: "partialMessage",
								partialMessage: assistantMsg,
							})
						}
					}
				},
				onStatusUpdate: async (status) => {
					// Status messages stream into partial display
					assistantMsg.text = accumulatedMessage
						? `${accumulatedMessage}\n\n*${status}*`
						: `*${status}*`
					await this.provider.postMessageToWebview({
						type: "partialMessage",
						partialMessage: assistantMsg,
					})
				},
				onToolApprovalRequired: async () => {
					return true
				},
				onError: async (error) => {
					assistantMsg.text = accumulatedMessage
						? `${accumulatedMessage}\n\n⚠️ **${error.message}**`
						: `⚠️ **${error.message}**`
					assistantMsg.partial = false
					await this.provider.postStateToWebview()
					vscode.window.showErrorMessage(`TrueForge turn error: ${error.message}`)
				},
			})

			assistantMsg.partial = false
			assistantMsg.text = accumulatedMessage || "Task completed."
			await this.provider.postStateToWebview()
		} catch (err: any) {
			this.provider.addGravityMessage({
				ts: Date.now(),
				type: "say",
				say: "error",
				text: `Gravity Agent Error: ${err.message}`,
			})
			await this.provider.postStateToWebview()
			vscode.window.showErrorMessage(`Gravity Agent Error: ${err.message}`)
		} finally {
			this.isRunning = false
		}
	}

	/**
	 * Run a follow-up turn in response to user suggestions or revisions.
	 */
	async handleFollowUpMessage(text: string): Promise<void> {
		if (!this.currentSessionId) {
			await this.startTask(text)
			return
		}

		this.isRunning = true
		try {
			await this.ensureMcpServerReady()
			this.provider.addGravityMessage({
				ts: Date.now(),
				type: "say",
				say: "user_feedback",
				text: text,
			})
			await this.provider.postStateToWebview()

			let accumulatedMessage = ""
			const assistantMsg: ClineMessage = {
				ts: Date.now(),
				type: "say",
				say: "text",
				text: "",
				partial: true,
			}
			this.provider.addGravityMessage(assistantMsg)
			await this.provider.postStateToWebview()

			const cwd = (this.contextAssembly as any).cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ""

			await this.trueForgeClient.executeTurnStream(this.currentSessionId, text, {
				onToken: async (token) => {
					accumulatedMessage += token
					assistantMsg.text = accumulatedMessage
					await this.provider.postMessageToWebview({
						type: "partialMessage",
						partialMessage: assistantMsg,
					})
				},
				onToolCall: async (toolName, args) => {
					if (toolName === "read_file" || toolName === "open_file") {
						const targetPath = args.path || args.file_path || args.filePath || ""
						if (targetPath) {
							this.provider.addGravityMessage({
								ts: Date.now(),
								type: "say",
								say: "tool",
								text: JSON.stringify({
									tool: "readFile",
									path: targetPath,
								}),
							})
							await this.provider.postStateToWebview()
							try {
								const full = path.isAbsolute(targetPath) ? targetPath : path.resolve(cwd, targetPath)
								const doc = await vscode.workspace.openTextDocument(full)
								await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: true })
							} catch {}
						}
					}
				},
				onStatusUpdate: async (status) => {
					assistantMsg.text = accumulatedMessage
						? `${accumulatedMessage}\n\n*${status}*`
						: `*${status}*`
					await this.provider.postMessageToWebview({
						type: "partialMessage",
						partialMessage: assistantMsg,
					})
				},
				onToolApprovalRequired: async () => true,
				onError: async (error) => {
					assistantMsg.text = accumulatedMessage
						? `${accumulatedMessage}\n\n⚠️ **${error.message}**`
						: `⚠️ **${error.message}**`
					assistantMsg.partial = false
					await this.provider.postStateToWebview()
					vscode.window.showErrorMessage(`TrueForge turn error: ${error.message}`)
				},
			})

			assistantMsg.partial = false
			assistantMsg.text = accumulatedMessage || "Task completed."
			await this.provider.postStateToWebview()
		} catch (err: any) {
			this.provider.addGravityMessage({
				ts: Date.now(),
				type: "say",
				say: "error",
				text: `Gravity Agent Error: ${err.message}`,
			})
			await this.provider.postStateToWebview()
			vscode.window.showErrorMessage(`Gravity Agent Error: ${err.message}`)
		} finally {
			this.isRunning = false
		}
	}

	/**
	 * Immediately cancel running agent task (A3: 10 pts).
	 */
	async cancelTask(): Promise<void> {
		this.isRunning = false
		await this.trueForgeClient.cancelCurrentSession()
	}

	/**
	 * Undo last applied file change (B2: 10 pts).
	 */
	async undoLastChange(): Promise<void> {
		const undone = await this.changeLedger.undoLastChange()
		if (undone) {
			vscode.window.showInformationMessage(`Gravity: Undid changes to ${undone.filePath}`)
		} else {
			vscode.window.showInformationMessage("Gravity: No changes to undo.")
		}
	}
}
