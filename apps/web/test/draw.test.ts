import { describe, expect, it } from "bun:test";
import {
  boundsOf,
  flatToPoints,
  makeShapeNode,
  makeStrokeNode,
  pointsToFlat,
  strokeHit,
  strokeToPath,
} from "../src/canvas/draw";

describe("stroke helpers", () => {
  it("computes bounds with padding", () => {
    const pts: [number, number, number][] = [
      [10, 20, 0.5],
      [50, 60, 0.7],
      [30, 10, 0.3],
    ];
    const b = boundsOf(pts, 4);
    expect(b.x).toBe(6);
    expect(b.y).toBe(6);
    expect(b.width).toBe(48);
    expect(b.height).toBe(58);
  });

  it("stores points relative to node origin and renders a path", () => {
    const pts: [number, number, number][] = [
      [100, 100, 0.4],
      [120, 130, 0.9],
      [150, 120, 0.2],
    ];
    const node = makeStrokeNode("s1", pts, "pen", 4, "#111111");
    expect(node.type).toBe("draw");
    expect(node.stroke?.tool).toBe("pen");
    const local = flatToPoints(node.stroke!.points);
    expect(local.length).toBe(3);
    const offsetX = pts[0][0] - local[0][0];
    expect(offsetX).toBe(node.x);
    expect(Math.abs(local[1][2] - 0.9)).toBeLessThan(0.01);
    const path = strokeToPath(node.stroke!);
    expect(path.startsWith("M ")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);
  });

  it("round-trips flat point arrays", () => {
    const pts: [number, number, number][] = [
      [1.234, 2.345, 0.555],
      [10, 20, 0.5],
    ];
    const flat = pointsToFlat(pts);
    expect(flat[0]).toBe(1.2);
    expect(flat[2]).toBe(0.56);
    const back = flatToPoints(flat);
    expect(back.length).toBe(2);
  });

  it("hit-tests strokes near their path only", () => {
    const pts: [number, number, number][] = [
      [0, 0, 0.5],
      [100, 0, 0.5],
    ];
    const node = makeStrokeNode("s2", pts, "pen", 4, "#000");
    expect(strokeHit(node, 50, 0, 2)).toBe(true);
    expect(strokeHit(node, 50, 40, 2)).toBe(false);
    expect(strokeHit(node, 500, 500, 2)).toBe(false);
  });

  it("creates shape nodes with flip flags", () => {
    const node = makeShapeNode("r1", "rect", 200, 180, 100, 80, 2, "#000");
    expect(node.shape).toBe("rect");
    expect(node.x).toBe(100);
    expect(node.y).toBe(80);
    expect(node.width).toBe(100);
    expect(node.height).toBe(100);
    expect(node.flipX).toBe(true);
    expect(node.flipY).toBe(true);
  });

  it("highlighter strokes are uniform width", () => {
    const pts: [number, number, number][] = [
      [0, 0, 0.2],
      [50, 10, 0.8],
      [100, 0, 0.5],
    ];
    const pen = makeStrokeNode("p", pts, "pen", 4, "#000");
    const hi = makeStrokeNode("h", pts, "highlighter", 18, "#ff0");
    expect(strokeToPath(pen.stroke!).length).toBeGreaterThan(10);
    expect(strokeToPath(hi.stroke!).length).toBeGreaterThan(10);
    expect(hi.stroke!.size).toBe(18);
  });
});
