import { getStroke } from "perfect-freehand";
import type { CanvasNode } from "../types";

export type DrawTool = "pen" | "highlighter";
export type ShapeTool = "rect" | "ellipse" | "arrow";

export type DrawStroke = {
  tool: DrawTool;
  points: number[];
  size: number;
  color: string;
};

export function flatToPoints(flat: number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 3) {
    out.push([flat[i], flat[i + 1], flat[i + 2] ?? 0.5]);
  }
  return out;
}

export function pointsToFlat(points: [number, number, number][]): number[] {
  const out: number[] = [];
  for (const [x, y, p] of points) {
    out.push(round1(x), round1(y), round2(p));
  }
  return out;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function boundsOf(points: [number, number, number][], pad: number) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 1, height: 1 };
  return {
    x: Math.floor(minX - pad),
    y: Math.floor(minY - pad),
    width: Math.max(1, Math.ceil(maxX - minX + pad * 2)),
    height: Math.max(1, Math.ceil(maxY - minY + pad * 2)),
  };
}

function getSvgPathFromStroke(points: number[][]): string {
  if (points.length === 0) return "";
  const d: string[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    if (i === 0) d.push(`M ${x0} ${y0}`);
    d.push(`Q ${x0} ${y0} ${mx} ${my}`);
  }
  d.push("Z");
  return d.join(" ");
}

export function strokeToPath(stroke: DrawStroke): string {
  const pts = flatToPoints(stroke.points);
  if (pts.length === 0) return "";
  const allDefaultPressure = pts.every((p) => Math.abs(p[2] - 0.5) < 0.01);
  const outline = getStroke(pts, {
    size: stroke.size,
    thinning: stroke.tool === "highlighter" ? 0 : 0.55,
    smoothing: 0.6,
    streamline: 0.55,
    simulatePressure: allDefaultPressure,
    last: true,
  });
  return getSvgPathFromStroke(outline);
}

export type DrawNodeRaw = CanvasNode & {
  stroke?: DrawStroke;
  shape?: ShapeTool;
};

export function isDrawLike(n: { type: string }): boolean {
  return n.type === "draw";
}

export function strokeHit(
  node: DrawNodeRaw,
  px: number,
  py: number,
  radius: number
): boolean {
  if (px < node.x - radius || px > node.x + node.width + radius) return false;
  if (py < node.y - radius || py > node.y + node.height + radius) return false;
  if (node.shape) return true;
  const stroke = node.stroke;
  if (!stroke) return false;
  const half = stroke.size / 2 + radius;
  const lx = px - node.x;
  const ly = py - node.y;
  const pts = flatToPoints(stroke.points);
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1];
    const [x2, y2] = pts[i];
    if (segmentDistance(lx, ly, x1, y1, x2, y2) <= half) return true;
  }
  return false;
}

function segmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function makeStrokeNode(
  id: string,
  points: [number, number, number][],
  tool: DrawTool,
  size: number,
  color: string
): DrawNodeRaw {
  const pad = size / 2 + 4;
  const bounds = boundsOf(points, pad);
  const local = points.map(
    ([x, y, p]) => [x - bounds.x, y - bounds.y, p] as [number, number, number]
  );
  return {
    id,
    type: "draw",
    ...bounds,
    stroke: {
      tool,
      points: pointsToFlat(local),
      size,
      color,
    },
  };
}

export function makeShapeNode(
  id: string,
  shape: ShapeTool,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number,
  color: string
): DrawNodeRaw {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const width = Math.max(2, Math.abs(x2 - x1));
  const height = Math.max(2, Math.abs(y2 - y1));
  return {
    id,
    type: "draw",
    shape,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    stroke: { tool: "pen", points: [], size, color },
    flipX: x1 > x2,
    flipY: y1 > y2,
  };
}
