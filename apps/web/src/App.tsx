import { useCallback, useEffect, useRef, useState } from "react";
import Sidebar from "./components/Sidebar";
import CanvasView from "./canvas/CanvasView";
import ImportDialog from "./components/ImportDialog";
import MermaidDialog, { type MermaidApplyPayload } from "./components/MermaidDialog";
import { api } from "./api";

import { isMermaidText } from "./mermaid";
import { themeCardColors } from "./mermaidThemes";
import { mergeScenes, sceneToText, type ParsedCanvas } from "./importExport";
import type { CanvasNode, DocMeta, FontEntry, Scene } from "./types";

const loadedFontIds = new Set<string>();

function normScene(scene: Scene): string {
  const nodes = (scene.nodes ?? []).map((n) => ({
    ...n,
    x: Math.round(n.x),
    y: Math.round(n.y),
    width: Math.round(n.width),
    height: Math.round(n.height),
  }));
  return JSON.stringify({ nodes, edges: scene.edges ?? [] });
}

async function loadFontFace(entry: FontEntry) {
  if (entry.kind !== "file" || loadedFontIds.has(entry.id)) return;
  loadedFontIds.add(entry.id);
  try {
    const face = new FontFace(entry.family, `url(/api/fonts/${entry.id}/file)`);
    await face.load();
    document.fonts.add(face);
  } catch (e) {
    loadedFontIds.delete(entry.id);
    console.error(`[fonts] ${entry.displayName} 로드 실패:`, e);
  }
}

export default function App() {
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [fonts, setFonts] = useState<FontEntry[]>([]);
  const [showImport, setShowImport] = useState(false);
  const [sceneRevision, setSceneRevision] = useState(0);
  const [mermaidDialog, setMermaidDialog] = useState<{
    code?: string;
    theme?: string;
    targetId?: string;
  } | null>(null);
  const [remoteSelection, setRemoteSelection] = useState<string[]>([]);
  const [sketch, setSketch] = useState(
    () => localStorage.getItem("nest-canvas-sketch") !== "off"
  );

  useEffect(() => {
    localStorage.setItem("nest-canvas-sketch", sketch ? "on" : "off");
  }, [sketch]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const histRef = useRef<{ stack: Scene[]; index: number }>({ stack: [], index: -1 });
  const histTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressRef = useRef<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const revRef = useRef(1);
  const currentIdRef = useRef<string | null>(null);
  currentIdRef.current = currentId;



  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) {
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (isMermaidText(text)) {
        e.preventDefault();
        setMermaidDialog({ code: text });
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  useEffect(() => {
    api
      .listFonts()
      .then(async (list) => {
        setFonts(list);
        await Promise.all(list.map(loadFontFace));
      })
      .catch(console.error);
  }, []);

  const uploadFont = useCallback(async (file: File) => {
    const entry = await api.uploadFont(file);
    setFonts((prev) => [...prev, entry]);
    await loadFontFace(entry);
    return entry;
  }, []);

  const deleteFont = useCallback(async (id: string) => {
    await api.deleteFont(id);
    setFonts((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const refreshDocs = useCallback(async () => {
    const list = await api.list();
    setDocs(list);
    return list;
  }, []);

  const syncHistoryButtons = () => {
    const h = histRef.current;
    setCanUndo(h.index > 0);
    setCanRedo(h.index >= 0 && h.index < h.stack.length - 1);
  };

  const resetHistory = (scene: Scene | null) => {
    histRef.current = scene ? { stack: [scene], index: 0 } : { stack: [], index: -1 };
    syncHistoryButtons();
  };

  const commitHistory = useCallback((scene: Scene) => {
    const norm = normScene(scene);
    if (suppressRef.current && norm === suppressRef.current) return;
    const h = histRef.current;
    if (h.index >= 0) {
      if (normScene(h.stack[h.index]) === norm) return;
    }
    const stack = [...h.stack.slice(0, h.index + 1), scene];
    const MAX = 60;
    const trimmed = stack.length > MAX ? stack.slice(stack.length - MAX) : stack;
    histRef.current = { stack: trimmed, index: trimmed.length - 1 };
    syncHistoryButtons();
  }, []);

  const scheduleHistoryCommit = useCallback(
    (scene: Scene) => {
      if (histTimer.current) clearTimeout(histTimer.current);
      histTimer.current = setTimeout(() => commitHistory(scene), 400);
    },
    [commitHistory]
  );

  const applyHistory = useCallback(
    async (delta: number) => {
      const h = histRef.current;
      const nextIndex = h.index + delta;
      if (nextIndex < 0 || nextIndex >= h.stack.length) return;
      h.index = nextIndex;
      const target = h.stack[nextIndex];
      suppressRef.current = normScene(target);
      setScene(target);
      setSceneRevision((r) => r + 1);
      syncHistoryButtons();
      const docId = currentIdRef.current;
      if (docId) {
        const res = await api.saveScene(docId, target, revRef.current);
        revRef.current = res.rev;
      }
    },
    []
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        void applyHistory(e.shiftKey ? 1 : -1);
      } else if (key === "y") {
        e.preventDefault();
        void applyHistory(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [applyHistory]);

  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let ws: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      if (closed) return;
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      ws.onmessage = (e) => {
        let msg: any;
        try {
          msg = JSON.parse(String(e.data));
        } catch {
          return;
        }
        if (msg.docId !== currentIdRef.current) return;
        if (msg.type === "scene" && msg.scene) {
          if (typeof msg.rev === "number") revRef.current = msg.rev;
          if (saveTimer.current) clearTimeout(saveTimer.current);
          setScene(msg.scene);
          setSceneRevision((r) => r + 1);
          scheduleHistoryCommit(msg.scene);
          setSaveState("saved");
          refreshDocs();
        } else if (msg.type === "selection" && Array.isArray(msg.ids)) {
          setRemoteSelection(msg.ids);
          setSceneRevision((r) => r + 1);
        }
      };
      ws.onclose = () => {
        if (!closed) setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      closed = true;
      ws?.close();
    };
  }, [refreshDocs]);

  useEffect(() => {
    let cancelled = false;
    const bootstrapped = sessionStorage.getItem("nest-canvas-bootstrapped");
    if (!bootstrapped) {
      sessionStorage.setItem("nest-canvas-bootstrapped", "1");
    }
    (async () => {
      let list = await api.list();
      let firstId = list[0]?.id ?? null;
      if (!firstId && !bootstrapped) {
        const created = await api.create("내 캔버스");
        firstId = created.id;
        list = await refreshDocs();
      }
      if (cancelled || !firstId) return;
      setCurrentId(firstId);
      const doc = await api.get(firstId);
      if (!cancelled) {
        revRef.current = doc.rev;
        setScene(doc.scene);
        resetHistory(doc.scene);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshDocs]);

  const selectDoc = useCallback(async (id: string) => {
    const doc = await api.get(id);
    revRef.current = doc.rev;
    setCurrentId(id);
    setScene(doc.scene);
    resetHistory(doc.scene);
    setSaveState("idle");
  }, []);

  const createDoc = useCallback(
    async (name: string) => {
      const created = await api.create(name);
      await refreshDocs();
      revRef.current = 1;
      setCurrentId(created.id);
      setScene(created.scene);
      resetHistory(created.scene);
    },
    [refreshDocs]
  );

  const renameDoc = useCallback(
    async (id: string, name: string) => {
      const renamed = await api.rename(id, name);
      await refreshDocs();
      if (currentId === id) {
        setCurrentId(renamed.id);
        setScene((s) => (s ? { ...s, name } : s));
      }
    },
    [refreshDocs, currentId]
  );

  const deleteDoc = useCallback(
    async (id: string) => {
      await api.remove(id);
      const list = await refreshDocs();
      if (currentId === id) {
        const nextId = list[0]?.id ?? null;
        if (nextId) {
          const doc = await api.get(nextId);
          revRef.current = doc.rev;
          setCurrentId(nextId);
          setScene(doc.scene);
          resetHistory(doc.scene);
        } else {
          setCurrentId(null);
          setScene(null);
        }
      }
    },
    [refreshDocs, currentId]
  );

  const handleSceneChange = useCallback(
    (next: Scene) => {
      setScene(next);
      scheduleHistoryCommit(next);
      if (!currentId) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      setSaveState("saving");
      saveTimer.current = setTimeout(async () => {
        const res = await api.saveScene(currentId, next, revRef.current);
        if (res.stale) {
          revRef.current = res.rev;
          setScene(res.scene);
          setSceneRevision((r) => r + 1);
        } else {
          revRef.current = res.rev;
        }
        setSaveState("saved");
        refreshDocs();
      }, 800);
    },
    [currentId, refreshDocs, scheduleHistoryCommit]
  );

  const openImportedAsNew = useCallback(
    async (canvas: ParsedCanvas) => {
      const created = await api.create(canvas.name ?? "가져온 캔버스");
      await api.saveScene(created.id, { nodes: canvas.nodes, edges: canvas.edges });
      const doc = await api.get(created.id);
      await refreshDocs();
      setShowImport(false);
      revRef.current = doc.rev;
      setCurrentId(created.id);
      setScene(doc.scene);
      setSceneRevision((r) => r + 1);
      resetHistory(doc.scene);
      setSaveState("saved");
    },
    [refreshDocs]
  );

  const mergeImported = useCallback(
    async (canvas: ParsedCanvas) => {
      if (!currentId || !scene) return;
      const merged = mergeScenes(scene, canvas);
      await api.saveScene(currentId, merged, revRef.current);
      const doc = await api.get(currentId);
      setShowImport(false);
      revRef.current = doc.rev;
      setScene(doc.scene);
      setSceneRevision((r) => r + 1);
      commitHistory(doc.scene);
      setSaveState("saved");
      refreshDocs();
    },
    [currentId, scene, refreshDocs]
  );

  const exportFile = useCallback(() => {
    if (!scene || !currentId) return;
    const name = docs.find((d) => d.id === currentId)?.name ?? currentId;
    const blob = new Blob([sceneToText(scene)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.canvas`;
    a.click();
    URL.revokeObjectURL(url);
  }, [scene, currentId, docs]);

  const exportClipboard = useCallback(async () => {
    if (!scene) return;
    try {
      await navigator.clipboard.writeText(sceneToText(scene));
      setSaveState("saved");
    } catch {
      alert("클립보드 복사에 실패했습니다.");
    }
  }, [scene]);

  const currentName = docs.find((d) => d.id === currentId)?.name ?? "";

  const persistScene = useCallback(
    async (next: Scene) => {
      setScene(next);
      setSceneRevision((r) => r + 1);
      if (!currentId) return;
      setSaveState("saving");
      const res = await api.saveScene(currentId, next, revRef.current);
      if (res.stale) revRef.current = res.rev;
      else revRef.current = res.rev;
      setSaveState("saved");
      refreshDocs();
      commitHistory(next);
    },
    [currentId, refreshDocs, commitHistory]
  );

  const openMermaidUpdate = useCallback(
    (nodeId: string) => {
      const nodes = scene?.nodes ?? [];
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;
      let target = node;
      if (!node.mermaid && node.diagramId) {
        const group = nodes.find(
          (n) => n.diagramId === node.diagramId && n.type === "group" && n.mermaid
        );
        if (group) target = group;
      }
      if (!target.mermaid) return;
      setMermaidDialog({
        code: target.mermaid as string,
        theme: (target.mermaidTheme as string) ?? undefined,
        targetId: target.id,
      });
    },
    [scene]
  );

  const diagramNodeIds = (s: Scene, target: CanvasNode): Set<string> => {
    const diagramId = target.diagramId as string | undefined;
    if (!diagramId) return new Set();
    return new Set(
      (s.nodes ?? [])
        .filter((n) => n.diagramId === diagramId && n.id !== target.id)
        .map((n) => n.id)
    );
  };

  const fitSvgSize = (w: number, h: number) => {
    const width = Math.min(760, Math.max(360, Math.round(w)));
    return { width, height: Math.round((h * width) / w) };
  };

  const applyMermaid = useCallback(
    (p: MermaidApplyPayload) => {
      if (!scene) return;
      const nodes = scene.nodes ?? [];
      const edges = scene.edges ?? [];
      const targetId = mermaidDialog?.targetId;
      const target = targetId ? nodes.find((n) => n.id === targetId) : undefined;
      let next: Scene;

      if (target) {
        const drop = diagramNodeIds(scene, target);
        const keptNodes = nodes.filter((n) => !drop.has(n.id) && n.id !== target.id);
        const keptEdges = edges.filter(
          (e) => !drop.has(e.fromNode) && !drop.has(e.toNode) && e.fromNode !== target.id && e.toNode !== target.id
        );
        if (p.mode === "svg") {
          const size = fitSvgSize(p.svgWidth ?? 560, p.svgHeight ?? 380);
          const replaced: CanvasNode = {
            ...target,
            type: "mermaid",
            width: size.width,
            height: size.height,
            svg: p.svg,
            mermaid: p.code,
            mermaidTheme: p.theme,
          };
          delete replaced.diagramId;
          next = { ...scene, nodes: [...keptNodes, replaced], edges: keptEdges };
        } else {
          const canvas = p.canvas!;
          const diagramId = (target.diagramId as string) ?? crypto.randomUUID();
          const baseX = (target.x ?? 0) + 40;
          const baseY = (target.y ?? 0) + 56;
          const nid = (id: string) => `${diagramId}:${id}`;
          const themeColors = themeCardColors(p.theme);
          const newNodes: CanvasNode[] = canvas.nodes.map((n) => ({
            ...n,
            ...themeColors,
            id: nid(n.id),
            x: (n.x ?? 0) + baseX,
            y: (n.y ?? 0) + baseY,
            diagramId,
          }));
          const newSubgraphs: CanvasNode[] = canvas.subgraphGroups.map((n) => ({
            ...n,
            id: nid(n.id),
            x: (n.x ?? 0) + baseX,
            y: (n.y ?? 0) + baseY,
            diagramId,
          }));
          const newEdges = canvas.edges.map((e) => ({
            ...e,
            id: crypto.randomUUID(),
            fromNode: nid(e.fromNode),
            toNode: nid(e.toNode),
          }));
          const group: CanvasNode = {
            ...target,
            type: "group",
            width: (canvas.width ?? 400) + 80,
            height: (canvas.height ?? 300) + 96,
            label: "머메이드",
            mermaid: p.code,
            mermaidTheme: p.theme,
            diagramId,
          };
          delete group.svg;
          next = {
            ...scene,
            nodes: [...keptNodes, group, ...newSubgraphs, ...newNodes],
            edges: [...keptEdges, ...newEdges],
          };
        }
      } else {
        const curMaxX = nodes.length
          ? Math.max(...nodes.map((n) => (n.x ?? 0) + (n.width ?? 0)))
          : 0;
        const curMinY = nodes.length ? Math.min(...nodes.map((n) => n.y ?? 0)) : 0;
        const baseX = curMaxX + 160;
        const baseY = curMinY;
        if (p.mode === "svg") {
          const size = fitSvgSize(p.svgWidth ?? 560, p.svgHeight ?? 380);
          const node: CanvasNode = {
            id: crypto.randomUUID(),
            type: "mermaid",
            x: baseX,
            y: baseY,
            width: size.width,
            height: size.height,
            svg: p.svg,
            mermaid: p.code,
            mermaidTheme: p.theme,
          };
          next = { ...scene, nodes: [...nodes, node] };
        } else {
          const canvas = p.canvas!;
          const diagramId = crypto.randomUUID();
          const nid = (id: string) => `${diagramId}:${id}`;
          const themeColors = themeCardColors(p.theme);
          const newNodes: CanvasNode[] = canvas.nodes.map((n) => ({
            ...n,
            ...themeColors,
            id: nid(n.id),
            x: (n.x ?? 0) + baseX,
            y: (n.y ?? 0) + baseY,
            diagramId,
          }));
          const newSubgraphs: CanvasNode[] = canvas.subgraphGroups.map((n) => ({
            ...n,
            id: nid(n.id),
            x: (n.x ?? 0) + baseX,
            y: (n.y ?? 0) + baseY,
            diagramId,
          }));
          const newEdges = canvas.edges.map((e) => ({
            ...e,
            id: crypto.randomUUID(),
            fromNode: nid(e.fromNode),
            toNode: nid(e.toNode),
          }));
          const group: CanvasNode = {
            id: `grp-${diagramId}`,
            type: "group",
            x: baseX - 40,
            y: baseY - 56,
            width: (canvas.width ?? 400) + 80,
            height: (canvas.height ?? 300) + 96,
            label: "머메이드",
            mermaid: p.code,
            mermaidTheme: p.theme,
            diagramId,
          };
          next = {
            ...scene,
            nodes: [...nodes, group, ...newSubgraphs, ...newNodes],
            edges: [...edges, ...newEdges],
          };
        }
      }
      setMermaidDialog(null);
      persistScene(next);
    },
    [scene, mermaidDialog, persistScene]
  );

  return (
    <div className="app">
      <Sidebar
        docs={docs}
        currentId={currentId}
        onSelect={selectDoc}
        onCreate={createDoc}
        onRename={renameDoc}
        onDelete={deleteDoc}
        fonts={fonts}
        onUploadFont={uploadFont}
        onDeleteFont={deleteFont}
      />
      <main className="main">
        <header className="topbar">
          <span className="doc-title">{currentName}</span>
          <span className="topbar-actions">
            <span className={`save-state ${saveState}`}>
              {saveState === "saving" ? "저장 중…" : saveState === "saved" ? "저장됨" : ""}
            </span>
            <button
              className="topbar-btn"
              onClick={() => void applyHistory(-1)}
              disabled={!canUndo}
              title="실행 취소 (⌘Z)"
            >
              ↶
            </button>
            <button
              className="topbar-btn"
              onClick={() => void applyHistory(1)}
              disabled={!canRedo}
              title="다시 실행 (⌘⇧Z)"
            >
              ↷
            </button>
            <button className="topbar-btn" onClick={() => setShowImport(true)}>
              코드 가져오기
            </button>
            <button className="topbar-btn" onClick={() => setMermaidDialog({})}>
              머메이드
            </button>
            <button
              className={`topbar-btn${sketch ? " active" : ""}`}
              onClick={() => setSketch((v) => !v)}
              title="카드 테두리·연결선을 손그림 스타일로"
            >
              손그림
            </button>
            <button className="topbar-btn" onClick={exportFile} disabled={!scene}>
              ⤓ .canvas
            </button>
            <button className="topbar-btn" onClick={exportClipboard} disabled={!scene}>
              JSON 복사
            </button>
          </span>
        </header>
        {scene ? (
          <CanvasView
            key={`${currentId ?? "none"}-${sceneRevision}`}
            initialScene={scene}
            onSceneChange={handleSceneChange}
            fonts={fonts}
            onMermaidEdit={openMermaidUpdate}
            remoteSelection={remoteSelection}
            sketch={sketch}
          />
        ) : (
          <div className="empty">문서가 없습니다. 왼쪽에서 새 캔버스를 만드세요.</div>
        )}
      </main>
      {showImport && (
        <ImportDialog
          onClose={() => setShowImport(false)}
          onOpenAsNew={openImportedAsNew}
          onMerge={mergeImported}
        />
      )}
      {mermaidDialog && (
        <MermaidDialog
          initialCode={mermaidDialog.code}
          initialTheme={mermaidDialog.theme}
          isUpdate={!!mermaidDialog.targetId}
          onClose={() => setMermaidDialog(null)}
          onApply={applyMermaid}
        />
      )}
    </div>
  );
}
