export const COLOR_PRESETS: Record<string, string> = {
  "1": "#e03e3e",
  "2": "#d09035",
  "3": "#d0a023",
  "4": "#448361",
  "5": "#3ea7d3",
  "6": "#9063d2",
};

export type CanvasNode = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  url?: string;
  label?: string;
  [key: string]: unknown;
};

export type CanvasEdge = {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: string;
  toSide?: string;
  fromEnd?: string;
  toEnd?: string;
  label?: string;
  color?: string;
  [key: string]: unknown;
};

export type Scene = {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  [key: string]: unknown;
};

const SIDES = ["top", "right", "bottom", "left"];
const NODE_TYPES = ["text", "file", "link", "group", "mermaid", "draw"];

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

export function validateScene(input: unknown): Scene {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const nodesIn = Array.isArray(raw.nodes) ? raw.nodes : [];
  const edgesIn = Array.isArray(raw.edges) ? raw.edges : [];

  const seen = new Set<string>();
  const nodes = nodesIn.filter((n): n is CanvasNode => {
    if (typeof n !== "object" || n === null) return false;
    const o = n as Record<string, unknown>;
    if (typeof o.id !== "string" || o.id === "" || seen.has(o.id)) return false;
    if (typeof o.type !== "string" || !NODE_TYPES.includes(o.type)) return false;
    for (const k of ["x", "y", "width", "height"] as const) {
      if (num(o[k]) === undefined) return false;
    }
    seen.add(o.id);
    return true;
  }).map((n) => ({
    ...n,
    x: num(n.x)!,
    y: num(n.y)!,
    width: num(n.width)!,
    height: num(n.height)!,
  }));

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = edgesIn.filter((e): e is CanvasEdge => {
    if (typeof e !== "object" || e === null) return false;
    const o = e as Record<string, unknown>;
    if (typeof o.id !== "string" || o.id === "") return false;
    if (typeof o.fromNode !== "string" || !nodeIds.has(o.fromNode)) return false;
    if (typeof o.toNode !== "string" || !nodeIds.has(o.toNode)) return false;
    return true;
  }).map((e) => ({
    ...e,
    ...(SIDES.includes(e.fromSide as string) ? {} : { fromSide: undefined }),
    ...(SIDES.includes(e.toSide as string) ? {} : { toSide: undefined }),
  }));

  const scene: Scene = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k !== "nodes" && k !== "edges") scene[k] = v;
  }
  scene.nodes = nodes;
  scene.edges = edges;
  return scene;
}

export function emptyScene(name: string): Scene {
  return { name, nodes: [], edges: [] };
}
