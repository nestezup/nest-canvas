import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { DocStore } from "../src/store";
import { SnapshotStore } from "../src/snapshots";
import { documentsRoutes } from "../src/routes/documents";
import { sceneOpsRoutes } from "../src/routes/sceneOps";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nest-canvas-scene-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeServer() {
  const store = new DocStore(path.join(dir, "documents"));
  const snapshots = new SnapshotStore(path.join(dir, "snapshots"));
  const app = new Hono();
  app.route("/api/documents", sceneOpsRoutes(store, snapshots));
  app.route("/api/documents", documentsRoutes(store));
  return { store, snapshots, app };
}

async function createDoc(app: Hono, name: string) {
  const res = await app.request("/api/documents", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return (await res.json()) as { id: string };
}

describe("scene ops", () => {
  it("creates nodes with defaults and generated ids", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "노드 생성");

    const res = await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nodes: [
          { type: "text", x: 100, y: 200, text: "# AI 카드" },
          { type: "group", x: 0, y: 0, label: "묶음", color: "4" },
          { type: "weird", x: 0, y: 0 },
        ],
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created).toHaveLength(2);
    expect(body.created[0].id).toStartWith("n-");
    expect(body.created[0].width).toBe(320);
    expect(body.created[1].color).toBe("4");
    expect(body.errors.length).toBe(1);
  });

  it("updates, connects and deletes", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "업데이트");
    const created = await (
      await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nodes: [{ id: "a", type: "text", text: "A" }, { id: "b", type: "text", text: "B" }] }),
      })
    ).json();

    const patched = await (
      await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          updates: [
            { id: "a", patch: { x: 500, text: "A2", color: "#ff0000" } },
            { id: "zzz", patch: { text: "없음" } },
          ],
        }),
      })
    ).json();
    expect(patched.results.find((r: any) => r.id === "a").ok).toBe(true);
    expect(patched.results.find((r: any) => r.id === "zzz").ok).toBe(false);

    const edges = await app.request(`/api/documents/${encodeURIComponent(id)}/edges`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        edges: [
          { fromNode: "a", toNode: "b", label: "연결" },
          { fromNode: "a", toNode: "ghost" },
        ],
      }),
    });
    const edgeBody = await edges.json();
    expect(edgeBody.created).toHaveLength(1);
    expect(edgeBody.errors.length).toBe(1);

    const doc1 = await (await app.request(`/api/documents/${encodeURIComponent(id)}`)).json();
    expect(doc1.scene.nodes.find((n: any) => n.id === "a").x).toBe(500);
    expect(doc1.scene.edges).toHaveLength(1);
    expect(created.created.length).toBe(2);

    const del = await app.request(
      `/api/documents/${encodeURIComponent(id)}/nodes?ids=a,b`,
      { method: "DELETE" }
    );
    const delBody = await del.json();
    expect(delBody.remainingNodes).toBe(0);
    const doc2 = await (await app.request(`/api/documents/${encodeURIComponent(id)}`)).json();
    expect(doc2.scene.edges).toHaveLength(0);
  });

  it("renders a scene screenshot as SVG", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "스크린샷");
    await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nodes: [
          { id: "a", type: "text", text: "# 시작 카드", x: 0, y: 0 },
          { id: "b", type: "text", text: "목표 카드", x: 400, y: 0 },
        ],
      }),
    });
    await app.request(`/api/documents/${encodeURIComponent(id)}/edges`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ edges: [{ fromNode: "a", toNode: "b", label: "이끎" }] }),
    });
    const res = await app.request(`/api/documents/${encodeURIComponent(id)}/screenshot`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await res.text();
    expect(svg).toContain("시작 카드");
    expect(svg).toContain("이끎");
    expect(svg.startsWith("<svg")).toBe(true);
  });

  it("snapshots and rolls back", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "스냅샷");
    await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nodes: [{ id: "keep", type: "text", text: "원본" }] }),
    });
    const snap = await (
      await app.request(`/api/documents/${encodeURIComponent(id)}/snapshots`, { method: "POST" })
    ).json();

    await app.request(`/api/documents/${encodeURIComponent(id)}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nodes: [{ id: "extra", type: "text", text: "추가" }] }),
    });

    const rb = await app.request(`/api/documents/${encodeURIComponent(id)}/snapshots/rollback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: snap.id }),
    });
    expect(rb.status).toBe(200);
    const doc = await (await app.request(`/api/documents/${encodeURIComponent(id)}`)).json();
    expect(doc.scene.nodes.map((n: any) => n.id)).toEqual(["keep"]);

    const list = await (await app.request(`/api/documents/${encodeURIComponent(id)}/snapshots`)).json();
    expect(list.length).toBeGreaterThanOrEqual(2);
  });

  it("rejects stale writes with 409 and returns current scene", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "충돌");
    const doc = await (await app.request(`/api/documents/${encodeURIComponent(id)}`)).json();
    const rev = doc.rev;
    expect(typeof rev).toBe("number");

    const okSave = await app.request(`/api/documents/${encodeURIComponent(id)}/scene`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-client": "web" },
      body: JSON.stringify({ scene: { nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 100, height: 100 }], edges: [] }, baseRev: rev }),
    });
    expect(okSave.status).toBe(200);
    const nextRev = (await okSave.json()).rev;
    expect(nextRev).toBeGreaterThan(rev);

    const stale = await app.request(`/api/documents/${encodeURIComponent(id)}/scene`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-client": "web" },
      body: JSON.stringify({ scene: { nodes: [], edges: [] }, baseRev: rev }),
    });
    expect(stale.status).toBe(409);
    const staleBody = await stale.json();
    expect(staleBody.error).toBe("stale");
    expect(staleBody.rev).toBe(nextRev);
    expect(staleBody.scene.nodes).toHaveLength(1);
  });

  it("stores selection and viewport", async () => {
    const { app } = makeServer();
    const { id } = await createDoc(app, "셀렉션");
    const sel = await app.request(`/api/documents/${encodeURIComponent(id)}/selection`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: ["a", "b"] }),
    });
    expect((await sel.json()).ids).toEqual(["a", "b"]);
    const vp = await app.request(`/api/documents/${encodeURIComponent(id)}/viewport`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ x: 10, y: 20, zoom: 99 }),
    });
    expect((await vp.json()).viewport.zoom).toBe(4);
  });
});
