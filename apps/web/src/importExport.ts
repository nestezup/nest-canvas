import type { CanvasEdge, CanvasNode, Scene } from "./types";

export type ParsedCanvas = {
  name?: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  skippedNodes: number;
  skippedEdges: number;
};

const NODE_TYPES = ["text", "file", "link", "group"];
const SIDES = new Set(["top", "right", "bottom", "left"]);

function int(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function parseCanvasText(text: string): { ok: true; canvas: ParsedCanvas } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return { ok: false, error: "JSON Canvas 코드를 붙여넣어 주세요. `{ \"nodes\": [...] }` 형태입니다." };
  }
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch (e) {
    return { ok: false, error: `JSON 파싱 실패: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (Array.isArray(data)) data = { nodes: data };
  if (typeof data !== "object" || data === null) {
    return { ok: false, error: "JSON 객체가 아닙니다." };
  }
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.nodes)) {
    return { ok: false, error: "`nodes` 배열이 없습니다. JSON Canvas 포맷이 맞는지 확인해 주세요." };
  }

  const nodes: CanvasNode[] = [];
  let skippedNodes = 0;
  const seen = new Set<string>();
  for (const raw of obj.nodes) {
    if (typeof raw !== "object" || raw === null) {
      skippedNodes++;
      continue;
    }
    const n = raw as Record<string, unknown>;
    const x = int(n.x);
    const y = int(n.y);
    const width = int(n.width);
    const height = int(n.height);
    if (
      typeof n.id !== "string" ||
      n.id === "" ||
      seen.has(n.id) ||
      typeof n.type !== "string" ||
      !NODE_TYPES.includes(n.type) ||
      x === null ||
      y === null ||
      width === null ||
      height === null
    ) {
      skippedNodes++;
      continue;
    }
    seen.add(n.id);
    nodes.push({ ...(n as CanvasNode), x, y, width, height });
  }
  if (nodes.length === 0) {
    return { ok: false, error: "유효한 노드가 하나도 없습니다." };
  }

  const nodeIds = seen;
  const edges: CanvasEdge[] = [];
  let skippedEdges = 0;
  const edgeIds = new Set<string>();
  for (const raw of Array.isArray(obj.edges) ? obj.edges : []) {
    if (typeof raw !== "object" || raw === null) {
      skippedEdges++;
      continue;
    }
    const e = raw as Record<string, unknown>;
    if (
      typeof e.id !== "string" ||
      e.id === "" ||
      typeof e.fromNode !== "string" ||
      !nodeIds.has(e.fromNode) ||
      typeof e.toNode !== "string" ||
      !nodeIds.has(e.toNode)
    ) {
      skippedEdges++;
      continue;
    }
    if (edgeIds.has(e.id)) {
      skippedEdges++;
      continue;
    }
    edgeIds.add(e.id);
    const out: CanvasEdge = { ...(e as CanvasEdge) };
    if (out.fromSide !== undefined && !SIDES.has(out.fromSide)) delete out.fromSide;
    if (out.toSide !== undefined && !SIDES.has(out.toSide)) delete out.toSide;
    edges.push(out);
  }

  return {
    ok: true,
    canvas: {
      name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : undefined,
      nodes,
      edges,
      skippedNodes,
      skippedEdges,
    },
  };
}

export function subsetCanvas(canvas: ParsedCanvas, nodeIds: Set<string>): ParsedCanvas {
  const nodes = canvas.nodes.filter((n) => nodeIds.has(n.id));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = canvas.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode));
  return { ...canvas, nodes, edges };
}

export function mergeScenes(current: Scene, imported: ParsedCanvas): Scene {
  const curNodes = current.nodes ?? [];
  const curEdges = current.edges ?? [];

  const curMaxX = curNodes.length
    ? Math.max(...curNodes.map((n) => n.x + (n.width ?? 0)))
    : 0;
  const curMinY = curNodes.length ? Math.min(...curNodes.map((n) => n.y)) : 0;
  const minX = imported.nodes.length ? Math.min(...imported.nodes.map((n) => n.x)) : 0;
  const minY = imported.nodes.length ? Math.min(...imported.nodes.map((n) => n.y)) : 0;
  const offX = curMaxX + 160 - minX;
  const offY = curMinY - minY;

  const existing = new Set(curNodes.map((n) => n.id));
  const idMap = new Map<string, string>();
  const newNodes = imported.nodes.map((n) => {
    let id = n.id;
    if (existing.has(id)) {
      id = crypto.randomUUID();
      idMap.set(n.id, id);
    }
    return { ...n, id, x: n.x + offX, y: n.y + offY };
  });

  const remap = (id: string) => idMap.get(id) ?? id;
  const newEdges = imported.edges.map((e) => ({
    ...e,
    id: crypto.randomUUID(),
    fromNode: remap(e.fromNode),
    toNode: remap(e.toNode),
  }));

  return {
    ...current,
    nodes: [...curNodes, ...newNodes],
    edges: [...curEdges, ...newEdges],
  };
}

export function sceneToText(scene: Scene): string {
  const out = {
    nodes: scene.nodes ?? [],
    edges: scene.edges ?? [],
  };
  return JSON.stringify(out, null, 2);
}
