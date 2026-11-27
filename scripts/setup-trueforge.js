/**
 * TrueForge Setup & Agent Provisioning Script
 * Team: contEXT | Extension: Gravity
 * 
 * Configures model providers and registers the Gravity agent definition in TrueForge.
 */

const fs = require('fs');
const path = require('path');

const configPath = fs.existsSync(path.join(__dirname, '../config/model-config.json'))
  ? path.join(__dirname, '../config/model-config.json')
  : path.join(__dirname, '../config/model-config.example.json');

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const BASE_URL = config.trueforge_url || 'http://localhost:8790';

// Helper to normalize resource names to 2-64 lowercase chars, letters/numbers and hyphens
function toResourceName(str) {
  return str.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
}

async function main() {
  console.log(`Connecting to TrueForge at ${BASE_URL}...`);
  try {
    const healthRes = await fetch(`${BASE_URL}/healthz`);
    if (!healthRes.ok) throw new Error(`Healthcheck failed: ${healthRes.statusText}`);
    const healthData = await healthRes.json();
    console.log(`✓ TrueForge is online (version: ${healthData.version})`);
  } catch (err) {
    console.error(`✗ Cannot connect to TrueForge at ${BASE_URL}. Ensure TrueForge is running.`);
    process.exit(1);
  }

  // 1. Register Model Providers
  console.log('\n--- Configuring Model Providers ---');
  for (const provider of config.providers || []) {
    let manifest;
    const models = (provider.models || []).map(m => ({
      model_id: m.name,
      name: toResourceName(m.name),
      properties: {}
    }));

    if (provider.type === 'google-gemini') {
      const apiKey = (Array.isArray(provider.api_keys) && provider.api_keys.length > 0)
        ? provider.api_keys[0]
        : (provider.api_key || 'dummy-placeholder-key');
      manifest = {
        type: 'google-gemini',
        auth: { api_key: apiKey },
        models
      };
    } else if (provider.type === 'custom') {
      manifest = {
        type: 'custom',
        name: toResourceName(provider.name),
        base_url: provider.base_url,
        ...(provider.api_key ? { auth: { api_key: provider.api_key } } : {}),
        models
      };
    }

    if (manifest) {
      try {
        const res = await fetch(`${BASE_URL}/api/v1/settings/model-providers`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ manifest })
        });
        if (res.ok) {
          console.log(`✓ Configured model provider: ${provider.name}`);
        } else {
          const errText = await res.text();
          console.warn(`! Note for provider ${provider.name}: ${errText}`);
        }
      } catch (err) {
        console.warn(`! Failed to configure provider ${provider.name}: ${err.message}`);
      }
    }
  }

  // 2. Register Gravity Agent Definition
  console.log('\n--- Registering Gravity Agent Definition ---');
  const primaryProvider = toResourceName(config.agent?.primary_model?.provider || 'google-gemini');
  const primaryModelName = toResourceName(config.agent?.primary_model?.name || 'gemini-2.0-flash');
  const modelFQN = `${primaryProvider}/${primaryModelName}`;

  const agentSpec = {
    name: 'gravity',
    description: 'Gravity coding agent powered by TrueForge (contEXT)',
    manifest: {
      model: {
        name: modelFQN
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
          name: 'gravity-editor',
          preload: false,
          preload_tools: ['read_file', 'search_workspace']
        }
      ],
      config: {
        iteration_limit: 512,
        context_management: {
          compaction: { enabled: true },
          large_tool_response: { enabled: true }
        },
        dynamic_sub_agents: { enabled: true }
      }
    }
  };

  try {
    let agentRes = await fetch(`${BASE_URL}/api/v1/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(agentSpec)
    });
    if (agentRes.status === 409) {
      // Look up existing agent ID and update via PATCH
      const listRes = await fetch(`${BASE_URL}/api/v1/agents`);
      if (listRes.ok) {
        const listData = await listRes.json();
        const existing = (listData.data || []).find(a => a.name === 'gravity');
        if (existing) {
          agentRes = await fetch(`${BASE_URL}/api/v1/agents/${existing.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              manifest: agentSpec.manifest
            })
          });
        }
      }
    }
    if (agentRes.ok) {
      console.log('✓ Successfully configured agent: gravity');
    } else {
      const err = await agentRes.text();
      console.log(`Agent registration status: ${agentRes.status} (${err})`);
    }
  } catch (err) {
    console.error(`Failed to register agent: ${err.message}`);
  }

  // 3. Register Editor MCP Server
  console.log('\n--- Registering Editor MCP Server ---');
  try {
    const mcpManifest = {
      name: 'gravity-editor',
      description: 'Gravity Editor Capabilities (read_file, search_workspace, propose_diff, etc.)',
      type: 'remote',
      url: 'http://127.0.0.1:9123/sse'
    };
    const mcpRes = await fetch(`${BASE_URL}/api/v1/settings/mcp-servers`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manifest: mcpManifest })
    });
    if (mcpRes.ok) {
      console.log('✓ Registered Editor MCP Server: gravity-editor');
    } else {
      console.warn(`! MCP registration status: ${mcpRes.status} (${await mcpRes.text()})`);
    }
  } catch (err) {
    console.warn(`! Failed to register MCP server: ${err.message}`);
  }

  console.log('\n✓ TrueForge setup complete.');
}

main().catch(console.error);
