import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import rough from "roughjs";

export const SketchContext = createContext(false);

export function useSketch(): boolean {
  return useContext(SketchContext);
}

export function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(h) % 2147483646) + 1;
}

export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}

type RectProps = {
  w: number;
  h: number;
  color: string;
  seed: number;
  dashed?: boolean;
  strokeWidth?: number;
  roughness?: number;
};

export function SketchRect({
  w,
  h,
  color,
  seed,
  dashed,
  strokeWidth = 1.6,
  roughness = 1.25,
}: RectProps) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg || w < 4 || h < 4) return;
    svg.innerHTML = "";
    const rc = rough.svg(svg);
    const node = rc.rectangle(1.5, 1.5, w - 3, h - 3, {
      roughness,
      bowing: 1.2,
      stroke: color,
      strokeWidth,
      seed,
      ...(dashed ? { strokeLineDash: [9, 7] } : {}),
    });
    svg.appendChild(node);
  }, [w, h, color, seed, dashed, strokeWidth, roughness]);
  return (
    <svg
      ref={ref}
      width={w}
      height={h}
      className="sketch-frame"
      aria-hidden="true"
      focusable="false"
    />
  );
}

type EdgeProps = {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sp?: string;
  tp?: string;
  color: string;
  seed: number;
  strokeWidth?: number;
};

function dirOf(pos?: string): [number, number] {
  switch (pos) {
    case "left":
      return [-1, 0];
    case "top":
      return [0, -1];
    case "bottom":
      return [0, 1];
    default:
      return [1, 0];
  }
}

export function SketchEdge({ sx, sy, tx, ty, sp, tp, color, seed, strokeWidth = 2 }: EdgeProps) {
  const gRef = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = gRef.current;
    const root = g?.ownerSVGElement;
    if (!g || !root) return;
    g.innerHTML = "";
    const rc = rough.svg(root);

    const [sdx, sdy] = dirOf(sp);
    const [tdx, tdy] = dirOf(tp);
    const dist = Math.hypot(tx - sx, ty - sy);
    const off = Math.max(40, Math.min(170, dist * 0.42));
    const c1 = { x: sx + sdx * off, y: sy + sdy * off };
    const c2 = { x: tx + tdx * off, y: ty + tdy * off };

    const pts: [number, number][] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const mt = 1 - t;
      pts.push([
        mt * mt * mt * sx + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * tx,
        mt * mt * mt * sy + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * ty,
      ]);
    }

    g.appendChild(
      rc.curve(pts, {
        stroke: color,
        strokeWidth,
        roughness: 1.15,
        bowing: 0.8,
        seed,
      })
    );

    const p1 = pts[pts.length - 3];
    const p2 = pts[pts.length - 1];
    const ang = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
    const len = 13;
    for (const da of [Math.PI * 0.82, -Math.PI * 0.82]) {
      g.appendChild(
        rc.line(
          p2[0],
          p2[1],
          p2[0] + Math.cos(ang + da) * len,
          p2[1] + Math.sin(ang + da) * len,
          { stroke: color, strokeWidth, roughness: 1.1, seed: seed + 1 }
        )
      );
    }
  }, [sx, sy, tx, ty, sp, tp, color, seed, strokeWidth]);
  return <g ref={gRef} />;
}
