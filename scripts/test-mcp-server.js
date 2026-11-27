const http = require('http');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { SSEServerTransport } = require('@modelcontextprotocol/sdk/server/sse.js');
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

const PORT = 9123;
let transport = null;

const mcpServer = new Server(
  { name: 'gravity-editor', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// Register tools list
mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'read_file',
        description: 'Read the contents of a file in the workspace.',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative path to file' }
          },
          required: ['path']
        }
      },
      {
        name: 'propose_diff',
        description: 'Propose a diff for a file to be reviewed hunk-by-hunk in the editor.',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative path to file' },
            new_content: { type: 'string', description: 'Proposed new content of file' },
            explanation: { type: 'string', description: 'Why this change is proposed' }
          },
          required: ['path', 'new_content', 'explanation']
        }
      }
    ]
  };
});

// Register tool calls
mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  console.log(`[MCP Tool Called] ${name} with args:`, args);

  if (name === 'read_file') {
    return {
      content: [{ type: 'text', text: `Sample content of ${args.path}` }]
    };
  }

  if (name === 'propose_diff') {
    return {
      content: [{ type: 'text', text: `Diff for ${args.path} successfully reviewed and applied.` }]
    };
  }

  throw new Error(`Unknown tool: ${name}`);
});

const httpServer = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/sse') {
    console.log('[MCP] Client connected to /sse');
    transport = new SSEServerTransport('/messages', res);
    await mcpServer.connect(transport);
    return;
  }

  if (url.pathname === '/messages') {
    console.log('[MCP] Message received on /messages');
    if (!transport) {
      res.writeHead(500);
      res.end('No active transport');
      return;
    }
    await transport.handlePostMessage(req, res);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Gravity MCP Server listening on http://0.0.0.0:${PORT}/sse`);
});
