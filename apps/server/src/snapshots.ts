import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Scene } from "./types";

export type SnapshotMeta = { id: string; createdAt: string };

function safeId(id: string): string {
  return id.replace(/[\\/:*?"<>|]/g, "_");
}

export class SnapshotStore {
  private dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private dirFor(docId: string): string {
    const d = path.join(this.dir, safeId(docId));
    mkdirSync(d, { recursive: true });
    return d;
  }

  create(docId: string, scene: Scene): SnapshotMeta {
    const createdAt = new Date().toISOString();
    const base = createdAt.replace(/[:.]/g, "-");
    let id = base;
    let n = 2;
    while (existsSync(path.join(this.dirFor(docId), `${id}.canvas`))) {
      id = `${base}-${n++}`;
    }
    writeFileSync(path.join(this.dirFor(docId), `${id}.canvas`), JSON.stringify(scene, null, 2));
    return { id, createdAt };
  }

  list(docId: string): SnapshotMeta[] {
    return readdirSync(this.dirFor(docId))
      .filter((f) => f.endsWith(".canvas"))
      .sort()
      .reverse()
      .map((f) => {
        const id = f.slice(0, -".canvas".length);
        const iso = id
          .replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "$1-$2-$3T$4:$5:$6.$7Z")
          .replace(/-(\d+)$/, "");
        return { id, createdAt: iso };
      });
  }

  read(docId: string, id?: string): { id: string; scene: Scene } | null {
    const list = this.list(docId);
    const target = id ? list.find((s) => s.id === id) : list[0];
    if (!target) return null;
    try {
      const scene = JSON.parse(
        readFileSync(path.join(this.dirFor(docId), `${target.id}.canvas`), "utf8")
      ) as Scene;
      return { id: target.id, scene };
    } catch {
      return null;
    }
  }
}
