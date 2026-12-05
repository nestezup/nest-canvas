import { Hono } from "hono";
import { render as peleRender } from "pele";
import { DocStore } from "../store";
import { SnapshotStore } from "../snapshots";
import { broadcast } from "../events";
import { sceneToSvg } from "../render/sceneSvg";
import {
  CanvasEdge,
  CanvasNode,
  COLOR_PRESETS,
  Scene,
  validateScene,
} from "../types";

const NODE_TYPES = new Set(["text", "file", "link", "group", "mermaid", "draw"]);
const SIDES = new Set(["top", "right", "bottom", "left"]);

const DEFAULT_SIZE: Record<string, { width: number; height: number }> = {
  text: { width: 320, height: 200 },
  group: { width: 640, height: 420 },
  link: { width: 300, height: 130 },
  mermaid: { width: 460, height: 320 },
  draw: { width: 160, height: 80 },
  file: { width: 320, height: 220 },
};

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function normColor(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  if (COLOR_PRESETS[v]) return v;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
  return undefined;
}

type NodeInput = Record<string, unknown>;

function normalizeNode(input: NodeInput, index: number): { node?: CanvasNode; error?: string } {
  const type = typeof input.type === "string" ? input.type : "text";
  if (!NODE_TYPES.has(type)) {
    return { error: `nodes[${index}]: 지원하지 않는 type '${type}' (text|file|link|group|mermaid)` };
  }
  const size = DEFAULT_SIZE[type];
  const id =
    typeof input.id === "string" && input.id.trim() && !input.id.includes(":")
      ? input.id.trim()
      : newId("n");

  const node: CanvasNode = {
    ...input,
    id,
    type,
    x: num(input.x, 0),
    y: num(input.y, 0),
    width: Math.max(40, num(input.width, size.width)),
    height: Math.max(40, num(input.height, size.height)),
  };
  const color = normColor(input.color);
  if (color) node.color = color;
  else delete node.color;
  if (node.text !== undefined) node.text = String(node.text);
  if (node.label !== undefined) node.label = String(node.label);
  if (node.url !== undefined) node.url = String(node.url);
  return { node };
}

function normalizeEdge(
  input: NodeInput,
  index: number,
  nodeIds: Set<string>
): { edge?: CanvasEdge; error?: string } {
  const from = input.fromNode;
  const to = input.toNode;
  if (typeof from !== "string" || !nodeIds.has(from)) {
    return { error: `edges[${index}]: fromNode '${String(from)}' 가 존재하지 않습니다` };
  }
  if (typeof to !== "string" || !nodeIds.has(to)) {
    return { error: `edges[${index}]: toNode '${String(to)}' 가 존재하지 않습니다` };
  }
  const edge: CanvasEdge = {
    ...input,
    id: typeof input.id === "string" && input.id.trim() ? input.id.trim() : newId("e"),
    fromNode: from,
    toNode: to,
  };
  if (edge.fromSide && !SIDES.has(edge.fromSide)) delete edge.fromSide;
  if (edge.toSide && !SIDES.has(edge.toSide)) delete edge.toSide;
  if (edge.label !== undefined) edge.label = String(edge.label);
  const color = normColor(input.color);
  if (color) edge.color = color;
  else delete edge.color;
  return { edge };
}

export function sceneOpsRoutes(store: DocStore, snapshots: SnapshotStore) {
  const r = new Hono();
  const ephemeral = new Map<string, { selection: string[]; viewport: { x: number; y: number; zoom: number } }>();

  const isWeb = (c: { req: { header: (n: string) => string | undefined } }) =>
    c.req.header("x-client") === "web";

  const notifyScene = (docId: string, fromWeb: boolean) => {
    if (!fromWeb) {
      broadcast({ type: "scene", docId, scene: store.get(docId), rev: store.revOf(docId) });
    }
  };

  const eph = (docId: string) => {
    let e = ephemeral.get(docId);
    if (!e) {
      e = { selection: [], viewport: { x: 0, y: 0, zoom: 1 } };
      ephemeral.set(docId, e);
    }
    return e;
  };

  r.post("/:id/nodes", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const inputs: NodeInput[] = Array.isArray(body?.nodes) ? body.nodes : body?.node ? [body.node] : [];
    if (inputs.length === 0) return c.json({ error: "nodes 배열이 필요합니다" }, 400);

    const existing = new Set((scene.nodes ?? []).map((n) => n.id));
    const created: CanvasNode[] = [];
    const errors: string[] = [];
    for (const [i, input] of inputs.entries()) {
      const { node, error } = normalizeNode(input ?? {}, i);
      if (error) errors.push(error);
      else if (node) {
        let id = node.id;
        if (existing.has(id)) id = newId("n");
        existing.add(id);
        created.push({ ...node, id });
      }
    }
    if (created.length === 0) return c.json({ error: "생성된 노드가 없습니다", details: errors }, 400);

    store.save(docId, { ...scene, nodes: [...(scene.nodes ?? []), ...created] });
    notifyScene(docId, isWeb(c));
    return c.json({ created, ids: created.map((n) => n.id), errors }, 201);
  });

  r.patch("/:id/nodes", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const updates: { id: string; patch: NodeInput }[] = Array.isArray(body?.updates) ? body.updates : [];
    if (updates.length === 0) return c.json({ error: "updates 배열이 필요합니다" }, 400);

    const nodes = scene.nodes ?? [];
    const results: { id: string; ok: boolean; error?: string }[] = [];
    const patched = nodes.map((n) => {
      const u = updates.find((x) => x.id === n.id);
      if (!u) return n;
      const patch = { ...u.patch };
      delete patch.id;
      delete patch.type;
      const merged: CanvasNode = { ...n, ...patch } as CanvasNode;
      merged.x = num(merged.x, n.x);
      merged.y = num(merged.y, n.y);
      merged.width = Math.max(40, num(merged.width, n.width));
      merged.height = Math.max(40, num(merged.height, n.height));
      if (patch.color !== undefined) {
        const color = normColor(patch.color);
        if (color) merged.color = color;
        else delete merged.color;
      }
      results.push({ id: n.id, ok: true });
      return merged;
    });
    for (const u of updates) {
      if (!nodes.some((n) => n.id === u.id)) results.push({ id: u.id, ok: false, error: "노드를 찾을 수 없습니다" });
    }

    store.save(docId, { ...scene, nodes: patched });
    notifyScene(docId, isWeb(c));
    return c.json({ results });
  });

  r.delete("/:id/nodes", (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const ids = (c.req.query("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return c.json({ error: "ids 쿼리가 필요합니다" }, 400);
    const drop = new Set(ids);
    const nodes = (scene.nodes ?? []).filter((n) => !drop.has(n.id));
    const edges = (scene.edges ?? []).filter((e) => !drop.has(e.fromNode) && !drop.has(e.toNode));
    store.save(docId, { ...scene, nodes, edges });
    notifyScene(docId, isWeb(c));
    return c.json({ deleted: ids.length, remainingNodes: nodes.length });
  });

  r.post("/:id/edges", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const inputs: NodeInput[] = Array.isArray(body?.edges) ? body.edges : body?.edge ? [body.edge] : [];
    if (inputs.length === 0) return c.json({ error: "edges 배열이 필요합니다" }, 400);

    const nodeIds = new Set((scene.nodes ?? []).map((n) => n.id));
    const created: CanvasEdge[] = [];
    const errors: string[] = [];
    for (const [i, input] of inputs.entries()) {
      const { edge, error } = normalizeEdge(input ?? {}, i, nodeIds);
      if (error) errors.push(error);
      else if (edge) created.push(edge);
    }
    if (created.length === 0) return c.json({ error: "생성된 엣지가 없습니다", details: errors }, 400);

    store.save(docId, { ...scene, edges: [...(scene.edges ?? []), ...created] });
    notifyScene(docId, isWeb(c));
    return c.json({ created, ids: created.map((e) => e.id), errors }, 201);
  });

  r.patch("/:id/edges", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const updates: { id: string; patch: NodeInput }[] = Array.isArray(body?.updates) ? body.updates : [];
    if (updates.length === 0) return c.json({ error: "updates 배열이 필요합니다" }, 400);

    const edges = scene.edges ?? [];
    const results: { id: string; ok: boolean; error?: string }[] = [];
    const patched = edges.map((e) => {
      const u = updates.find((x) => x.id === e.id);
      if (!u) return e;
      const patch = { ...u.patch };
      delete patch.id;
      const merged = { ...e, ...patch } as CanvasEdge;
      if (patch.label !== undefined) merged.label = String(patch.label);
      if (patch.color !== undefined) {
        const color = normColor(patch.color);
        if (color) merged.color = color;
        else delete merged.color;
      }
      results.push({ id: e.id, ok: true });
      return merged;
    });
    for (const u of updates) {
      if (!edges.some((e) => e.id === u.id)) results.push({ id: u.id, ok: false, error: "엣지를 찾을 수 없습니다" });
    }
    store.save(docId, { ...scene, edges: patched });
    notifyScene(docId, isWeb(c));
    return c.json({ results });
  });

  r.delete("/:id/edges", (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const ids = (c.req.query("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return c.json({ error: "ids 쿼리가 필요합니다" }, 400);
    const drop = new Set(ids);
    const edges = (scene.edges ?? []).filter((e) => !drop.has(e.id));
    store.save(docId, { ...scene, edges });
    notifyScene(docId, isWeb(c));
    return c.json({ deleted: ids.length, remainingEdges: edges.length });
  });

  r.put("/:id/selection", async (c) => {
    const docId = c.req.param("id");
    if (!store.get(docId)) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const ids = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => typeof x === "string") : [];
    eph(docId).selection = ids;
    broadcast({ type: "selection", docId, ids });
    return c.json({ ok: true, ids });
  });

  r.put("/:id/viewport", async (c) => {
    const docId = c.req.param("id");
    if (!store.get(docId)) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const viewport = {
      x: num(body?.x, 0),
      y: num(body?.y, 0),
      zoom: Math.min(4, Math.max(0.1, Number(body?.zoom) || 1)),
    };
    eph(docId).viewport = viewport;
    broadcast({ type: "viewport", docId, viewport });
    return c.json({ ok: true, viewport });
  });

  r.put("/:id/scene", async (c) => {
    const docId = c.req.param("id");
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body.scene !== "object") return c.json({ error: "scene required" }, 400);
    const baseRev = typeof body.baseRev === "number" ? body.baseRev : undefined;
    const result = store.trySave(docId, body.scene, baseRev);
    if (!result.ok) {
      if (result.conflict) {
        return c.json({ error: "stale", rev: result.rev, scene: result.scene }, 409);
      }
      return c.json({ error: "not found" }, 404);
    }
    notifyScene(docId, isWeb(c));
    return c.json({ ok: true, rev: result.rev });
  });

  r.post("/:id/mermaid", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code : "";
    if (!code.trim()) return c.json({ error: "code가 필요합니다" }, 400);

    let rendered;
    try {
      rendered = peleRender(code);
    } catch (e) {
      return c.json({ error: `머메이드 렌더 실패: ${e instanceof Error ? e.message : e}` }, 400);
    }

    const fit = (w: number, h: number) => {
      const scale = Math.min(760 / w, 620 / h, 1.6) || 1;
      return { width: Math.round(w * scale), height: Math.round(h * scale) };
    };
    const size = fit(rendered.width, rendered.height);
    const nodes = scene.nodes ?? [];
    const curMaxX = nodes.length ? Math.max(...nodes.map((n) => n.x + n.width)) : 0;
    const curMinY = nodes.length ? Math.min(...nodes.map((n) => n.y)) : 0;
    const theme = typeof body?.theme === "string" ? body.theme : undefined;

    const node: CanvasNode = {
      id: newId("n"),
      type: "mermaid",
      x: num(body?.x, curMaxX + 160),
      y: num(body?.y, curMinY),
      width: num(body?.width, size.width),
      height: num(body?.height, size.height),
      svg: rendered.svg,
      mermaid: code,
      ...(theme ? { mermaidTheme: theme } : {}),
    };
    store.save(docId, { ...scene, nodes: [...nodes, node] });
    notifyScene(docId, isWeb(c));
    return c.json({ created: node, type: rendered.type, width: rendered.width, height: rendered.height }, 201);
  });

  r.get("/:id/screenshot", (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const svg = sceneToSvg(validateScene(scene));
    return c.body(svg, 200, { "content-type": "image/svg+xml; charset=utf-8" });
  });

  r.post("/:id/snapshots", (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const meta = snapshots.create(docId, scene);
    return c.json(meta, 201);
  });

  r.get("/:id/snapshots", (c) => {
    const docId = c.req.param("id");
    if (!store.get(docId)) return c.json({ error: "document not found" }, 404);
    return c.json(snapshots.list(docId));
  });

  r.post("/:id/snapshots/rollback", async (c) => {
    const docId = c.req.param("id");
    const scene = store.get(docId);
    if (!scene) return c.json({ error: "document not found" }, 404);
    const body = await c.req.json().catch(() => null);
    const snap = snapshots.read(docId, typeof body?.id === "string" ? body.id : undefined);
    if (!snap) return c.json({ error: "스냅샷이 없습니다" }, 404);
    snapshots.create(docId, scene);
    store.save(docId, snap.scene);
    notifyScene(docId, isWeb(c));
    return c.json({ ok: true, restored: snap.id });
  });

  return r;
}
