import { useEffect, useMemo, useRef, useState } from "react";
import { convertMermaidFlowchart, type MermaidCanvas } from "../mermaid";
import { DEFAULT_THEME_ID, MERMAID_THEMES, themeVarsStyle } from "../mermaidThemes";

const SAMPLE = `flowchart TD
  A[아이디어 노트] --> B{가치 있나?}
  B -- 있다 --> C[캔버스에 추가]
  B -- 없다 --> D[버린다]
`;

export type MermaidApplyPayload = {
  mode: "svg" | "editable";
  code: string;
  theme: string;
  svg?: string;
  svgWidth?: number;
  svgHeight?: number;
  canvas?: MermaidCanvas;
};

type Props = {
  initialCode?: string;
  initialTheme?: string;
  isUpdate: boolean;
  onClose: () => void;
  onApply: (payload: MermaidApplyPayload) => void;
};

export default function MermaidDialog({
  initialCode,
  initialTheme,
  isUpdate,
  onClose,
  onApply,
}: Props) {
  const [code, setCode] = useState(initialCode?.trim() ? initialCode : SAMPLE);
  const [theme, setTheme] = useState(initialTheme ?? DEFAULT_THEME_ID);
  const [preview, setPreview] = useState<
    { svg: string; width: number; height: number; type: string } | { error: string } | null
  >(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!code.trim()) {
        setPreview(null);
        return;
      }
      const mySeq = ++seq.current;
      try {
        const { render: peleRender } = await import("pele");
        if (mySeq !== seq.current) return;
        const r = peleRender(code);
        setPreview({ svg: r.svg, width: r.width, height: r.height, type: r.type });
      } catch (e) {
        if (mySeq !== seq.current) return;
        setPreview({ error: e instanceof Error ? e.message : String(e) });
      }
    }, 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [code]);

  const isFlowchart = preview && "type" in preview && preview.type === "flowchart";
  const previewHtml = useMemo(
    () => (preview && "svg" in preview ? preview.svg : null),
    [preview]
  );

  const apply = async (mode: "svg" | "editable") => {
    if (mode === "svg") {
      if (!preview || !("svg" in preview)) return;
      onApply({
        mode,
        code,
        theme,
        svg: preview.svg,
        svgWidth: preview.width,
        svgHeight: preview.height,
      });
    } else {
      const r = await convertMermaidFlowchart(code);
      if (!r.ok) {
        setPreview({ error: r.error });
        return;
      }
      onApply({ mode, code, theme, canvas: r.canvas });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal mermaid-dialog" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{isUpdate ? "머메이드 다시 변환" : "머메이드 삽입"}</h2>
          <button className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="mermaid-panes">
          <div className="mermaid-editor">
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              placeholder="flowchart TD&#10;  A --> B"
            />
            {preview && "error" in preview && <p className="modal-error">{preview.error}</p>}
            <p className="modal-hint">
              편집 가능 노드는 flowchart만 지원. 다른 다이어그램은 SVG 노드로.
            </p>
          </div>
          <div className="mermaid-preview" style={themeVarsStyle(theme)}>
            <div className="theme-strip">
              {MERMAID_THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`theme-chip${theme === t.id ? " active" : ""}`}
                  style={{
                    background: t.vars["--pele-bg"] ?? "#fff",
                    color: t.vars["--pele-fg"] ?? "#333",
                    borderColor: t.vars["--pele-accent"] ?? "#ccc",
                  }}
                  onClick={() => setTheme(t.id)}
                  title={`${t.name} 테마`}
                >
                  {t.name}
                </button>
              ))}
            </div>
            {previewHtml ? (
              <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            ) : (
              <div className="mermaid-empty">미리보기…</div>
            )}
            {preview && "type" in preview && (
              <div className="mermaid-type-badge">{preview.type}</div>
            )}
          </div>
        </div>
        <div className="modal-actions mermaid-actions">
          <span className="modal-hint">
            {isUpdate ? "기존 위치에서 내용만 갱신됩니다" : "기존 내용 오른쪽에 삽입됩니다"}
          </span>
          <span className="spacer" />
          <button className="primary" disabled={!previewHtml} onClick={() => void apply("svg")}>
            {isUpdate ? "SVG로 다시 변환" : "SVG 노드로 삽입"}
          </button>
          <button
            disabled={!isFlowchart}
            title={isFlowchart ? "" : "flowchart 다이어그램만 변환 가능"}
            onClick={() => void apply("editable")}
          >
            {isUpdate ? "노드로 다시 변환" : "편집 가능 노드로 변환"}
          </button>
        </div>
      </div>
    </div>
  );
}
