import { memo, useEffect, useRef, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { colorOf } from "../colors";
import type { CanvasEdge } from "../types";
import { SketchEdge, hashSeed, useSketch } from "./sketch";

export type EdgeData = {
  raw: CanvasEdge;
  onChange?: (id: string, patch: Partial<CanvasEdge>) => void;
};

export type CanvasFlowEdge = Edge<EdgeData, "canvas">;

const CanvasEdgeComponent = memo(function CanvasEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
  selected,
}: EdgeProps<CanvasFlowEdge>) {
  const raw = data?.raw ?? ({ id, fromNode: "", toNode: "" } as CanvasEdge);
  const onChange = data?.onChange;
  const sketch = useSketch();
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const color = colorOf(raw.color as string) ?? (selected ? "#3ea7d3" : "#8a8a8a");
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const v = inputRef.current?.value ?? "";
    if (v !== ((raw.label as string) ?? "")) onChange?.(id, { label: v });
  };

  return (
    <>
      {sketch ? (
        <SketchEdge
          sx={sourceX}
          sy={sourceY}
          tx={targetX}
          ty={targetY}
          sp={sourcePosition}
          tp={targetPosition}
          color={color}
          seed={hashSeed(id)}
        />
      ) : (
        <BaseEdge
          id={id}
          path={path}
          markerEnd={markerEnd}
          style={{ stroke: color, strokeWidth: 2 }}
        />
      )}
      <EdgeLabelRenderer>
        {editing ? (
          <input
            ref={inputRef}
            className="edge-label-editor nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            defaultValue={(raw.label as string) ?? ""}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") commit();
            }}
          />
        ) : (
          <div
            className={`edge-label nodrag nopan${selected ? " selected" : ""}${raw.label ? "" : " empty"}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onDoubleClick={() => setEditing(true)}
            title="더블클릭: 라벨 편집"
          >
            {(raw.label as string) || "＋"}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
});

export const edgeTypes = { canvas: CanvasEdgeComponent };
