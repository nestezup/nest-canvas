import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { cardTint, colorOf } from "../colors";
import { useFontResolver } from "../fonts";
import { themeVarsStyle } from "../mermaidThemes";
import { SketchRect, hashSeed, useElementSize, useSketch } from "./sketch";
import { strokeToPath, type DrawNodeRaw } from "./draw";
import rough from "roughjs";
import type { CanvasNode } from "../types";

export type NodeData = {
  raw: CanvasNode;
  onChange: (id: string, patch: Partial<CanvasNode>) => void;
  onMermaidEdit?: (id: string) => void;
};

export type CanvasCardNode = Node<NodeData, "text" | "group" | "link">;

function Sides() {
  return (
    <>
      <Handle type="source" position={Position.Top} id="top" className="side-handle" aria-label="연결점 위" />
      <Handle type="source" position={Position.Right} id="right" className="side-handle" aria-label="연결점 오른쪽" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="side-handle" aria-label="연결점 아래" />
      <Handle type="source" position={Position.Left} id="left" className="side-handle" aria-label="연결점 왼쪽" />
    </>
  );
}

function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text, { async: false }) as string);
}

const TextCardNode = memo(function TextCardNode({
  id,
  data,
  selected,
}: NodeProps<CanvasCardNode>) {
  const raw = data.raw;
  const resolveFont = useFontResolver();
  const sketch = useSketch();
  const { ref: cardRef, size } = useElementSize<HTMLDivElement>();
  const [editing, setEditing] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const text = (raw.text as string) ?? "";
  const html = useMemo(() => renderMarkdown(text), [text]);
  const border = colorOf(raw.color);
  const tint = cardTint(raw.color);
  const typography = {
    fontFamily: resolveFont(raw.font as string | undefined),
    fontSize: typeof raw.fontSize === "number" ? `${raw.fontSize}px` : undefined,
    fontWeight: raw.fontWeight as number | undefined,
    ...(raw.cardFg ? { color: raw.cardFg as string } : {}),
  };

  useEffect(() => {
    if (editing) taRef.current?.focus();
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const v = taRef.current?.value ?? "";
    if (v !== text) data.onChange(id, { text: v });
  };

  return (
    <div
      ref={cardRef}
      className={`card text-card${sketch ? " sketch" : ""}${selected ? " selected" : ""}`}
      style={{
        borderColor: border,
        background: (raw.cardBg as string) ?? tint,
        width: "100%",
        height: "100%",
        ...typography,
      }}
      onDoubleClick={() => !editing && setEditing(true)}
    >
      {sketch && (
        <SketchRect
          w={size.w}
          h={size.h}
          color={border ?? "#a8a29e"}
          seed={hashSeed(id)}
        />
      )}
      {editing ? (
        <textarea
          ref={taRef}
          className="card-editor nodrag nowheel"
          defaultValue={text}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Escape") commit();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) commit();
          }}
        />
      ) : (
        <div
          className="card-body markdown nowheel"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      <Sides />
    </div>
  );
});

const GroupNode = memo(function GroupNode({ id, data, selected }: NodeProps<CanvasCardNode>) {
  const raw = data.raw;
  const sketch = useSketch();
  const { ref: cardRef, size } = useElementSize<HTMLDivElement>();
  const [editing, setEditing] = useState(false);
  const label = (raw.label as string) ?? "";
  const border = colorOf(raw.color);

  return (
    <div
      ref={cardRef}
      className={`card group-card${sketch ? " sketch" : ""}${selected ? " selected" : ""}`}
      style={{ borderColor: border }}
    >
      {sketch && (
        <SketchRect
          w={size.w}
          h={size.h}
          color={border ?? "#a8a29e"}
          seed={hashSeed(id)}
          dashed
        />
      )}
      {editing ? (
        <input
          className="group-label-input nodrag"
          defaultValue={label}
          autoFocus
          onBlur={(e) => {
            setEditing(false);
            if (e.target.value !== label) data.onChange(id, { label: e.target.value });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      ) : (
        <div className="group-label nodrag" onDoubleClick={() => setEditing(true)}>
          {label || "그룹"}
        </div>
      )}
      <Sides />
    </div>
  );
});

const LinkNode = memo(function LinkNode({ id, data, selected }: NodeProps<CanvasCardNode>) {
  const raw = data.raw;
  const sketch = useSketch();
  const { ref: cardRef, size } = useElementSize<HTMLDivElement>();
  const url = (raw.url as string) ?? "";
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {
    /* keep raw */
  }
  return (
    <div
      ref={cardRef}
      className={`card link-card${sketch ? " sketch" : ""}${selected ? " selected" : ""}`}
    >
      {sketch && (
        <SketchRect
          w={size.w}
          h={size.h}
          color={colorOf(raw.color) ?? "#a8a29e"}
          seed={hashSeed(id)}
        />
      )}
      <a
        className="link-content nodrag nowheel"
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        <span className="link-badge">{host.charAt(0).toUpperCase()}</span>
        <span className="link-text">
          <span className="link-host">{host}</span>
          <span className="link-url">{url}</span>
        </span>
      </a>
      <Sides />
    </div>
  );
});

const MermaidNode = memo(function MermaidNode({
  id,
  data,
  selected,
}: NodeProps<CanvasCardNode>) {
  const raw = data.raw;
  const svg = (raw.svg as string) ?? "";
  const safe = useMemo(
    () => DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } }),
    [svg]
  );
  return (
    <div
      className={`card mermaid-card${selected ? " selected" : ""}`}
      style={{
        ...themeVarsStyle(raw.mermaidTheme as string | undefined),
        width: "100%",
        height: "100%",
      }}
      onDoubleClick={() => data.onMermaidEdit?.(id)}
      title="더블클릭: 머메이드 코드 다시 편집"
    >
      <div className="mermaid-body nowheel" dangerouslySetInnerHTML={{ __html: safe }} />
      <Sides />
    </div>
  );
});

function DrawShapeView({ raw, seed }: { raw: DrawNodeRaw; seed: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const shape = raw.shape!;
  const color = raw.stroke?.color ?? "#1f2328";
  const width = raw.stroke?.size ?? 2;
  const w = raw.width;
  const h = raw.height;

  useEffect(() => {
    const svg = ref.current;
    if (!svg || w < 2 || h < 2) return;
    svg.innerHTML = "";
    const rc = rough.svg(svg);
    const pad = Math.max(3, width);
    const opts = { stroke: color, strokeWidth: width, roughness: 1.1, seed };
    if (shape === "rect") {
      svg.appendChild(rc.rectangle(pad, pad, Math.max(1, w - pad * 2), Math.max(1, h - pad * 2), opts));
    } else if (shape === "ellipse") {
      svg.appendChild(rc.ellipse(w / 2, h / 2, Math.max(1, w - pad * 2), Math.max(1, h - pad * 2), opts));
    } else {
      const x1 = raw.flipX ? w - pad : pad;
      const y1 = raw.flipY ? h - pad : pad;
      const x2 = raw.flipX ? pad : w - pad;
      const y2 = raw.flipY ? pad : h - pad;
      svg.appendChild(rc.line(x1, y1, x2, y2, opts));
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.max(10, width * 4);
      for (const da of [Math.PI * 0.82, -Math.PI * 0.82]) {
        svg.appendChild(
          rc.line(x2, y2, x2 + Math.cos(ang + da) * len, y2 + Math.sin(ang + da) * len, {
            ...opts,
            seed: seed + 1,
          })
        );
      }
    }
  }, [shape, color, width, w, h, seed, raw.flipX, raw.flipY]);

  return <svg ref={ref} className="draw-shape" width={w} height={h} />;
}

export function DrawView({ raw, seed }: { raw: DrawNodeRaw; seed: number }) {
  const stroke = raw.stroke;
  const path = useMemo(() => (stroke ? strokeToPath(stroke) : ""), [stroke]);
  if (raw.shape) return <DrawShapeView raw={raw} seed={seed} />;
  if (!stroke) return null;
  const highlighter = stroke.tool === "highlighter";
  return (
    <svg
      className="draw-stroke"
      width={raw.width}
      height={raw.height}
      viewBox={`0 0 ${raw.width} ${raw.height}`}
    >
      <path d={path} fill={stroke.color} fillOpacity={highlighter ? 0.35 : 1} stroke="none" />
    </svg>
  );
}

const DrawNode = memo(function DrawNode({ id, data, selected }: NodeProps<CanvasCardNode>) {
  const raw = data.raw as DrawNodeRaw;
  return (
    <div className={`draw-node${selected ? " selected" : ""}`}>
      <DrawView raw={raw} seed={hashSeed(id)} />
    </div>
  );
});

export const nodeTypes = {
  text: TextCardNode,
  group: GroupNode,
  link: LinkNode,
  mermaid: MermaidNode,
  draw: DrawNode,
};
