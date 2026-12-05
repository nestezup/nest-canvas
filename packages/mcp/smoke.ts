import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "bun",
  args: ["run", "src/index.ts"],
  cwd: import.meta.dir,
  stderr: "inherit",
});
const client = new Client({ name: "net-canvas-smoke", version: "0.0.1" });

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean };
async function tool(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return (await client.callTool({ name, arguments: args })) as unknown as ToolResult;
}
const txt = (r: ToolResult) => r.content[0]?.text ?? "";
const j = (r: ToolResult) => JSON.parse(txt(r));

await client.connect(transport);

const tools = (await client.listTools()).tools.map((t) => t.name);
console.log("TOOLS:", tools.length, "→", tools.join(", "));

const doc = j(await tool("create_document", { name: "MCP 테스트" }));
console.log("DOC:", doc.id);

const created = j(
  await tool("create_nodes", {
    documentId: doc.id,
    nodes: [
      { type: "text", x: 0, y: 0, text: "# MCP로 만든 카드", color: "5" },
      { type: "text", x: 400, y: 60, text: "둘째 카드" },
    ],
  })
);
console.log("NODES:", created.ids);

const edges = j(
  await tool("create_edges", {
    documentId: doc.id,
    edges: [{ fromNode: created.ids[0], toNode: created.ids[1], label: "MCP 연결" }],
  })
);
console.log("EDGE:", edges.ids);

const patched = j(
  await tool("update_nodes", {
    documentId: doc.id,
    updates: [{ id: created.ids[1], patch: { color: "2" } }],
  })
);
console.log("PATCH:", JSON.stringify(patched.results));

const shot = txt(await tool("get_screenshot", { documentId: doc.id }));
console.log("SCREENSHOT:", shot.length, "bytes | 카드 포함:", shot.includes("MCP로 만든 카드"));

const sel = txt(await tool("select_nodes", { documentId: doc.id, ids: [created.ids[0]] }));
console.log("SELECT:", sel);

const mer = j(
  await tool("run_mermaid", {
    documentId: doc.id,
    code: "flowchart TD\n A[MCP] --> B[캔버스]",
    theme: "forest",
  })
);
console.log("MERMAID:", mer.type, Math.round(mer.width) + "x" + Math.round(mer.height));

const snap = txt(await tool("snapshot", { documentId: doc.id }));
console.log("SNAPSHOT:", snap);

const badRes = await tool("create_edges", {
  documentId: doc.id,
  edges: [{ fromNode: "ghost", toNode: "ghost2" }],
});
const bad = txt(badRes);
console.log("BAD EDGE ERROR:", badRes.isError ? "✔ isError" : "✘ no error", "|", bad.slice(0, 100));

await client.close();
console.log("SMOKE OK");
