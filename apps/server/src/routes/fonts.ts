import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { FontStore, mimeFor } from "../fonts";

export function fontsRoutes(store: FontStore) {
  const r = new Hono();

  r.get("/", (c) => c.json(store.list()));

  r.post("/", async (c) => {
    const body = await c.req.parseBody().catch(() => null);
    const file = body?.["file"];
    if (!(file instanceof File)) {
      return c.json({ error: "multipart file 필드가 필요합니다" }, 400);
    }
    const displayName =
      typeof body?.["displayName"] === "string" ? body.displayName : undefined;
    try {
      const entry = store.add(
        file.name,
        new Uint8Array(await file.arrayBuffer()),
        displayName
      );
      return c.json(entry, 201);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  r.get("/:id/file", (c) => {
    const f = store.fileOf(c.req.param("id"));
    if (!f) return c.json({ error: "not found" }, 404);
    const buf = readFileSync(f.absPath);
    return c.body(buf, 200, {
      "content-type": mimeFor(f.ext),
      "cache-control": "public, max-age=31536000, immutable",
    });
  });

  r.delete("/:id", (c) => {
    return store.remove(c.req.param("id"))
      ? c.json({ ok: true })
      : c.json({ error: "not found" }, 404);
  });

  return r;
}
