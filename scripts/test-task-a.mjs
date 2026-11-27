async function run() {
  console.log("Starting Task A TrueForge turn test...");
  const sessionRes = await fetch("http://127.0.0.1:8790/api/v1/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agent: { name: "gravity" } }),
  });
  const sessionData = await sessionRes.json();
  const sessionId = sessionData.data?.id || sessionData.id;
  console.log("Created test session:", sessionId);

  const prompt = `INLINE EDIT REQUEST:
Target File: D:/Projects/flask/src/flask/helpers.py
Selected Line Range: 28 to 34
Selected Code Snippet:
\`\`\`python
def get_debug_flag() -> bool:
    """Get whether debug mode should be enabled for the app, indicated by the
    :envvar:\`FLASK_DEBUG\` environment variable. The default is "False".
    """
    val = os.environ.get("FLASK_DEBUG")
    return bool(val and val.lower() not in {"0", "false", "no"})
\`\`\`

User Instruction:
Treat the values 'off' and 'n' as false as well, case-insensitively.

Please update the code to satisfy the user instruction.
Call the propose_diff tool with:
- path: "D:/Projects/flask/src/flask/helpers.py"
- new_content: the updated code snippet for the selected function
- start_line: 28
- end_line: 34
- explanation: Treat 'off' and 'n' as false in get_debug_flag`;

  const turnRes = await fetch(`http://127.0.0.1:8790/api/v1/sessions/${sessionId}/turns`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({
      input: [{ type: "user.message", content: prompt }],
      stream: true,
    }),
  });

  if (!turnRes.ok) {
    const err = await turnRes.text();
    console.error("Turn request error:", turnRes.status, err);
    return;
  }

  const reader = turnRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let toolCalled = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (line.startsWith("data:")) {
        const d = line.slice(5).trim();
        if (d && d !== "[DONE]") {
          try {
            const ev = JSON.parse(d);
            const type = ev.type || ev.event_type;
            if (type.includes("delta")) process.stdout.write(ev.delta?.content || "");
            if (type.includes("tool")) {
              toolCalled = true;
              console.log("\n[Tool Call Event]:", type, ev.tool_name || ev.name, JSON.stringify(ev.input || ev.arguments || ev.parameters || {}));
              if (type === "tool.approval.required" || type === "tool_approval_required") {
                fetch(`http://127.0.0.1:8790/api/v1/sessions/${sessionId}/turns/${ev.turn_id}/events`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    type: "user.tool.approval",
                    call_id: ev.call_id,
                    approved: true,
                  }),
                }).catch(() => {});
              }
            }
            if (type === "turn.done") {
              console.log("\n[Turn Done]: Status =", ev.state?.status);
            }
          } catch {}
        }
      }
    }
  }
  console.log("\nTask A turn test completed. Tool called:", toolCalled);
}

run().catch((e) => console.error("Fatal error:", e));
