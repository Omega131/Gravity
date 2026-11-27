process.env.NETWORK_POLICY_ENABLED = "false";
process.env.MODEL_HTTP_HEADERS_TIMEOUT_MS = "600000";
process.env.OUTBOUND_HTTP_HEADERS_TIMEOUT_MS = "600000";
process.env.PORT = "8790";
process.env.HOST = "0.0.0.0";

// Groq API compatibility filter for global fetch
const origFetch = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  if (init?.body && typeof init.body === "string") {
    const urlStr = typeof input === "string" ? input : input?.url || "";
    if (urlStr.includes("api.groq.com")) {
      try {
        const data = JSON.parse(init.body);
        if (Array.isArray(data.messages)) {
          let modified = false;
          for (const msg of data.messages) {
            if (msg && typeof msg === "object") {
              if ("reasoning_content" in msg) {
                delete msg.reasoning_content;
                modified = true;
              }
              if ("thinking_blocks" in msg) {
                delete msg.thinking_blocks;
                modified = true;
              }
            }
          }
          if (modified) {
            init.body = JSON.stringify(data);
          }
        }
      } catch { }
    }
  }
  return origFetch.apply(this, arguments);
};

const mainPath = "file:///C:/Users/prath/AppData/Local/npm-cache/_npx/18da9bb0c07c9a14/node_modules/@truefoundry/trueforge/dist/main.js";
await import(mainPath);
