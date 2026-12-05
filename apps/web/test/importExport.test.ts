import { describe, expect, it } from "bun:test";
import {
  mergeScenes,
  parseCanvasText,
  sceneToText,
  subsetCanvas,
} from "../src/importExport";

const VALID = JSON.stringify({
  nodes: [
    { id: "ob1", type: "text", x: 0, y: 0, width: 250, height: 120, color: "5", text: "# 첫" },
    { id: "ob2", type: "text", x: 300, y: 100, width: 250, height: 120, text: "둘" },
    { id: "bad", type: "stickynote", x: 1, y: 1, width: 10, height: 10 },
    { id: "ob1", type: "text", x: 5, y: 5, width: 10, height: 10 },
  ],
  edges: [
    { id: "e1", fromNode: "ob1", fromSide: "right", toNode: "ob2", toSide: "left", label: "흐름" },
    { id: "e2", fromNode: "ob1", toNode: "ghost" },
    { id: "e3", fromNode: "ob1", fromSide: "diagonal", toNode: "ob2" },
  ],
});

describe("parseCanvasText", () => {
  it("parses valid canvas, drops invalid nodes/edges, fixes bad sides", () => {
    const r = parseCanvasText(VALID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.canvas.nodes.map((n) => n.id)).toEqual(["ob1", "ob2"]);
    expect(r.canvas.nodes[0].text).toBe("# 첫");
    expect(r.canvas.edges.map((e) => e.id)).toEqual(["e1", "e3"]);
    expect(r.canvas.edges[1].fromSide).toBeUndefined();
    expect(r.canvas.skippedNodes).toBe(2);
    expect(r.canvas.skippedEdges).toBe(1);
  });

  it("accepts a bare nodes array and reads name", () => {
    const r = parseCanvasText(
      JSON.stringify({ name: "옵시디언 문서", nodes: [{ id: "n", type: "text", x: 0, y: 0, width: 10, height: 10 }] })
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.canvas.name).toBe("옵시디언 문서");
    expect(r.canvas.edges).toEqual([]);
  });

  it("rejects non-JSON and JSON without nodes", () => {
    expect(parseCanvasText("graph TD").ok).toBe(false);
    expect(parseCanvasText('{"foo":1}').ok).toBe(false);
    expect(parseCanvasText("{invalid json").ok).toBe(false);
    expect(
      parseCanvasText(JSON.stringify({ nodes: [{ id: "x", type: "text", x: "?", y: 0, width: 1, height: 1 }] })).ok
    ).toBe(false);
  });
});

describe("subsetCanvas", () => {
  it("keeps selected nodes and only edges fully inside", () => {
    const parsed = parseCanvasText(VALID);
    if (!parsed.ok) throw new Error("unreachable");
    const sub = subsetCanvas(parsed.canvas, new Set(["ob2"]));
    expect(sub.nodes.map((n) => n.id)).toEqual(["ob2"]);
    expect(sub.edges).toEqual([]);
  });
});

describe("mergeScenes", () => {
  it("offsets imported content to the right and remaps colliding ids", () => {
    const parsed = parseCanvasText(VALID);
    if (!parsed.ok) throw new Error("unreachable");
    const current = {
      nodes: [
        { id: "ob1", type: "text", x: 0, y: 0, width: 100, height: 100, text: "기존" },
      ],
      edges: [],
    };
    const merged = mergeScenes(current, parsed.canvas);
    expect(merged.nodes).toHaveLength(3);
    const imported = merged.nodes.filter((n) => n.text !== "기존");
    const xs = imported.map((n) => n.x);
    expect(Math.min(...xs)).toBe(100 + 160);
    const ob1New = merged.nodes.find((n) => n.text === "# 첫");
    expect(ob1New).toBeDefined();
    expect(ob1New!.id).not.toBe("ob1");
    const e = merged.edges[0];
    expect(e.fromNode).toBe(ob1New!.id);
    expect(merged.edges.every((x) => x.id !== "e1" && x.id !== "e3")).toBe(true);
    expect(merged.nodes.find((n) => n.text === "기존")).toBeDefined();
  });
});

describe("sceneToText", () => {
  it("produces nodes/edges JSON without extra root fields", () => {
    const out = JSON.parse(sceneToText({ name: "x", updatedAt: "t", nodes: [], edges: [] }));
    expect(Object.keys(out).sort()).toEqual(["edges", "nodes"]);
  });
});
