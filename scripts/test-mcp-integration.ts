import * as assert from "assert"
import * as path from "path"
import * as fs from "fs/promises"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js"
import { EditorMcpServer } from "../src/core/mcp/EditorMcpServer"
import { HunkReviewManager } from "../src/core/diff/HunkReviewManager"
import { ChangeLedger } from "../src/core/diff/ChangeLedger"

async function runMcpIntegrationTest() {
	console.log("=== Testing EditorMcpServer over MCP SSE Transport ===");
	const cwd = process.cwd();
	const changeLedger = new ChangeLedger(cwd);
	const hunkReviewManager = new HunkReviewManager(cwd, changeLedger);
	const mcpServer = new EditorMcpServer(cwd, hunkReviewManager);

	const TEST_PORT = 9124;
	await mcpServer.start(TEST_PORT);
	console.log(`✓ MCP Server listening on port ${TEST_PORT}`);

	const transport = new SSEClientTransport(new URL(`http://localhost:${TEST_PORT}/sse`));
	const client = new Client({ name: "test-runner", version: "1.0.0" }, { capabilities: {} });

	try {
		await client.connect(transport);
		console.log("✓ Connected client to MCP SSE transport");

		// 1. List tools
		const toolsResult = await client.listTools();
		const toolNames = toolsResult.tools.map((t) => t.name);
		console.log(`✓ Discovered ${toolNames.length} tools: ${toolNames.join(", ")}`);
		assert.ok(toolNames.includes("read_file"), "Must include read_file");
		assert.ok(toolNames.includes("search_workspace"), "Must include search_workspace");
		assert.ok(toolNames.includes("list_directory"), "Must include list_directory");
		assert.ok(toolNames.includes("propose_diff"), "Must include propose_diff");
		assert.ok(toolNames.includes("run_terminal_command"), "Must include run_terminal_command");

		// 2. Call read_file
		const readRes: any = await client.callTool({
			name: "read_file",
			arguments: { path: "package.json", start_line: 1, end_line: 5 },
		});
		assert.ok(!readRes.isError, "read_file should succeed");
		const readText = (readRes.content[0] as any).text;
		console.log("✓ read_file output:\n" + readText);
		assert.ok(readText.includes("1: {"), "Should have line number 1");

		// 3. Call search_workspace
		const searchRes: any = await client.callTool({
			name: "search_workspace",
			arguments: { query: "gravity", max_results: 3 },
		});
		assert.ok(!searchRes.isError, "search_workspace should succeed");
		const searchText = (searchRes.content[0] as any).text;
		console.log("✓ search_workspace matches:\n" + searchText.slice(0, 150) + "...");

		// 4. Call list_directory
		const listRes: any = await client.callTool({
			name: "list_directory",
			arguments: { path: "scripts" },
		});
		assert.ok(!listRes.isError, "list_directory should succeed");
		console.log("✓ list_directory succeeded");

		// 5. Call run_terminal_command
		const cmdRes: any = await client.callTool({
			name: "run_terminal_command",
			arguments: { command: "node -v" },
		});
		assert.ok(!cmdRes.isError, "run_terminal_command should succeed");
		const cmdText = (cmdRes.content[0] as any).text;
		console.log("✓ run_terminal_command output: " + cmdText.trim());
		assert.ok(cmdText.includes("v26."), "Output should contain node version");

		// 6. Call propose_diff & verify undo
		const testTarget = path.join(cwd, "test-mcp-target.txt");
		await fs.writeFile(testTarget, "initial line\n", "utf-8");

		// Configure hunk approval to accept
		hunkReviewManager.setApprovalCallback(async () => true);

		const diffRes: any = await client.callTool({
			name: "propose_diff",
			arguments: {
				path: "test-mcp-target.txt",
				new_content: "initial line\nadded line\n",
				explanation: "Test hunk proposal",
			},
		});
		assert.ok(!diffRes.isError, "propose_diff should succeed");
		console.log("✓ propose_diff output: " + (diffRes.content[0] as any).text);

		let modifiedContent = await fs.readFile(testTarget, "utf-8");
		assert.strictEqual(modifiedContent, "initial line\nadded line\n");

		// Test undo
		const undone = await changeLedger.undoLastChange();
		assert.ok(undone, "Change should be undone");
		let revertedContent = await fs.readFile(testTarget, "utf-8");
		assert.strictEqual(revertedContent, "initial line\n", "Content should be reverted to original");
		console.log("✓ ChangeLedger atomic undo verified");

		// Clean up test file
		await fs.unlink(testTarget);
		console.log("\nALL MCP INTEGRATION TESTS PASSED CLEANLY!");
	} finally {
		await client.close();
		await mcpServer.stop();
		console.log("✓ Server stopped cleanly");
	}
}

runMcpIntegrationTest().catch((err) => {
	console.error("Test failed:", err);
	process.exit(1);
});
