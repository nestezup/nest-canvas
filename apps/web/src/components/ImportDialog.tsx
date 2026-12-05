import { useCallback, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  type Node,
  type OnSelectionChangeParams,
} from "@xyflow/react";
import { nodeTypes, type NodeData } from "../canvas/nodes";
import { parseCanvasText, subsetCanvas, type ParsedCanvas } from "../importExport";

const noop = () => {};

function toPreviewNode(n: ParsedCanvas["nodes"][number]): Node {
  return {
    id: n.id,
    type: n.type === "group" ? "group" : n.type === "link" ? "link" : "text",
    position: { x: n.x, y: n.y },
    data: { raw: n, onChange: noop },
    style: { width: n.width, height: n.height },
    zIndex: n.type === "group" ? 0 : 1,
  };
}

type Props = {
  onClose: () => void;
  onOpenAsNew: (canvas: ParsedCanvas) => void;
  onMerge: (canvas: ParsedCanvas) => void;
};

export default function ImportDialog({ onClose, onOpenAsNew, onMerge }: Props) {
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedCanvas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectionIds, setSelectionIds] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  const previewNodes = useMemo(
    () => (parsed ? parsed.nodes.map(toPreviewNode) : []),
    [parsed]
  );
  const previewEdges = useMemo(
    () =>
      parsed
        ? parsed.edges.map((e) => ({
            id: e.id,
            source: e.fromNode,
            target: e.toNode,
            sourceHandle: e.fromSide ?? "right",
            targetHandle: e.toSide ?? "left",
            type: "canvas" as const,
            data: { raw: e },
          }))
        : [],
    [parsed]
  );

  const tryParse = (input: string) => {
    const result = parseCanvasText(input);
    if (result.ok) {
      setParsed(result.canvas);
      setError(null);
      setSelectionIds(new Set());
    } else {
      setParsed(null);
      setError(result.error);
    }
  };

  const effective = useMemo(
    () =>
      parsed && selectionIds.size > 0 ? subsetCanvas(parsed, selectionIds) : parsed,
    [parsed, selectionIds]
  );

  const handlePreviewSelection = useCallback((sel: OnSelectionChangeParams) => {
    setSelectionIds(new Set(sel.nodes.map((n) => n.id)));
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal import-dialog" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>캔버스 코드 가져오기</h2>
          <button className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>

        {!parsed ? (
          <div className="import-input">
            <p className="modal-hint">
              JSON Canvas 코드(.canvas 파일 내용)를 붙여넣으세요. 옵시디언 캔버스 파일을
              텍스트 편집기로 열어 복사해도 됩니다.
            </p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`{\n  "nodes": [ ... ],\n  "edges": [ ... ]\n}`}
              spellCheck={false}
            />
            {error && <p className="modal-error">{error}</p>}
            <div className="modal-actions">
              <input
                ref={fileRef}
                type="file"
                accept=".canvas,.json"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const content = await file.text();
                  setText(content);
                  tryParse(content);
                }}
              />
              <button onClick={() => fileRef.current?.click()}>파일 열기…</button>
              <button
                className="primary"
                disabled={!text.trim()}
                onClick={() => tryParse(text)}
              >
                미리보기
              </button>
            </div>
          </div>
        ) : (
          <div className="import-preview">
            <div className="import-meta">
              노드 {effective?.nodes.length ?? 0}개 · 엣지 {effective?.edges.length ?? 0}개
              {parsed.skippedNodes > 0 && ` · 건너뛴 노드 ${parsed.skippedNodes}개`}
              {parsed.skippedEdges > 0 && ` · 건너뛴 엣지 ${parsed.skippedEdges}개`}
              {selectionIds.size > 0 && ` · 선택 ${selectionIds.size}개만 적용`}
            </div>
            <div className="import-canvas">
              <ReactFlow
                nodes={previewNodes}
                edges={previewEdges}
                nodeTypes={nodeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                onSelectionChange={handlePreviewSelection}
                fitView
                fitViewOptions={{ maxZoom: 1 }}
                minZoom={0.1}
                maxZoom={2}
                proOptions={{ hideAttribution: false }}
              >
                <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
              </ReactFlow>
            </div>
            <div className="modal-actions">
              <button
                onClick={() => {
                  setParsed(null);
                  setText("");
                }}
              >
                ← 다시 입력
              </button>
              <span className="spacer" />
              <button
                disabled={!effective || effective.nodes.length === 0}
                onClick={() => effective && onMerge(effective)}
              >
                현재 문서에 병합
              </button>
              <button
                className="primary"
                disabled={!effective || effective.nodes.length === 0}
                onClick={() => effective && onOpenAsNew(effective)}
              >
                새 문서로 열기
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
