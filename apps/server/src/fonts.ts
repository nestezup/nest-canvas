import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export type FontEntry = {
  id: string;
  kind: "stack" | "file";
  family: string;
  displayName: string;
  file?: string;
};

const DEFAULTS: FontEntry[] = [
  {
    id: "sys-ui",
    kind: "stack",
    family:
      "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
    displayName: "기본 (시스템)",
  },
  {
    id: "sys-serif",
    kind: "stack",
    family: "'Apple SD Gothic Neo Serif', 'Nanum Myeongjo', 'Noto Serif KR', serif",
    displayName: "명조",
  },
  {
    id: "sys-mono",
    kind: "stack",
    family: "'SF Mono', Menlo, Consolas, monospace",
    displayName: "모노",
  },
];

const BUNDLED: { id: string; asset: string; family: string; displayName: string }[] = [
  { id: "pen-gaegu", asset: "Gaegu.woff2", family: "Gaegu", displayName: "손글씨 · 개구" },
  { id: "pen-nanum", asset: "NanumPen.woff2", family: "NanumPen", displayName: "손글씨 · 나눔펜" },
  { id: "pen-single", asset: "SingleDay.woff2", family: "SingleDay", displayName: "손글씨 · 싱글데이" },
];

const EXT_OK = new Set([".woff2", ".woff", ".ttf", ".otf"]);

const MIME: Record<string, string> = {
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

export function mimeFor(ext: string): string {
  return MIME[ext] ?? "application/octet-stream";
}

export class FontStore {
  private dir: string;
  private registryFile: string;
  fonts: FontEntry[] = [];

  constructor(dir: string) {
    this.dir = dir;
    this.registryFile = path.join(dir, "fonts.json");
    mkdirSync(dir, { recursive: true });
    let custom: FontEntry[] = [];
    if (existsSync(this.registryFile)) {
      try {
        const parsed = JSON.parse(readFileSync(this.registryFile, "utf8"));
        if (Array.isArray(parsed)) {
          custom = parsed.filter(
            (f): f is FontEntry =>
              typeof f === "object" &&
              f !== null &&
              f.kind === "file" &&
              typeof f.id === "string" &&
              typeof f.file === "string"
          );
        }
      } catch (e) {
        console.error("[fonts] broken registry:", e);
      }
    }
    this.fonts = [...DEFAULTS, ...custom];
    this.seedBundled();
  }

  private seedBundled() {
    const assetsDir = path.join(import.meta.dir, "../assets/fonts");
    for (const b of BUNDLED) {
      const target = path.join(this.dir, `${b.id}.woff2`);
      if (!existsSync(target)) {
        const source = path.join(assetsDir, b.asset);
        if (!existsSync(source)) continue;
        copyFileSync(source, target);
      }
      if (!this.fonts.some((f) => f.id === b.id)) {
        this.fonts.push({
          id: b.id,
          kind: "file",
          family: b.family,
          displayName: b.displayName,
          file: `${b.id}.woff2`,
        });
      }
    }
    this.save();
  }

  private save() {
    writeFileSync(
      this.registryFile,
      JSON.stringify(
        this.fonts.filter((f) => f.kind === "file"),
        null,
        2
      )
    );
  }

  list(): FontEntry[] {
    return this.fonts;
  }

  add(fileName: string, bytes: Uint8Array, displayName?: string): FontEntry {
    const ext = path.extname(fileName).toLowerCase();
    if (!EXT_OK.has(ext)) throw new Error(`지원하지 않는 폰트 형식: ${ext}`);

    const id = `f-${crypto.randomUUID().slice(0, 8)}`;
    const stored = `${id}${ext}`;
    writeFileSync(path.join(this.dir, stored), bytes);

    const name =
      (displayName?.trim() || path.basename(fileName, ext)).slice(0, 60) ||
      "사용자 폰트";
    const entry: FontEntry = {
      id,
      kind: "file",
      family: name.replace(/['"\\]/g, ""),
      displayName: name,
      file: stored,
    };
    this.fonts.push(entry);
    this.save();
    return entry;
  }

  fileOf(id: string): { absPath: string; ext: string } | null {
    const entry = this.fonts.find((f) => f.id === id);
    if (!entry || entry.kind !== "file" || !entry.file) return null;
    const absPath = path.join(this.dir, entry.file);
    if (!existsSync(absPath)) return null;
    return { absPath, ext: path.extname(entry.file).toLowerCase() };
  }

  remove(id: string): boolean {
    const entry = this.fonts.find((f) => f.id === id);
    if (!entry || entry.kind !== "file") return false;
    const f = path.join(this.dir, entry.file!);
    if (existsSync(f)) unlinkSync(f);
    this.fonts = this.fonts.filter((x) => x.id !== id);
    this.save();
    return true;
  }
}
