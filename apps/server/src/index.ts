import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import type { ServerWebSocket } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DocStore } from "./store";
import { documentsRoutes } from "./routes/documents";
import { sceneOpsRoutes } from "./routes/sceneOps";
import { FontStore } from "./fonts";
import { fontsRoutes } from "./routes/fonts";
import { SnapshotStore } from "./snapshots";
import { addClient, removeClient } from "./events";

const app = new Hono();

app.get("/api/health", (c) =>
  c.json({ ok: true, app: "nest-canvas", version: "0.1.0" })
);

const dataDir = path.join(import.meta.dir, "../../../data");
const store = new DocStore(path.join(dataDir, "documents"));
const snapshots = new SnapshotStore(path.join(dataDir, "snapshots"));
const fontStore = new FontStore(path.join(dataDir, "fonts"));

app.route("/api/documents", sceneOpsRoutes(store, snapshots));
app.route("/api/documents", documentsRoutes(store));
app.route("/api/fonts", fontsRoutes(fontStore));

const webDist = path.join(import.meta.dir, "../../web/dist");

app.use("*", serveStatic({ root: webDist }));

app.get("*", (c) => {
  const index = path.join(webDist, "index.html");
  if (existsSync(index)) return c.html(readFileSync(index, "utf8"));
  return c.text("web/dist not built. run `bun run build`.", 404);
});

if (import.meta.main) {
  const wsClients = new Map<ServerWebSocket<unknown>, { send: (d: string) => void }>();
  const server = Bun.serve({
    port: 8787,
    hostname: "0.0.0.0",
    fetch(req, server) {
      const url = new URL(req.url);
      if (url.pathname === "/ws") {
        if (server.upgrade(req)) return undefined;
        return new Response("websocket upgrade failed", { status: 400 });
      }
      return app.fetch(req);
    },
    websocket: {
      open(ws) {
        const client = { send: (d: string) => ws.send(d) };
        wsClients.set(ws, client);
        addClient(client);
      },
      message() {},
      close(ws) {
        const client = wsClients.get(ws);
        if (client) {
          removeClient(client);
          wsClients.delete(ws);
        }
      },
    },
  });
  const urls = [
    `http://localhost:8787`,
    ...Object.values(server.hostname ? {} : {}),
  ];
  console.log(`nest-canvas server: ${urls[0]}`);
  for (const [name, addrs] of Object.entries(
    require("node:os").networkInterfaces() as Record<string, { family: string; address: string; internal: boolean }[] | undefined>
  )) {
    for (const a of addrs ?? []) {
      if (!a.internal && a.family === "IPv4") {
        console.log(`  LAN(${name}): http://${a.address}:8787`);
      }
    }
  }
}

export { app, store, snapshots };
