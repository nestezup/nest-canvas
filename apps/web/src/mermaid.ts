import type { CanvasEdge, CanvasNode } from "./types";

export type MermaidCanvas = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  subgraphGroups: CanvasNode[];
  width: number;
  height: number;
};

const DIAGRAM_KEYWORD =
  /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|quadrantChart|sankey|gitGraph|requirementDiagram|C4Context|packet|radar|roadmap)\b/m;

export function isMermaidText(text: string): boolean {
  return DIAGRAM_KEYWORD.test(text);
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureLabel(text: string, maxLineChars = 18): { width: number; height: number } {
  if (typeof document !== "undefined" && !measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  const lines = String(text || "")
    .split(/\n|<br\s*\/?>/i)
    .flatMap((line) => {
      const words = line.split(/\s+/);
      const out: string[] = [];
      let cur = "";
      for (const w of words) {
        if ((cur + " " + w).trim().length > maxLineChars) {
          if (cur) out.push(cur);
          cur = w;
        } else {
          cur = (cur + " " + w).trim();
        }
      }
      if (cur) out.push(cur);
      return out.length ? out : [""];
    });
  let width = 0;
  if (measureCtx) {
    measureCtx.font = "13px system-ui, sans-serif";
    for (const l of lines) width = Math.max(width, measureCtx.measureText(l).width);
  } else {
    width = Math.min(maxLineChars, Math.max(...lines.map((l) => l.length))) * 7.5;
  }
  return {
    width: Math.round(Math.max(90, width + 36)),
    height: Math.round(Math.max(42, lines.length * 19 + 24)),
  };
}

function side(from: { x: number; y: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    return { fromSide: dx >= 0 ? "right" : "left", toSide: dx >= 0 ? "left" : "right" };
  }
  return { fromSide: dy >= 0 ? "bottom" : "top", toSide: dy >= 0 ? "top" : "bottom" };
}

export async function convertMermaidFlowchart(
  code: string
): Promise<{ ok: true; canvas: MermaidCanvas } | { ok: false; error: string; type?: string }> {
  const [{ parse: peleParse }, dagreModule] = await Promise.all([
    import("pele"),
    import("@dagrejs/dagre"),
  ]);
  const dagre = dagreModule.default;
  let model;
  try {
    model = peleParse(code);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `머메이드 파싱 실패: ${msg}` };
  }
  if (model.type !== "flowchart") {
    return {
      ok: false,
      error: `'${model.type}' 다이어그램은 편집 가능 노드로 변환할 수 없습니다. SVG 노드로 삽입하세요.`,
      type: model.type,
    };
  }
  const flow = model as import("pele").FlowchartModel;

  const nodeIds = [...flow.nodes.keys()];
  if (nodeIds.length === 0) return { ok: false, error: "노드가 없습니다." };

  const g = new dagre.graphlib.Graph();
  const dir = /^(LR|RL)$/.test(flow.direction ?? "") ? "LR" : "TB";
  g.setGraph({ rankdir: dir, nodesep: 50, ranksep: 70, marginx: 30, marginy: 30 });
  g.setDefaultEdgeLabel(() => ({}));

  const sizes = new Map<string, { width: number; height: number }>();
  for (const id of nodeIds) {
    const n = flow.nodes.get(id)!;
    const size = measureLabel(n.text || n.id);
    sizes.set(id, size);
    g.setNode(id, size);
  }
  for (const e of flow.edges) {
    if (g.hasEdge(e.start, e.end)) continue;
    g.setEdge(e.start, e.end);
  }
  dagre.layout(g);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const nodes: CanvasNode[] = nodeIds.map((id) => {
    const pos = g.node(id);
    const size = sizes.get(id)!;
    const n = flow.nodes.get(id)!;
    const x = Math.round(pos.x - pos.width / 2);
    const y = Math.round(pos.y - pos.height / 2);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + pos.width);
    maxY = Math.max(maxY, y + pos.height);
    return {
      id,
      type: "text",
      x,
      y,
      width: pos.width,
      height: pos.height,
      text: n.text || n.id,
    };
  });

  const edges: CanvasEdge[] = [];
  let edgeSeq = 0;
  for (const e of flow.edges) {
    const a = g.node(e.start);
    const b = g.node(e.end);
    if (!a || !b) continue;
    const s = side(a, b);
    edges.push({
      id: `me-${++edgeSeq}`,
      fromNode: e.start,
      toNode: e.end,
      ...s,
      ...(e.text ? { label: e.text } : {}),
    });
  }

  const subgraphGroups: CanvasNode[] = [];
  for (const sg of flow.subgraphs) {
    const memberNodes = nodes.filter((n) => sg.nodes.includes(n.id));
    if (memberNodes.length === 0) continue;
    const gx = Math.min(...memberNodes.map((n) => n.x)) - 40;
    const gy = Math.min(...memberNodes.map((n) => n.y)) - 56;
    const gw = Math.max(...memberNodes.map((n) => n.x + n.width)) + 40 - gx;
    const gh = Math.max(...memberNodes.map((n) => n.y + n.height)) + 40 - gy;
    subgraphGroups.push({
      id: sg.id,
      type: "group",
      x: Math.round(gx),
      y: Math.round(gy),
      width: Math.round(gw),
      height: Math.round(gh),
      label: sg.title || sg.id,
    });
  }

  const shift = (dx: number, dy: number) => {
    for (const n of [...nodes, ...subgraphGroups]) {
      n.x -= dx;
      n.y -= dy;
    }
    minX -= dx;
    minY -= dy;
    maxX -= dx;
    maxY -= dy;
  };
  shift(minX, minY);

  return {
    ok: true,
    canvas: {
      nodes,
      edges,
      subgraphGroups,
      width: Math.round(maxX),
      height: Math.round(maxY),
    },
  };
}
