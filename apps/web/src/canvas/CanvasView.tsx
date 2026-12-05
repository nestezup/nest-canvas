import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  applyEdgeChanges,
  applyNodeChanges,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnSelectionChangeParams,
} from "@xyflow/react";
import { nodeTypes, DrawView, type NodeData } from "./nodes";
import {
  makeShapeNode,
  makeStrokeNode,
  strokeHit,
  type DrawNodeRaw,
  type DrawTool,
  type ShapeTool,
} from "./draw";
import { edgeTypes, type EdgeData } from "./edges";
import { COLOR_PRESETS, colorOf } from "../colors";
import { FontResolverContext, makeFontResolver } from "../fonts";
import { SketchContext } from "./sketch";
import type { CanvasEdge, CanvasNode, FontEntry, Scene } from "../types";

const DEFAULT_SIZE: Record<string, { width: number; height: number }> = {
  text: { width: 320, height: 200 },
  group: { width: 640, height: 420 },
  link: { width: 300, height: 130 },
};

function toRFNode(
  n: CanvasNode,
  onChange: NodeData["onChange"],
  onMermaidEdit?: (id: string) => void
): Node<NodeData> {
  const size = {
    width: n.width ?? DEFAULT_SIZE[n.type]?.width ?? 300,
    height: n.height ?? DEFAULT_SIZE[n.type]?.height ?? 180,
  };
  return {
    id: n.id,
    type:
      n.type === "group"
        ? "group"
        : n.type === "link"
          ? "link"
          : n.type === "mermaid"
            ? "mermaid"
            : n.type === "draw"
              ? "draw"
              : "text",
    position: { x: n.x, y: n.y },
    data: { raw: { ...n, ...size }, onChange, onMermaidEdit },
    style: { width: size.width, height: size.height },
    zIndex: n.type === "group" || n.type === "draw" ? 0 : 1,
  };
}

function toRFEdge(e: CanvasEdge, onChange: EdgeData["onChange"]): Edge<EdgeData> {
  const color = colorOf(e.color as string) ?? "#8a8a8a";
  return {
    id: e.id,
    source: e.fromNode,
    target: e.toNode,
    sourceHandle: (e.fromSide as string) ?? "right",
    targetHandle: (e.toSide as string) ?? "left",
    type: "canvas",
    data: { raw: e, onChange },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 18,
      height: 18,
      color,
    },
  };
}

function toCanvasNode(n: Node<NodeData>): CanvasNode {
  const raw = n.data.raw;
  return {
    ...raw,
    x: Math.round(n.position.x),
    y: Math.round(n.position.y),
    width: Math.round(n.measured?.width ?? raw.width),
    height: Math.round(n.measured?.height ?? raw.height),
  };
}

function toCanvasEdge(e: Edge<EdgeData>): CanvasEdge {
  const raw = e.data?.raw;
  const out: CanvasEdge = {
    ...(raw ?? { id: e.id, fromNode: e.source!, toNode: e.target! }),
    fromNode: e.source,
    toNode: e.target,
  };
  if (e.sourceHandle) out.fromSide = e.sourceHandle;
  else delete out.fromSide;
  if (e.targetHandle) out.toSide = e.targetHandle;
  else delete out.toSide;
  return out;
}

type Props = {
  initialScene: Scene;
  onSceneChange: (scene: Scene) => void;
  fonts: FontEntry[];
  onMermaidEdit?: (id: string) => void;
  remoteSelection?: string[];
  sketch?: boolean;
};

function CanvasInner({
  initialScene,
  onSceneChange,
  fonts,
  onMermaidEdit,
  remoteSelection,
  sketch = false,
}: Props) {
  const remoteSet = useMemo(() => new Set(remoteSelection ?? []), [remoteSelection]);
  const fontResolver = useMemo(() => makeFontResolver(fonts), [fonts]);
  const onMermaidEditRef = useRef(onMermaidEdit);
  onMermaidEditRef.current = onMermaidEdit;
  const rootRef = useRef<Scene>({ ...initialScene });
  const onSceneChangeRef = useRef(onSceneChange);
  onSceneChangeRef.current = onSceneChange;

  const nodesRef = useRef<Node<NodeData>[]>([]);
  const edgesRef = useRef<Edge<EdgeData>[]>([]);
  const groupDragRef = useRef<{
    groupId: string;
    startX: number;
    startY: number;
    children: { id: string; x: number; y: number }[];
  } | null>(null);

  const handleNodeDataChange = useCallback(
    (id: string, patch: Partial<CanvasNode>) => {
      const next = nodesRef.current.map((n) =>
        n.id === id
          ? { ...n, data: { ...n.data, raw: { ...n.data.raw, ...patch } } }
          : n
      );
      nodesRef.current = next;
      setNodes(next);
      emit(next, edgesRef.current);
    },
    []
  );

  const handleEdgeDataChange = useCallback((id: string, patch: Partial<CanvasEdge>) => {
    const next = edgesRef.current.map((e) =>
      e.id === id
        ? { ...e, data: { raw: { ...e.data!.raw, ...patch }, onChange: handleEdgeDataChange } }
        : e
    );
    edgesRef.current = next;
    setEdges(next);
    emit(nodesRef.current, next);
  }, []);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<NodeData>>(
    (initialScene.nodes ?? []).map((n) => ({
      ...toRFNode(n, handleNodeDataChange, onMermaidEditRef.current),
      selected: remoteSet.has(n.id),
    }))
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<EdgeData>>(
    (initialScene.edges ?? []).map((e) => toRFEdge(e, handleEdgeDataChange))
  );

  nodesRef.current = nodes;
  edgesRef.current = edges;

  const rf = useReactFlow();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<OnSelectionChangeParams>({
    nodes: [],
    edges: [],
  });

  const [tool, setTool] = useState<Tool>("select");
  const [ink, setInk] = useState("#1f2328");
  const [preview, setPreview] = useState<DrawNodeRaw | null>(null);
  const drawState = useRef<{
    pointerId: number;
    tool: Tool;
    points: [number, number, number][];
    start?: { x: number; y: number };
  } | null>(null);
  const previewRaf = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTool("select");
    };
    const finishNow = () => {
      if (drawState.current) finishDrawRef.current();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", finishNow);
    window.addEventListener("pointercancel", finishNow);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", finishNow);
      window.removeEventListener("pointercancel", finishNow);
    };
  }, []);

  const finishDrawRef = useRef<() => void>(() => {});

  const toolSize = (t: Tool) =>
    t === "highlighter" ? 18 : t === "eraser" ? 20 : 3.5;

  const schedulePreview = () => {
    if (previewRaf.current) return;
    previewRaf.current = requestAnimationFrame(() => {
      previewRaf.current = 0;
      const st = drawState.current;
      if (!st) {
        setPreview(null);
        return;
      }
      if (st.tool === "pen" || st.tool === "highlighter") {
        if (st.points.length > 1)
          setPreview(makeStrokeNode("__preview", st.points, st.tool, toolSize(st.tool), ink));
      } else if (st.start && st.points.length > 0) {
        const last = st.points[st.points.length - 1];
        setPreview(
          makeShapeNode(
            "__preview",
            st.tool as ShapeTool,
            st.start.x,
            st.start.y,
            last[0],
            last[1],
            2.5,
            ink
          )
        );
      }
    });
  };

  const commitDrawNode = (node: DrawNodeRaw) => {
    const next = [
      ...nodesRef.current,
      toRFNode(node, handleNodeDataChange, onMermaidEditRef.current),
    ];
    nodesRef.current = next;
    setNodes(next);
    emit(next, edgesRef.current);
  };

  const eraseAt = (x: number, y: number) => {
    const victims = new Set(
      nodesRef.current
        .filter(
          (n) => n.type === "draw" && strokeHit(n.data.raw as DrawNodeRaw, x, y, 6)
        )
        .map((n) => n.id)
    );
    if (victims.size === 0) return;
    const next = nodesRef.current.filter((n) => !victims.has(n.id));
    nodesRef.current = next;
    setNodes(next);
    emit(next, edgesRef.current);
  };

  const flowPoint = (clientX: number, clientY: number) =>
    rf.screenToFlowPosition({ x: clientX, y: clientY });

  const beginDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (drawState.current) {
      if (drawState.current.pointerId === e.pointerId) return;
      drawState.current = null;
      setPreview(null);
    }
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic/test pointers may not be capturable */
    }
    const p = flowPoint(e.clientX, e.clientY);
    if (tool === "eraser") {
      drawState.current = { pointerId: e.pointerId, tool, points: [] };
      eraseAt(p.x, p.y);
      return;
    }
    drawState.current = {
      pointerId: e.pointerId,
      tool,
      points: [[p.x, p.y, e.pressure || 0.5]],
      start: { x: p.x, y: p.y },
    };
    schedulePreview();
  };

  const moveDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = drawState.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (st.tool === "eraser") {
      const p = flowPoint(e.clientX, e.clientY);
      eraseAt(p.x, p.y);
      return;
    }
    const native = e.nativeEvent as PointerEvent;
    const coalesced =
      typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
    const events = coalesced.length > 0 ? coalesced : [native];
    for (const ev of events) {
      const p = flowPoint(ev.clientX, ev.clientY);
      st.points.push([p.x, p.y, ev.pressure || 0.5]);
    }
    schedulePreview();
  };

  const finishDraw = (pointerId?: number) => {
    const st = drawState.current;
    if (!st) return;
    if (pointerId !== undefined && st.pointerId !== pointerId) return;
    drawState.current = null;
    setPreview(null);
    if (st.tool === "eraser") return;
    const last = st.points[st.points.length - 1];
    if (st.tool === "pen" || st.tool === "highlighter") {
      if (st.points.length >= 2) {
        commitDrawNode(
          makeStrokeNode(crypto.randomUUID(), st.points, st.tool, toolSize(st.tool), ink)
        );
      }
    } else if (st.start && last) {
      const moved = Math.hypot(last[0] - st.start.x, last[1] - st.start.y) > 6;
      if (moved) {
        commitDrawNode(
          makeShapeNode(
            crypto.randomUUID(),
            st.tool as ShapeTool,
            st.start.x,
            st.start.y,
            last[0],
            last[1],
            2.5,
            ink
          )
        );
      }
    }
  };

  const endDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    finishDraw(e.pointerId);
  };
  finishDrawRef.current = () => finishDraw();

  function emit(nextNodes: Node<NodeData>[], nextEdges: Edge<EdgeData>[]) {
    onSceneChangeRef.current({
      ...rootRef.current,
      nodes: nextNodes.map(toCanvasNode),
      edges: nextEdges.map(toCanvasEdge),
    });
  }

  const handleNodesChange = useCallback((changes: NodeChange<Node<NodeData>>[]) => {
    const extra: NodeChange<Node<NodeData>>[] = [];
    const nodeSize = (n: Node<NodeData>) => ({
      w: n.measured?.width ?? (n.style?.width as number) ?? (n.data.raw.width as number) ?? 0,
      h: n.measured?.height ?? (n.style?.height as number) ?? (n.data.raw.height as number) ?? 0,
    });

    for (const ch of changes) {
      if (ch.type !== "position" || !ch.position) continue;
      const moving = nodesRef.current.find((n) => n.id === ch.id);
      if (!moving) continue;
      if (moving.type !== "group") {
        if (!ch.dragging) {
          // 드래그가 끝난 노드가 그룹 위에 올라오면 그룹 멤버가 된다(기하 판정이므로 별도 저장 없음)
        }
        continue;
      }
      let st = groupDragRef.current;
      if (!st || st.groupId !== ch.id) {
        const g = moving.position;
        const { w: gw, h: gh } = nodeSize(moving);
        const children = nodesRef.current
          .filter((n) => {
            if (n.type === "group" || n.id === ch.id || n.selected) return false;
            const { w, h } = nodeSize(n);
            const cx = n.position.x + w / 2;
            const cy = n.position.y + h / 2;
            return (
              cx >= g.x &&
              cx <= g.x + gw &&
              cy >= g.y &&
              cy <= g.y + gh
            );
          })
          .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }));
        st = { groupId: ch.id, startX: moving.position.x, startY: moving.position.y, children };
        groupDragRef.current = st;
      }
      const dx = ch.position.x - st.startX;
      const dy = ch.position.y - st.startY;
      for (const c of st.children) {
        extra.push({
          type: "position",
          id: c.id,
          position: { x: c.x + dx, y: c.y + dy },
          dragging: ch.dragging,
        });
      }
      if (!ch.dragging) groupDragRef.current = null;
    }

    const next = applyNodeChanges([...changes, ...extra], nodesRef.current);
    nodesRef.current = next;
    setNodes(next);
    emit(next, edgesRef.current);
  }, []);

  const handleEdgesChange = useCallback((changes: EdgeChange<Edge<EdgeData>>[]) => {
    const next = applyEdgeChanges(changes, edgesRef.current);
    edgesRef.current = next;
    setEdges(next);
    emit(nodesRef.current, next);
  }, []);

  const handleConnect = useCallback((conn: Connection) => {
    const ce: CanvasEdge = {
      id: crypto.randomUUID(),
      fromNode: conn.source,
      toNode: conn.target,
      ...(conn.sourceHandle ? { fromSide: conn.sourceHandle } : {}),
      ...(conn.targetHandle ? { toSide: conn.targetHandle } : {}),
    };
    const next = [...edgesRef.current, toRFEdge(ce, handleEdgeDataChange)];
    edgesRef.current = next;
    setEdges(next);
    emit(nodesRef.current, next);
  }, [handleEdgeDataChange]);

  const addNode = useCallback((type: "text" | "group") => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    const center = rect
      ? rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
    const size = DEFAULT_SIZE[type];
    const cascade = (nodesRef.current.length % 6) * 28;

    let cn: CanvasNode;
    const selected = type === "group" ? nodesRef.current.filter((n) => n.selected && n.type !== "group") : [];
    if (type === "group" && selected.length > 0) {
      const box = selected.map((n) => {
        const w = n.measured?.width ?? (n.data.raw.width as number) ?? 0;
        const h = n.measured?.height ?? (n.data.raw.height as number) ?? 0;
        return {
          x: n.position.x,
          y: n.position.y,
          r: n.position.x + w,
          b: n.position.y + h,
        };
      });
      const minX = Math.min(...box.map((b) => b.x)) - 40;
      const minY = Math.min(...box.map((b) => b.y)) - 56;
      const maxX = Math.max(...box.map((b) => b.r)) + 40;
      const maxY = Math.max(...box.map((b) => b.b)) + 40;
      cn = {
        id: crypto.randomUUID(),
        type,
        x: Math.round(minX),
        y: Math.round(minY),
        width: Math.round(maxX - minX),
        height: Math.round(maxY - minY),
        label: "",
      };
    } else {
      cn = {
        id: crypto.randomUUID(),
        type,
        x: Math.round(center.x - size.width / 2 + cascade),
        y: Math.round(center.y - size.height / 2 + cascade),
        width: size.width,
        height: size.height,
        ...(type === "text" ? { text: "" } : { label: "" }),
      };
    }
    const next = [...nodesRef.current, { ...toRFNode(cn, handleNodeDataChange, onMermaidEditRef.current), selected: true }];
    nodesRef.current = next;
    setNodes(next);
    emit(next, edgesRef.current);
  }, [rf, handleNodeDataChange]);

  const addNodeAt = useCallback(
    (type: "text", x: number, y: number) => {
      const size = DEFAULT_SIZE[type];
      const cn: CanvasNode = {
        id: crypto.randomUUID(),
        type,
        x: Math.round(x - size.width / 2),
        y: Math.round(y - size.height / 2),
        width: size.width,
        height: size.height,
        text: "",
      };
      const next = [...nodesRef.current, { ...toRFNode(cn, handleNodeDataChange, onMermaidEditRef.current), selected: true }];
      nodesRef.current = next;
      setNodes(next);
      emit(next, edgesRef.current);
    },
    [handleNodeDataChange]
  );

  const applyColor = useCallback((preset: string | undefined) => {
    const nodeIds = new Set(selection.nodes.map((n) => n.id));
    const edgeIds = new Set(selection.edges.map((e) => e.id));
    const nextNodes = nodesRef.current.map((n) =>
      nodeIds.has(n.id)
        ? {
            ...n,
            data: {
              ...n.data,
              raw: { ...n.data.raw, ...(preset ? { color: preset } : { color: undefined }) },
            },
          }
        : n
    );
    const nextEdges = edgesRef.current.map((e) =>
      edgeIds.has(e.id)
        ? toRFEdge(
            {
              ...e.data!.raw,
              ...(preset ? { color: preset } : { color: undefined }),
            },
            handleEdgeDataChange
          )
        : e
    );
    nodesRef.current = nextNodes;
    edgesRef.current = nextEdges;
    setNodes(nextNodes);
    setEdges(nextEdges);
    emit(nextNodes, nextEdges);
  }, [selection]);

  const deleteSelection = useCallback(() => {
    rf.deleteElements({ nodes: selection.nodes, edges: selection.edges });
  }, [rf, selection]);

  const hasSelection = selection.nodes.length + selection.edges.length > 0;
  const selectedTextNodes = nodes.filter((n) => n.type === "text" && n.selected);
  const firstText = selectedTextNodes[0] as Node<NodeData> | undefined;
  const firstRaw = firstText?.data?.raw;
  const mermaidTarget = nodes.find(
    (n) => n.selected && (n.data.raw.mermaid || n.data.raw.diagramId)
  );
  const applyToTextNodes = (patch: Partial<CanvasNode>) => {
    for (const n of selectedTextNodes) {
      handleNodeDataChange(n.id, patch);
    }
  };

  return (
    <FontResolverContext.Provider value={fontResolver}>
    <SketchContext.Provider value={sketch}>
    <div
      className="canvas-wrap"
      ref={wrapperRef}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).classList.contains("react-flow__pane")) {
          addNodeAt("text", rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }).x, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }).y);
        }
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={handleConnect}
        onSelectionChange={setSelection}
        connectionMode={ConnectionMode.Loose}
        deleteKeyCode={["Backspace", "Delete"]}
        nodesDraggable={tool === "select"}
        panOnDrag={tool === "select"}
        minZoom={0.1}
        maxZoom={4}
        fitView
        fitViewOptions={{ maxZoom: 1 }}
        proOptions={{ hideAttribution: false }}
      >
        <ViewportPortal>
          {preview && (
            <div
              style={{
                position: "absolute",
                left: preview.x,
                top: preview.y,
                width: preview.width,
                height: preview.height,
                pointerEvents: "none",
                opacity: 0.9,
              }}
            >
              <DrawView raw={preview} seed={1} />
            </div>
          )}
        </ViewportPortal>
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
        <Controls />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => colorOf((n.data?.raw as CanvasNode | undefined)?.color) ?? "#cfcfcf"}
          nodeStrokeWidth={2}
        />
      </ReactFlow>

      {tool !== "select" && (
        <div
          className={`draw-layer${tool === "eraser" ? " erasing" : ""}`}
          onPointerDown={beginDraw}
          onPointerMove={moveDraw}
          onPointerUp={endDraw}
          onPointerCancel={endDraw}
        />
      )}

      <div className="toolbar draw-toolbar">
        {(
          [
            ["select", "선택"],
            ["pen", "펜"],
            ["highlighter", "형광펜"],
            ["eraser", "지우개"],
            ["rect", "사각"],
            ["ellipse", "원"],
            ["arrow", "화살"],
          ] as [Tool, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            className={tool === t ? "active" : ""}
            onClick={() => setTool(t)}
            title={t === "select" ? "선택/이동 (Esc)" : label}
          >
            {label}
          </button>
        ))}
        {tool !== "select" && tool !== "eraser" && (
          <>
            <span className="toolbar-divider" />
            {["#1f2328", "#e03e3e", "#3ea7d3", "#2f9e44", "#f2c94c"].map((c) => (
              <button
                key={c}
                className={`color-dot${ink === c ? " ink-on" : ""}`}
                style={{ background: c }}
                onClick={() => setInk(c)}
                title="잉크 색"
              />
            ))}
          </>
        )}
      </div>

      <div className="toolbar">
        <button onClick={() => addNode("text")} title="텍스트 카드 추가">
          ＋ 카드
        </button>
        <button onClick={() => addNode("group")} title="그룹 추가">
          ▢ 그룹
        </button>
        <span className="toolbar-divider" />
        {hasSelection ? (
          <>
            {selectedTextNodes.length > 0 && (
              <>
                <select
                  className="font-select"
                  title="폰트"
                  value={(firstRaw?.font as string) ?? ""}
                  onChange={(e) =>
                    applyToTextNodes(e.target.value ? { font: e.target.value } : { font: undefined })
                  }
                >
                  <option value="">기본 폰트</option>
                  {fonts.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.displayName}
                    </option>
                  ))}
                </select>
                <select
                  className="font-select"
                  title="크기"
                  value={String((firstRaw?.fontSize as number) ?? 13)}
                  onChange={(e) => applyToTextNodes({ fontSize: Number(e.target.value) })}
                >
                  {[12, 13, 16, 20, 24, 32].map((s) => (
                    <option key={s} value={s}>
                      {s}px
                    </option>
                  ))}
                </select>
                <button
                  className={firstRaw?.fontWeight === 700 ? "bold-on" : ""}
                  title="굵게"
                  onClick={() =>
                    applyToTextNodes({
                      fontWeight: firstRaw?.fontWeight === 700 ? 400 : 700,
                    })
                  }
                >
                  B
                </button>
                <span className="toolbar-divider" />
              </>
            )}
            {mermaidTarget && (
              <button
                title="머메이드 코드 다시 편집"
                onClick={() => onMermaidEditRef.current?.(mermaidTarget.id)}
              >
                ⌨ 머메이드
              </button>
            )}
            <span className="toolbar-divider" />
            {Object.entries(COLOR_PRESETS).map(([key, hex]) => (
              <button
                key={key}
                className="color-dot"
                style={{ background: hex }}
                title={`색 ${key}`}
                onClick={() => applyColor(key)}
              />
            ))}
            <button
              className="color-dot color-none"
              title="색 없음"
              onClick={() => applyColor(undefined)}
            />
            <span className="toolbar-divider" />
            <button className="danger" onClick={deleteSelection} title="선택 삭제 (Delete)">
              🗑
            </button>
          </>
        ) : (
          <span className="toolbar-hint">카드를 선택하면 색·삭제</span>
        )}
      </div>
    </div>
    </SketchContext.Provider>
    </FontResolverContext.Provider>
  );
}

export default function CanvasView(props: Props) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

type Tool = "select" | DrawTool | "eraser" | ShapeTool;
