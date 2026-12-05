import { useRef, useState } from "react";
import type { DocMeta, FontEntry } from "../types";
import { cssFamilyOf } from "../fonts";

type Props = {
  docs: DocMeta[];
  currentId: string | null;
  onSelect: (id: string) => void;
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  fonts: FontEntry[];
  onUploadFont: (file: File) => Promise<FontEntry>;
  onDeleteFont: (id: string) => Promise<void>;
};

export default function Sidebar({
  docs,
  currentId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  fonts,
  onUploadFont,
  onDeleteFont,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [uploading, setUploading] = useState(false);
  const fontInputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="logo">nest-canvas</span>
      </div>
      <div className="doc-list">
        {docs.map((d) => (
          <div
            key={d.id}
            className={`doc-item${d.id === currentId ? " active" : ""}`}
            onClick={() => onSelect(d.id)}
          >
            {editingId === d.id ? (
              <input
                className="doc-rename"
                defaultValue={d.name}
                autoFocus
                onClick={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  setEditingId(null);
                  if (e.target.value.trim() && e.target.value !== d.name) {
                    onRename(d.id, e.target.value.trim());
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setEditingId(null);
                }}
              />
            ) : (
              <span className="doc-name" onDoubleClick={() => setEditingId(d.id)}>
                {d.name}
              </span>
            )}
            <button
              className="doc-delete"
              title="삭제"
              onClick={(e) => {
                e.stopPropagation();
                if (window.confirm(`'${d.name}' 문서를 삭제할까요?`)) onDelete(d.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <form
        className="doc-new"
        onSubmit={(e) => {
          e.preventDefault();
          const name = newName.trim();
          if (name) {
            onCreate(name);
            setNewName("");
          }
        }}
      >
        <input
          placeholder="새 캔버스 이름"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit">＋</button>
      </form>
      <div className="font-section">
        <div className="font-head">폰트</div>
        <div className="font-list">
          {fonts.map((f) => (
            <div key={f.id} className="font-item">
              <span className="font-name" style={{ fontFamily: cssFamilyOf(f) }}>
                {f.displayName}
              </span>
              {f.kind === "file" && (
                <button
                  className="font-delete"
                  title="삭제"
                  onClick={() => {
                    if (window.confirm(`폰트 '${f.displayName}'을(를) 삭제할까요?`))
                      onDeleteFont(f.id);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
        <input
          ref={fontInputRef}
          type="file"
          accept=".woff2,.woff,.ttf,.otf"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setUploading(true);
            try {
              await onUploadFont(file);
            } catch (err) {
              alert(`폰트 업로드 실패: ${err instanceof Error ? err.message : err}`);
            } finally {
              setUploading(false);
            }
          }}
        />
        <button
          className="font-upload"
          disabled={uploading}
          onClick={() => fontInputRef.current?.click()}
        >
          {uploading ? "업로드 중…" : "＋ 폰트 추가"}
        </button>
      </div>
      <div className="sidebar-foot">더블클릭: 이름 변경 · 빈 곳 더블클릭: 카드 추가</div>
    </aside>
  );
}
