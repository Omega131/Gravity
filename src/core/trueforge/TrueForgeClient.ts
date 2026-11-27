import * as fs from "fs/promises"
import * as path from "path"
import { fileExistsAtPath } from "../../utils/fs"

export interface TrueForgeModelConfig {
	provider: string
	name: string
	api_key?: string
	base_url?: string
}

export interface TrueForgeConfig {
	trueforge_url?: string
	agent?: {
		primary_model?: TrueForgeModelConfig
		fallback_model?: TrueForgeModelConfig
	}
	providers?: Array<{
		type: string
		name: string
		api_key?: string
		api_keys?: string[]
		base_url?: string
		models?: Array<{ name: string }>
	}>
}

export interface StreamEventHandlers {
	onToken?: (token: string) => void
	onToolCall?: (toolName: string, args: any) => void
	onToolApprovalRequired?: (event: any) => Promise<boolean>
	onToolResponse?: (event: any) => void
	onStatusUpdate?: (status: string) => void
	onError?: (error: Error) => void
}

export class TrueForgeClient {
	private baseUrl: string
	private config?: TrueForgeConfig
	private currentSessionId?: string
	private activeAbortController?: AbortController
	private usingFallbackModel: boolean = false

	constructor(
		private cwd: string,
		baseUrl = "http://localhost:8790",
	) {
		this.baseUrl = baseUrl.replace(/\/+$/, "")
	}

	async loadConfig(): Promise<TrueForgeConfig> {
		const candidatePaths = [
			path.resolve("D:/Projects/Gravity/config/model-config.json"),
			path.resolve(this.cwd, "config/model-config.json"),
			path.resolve(__dirname, "../../config/model-config.json"),
			path.resolve(__dirname, "../config/model-config.json"),
			path.resolve("D:/Projects/Gravity/config/model-config.example.json"),
			path.resolve(this.cwd, "config/model-config.example.json"),
		]

		for (const p of candidatePaths) {
			if (await fileExistsAtPath(p)) {
				try {
					const content = await fs.readFile(p, "utf-8")
					this.config = JSON.parse(content)
					if (this.config?.trueforge_url) {
						this.baseUrl = this.config.trueforge_url.replace(/\/+$/, "")
					}
					console.log(`[TrueForgeClient] Loaded config from: ${p}`)
					break
				} catch (err: any) {
					console.warn(`[TrueForgeClient] Failed to read ${p}:`, err.message)
				}
			}
		}

		return this.config || {}
	}

	/**
	 * Check if TrueForge harness is reachable.
	 */
	async checkHealth(): Promise<{ online: boolean; version?: string; error?: string }> {
		try {
			const res = await fetch(`${this.baseUrl}/healthz`, { signal: AbortSignal.timeout(3000) })
			if (!res.ok) {
				return { online: false, error: `Status ${res.status}: ${res.statusText}` }
			}
			const data = (await res.json()) as any
			return { online: true, version: data.version }
		} catch (err: any) {
			return { online: false, error: err.message }
		}
	}

	/**
	 * Ensure Editor MCP server and Gravity Agent definition are registered in TrueForge.
	 */
	async ensureRegistered(mcpServerUrl: string): Promise<void> {
		await this.loadConfig()

		const toResourceName = (str: string) =>
			str.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "")

		// 1. Register/Update MCP Server in TrueForge
		try {
			const mcpManifest = {
				name: "gravity-editor",
				description: "Gravity Editor Capabilities (read_file, search_workspace, propose_diff, etc.)",
				type: "remote",
				url: mcpServerUrl,
			}

			const mcpRes = await fetch(`${this.baseUrl}/api/v1/settings/mcp-servers`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ manifest: mcpManifest }),
			})
			console.log(`[TrueForgeClient] MCP registration status: ${mcpRes.status}`)
		} catch (err: any) {
			console.warn("[TrueForgeClient] MCP registration warning:", err.message)
		}

		// 2. Register/Update Model Providers in TrueForge
		for (const provider of this.config?.providers || []) {
			const models = (provider.models || []).map((m: any) => ({
				model_id: m.name,
				name: toResourceName(m.name),
				properties: {},
			}))

			let manifest: any
			if (provider.type === "google-gemini") {
				const apiKey =
					Array.isArray(provider.api_keys) && provider.api_keys.length > 0
						? provider.api_keys[0]
						: provider.api_key || "dummy-placeholder-key"
				manifest = {
					type: "google-gemini",
					auth: { api_key: apiKey },
					models,
				}
			} else if (provider.type === "custom") {
				manifest = {
					type: "custom",
					name: toResourceName(provider.name),
					base_url: provider.base_url,
					...(provider.api_key ? { auth: { api_key: provider.api_key } } : {}),
					models,
				}
			}

			if (manifest) {
				try {
					await fetch(`${this.baseUrl}/api/v1/settings/model-providers`, {
						method: "PUT",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ manifest }),
					})
				} catch (err: any) {
					console.warn(`[TrueForgeClient] Provider ${provider.name} registration:`, err.message)
				}
			}
		}

		// 3. Register/Update Agent Definition
		const primaryProvider = toResourceName(this.config?.agent?.primary_model?.provider || "google-gemini")
		const primaryModel = toResourceName(this.config?.agent?.primary_model?.name || "gemini-3.1-flash-lite")
		const modelFQN = `${primaryProvider}/${primaryModel}`

		const agentSpec = {
			name: "gravity",
			description: "Gravity editor-native coding agent powered by TrueForge (contEXT)",
			manifest: {
				model: {
					name: modelFQN,
				},
				instructions: `You are Gravity, an editor-native coding agent developed by team contEXT for the Techfest Forge-a-thon.
Your goal is to inspect codebases, plan multi-file changes across the repository, and propose precise diff hunks for user review.

CRITICAL WORKFLOW RULES:
1. THREE-FILE REQUIREMENT FOR TASKS:
   When asked to implement a feature with documentation and tests (such as adding a CLI command), you MUST propose diffs for ALL THREE of the following files in a single run:
   a) Implementation File: e.g. src/flask/cli.py — both define the command AND register it in the CLI group (e.g. self.add_command(config_command) in FlaskGroup.__init__).
   b) Test File: e.g. tests/test_cli.py — add unit test verifying the command runs cleanly with exit code 0 and correct output.
   c) Documentation File: e.g. docs/cli.rst — document the command, its purpose, usage syntax, and examples.
   Do NOT finish your turn until you have called propose_diff for ALL THREE files!

2. TARGETED EXPLORATION:
   Use read_file on candidate files identified in the Context Assembly strategy header. Avoid calling excessive searches. Read the files, identify the insertion points, and propose diffs immediately.

3. PROPOSE PRECISE DIFFS:
   Propose edits strictly through the propose_diff MCP tool with target file path, new content snippet, clear explanation, and start_line/end_line if applicable.

4. USER SUGGESTIONS & REVISIONS:
   If the user provides suggestions or requests changes, immediately incorporate the feedback and propose updated diffs.`,
				mcp_servers: [
					{
						name: "gravity-editor",
						preload: false,
						preload_tools: ["read_file", "search_workspace"],
					},
				],
				config: {
					iterationLimit: 512,
					contextManagement: {
						compaction: { enabled: true },
						largeToolResponse: { enabled: true },
					},
					dynamic_sub_agents: { enabled: true },
				},
			},
		}

		try {
			const agentRes = await fetch(`${this.baseUrl}/api/v1/agents`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(agentSpec),
			})
			if (agentRes.status === 409) {
				const listRes = await fetch(`${this.baseUrl}/api/v1/agents`)
				if (listRes.ok) {
					const listData = (await listRes.json()) as any
					const agent = (listData.data || []).find((a: any) => a.name === "gravity")
					if (agent) {
						await fetch(`${this.baseUrl}/api/v1/agents/${agent.id}`, {
							method: "PUT",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({
								manifest: agentSpec.manifest,
							}),
						})
						console.log(`[TrueForgeClient] Updated agent manifest with full spec: ${modelFQN}`)
					}
				}
			}
			console.log(`[TrueForgeClient] Agent registration status: ${agentRes.status}`)
		} catch (err: any) {
			console.warn("[TrueForgeClient] Agent registration warning:", err.message)
		}
	}

	/**
	 * Ensure the TrueForge agent is configured with the primary model from model-config.json.
	 */
	async ensurePrimaryModelActive(): Promise<void> {
		try {
			if (!this.config) {
				await this.loadConfig()
			}
			const toResourceName = (str: string) =>
				str.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "")
			const primaryProvider = toResourceName(this.config?.agent?.primary_model?.provider || "google-gemini")
			const primaryModel = toResourceName(this.config?.agent?.primary_model?.name || "gemini-3.1-flash-lite")
			const modelFQN = `${primaryProvider}/${primaryModel}`

			const listRes = await fetch(`${this.baseUrl}/api/v1/agents`)
			if (!listRes.ok) return
			const listData = (await listRes.json()) as any
			const agent = (listData.data || []).find((a: any) => a.name === "gravity")
			if (!agent) return

			const hasMcp = Array.isArray(agent.manifest?.mcp_servers) && agent.manifest.mcp_servers.length > 0
			if (agent.manifest?.model?.name !== modelFQN || !hasMcp) {
				console.log(`[TrueForgeClient] Ensuring agent configured with model: ${modelFQN} and mcp_servers`)
				await fetch(`${this.baseUrl}/api/v1/agents/${agent.id}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						manifest: {
							...agent.manifest,
							model: { name: modelFQN },
							mcp_servers: [
								{
									name: "gravity-editor",
									preload: false,
									preload_tools: ["read_file", "search_workspace", "list_directory", "propose_diff"],
								},
							],
						},
					}),
				})
			}
			this.usingFallbackModel = false
		} catch (err: any) {
			console.warn("[TrueForgeClient] ensurePrimaryModelActive warning:", err.message)
		}
	}

	/**
	 * Create a new agent session on TrueForge.
	 */
	async createSession(agentName = "gravity", isFallback = false): Promise<string> {
		if (!isFallback) {
			this.usingFallbackModel = false
			await this.ensurePrimaryModelActive()
		}
		const res = await fetch(`${this.baseUrl}/api/v1/sessions`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				agent: { name: agentName },
			}),
		})

		if (!res.ok) {
			const errText = await res.text()
			throw new Error(`Failed to create TrueForge session (${res.status}): ${errText}`)
		}

		const data = (await res.json()) as any
		this.currentSessionId = data.data?.id || data.data?.session_id || data.id || data.session_id
		if (!this.currentSessionId) {
			throw new Error(`Failed to extract session id from TrueForge response: ${JSON.stringify(data)}`)
		}
		return this.currentSessionId
	}

	/**
	 * Execute a turn with SSE streaming. Includes automatic model failover (Resilience Task C).
	 */
	async executeTurnStream(
		sessionId: string,
		userMessage: string,
		handlers: StreamEventHandlers = {},
	): Promise<void> {
		this.activeAbortController = new AbortController()
		const maxRetries = 4
		let attempt = 0

		try {
			while (attempt <= maxRetries) {
				try {
					await this.runTurnStreamInternal(sessionId, userMessage, handlers, this.activeAbortController.signal)
					return
				} catch (err: any) {
					if (err.name === "AbortError") {
						handlers.onStatusUpdate?.("Turn cancelled by user.")
						return
					}

					// 1. Automatic 429 Rate Limit Handling with Exponential / Parsed Backoff
					const isRateLimit =
						err.message.includes("429") ||
						err.message.toLowerCase().includes("rate limit") ||
						err.message.toLowerCase().includes("tokens per minute")

					if (isRateLimit && attempt < maxRetries) {
						attempt++
						const retryMatch = err.message.match(/try again in ([\d\.]+)s/i)
						const parsedSec = retryMatch ? parseFloat(retryMatch[1]) : 7.0
						const waitMs = Math.max(Math.ceil(parsedSec * 1000) + 2500, 8000)
						const waitSec = Math.round(waitMs / 1000)
						const retryMsg = `Groq rate limit reached (rolling window). Waiting ${waitSec}s for token bucket to replenish (attempt ${attempt}/${maxRetries})...`
						handlers.onStatusUpdate?.(retryMsg)
						console.log(`[TrueForgeClient] 429 Rate limit detected. Waiting ${waitMs}ms before attempt ${attempt + 1}...`)
						await new Promise((resolve) => setTimeout(resolve, waitMs))

						try {
							// Create fresh session for clean retry
							sessionId = await this.createSession("gravity")
							handlers.onStatusUpdate?.("Retrying turn with TrueForge...")
							continue
						} catch (sessionErr: any) {
							console.warn("[TrueForgeClient] Failed to create fresh session for retry:", sessionErr.message)
						}
					}

					// 2. Resilience Check (Task C): Only attempt fallback if primary model service is genuinely down (503, 502, auth)
					const isModelServiceUnavailable =
						err.message.includes("503") ||
						err.message.includes("502") ||
						err.message.includes("RESOURCE_EXHAUSTED") ||
						err.message.includes("authentication") ||
						err.message.includes("invalid_api_key")

					if (!this.usingFallbackModel && this.config?.agent?.fallback_model && isModelServiceUnavailable) {
						handlers.onStatusUpdate?.("Primary model unavailable. Failing over automatically to fallback model...")
						console.warn("[TrueForgeClient] Primary model error:", err.message, "Failing over to fallback...")

						try {
							this.usingFallbackModel = true
							await this.switchToFallbackModel()
							const fallbackSessionId = await this.createSession("gravity", true)
							let fallbackAttempt = 0
							const maxFallbackRetries = 3
							let currentFbSession = fallbackSessionId
							while (fallbackAttempt <= maxFallbackRetries) {
								try {
									await this.runTurnStreamInternal(currentFbSession, userMessage, handlers, this.activeAbortController.signal)
									return
								} catch (fbErr: any) {
									const isFbRateLimit =
										fbErr.message.includes("429") ||
										fbErr.message.toLowerCase().includes("rate limit") ||
										fbErr.message.toLowerCase().includes("tokens per minute")
									if (isFbRateLimit && fallbackAttempt < maxFallbackRetries) {
										fallbackAttempt++
										const retryMatch = fbErr.message.match(/try again in ([\d\.]+)s/i)
										const parsedSec = retryMatch ? parseFloat(retryMatch[1]) : 7.0
										const waitMs = Math.max(Math.ceil(parsedSec * 1000) + 2500, 8000)
										const waitSec = Math.round(waitMs / 1000)
										handlers.onStatusUpdate?.(`Fallback rate limit reached. Waiting ${waitSec}s to replenish...`)
										await new Promise((resolve) => setTimeout(resolve, waitMs))
										currentFbSession = await this.createSession("gravity", true)
										continue
									}
									throw fbErr
								}
							}
							return
						} catch (fallbackErr: any) {
							handlers.onError?.(new Error(`Fallback failed: ${fallbackErr.message}`))
							throw fallbackErr
						}
					}

					handlers.onError?.(err)
					throw err
				}
			}
		} finally {
			this.activeAbortController = undefined
		}
	}

	private async runTurnStreamInternal(
		sessionId: string,
		userMessage: string,
		handlers: StreamEventHandlers,
		signal: AbortSignal,
	): Promise<void> {
		const turnRes = await fetch(`${this.baseUrl}/api/v1/sessions/${sessionId}/turns`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "text/event-stream",
			},
			body: JSON.stringify({
				input: [
					{
						type: "user.message",
						content: userMessage,
					},
				],
				stream: true,
			}),
			signal,
		})

		if (!turnRes.ok) {
			const errText = await turnRes.text()
			throw new Error(`Turn request failed (${turnRes.status}): ${errText}`)
		}

		if (!turnRes.body) {
			throw new Error("No response body received from TrueForge turn stream.")
		}

		const reader = turnRes.body.getReader()
		const decoder = new TextDecoder()
		let buffer = ""

		while (true) {
			const { done, value } = await reader.read()
			if (done) {break}

			buffer += decoder.decode(value, { stream: true })
			const lines = buffer.split("\n")
			buffer = lines.pop() || ""

			for (const line of lines) {
				const trimmed = line.trim()
				if (!trimmed.startsWith("data:")) {continue}

				const dataStr = trimmed.slice(5).trim()
				if (!dataStr || dataStr === "[DONE]") {continue}

				let event: any
				try {
					event = JSON.parse(dataStr)
				} catch {
					// Ignore partial JSON parse errors
					continue
				}

				await this.handleTurnEvent(sessionId, event, handlers)
			}
		}
	}

	private async handleTurnEvent(sessionId: string, rawEvent: any, handlers: StreamEventHandlers): Promise<void> {
		const event = rawEvent.event || rawEvent
		const eventType = event.type || event.event_type || ""

		// 1. Delta token streaming
		if (eventType === "model.message.delta" || eventType === "message.delta") {
			const delta = event.delta?.content || event.content || ""
			if (delta) { handlers.onToken?.(delta) }
		} else if (eventType === "model.message" || eventType === "assistant.message") {
			const text = event.content || event.text || ""
			if (text && !event.delta) { handlers.onToken?.(text) }
		}

		// Tool calls streaming (on delta or full message)
		const toolCalls = event.tool_calls || event.delta?.tool_calls
		if (toolCalls && Array.isArray(toolCalls)) {
			for (const tc of toolCalls) {
				const fnName = tc.function?.name || tc.name || tc.tool_info?.name || "tool"
				let fnArgs: any = {}
				try {
					const rawArgs = tc.function?.arguments || tc.arguments
					fnArgs = typeof rawArgs === "string" ? JSON.parse(rawArgs) : (rawArgs || {})
				} catch {}
				handlers.onToolCall?.(fnName, fnArgs)
				handlers.onStatusUpdate?.(`Running tool: \`${fnName}\`...`)
			}
		}

		if (eventType === "tool.call") {
			const toolName = event.tool_name || event.name || "tool"
			handlers.onStatusUpdate?.(`Executing: \`${toolName}\`...`)
		}

		if (eventType === "tool.response") {
			handlers.onStatusUpdate?.("Processing tool output...")
		}

		// 2. Tool approval required (propose_diff approval gate)
		if (eventType === "tool.approval.required" || eventType === "tool_approval_required") {
			handlers.onStatusUpdate?.(`Approval required for tool: ${event.tool_name || event.name}`)
			let approved = true
			if (handlers.onToolApprovalRequired) {
				approved = await handlers.onToolApprovalRequired(event)
			}

			// Respond back to TrueForge with approval decision
			try {
				await fetch(`${this.baseUrl}/api/v1/sessions/${sessionId}/turns/${event.turn_id}/events`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						type: "user.tool.approval",
						call_id: event.call_id,
						approved,
					}),
				})
			} catch (err: any) {
				console.warn("[TrueForgeClient] Failed to submit tool approval:", err.message)
			}
		}

		// 3. Dynamic Subagent thread lifecycle events
		if (eventType === "thread.created" || eventType === "thread_created") {
			handlers.onStatusUpdate?.(`Subagent thread initiated (${event.thread_id || "subagent"}). Delegating task...`)
		} else if (eventType === "thread.done" || eventType === "thread_done") {
			handlers.onStatusUpdate?.(`Subagent thread completed. Aggregating output...`)
		}

		// 3. Tool response
		if (eventType === "tool.response" || eventType === "tool_response") {
			handlers.onToolResponse?.(event)
		}

		// 4. Compaction status
		if (eventType === "thread.context.compaction.started") {
			handlers.onStatusUpdate?.("TrueForge compacting context history...")
		} else if (eventType === "thread.context.compaction.finished") {
			handlers.onStatusUpdate?.("Context compaction finished.")
		}

		// 5. Turn completion or error
		if (eventType === "turn.done") {
			if (event.state?.status === "error") {
				const errorMsg = event.state?.message || "TrueForge turn ended with error status"
				throw new Error(errorMsg)
			}
		}
	}

	/**
	 * Immediately cancel the running turn and session (Task A3).
	 */
	async cancelCurrentSession(): Promise<void> {
		if (this.activeAbortController) {
			this.activeAbortController.abort()
		}

		if (this.currentSessionId) {
			try {
				await fetch(`${this.baseUrl}/api/v1/sessions/${this.currentSessionId}/cancel`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
				})
				console.log(`[TrueForgeClient] Session ${this.currentSessionId} cancelled.`)
			} catch (err: any) {
				console.warn("[TrueForgeClient] Failed to send cancel request:", err.message)
			}
		}
	}

	/**
	 * Switch agent definition to fallback model.
	 */
	private async switchToFallbackModel(): Promise<void> {
		const fallback = this.config?.agent?.fallback_model
		if (!fallback) {throw new Error("No fallback model configured.")}

		const toResourceName = (str: string) =>
			str.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "")
		const provider = toResourceName(fallback.provider)
		const model = toResourceName(fallback.name)
		const modelFQN = `${provider}/${model}`

		console.log(`[TrueForgeClient] Re-configuring agent with fallback model: ${modelFQN}`)

		// Look up existing agent ID
		const listRes = await fetch(`${this.baseUrl}/api/v1/agents`)
		if (!listRes.ok) {
			throw new Error(`Failed to list agents: ${listRes.statusText}`)
		}
		const listData = (await listRes.json()) as any
		const agent = (listData.data || []).find((a: any) => a.name === "gravity")
		if (!agent) {
			throw new Error("Agent 'gravity' not found in TrueForge")
		}

		const putRes = await fetch(`${this.baseUrl}/api/v1/agents/${agent.id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				manifest: {
					...agent.manifest,
					model: { name: modelFQN },
				},
			}),
		})

		if (!putRes.ok) {
			const errText = await putRes.text()
			throw new Error(`Failed to update agent model to ${modelFQN}: ${errText}`)
		}
		console.log(`[TrueForgeClient] Successfully updated agent to fallback model: ${modelFQN}`)
	}

	getCurrentSessionId(): string | undefined {
		return this.currentSessionId
	}
}
