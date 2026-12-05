import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { emptyScene, Scene, validateScene } from "./types";

export type DocMeta = {
  id: string;
  name: string;
  nodeCount: number;
  updatedAt: string;
};

const SAVE_DELAY_MS = 500;

export class DocStore {
  private dir: string;
  private docs = new Map<string, Scene>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private revs = new Map<string, number>();

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    this.loadAll();
  }

  private fileFor(id: string) {
    return path.join(this.dir, `${id}.canvas`);
  }

  private loadAll() {
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith(".canvas")) continue;
      const id = f.slice(0, -".canvas".length);
      try {
        this.docs.set(id, validateScene(JSON.parse(readFileSync(this.fileFor(id), "utf8"))));
      } catch (e) {
        console.error(`[store] skip broken file ${f}:`, e);
      }
    }
  }

  private touch(id: string) {
    const s = this.docs.get(id);
    if (s) s.updatedAt = new Date().toISOString();
  }

  private scheduleWrite(id: string) {
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => this.flush(id), SAVE_DELAY_MS)
    );
  }

  flush(id: string) {
    const scene = this.docs.get(id);
    if (!scene) return;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const tmp = `${this.fileFor(id)}.tmp`;
    writeFileSync(tmp, JSON.stringify(scene, null, 2));
    renameSync(tmp, this.fileFor(id));
  }

  flushAll() {
    for (const id of this.docs.keys()) this.flush(id);
  }

  list(): DocMeta[] {
    return [...this.docs.entries()]
      .map(([id, scene]) => ({
        id,
        name: (scene.name as string) ?? id,
        nodeCount: scene.nodes?.length ?? 0,
        updatedAt: (scene.updatedAt as string) ?? "",
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  get(id: string): Scene | undefined {
    return this.docs.get(id);
  }

  private slugify(name: string): string {
    const s = name
      .trim()
      .replace(/[\\/:*?"<>|#^[\]]/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 60);
    return s || "untitled";
  }

  private uniqueId(name: string): string {
    const base = this.slugify(name);
    if (!this.docs.has(base) && !existsSync(this.fileFor(base))) return base;
    let n = 2;
    while (this.docs.has(`${base}-${n}`) || existsSync(this.fileFor(`${base}-${n}`))) n++;
    return `${base}-${n}`;
  }

  create(name: string): string {
    const id = this.uniqueId(name);
    const scene = emptyScene(name);
    scene.updatedAt = new Date().toISOString();
    this.docs.set(id, scene);
    this.revs.set(id, 1);
    this.scheduleWrite(id);
    return id;
  }

  revOf(id: string): number {
    return this.revs.get(id) ?? 1;
  }

  trySave(
    id: string,
    sceneInput: unknown,
    baseRev?: number
  ):
    | { ok: true; rev: number }
    | { ok: false; conflict: true; rev: number; scene: Scene }
    | { ok: false; conflict: false } {
    const cur = this.docs.get(id);
    if (!cur) return { ok: false, conflict: false };
    if (baseRev !== undefined && baseRev !== this.revOf(id)) {
      return { ok: false, conflict: true, rev: this.revOf(id), scene: cur };
    }
    this.save(id, sceneInput);
    return { ok: true, rev: this.revOf(id) };
  }

  save(id: string, sceneInput: unknown): boolean {
    const cur = this.docs.get(id);
    if (!cur) return false;
    const scene = validateScene(sceneInput);
    scene.name = (scene.name as string) ?? cur.name;
    scene.updatedAt = new Date().toISOString();
    this.docs.set(id, scene);
    this.revs.set(id, this.revOf(id) + 1);
    this.scheduleWrite(id);
    return true;
  }

  rename(id: string, name: string): string | null {
    const cur = this.docs.get(id);
    if (!cur) return null;
    const newId = this.uniqueId(name);
    cur.name = name;
    cur.updatedAt = new Date().toISOString();
    this.docs.delete(id);
    this.docs.set(newId, cur);
    this.revs.set(newId, this.revOf(id));
    this.revs.delete(id);
    const oldFile = this.fileFor(id);
    if (existsSync(oldFile)) unlinkSync(oldFile);
    this.flush(newId);
    return newId;
  }

  delete(id: string): boolean {
    if (!this.docs.has(id)) return false;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.docs.delete(id);
    this.revs.delete(id);
    if (existsSync(this.fileFor(id))) unlinkSync(this.fileFor(id));
    return true;
  }
}
