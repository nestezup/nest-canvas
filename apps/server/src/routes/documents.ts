import { Hono } from "hono";
import { DocStore } from "../store";

export function documentsRoutes(store: DocStore) {
  const r = new Hono();

  r.get("/", (c) => c.json(store.list()));

  r.post("/", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = typeof body?.name === "string" && body.name.trim() ? body.name : "무제 캔버스";
    const id = store.create(name);
    return c.json({ id, scene: store.get(id) }, 201);
  });

  r.get("/:id", (c) => {
    const id = c.req.param("id");
    const scene = store.get(id);
    return scene
      ? c.json({ id, scene, rev: store.revOf(id) })
      : c.json({ error: "not found" }, 404);
  });

  r.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({}));
    if (typeof body?.name !== "string" || !body.name.trim()) {
      return c.json({ error: "name required" }, 400);
    }
    const newId = store.rename(id, body.name);
    return newId ? c.json({ id: newId, scene: store.get(newId) }) : c.json({ error: "not found" }, 404);
  });

  r.delete("/:id", (c) => {
    return store.delete(c.req.param("id"))
      ? c.json({ ok: true })
      : c.json({ error: "not found" }, 404);
  });

  return r;
}
