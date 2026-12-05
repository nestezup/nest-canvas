import type { DocMeta, FontEntry, Scene } from "./types";

const enc = encodeURIComponent;

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error(`API ${r.status}`);
  return r.json();
}

const post = (method: string, body?: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const api = {
  list: () => fetch("/api/documents").then((r) => json<DocMeta[]>(r)),
  get: (id: string) =>
    fetch(`/api/documents/${enc(id)}`).then((r) =>
      json<{ id: string; scene: Scene; rev: number }>(r)
    ),
  create: (name: string) =>
    fetch("/api/documents", post("POST", { name })).then((r) =>
      json<{ id: string; scene: Scene }>(r)
    ),
  rename: (id: string, name: string) =>
    fetch(`/api/documents/${enc(id)}`, post("PATCH", { name })).then((r) =>
      json<{ id: string; scene: Scene }>(r)
    ),
  remove: (id: string) =>
    fetch(`/api/documents/${enc(id)}`, { method: "DELETE" }).then((r) => json<{ ok: boolean }>(r)),
  saveScene: async (
    id: string,
    scene: Scene,
    baseRev?: number
  ): Promise<
    | { stale: false; ok: boolean; rev: number }
    | { stale: true; rev: number; scene: Scene }
  > => {
    const r = await fetch(`/api/documents/${enc(id)}/scene`, {
      ...post("PUT", { scene, baseRev }),
      headers: { "content-type": "application/json", "x-client": "web" },
    });
    if (r.status === 409) {
      const body = (await r.json()) as { rev: number; scene: Scene };
      return { stale: true, rev: body.rev, scene: body.scene };
    }
    const body = await json<{ ok: boolean; rev: number }>(r);
    return { stale: false, ok: body.ok, rev: body.rev };
  },
  listFonts: () => fetch("/api/fonts").then((r) => json<FontEntry[]>(r)),
  uploadFont: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return fetch("/api/fonts", { method: "POST", body: fd }).then((r) =>
      json<FontEntry>(r)
    );
  },
  deleteFont: (id: string) =>
    fetch(`/api/fonts/${enc(id)}`, { method: "DELETE" }).then((r) =>
      json<{ ok: boolean }>(r)
    ),
};
