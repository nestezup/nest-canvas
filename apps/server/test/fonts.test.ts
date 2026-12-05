import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { FontStore } from "../src/fonts";
import { fontsRoutes } from "../src/routes/fonts";

let dir: string;

const TINY_WOFF2 = new Uint8Array([
  0x77, 0x4f, 0x46, 0x32, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0f,
]);

function makeServer() {
  const store = new FontStore(dir);
  const app = new Hono();
  app.route("/api/fonts", fontsRoutes(store));
  return { store, app };
}

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nest-canvas-fonts-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("FontStore", () => {
  it("seeds system stacks and persists uploads", async () => {
    const { store, app } = makeServer();

    const list = await (await app.request("/api/fonts")).json();
    expect(list.some((f: any) => f.id === "sys-ui")).toBe(true);
    expect(list.some((f: any) => f.id === "sys-mono")).toBe(true);
    expect(list.some((f: any) => f.id === "pen-gaegu")).toBe(true);
    expect(list.some((f: any) => f.id === "pen-nanum")).toBe(true);
    const penFile = await app.request("/api/fonts/pen-gaegu/file");
    expect(penFile.status).toBe(200);
    expect(penFile.headers.get("content-type")).toBe("font/woff2");

    const fd = new FormData();
    fd.append("file", new File([TINY_WOFF2], "nanum-pen.ttf"));
    const created = await app.request("/api/fonts", { method: "POST", body: fd });
    expect(created.status).toBe(201);
    const entry = await created.json();
    expect(entry.kind).toBe("file");
    expect(entry.displayName).toBe("nanum-pen");
    expect(entry.family).toBe("nanum-pen");

    const fileRes = await app.request(`/api/fonts/${entry.id}/file`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("content-type")).toBe("font/ttf");
    expect(new Uint8Array(await fileRes.arrayBuffer())).toEqual(TINY_WOFF2);

    const reopened = new FontStore(dir);
    expect(reopened.list().some((f) => f.id === entry.id)).toBe(true);
    const onDisk = readFileSync(path.join(dir, entry.file!), "utf8");
    expect(onDisk.length).toBeGreaterThan(0);

    expect((await app.request(`/api/fonts/${entry.id}`, { method: "DELETE" })).status).toBe(200);
    expect(new FontStore(dir).list().some((f) => f.id === entry.id)).toBe(false);
  });

  it("rejects unsupported extensions and bad requests", async () => {
    const { app } = makeServer();
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array([1, 2, 3])], "evil.sh"));
    const res = await app.request("/api/fonts", { method: "POST", body: fd });
    expect(res.status).toBe(400);

    const noBody = await app.request("/api/fonts", { method: "POST", body: null });
    expect(noBody.status).toBe(400);
  });

  it("cannot delete system stacks", async () => {
    const { app } = makeServer();
    expect(
      (await app.request("/api/fonts/sys-ui", { method: "DELETE" })).status
    ).toBe(404);
  });
});
