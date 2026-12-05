import { describe, expect, it } from "bun:test";
import { convertMermaidFlowchart, isMermaidText } from "../src/mermaid";

const FLOWCHART = `flowchart TD
  A[시작] --> B{로그인?}
  B -- 예 --> C[대시보드]
  B -- 아니오 --> D[가입 페이지]
  C --> E[완료]
`;

describe("isMermaidText", () => {
  it("detects mermaid keywords", () => {
    expect(isMermaidText("flowchart TD\nA-->B")).toBe(true);
    expect(isMermaidText("  sequenceDiagram")).toBe(true);
    expect(isMermaidText('{"nodes":[]}')).toBe(false);
    expect(isMermaidText("그냥 텍스트")).toBe(false);
  });
});

describe("convertMermaidFlowchart", () => {
  it("converts a flowchart into laid-out nodes and labeled edges", async () => {
    const r = await convertMermaidFlowchart(FLOWCHART);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { nodes, edges } = r.canvas;
    expect(nodes.map((n) => n.id).sort()).toEqual(["A", "B", "C", "D", "E"]);
    expect(nodes.every((n) => n.type === "text" && n.width > 0 && n.height > 0)).toBe(true);
    expect(nodes.every((n) => n.x >= 0 && n.y >= 0)).toBe(true);
    const labels = edges.filter((e) => e.label).map((e) => e.label);
    expect(labels).toContain("예");
    expect(labels).toContain("아니오");
    expect(edges.every((e) => ["top", "right", "bottom", "left"].includes(e.fromSide ?? ""))).toBe(true);
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    expect(byId.A.y).toBeLessThan(byId.B.y);
  });

  it("wraps subgraph members into a group node", async () => {
    const r = await convertMermaidFlowchart(
      `flowchart LR\n subgraph S1 [그룹제목]\n  A[a] --> B[b]\n end\n A --> C[c]`
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.canvas.subgraphGroups.length).toBe(1);
    const sg = r.canvas.subgraphGroups[0];
    expect(sg.label).toBe("그룹제목");
    expect(sg.width).toBeGreaterThan(0);
  });

  it("rejects non-flowchart diagrams with guidance", async () => {
    const r = await convertMermaidFlowchart("sequenceDiagram\n  A->>B: 안녕");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("SVG");
  });

  it("reports parse errors", async () => {
    const r = await convertMermaidFlowchart("flowchart\n  A --> ");
    expect(r.ok).toBe(false);
  });
});
