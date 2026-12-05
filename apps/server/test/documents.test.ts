import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { DocStore } from "../src/store";
import { SnapshotStore } from "../src/snapshots";
import { documentsRoutes } from "../src/routes/documents";
import { sceneOpsRoutes } from "../src/routes/sceneOps";
import { validateScene } from "../src/types";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nest-canvas-test-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeServer() {
  const store = new DocStore(dir);
  const snapshots = new SnapshotStore(`${dir}-snapshots`);
  const app = new Hono();
  app.route("/api/documents", sceneOpsRoutes(store, snapshots));
  app.route("/api/documents", documentsRoutes(store));
  return { store, app };
}

describe("DocStore", () => {
  it("creates, lists, saves and persists to file", async () => {
    const { store, app } = makeServer();

    const created = await app.request("/api/documents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "테스트 캔버스" }),
    });
    expect(created.status).toBe(201);
    const { id, scene } = await created.json();
    expect(id).toBe("테스트-캔버스");
    expect(scene.nodes).toEqual([]);

    const saved = await app.request(`/api/documents/${encodeURIComponent(id)}/scene`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scene: {
          name: "테스트 캔버스",
          nodes: [
            { id: "n1", type: "text", x: 0, y: 0, width: 320, height: 200, text: "# 제목", font: "Pretendard" },
            { id: "n2", type: "group", x: 50, y: 50, width: 600, height: 400, label: "묶음" },
            { id: "bad", type: "unknown", x: 1, y: 1, width: 10, height: 10 },
          ],
          edges: [
            { id: "e1", fromNode: "n1", toNode: "n2", label: "연결" },
            { id: "e2", fromNode: "n1", toNode: "ghost" },
          ],
        },
      }),
    });
    expect(saved.status).toBe(200);

    const got = await (await app.request(`/api/documents/${encodeURIComponent(id)}`)).json();
    expect(got.scene.nodes.map((n: any) => n.id)).toEqual(["n1", "n2"]);
    expect(got.scene.edges.map((e: any) => e.id)).toEqual(["e1"]);
    expect(got.scene.nodes[0].font).toBe("Pretendard");

    store.flush(id);
    const onDisk = JSON.parse(
      readFileSync(path.join(dir, `${id}.canvas`), "utf8")
    );
    expect(onDisk.nodes).toHaveLength(2);
    expect(onDisk.name).toBe("테스트 캔버스");

    const reopened = new DocStore(dir);
    const reopenedScene = reopened.get(id);
    const nodes = reopenedScene?.nodes ?? [];
    expect(nodes[0]?.text).toBe("# 제목");
    expect(nodes[0]?.font).toBe("Pretendard");
  });

  it("renames and deletes", async () => {
    const { store, app } = makeServer();
    const { id } = await (
      await app.request("/api/documents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "이름바꾸기" }),
      })
    ).json();

    const renamed = await app.request(`/api/documents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "새 이름" }),
    });
    expect(renamed.status).toBe(200);
    const { id: newId } = await renamed.json();
    expect(newId).toBe("새-이름");
    expect(store.get(id)).toBeUndefined();
    expect(store.get(newId)?.name).toBe("새 이름");

    const del = await app.request(`/api/documents/${encodeURIComponent(newId)}`, {
      method: "DELETE",
    });
    expect(del.status).toBe(200);
    expect(store.get(newId)).toBeUndefined();
  });

  it("returns 404 for unknown document", async () => {
    const { app } = makeServer();
    expect((await app.request("/api/documents/없는문서")).status).toBe(404);
    expect(
      (
        await app.request("/api/documents/없는문서/scene", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scene: { nodes: [], edges: [] } }),
        })
      ).status
    ).toBe(404);
  });
});

describe("validateScene", () => {
  it("keeps unknown root fields and drops invalid sides", () => {
    const s = validateScene({
      nodes: [{ id: "a", type: "link", x: 0, y: 0, width: 10, height: 10, url: "https://x.dev" }],
      edges: [
        {
          id: "e",
          fromNode: "a",
          toNode: "a",
          fromSide: "diagonal",
          toSide: "left",
        },
      ],
      customField: "keep-me",
    });
    expect(s.customField).toBe("keep-me");
    expect(s.edges?.[0].fromSide).toBeUndefined();
    expect(s.edges?.[0].toSide).toBe("left");
  });
});
