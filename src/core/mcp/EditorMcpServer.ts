import * as http from "http"
import * as path from "path"
import * as fs from "fs/promises"
import { execa } from "execa"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { HunkReviewManager } from "../diff/HunkReviewManager"
import { fileExistsAtPath, isDirectory } from "../../utils/fs"

export class EditorMcpServer {
	private server: Server
	private httpServer?: http.Server
	private transports = new Map<string, { transport: SSEServerTransport; server: Server }>()
	private port: number = 9123

	constructor(
		private cwd: string,
		private hunkReviewManager: HunkReviewManager,
	) {
		this.server = this.createMcpServer()
	}

	createMcpServer(): Server {
		const server = new Server(
			{ name: "gravity-editor", version: "1.0.0" },
			{
				capabilities: {
					tools: {},
				},
			},
		)
		this.registerToolHandlers(server)
		return server
	}

	private registerToolHandlers(server: Server) {
		// 1. List available tools
		server.setRequestHandler(ListToolsRequestSchema, async () => {
			return {
				tools: [
					{
						name: "read_file",
						description: "Read the contents of a file within the workspace. Returns line-numbered content.",
						inputSchema: {
							type: "object",
							properties: {
								path: { type: "string", description: "Relative or absolute path to the file" },
								file_path: { type: "string", description: "Alias for path" },
								filePath: { type: "string", description: "Alias for path" },
								file: { type: "string", description: "Alias for path" },
								target_file: { type: "string", description: "Alias for path" },
								start_line: { type: "number", description: "Optional 1-based start line number" },
								end_line: { type: "number", description: "Optional 1-based end line number (inclusive)" },
							},
						},
					},
					{
						name: "repo_browser.open_file",
						description: "Alias for read_file. Read the contents of a file.",
						inputSchema: {
							type: "object",
							properties: {
								path: { type: "string", description: "Relative or absolute path to the file" },
								file_path: { type: "string", description: "Alias for path" },
								filePath: { type: "string", description: "Alias for path" },
								file: { type: "string", description: "Alias for path" },
							},
						},
					},
					{
						name: "open_file",
						description: "Alias for read_file. Open and read file contents.",
						inputSchema: {
							type: "object",
							properties: {
								path: { type: "string", description: "Relative or absolute path to the file" },
								file_path: { type: "string", description: "Alias for path" },
								filePath: { type: "string", description: "Alias for path" },
								file: { type: "string", description: "Alias for path" },
							},
						},
					},
					{
						name: "search_workspace",
						description: "Search file contents or file names across the repository.",
						inputSchema: {
							type: "object",
							properties: {
								query: { type: "string", description: "Substring or regex pattern to search for" },
								pattern: { type: "string", description: "Alias for query" },
								search_term: { type: "string", description: "Alias for query" },
								subpath: { type: "string", description: "Optional directory path to constrain search" },
								max_results: { type: "number", description: "Max results to return (default 50)" },
							},
						},
					},
					{
						name: "list_directory",
						description: "List files and subdirectories at a given workspace path.",
						inputSchema: {
							type: "object",
							properties: {
								path: { type: "string", description: "Directory path relative to workspace (defaults to root)" },
								dir: { type: "string", description: "Alias for path" },
							},
						},
					},
					{
						name: "propose_diff",
						description: "Propose modifications or creations of a file. The proposed changes are split into hunks and presented to the user for interactive hunk-by-hunk review before touching disk. Supports full file content OR range-based snippet replacement.",
						inputSchema: {
							type: "object",
							properties: {
								path: { type: "string", description: "Relative path to the file to modify or create" },
								file_path: { type: "string", description: "Alias for path" },
								filePath: { type: "string", description: "Alias for path" },
								target_file: { type: "string", description: "Alias for path" },
								new_content: { type: "string", description: "The complete proposed new content for the file, or replacement snippet" },
								content: { type: "string", description: "Alias for new_content" },
								replacement: { type: "string", description: "Alias for new_content" },
								code: { type: "string", description: "Alias for new_content" },
								explanation: { type: "string", description: "Detailed explanation of why this change is necessary" },
								reason: { type: "string", description: "Alias for explanation" },
								start_line: { type: "number", description: "Optional 1-based start line if new_content is a snippet replacing a range" },
								end_line: { type: "number", description: "Optional 1-based end line if new_content is a snippet replacing a range" },
							},
						},
					},
					{
						name: "run_terminal_command",
						description: "Execute a command in the repository workspace (e.g. pytest, python, git status).",
						inputSchema: {
							type: "object",
							properties: {
								command: { type: "string", description: "Shell command to execute in the workspace root" },
								cmd: { type: "string", description: "Alias for command" },
								timeout_ms: { type: "number", description: "Optional execution timeout in ms (default 30000)" },
							},
						},
					},
				],
			}
		})

		// 2. Handle tool calls
		server.setRequestHandler(CallToolRequestSchema, async (request) => {
			const { name, arguments: args } = request.params
			const safeArgs = (args || {}) as Record<string, any>

			try {
				switch (name) {
					case "read_file":
					case "repo_browser.open_file":
					case "open_file":
					case "repo_browser_open_file":
					case "fetch_file":
						return await this.handleReadFile(
							safeArgs.path || safeArgs.file_path || safeArgs.filePath || safeArgs.file || safeArgs.target_file,
							safeArgs.start_line,
							safeArgs.end_line,
						)

					case "search_workspace": {
						const query =
							safeArgs.query ||
							safeArgs.pattern ||
							safeArgs.search_term ||
							safeArgs.q ||
							safeArgs.regex ||
							""
						const subpath = safeArgs.subpath || safeArgs.path || safeArgs.dir || safeArgs.directory
						return await this.handleSearchWorkspace(query, subpath, safeArgs.max_results)
					}

					case "list_directory":
						return await this.handleListDirectory(safeArgs.path)

					case "propose_diff":
					case "propose_edit":
					case "edit_file": {
						const candidates = [
							safeArgs.new_content,
							safeArgs.content,
							safeArgs.replacement,
							safeArgs.code,
							safeArgs.text,
						].filter((c): c is string => typeof c === "string" && c.trim().length > 0)

						// Sort candidate replacements by length descending to pick the full block rather than a 1-line header
						const chosenContent = candidates.sort((a, b) => b.length - a.length)[0] || ""

						const parsedStart =
							safeArgs.start_line !== undefined
								? Number(safeArgs.start_line)
								: safeArgs.startLine !== undefined
								? Number(safeArgs.startLine)
								: undefined
						const parsedEnd =
							safeArgs.end_line !== undefined
								? Number(safeArgs.end_line)
								: safeArgs.endLine !== undefined
								? Number(safeArgs.endLine)
								: undefined

						const targetPath = safeArgs.path || safeArgs.target_file || safeArgs.file_path || safeArgs.file || ""

						return await this.handleProposeDiff(
							targetPath,
							chosenContent,
							safeArgs.explanation || safeArgs.reason || safeArgs.message || "Applied edit",
							parsedStart,
							parsedEnd,
						)
					}

					case "run_terminal_command":
						return await this.handleRunCommand(safeArgs.command, safeArgs.timeout_ms)

					default:
						throw new Error(`Unknown MCP tool: ${name}`)
				}
			} catch (err: any) {
				return {
					isError: true,
					content: [{ type: "text", text: `Error executing ${name}: ${err.message}` }],
				}
			}
		})
	}

	private async handleReadFile(filePath?: string, startLine?: number, endLine?: number) {
		if (!filePath) {
			return {
				isError: true,
				content: [{ type: "text", text: "Error: No file path provided to read_file." }],
			}
		}
		const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath)
		if (!(await fileExistsAtPath(fullPath))) {
			throw new Error(`File does not exist: ${filePath}`)
		}

		const rawContent = await fs.readFile(fullPath, "utf-8")
		const lines = rawContent.split("\n")
		let start = Math.max(1, startLine || 1)
		let end = Math.min(lines.length, endLine || lines.length)
		let paginationNote = ""

		// Guard against TrueForge 24,000 character limit on unpaginated large reads
		if (startLine === undefined && endLine === undefined && lines.length > 250) {
			end = 250
			paginationNote = `[Note: Displaying lines 1 to 250 of ${lines.length}. Call read_file with start_line and end_line to inspect subsequent sections.]\n\n`
		} else if (end - start > 350) {
			end = start + 350
			paginationNote = `[Note: Slice truncated to 350 lines (lines ${start} to ${end} of ${lines.length}). Call read_file with a narrower range for more details.]\n\n`
		}

		const sliced = lines.slice(start - 1, end)
		const formatted = sliced.map((line, idx) => `${start + idx}: ${line}`).join("\n")

		return {
			content: [
				{
					type: "text",
					text: paginationNote + formatted,
				},
			],
		}
	}

	private async handleSearchWorkspace(query?: string, subpath?: string, maxResults = 50) {
		const q = (query || "").trim()
		if (!q) {
			return {
				content: [
					{
						type: "text",
						text: "No search pattern provided. Please provide a non-empty search pattern or regex.",
					},
				],
			}
		}

		const searchRoot = subpath ? path.resolve(this.cwd, subpath) : this.cwd
		const matches: { file: string; line: number; text: string }[] = []
		const ignoredDirs = new Set([".git", "node_modules", ".vscode", "__pycache__", "dist", "build", ".venv", "env"])

		const searchDir = async (dir: string) => {
			if (matches.length >= maxResults) { return }
			let entries: any[] = []
			try {
				entries = await fs.readdir(dir, { withFileTypes: true })
			} catch {
				return
			}

			const lowerQ = q.toLowerCase()

			for (const entry of entries) {
				if (matches.length >= maxResults) { break }
				if (entry.isDirectory()) {
					if (!ignoredDirs.has(entry.name)) {
						await searchDir(path.join(dir, entry.name))
					}
				} else if (entry.isFile()) {
					const fullPath = path.join(dir, entry.name)
					const relPath = path.relative(this.cwd, fullPath)

					// Match filename
					if (entry.name.toLowerCase().includes(lowerQ)) {
						matches.push({ file: relPath, line: 1, text: `[Filename Match] ${entry.name}` })
					}

					// Match content (for text files < 1MB)
					try {
						const stats = await fs.stat(fullPath)
						if (stats.size < 1024 * 1024) {
							const content = await fs.readFile(fullPath, "utf-8")
							const lines = content.split("\n")
							for (let i = 0; i < lines.length; i++) {
								if (matches.length >= maxResults) { break }
								if (lines[i].toLowerCase().includes(lowerQ)) {
									matches.push({
										file: relPath,
										line: i + 1,
										text: lines[i].trim().slice(0, 150),
									})
								}
							}
						}
					} catch {
						// Skip binary or unreadable files
					}
				}
			}
		}

		await searchDir(searchRoot)

		if (matches.length === 0) {
			return { content: [{ type: "text", text: `No matches found for "${q}".` }] }
		}

		const resultText = matches
			.map((m) => `${m.file}:${m.line} -> ${m.text}`)
			.join("\n")

		return {
			content: [
				{
					type: "text",
					text: `Found ${matches.length} matches:\n${resultText}`,
				},
			],
		}
	}

	private async handleListDirectory(dirPath?: string) {
		const targetDir = dirPath ? path.resolve(this.cwd, dirPath) : this.cwd
		if (!(await isDirectory(targetDir))) {
			throw new Error(`Path is not a directory: ${dirPath || "."}`)
		}

		const entries = await fs.readdir(targetDir, { withFileTypes: true })
		const formatted = entries
			.map((e) => (e.isDirectory() ? `[DIR]  ${e.name}/` : `[FILE] ${e.name}`))
			.join("\n")

		return {
			content: [{ type: "text", text: formatted || "(Empty directory)" }],
		}
	}

	private async handleProposeDiff(
		filePath: string,
		newContent: string,
		explanation: string,
		startLine?: number,
		endLine?: number,
	) {
		const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath)
		let fullProposedContent = newContent

		if (await fileExistsAtPath(fullPath)) {
			const original = await fs.readFile(fullPath, "utf-8")
			const origNorm = original.replace(/\r\n/g, "\n")
			const lines = origNorm.split("\n")
			const newNorm = newContent.replace(/\r\n/g, "\n")
			const newLines = newNorm.split("\n")

			let matched = false

			// 1. Explicit line range matching
			if (
				startLine !== undefined &&
				endLine !== undefined &&
				!isNaN(startLine) &&
				!isNaN(endLine) &&
				startLine > 0 &&
				endLine >= startLine
			) {
				const startIdx = Math.max(0, startLine - 1)
				const endIdx = Math.min(lines.length, endLine)
				const before = lines.slice(0, startIdx)
				const after = lines.slice(endIdx)
				fullProposedContent = [...before, newNorm.trimEnd(), ...after].join("\n")
				matched = true
			}

			// 2. If line numbers were not provided or invalid, attempt intelligent anchor matching
			if (!matched && lines.length > 20 && newLines.length < lines.length * 0.7) {
				const trimmedSnippet = newNorm.trim()
				const firstSnippetLine = trimmedSnippet.split("\n")[0].trim()

				// 2a. Match by first line of snippet
				let matchIdx = lines.findIndex((l) => l.trim().startsWith(firstSnippetLine))

				// 2b. Match by function / class declaration: def <name> or class <name>
				if (matchIdx === -1) {
					const fnMatch = newNorm.match(/(?:def|class|async\s+def|function)\s+([a-zA-Z0-9_]+)/)
					if (fnMatch) {
						const fnName = fnMatch[1]
						const regex = new RegExp(`(?:def|class|async\\s+def|function)\\s+${fnName}\\b`)
						matchIdx = lines.findIndex((l) => regex.test(l))
					}
				}

				if (matchIdx !== -1) {
					// Locate the end of the existing block in original lines
					const startIndent = lines[matchIdx].match(/^(\s*)/)?.[1]?.length || 0
					let endIdx = matchIdx + 1
					for (let i = matchIdx + 1; i < lines.length; i++) {
						const lineText = lines[i]
						if (!lineText.trim()) {
							continue
						}
						const indent = lineText.match(/^(\s*)/)?.[1]?.length || 0
						if (indent <= startIndent) {
							break
						}
						endIdx = i + 1
					}

					// Splice in the replacement
					const before = lines.slice(0, matchIdx)
					const after = lines.slice(endIdx)
					fullProposedContent = [...before, trimmedSnippet, ...after].join("\n")
					matched = true
				}
			}

			// 3. CATASTROPHIC DELETION GUARD:
			// If file has > 20 lines and new content is a small snippet (< 50% length),
			// but we failed to locate where it belongs, NEVER delete the whole file!
			if (!matched && lines.length > 20 && newLines.length < lines.length * 0.5) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Safety Rejection: propose_diff refused to overwrite ${filePath} (${lines.length} lines) with a short snippet (${newLines.length} lines) because line range was omitted and no code anchor was found. Please specify start_line and end_line.`,
						},
					],
				}
			}
		}

		const result = await this.hunkReviewManager.proposeAndReviewDiff(filePath, fullProposedContent, explanation)
		return {
			isError: !result.success,
			content: [
				{
					type: "text",
					text: result.message,
				},
			],
		}
	}

	private async handleRunCommand(command: string, timeoutMs = 30000) {
		try {
			const { stdout, stderr, exitCode } = await execa(command, {
				shell: true,
				cwd: this.cwd,
				timeout: timeoutMs,
				reject: false,
			})

			const output = [
				`Exit code: ${exitCode}`,
				stdout ? `--- STDOUT ---\n${stdout}` : "",
				stderr ? `--- STDERR ---\n${stderr}` : "",
			]
				.filter(Boolean)
				.join("\n\n")

			return {
				content: [{ type: "text", text: output }],
			}
		} catch (err: any) {
			return {
				isError: true,
				content: [{ type: "text", text: `Command failed: ${err.message}` }],
			}
		}
	}

	/**
	 * Start the HTTP / SSE server for TrueForge to connect to.
	 */
	async start(preferredPort = 9123): Promise<number> {
		return new Promise((resolve, reject) => {
			this.port = preferredPort

			this.httpServer = http.createServer(async (req, res) => {
				req.on("error", (err: any) => {
					console.warn("[Gravity MCP] req socket error:", err.message)
				})
				res.on("error", (err: any) => {
					console.warn("[Gravity MCP] res socket error:", err.message)
				})

				res.setHeader("Access-Control-Allow-Origin", "*")
				res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
				res.setHeader("Access-Control-Allow-Headers", "Content-Type")

				if (req.method === "OPTIONS") {
					res.writeHead(200)
					res.end()
					return
				}

				const url = new URL(req.url || "", `http://localhost:${this.port}`)

				if (url.pathname === "/sse") {
					try {
						const transport = new SSEServerTransport("/messages", res)
						const server = this.createMcpServer()
						const sid = transport.sessionId

						this.transports.set(sid, { transport, server })

						res.on("close", async () => {
							console.log(`[Gravity MCP] SSE client ${sid} disconnected`)
							this.transports.delete(sid)
							try { await transport.close() } catch {}
							try { await server.close() } catch {}
						})

						await server.connect(transport)
						console.log(`[Gravity MCP] SSE client connected: ${sid} on port ${this.port} (active: ${this.transports.size})`)
					} catch (err: any) {
						console.error("[Gravity MCP] SSE connection error:", err.message)
						if (!res.headersSent) {
							res.writeHead(500)
							res.end("SSE initialization error: " + err.message)
						}
					}
					return
				}

				if (url.pathname === "/messages") {
					try {
						const sid = url.searchParams.get("sessionId")
						let entry = sid ? this.transports.get(sid) : undefined

						// If no exact sessionId match, fall back to the most recent active transport
						if (!entry && this.transports.size > 0) {
							const allEntries = Array.from(this.transports.values())
							entry = allEntries[allEntries.length - 1]
						}

						if (!entry) {
							res.writeHead(500)
							res.end("No active SSE transport")
							return
						}
						await entry.transport.handlePostMessage(req, res)
					} catch (err: any) {
						console.error("[Gravity MCP] handlePostMessage error:", err.message)
						if (!res.headersSent) {
							res.writeHead(500)
							res.end("Post message error: " + err.message)
						}
					}
					return
				}

				if (url.pathname === "/healthz") {
					res.writeHead(200, { "Content-Type": "application/json" })
					res.end(JSON.stringify({ status: "ok", service: "gravity-editor-mcp" }))
					return
				}

				res.writeHead(404)
				res.end("Not found")
			})

			this.httpServer.on("error", (err: any) => {
				if (err.code === "EADDRINUSE") {
					console.warn(`Port ${this.port} is in use, trying ${this.port + 1}...`)
					this.port++
					this.httpServer?.listen(this.port)
				} else {
					reject(err)
				}
			})

			this.httpServer.keepAliveTimeout = 600000
			this.httpServer.headersTimeout = 610000

			this.httpServer.listen(this.port, "0.0.0.0", () => {
				console.log(`[Gravity MCP] Editor MCP Server running at ${this.getUrl()}`)
				resolve(this.port)
			})
		})
	}

	isListening(): boolean {
		return !!this.httpServer && this.httpServer.listening
	}

	/**
	 * Stop the MCP server.
	 */
	async stop(): Promise<void> {
		for (const [, entry] of this.transports.entries()) {
			try { await entry.transport.close() } catch {}
			try { await entry.server.close() } catch {}
		}
		this.transports.clear()
		return new Promise((resolve) => {
			if (this.httpServer) {
				this.httpServer.close(() => resolve())
			} else {
				resolve()
			}
		})
	}

	getPort(): number {
		return this.port
	}

	getUrl(): string {
		return `http://127.0.0.1:${this.port}/sse`
	}
}
