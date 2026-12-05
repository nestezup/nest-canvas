import { COLOR_PRESETS, Scene } from "../types";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "[code]")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^[-*+]\s+/gm, "· ")
    .trim();
}

const FONT = 13;
const CHAR_W = 7.2;
const LINE_H = 19;

function wrap(text: string, maxWidth: number): string[] {
  const maxChars = Math.max(6, Math.floor((maxWidth - 24) / CHAR_W));
  const out: string[] = [];
  for (const rawLine of text.split("\n")) {
    if (rawLine.length <= maxChars) {
      out.push(rawLine);
      continue;
    }
    let cur = "";
    for (const word of rawLine.split(/(\s+)/)) {
      if ((cur + word).length > maxChars && cur) {
        out.push(cur);
        cur = word.trimStart();
      } else {
        cur += word;
      }
    }
    if (cur) out.push(cur);
  }
  return out.slice(0, Math.floor(400 / LINE_H));
}

function nodeColor(color?: string): string | undefined {
  if (!color) return undefined;
  if (COLOR_PRESETS[color]) return COLOR_PRESETS[color];
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return undefined;
}

function sidePoint(n: { x: number; y: number; width: number; height: number }, s?: string) {
  const cx = n.x + n.width / 2;
  const cy = n.y + n.height / 2;
  switch (s) {
    case "top":
      return { x: cx, y: n.y };
    case "bottom":
      return { x: cx, y: n.y + n.height };
    case "left":
      return { x: n.x, y: cy };
    case "right":
      return { x: n.x + n.width, y: cy };
    default:
      return { x: cx, y: cy };
  }
}

export function sceneToSvg(scene: Scene): string {
  const nodes = scene.nodes ?? [];
  const edges = scene.edges ?? [];
  const byId = new Map(nodes.map((n) => [n.id, n]));

  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160" viewBox="0 0 480 160"><rect width="480" height="160" fill="#fbfbfa"/><text x="240" y="80" font-family="sans-serif" font-size="14" fill="#a8a29e" text-anchor="middle">빈 캔버스</text></svg>`;
  }

  const pad = 40;
  const minX = Math.min(...nodes.map((n) => n.x)) - pad;
  const minY = Math.min(...nodes.map((n) => n.y)) - pad;
  const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + pad;
  const maxY = Math.max(...nodes.map((n) => n.y + n.height)) + pad;
  const w = Math.round(maxX - minX);
  const h = Math.round(maxY - minY);

  const parts: string[] = [];
  parts.push(
    `<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#fbfbfa"/>`
  );

  for (const e of edges) {
    const a = byId.get(e.fromNode);
    const b = byId.get(e.toNode);
    if (!a || !b) continue;
    const p1 = sidePoint(a, e.fromSide);
    const p2 = sidePoint(b, e.toSide);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const color = nodeColor(e.color) ?? "#7a7a7a";
    parts.push(
      `<path d="M${p1.x},${p1.y} Q${mx},${p1.y} ${mx},${my} T${p2.x},${p2.y}" fill="none" stroke="${color}" stroke-width="2"/>`,
      `<circle cx="${p2.x}" cy="${p2.y}" r="4" fill="${color}"/>`
    );
    if (e.label) {
      parts.push(
        `<text x="${mx}" y="${my - 6}" font-family="sans-serif" font-size="11" fill="#57534e" text-anchor="middle">${esc(String(e.label))}</text>`
      );
    }
  }

  for (const n of nodes) {
    const border = nodeColor(n.color) ?? "#d6d3d1";
    if (n.type === "group") {
      parts.push(
        `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="14" fill="rgba(255,255,255,0.5)" stroke="${border}" stroke-width="2" stroke-dasharray="8 6"/>`,
        `<text x="${n.x + 14}" y="${n.y + 24}" font-family="sans-serif" font-size="13" font-weight="600" fill="#78716c">${esc(String(n.label ?? "그룹"))}</text>`
      );
      continue;
    }
    if (n.type === "mermaid" && typeof n.svg === "string") {
      const inner = String(n.svg)
        .replace(/^<svg[^>]*>/, "")
        .replace(/<\/svg>\s*$/, "");
      const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(String(n.svg));
      const vw = vb ? Number(vb[1]) : n.width;
      const vh = vb ? Number(vb[2]) : n.height;
      parts.push(
        `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="#fff" stroke="${border}"/>`,
        `<svg x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="xMidYMid meet" style="font-family:sans-serif">${inner}</svg>`
      );
      continue;
    }
    const tint = nodeColor(n.color);
    parts.push(
      `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="12" fill="${tint ? tint + "22" : "#ffffff"}" stroke="${border}" stroke-width="1.5"/>`
    );
    if (n.type === "link") {
      parts.push(
        `<text x="${n.x + 16}" y="${n.y + 28}" font-family="sans-serif" font-size="12" font-weight="600" fill="#1f2328">${esc(String(n.url ?? ""))}</text>`
      );
      continue;
    }
    const text = stripMarkdown(String(n.text ?? n.label ?? ""));
    const lines = wrap(text, n.width);
    lines.forEach((line, i) => {
      parts.push(
        `<text x="${n.x + 14}" y="${n.y + 26 + i * LINE_H}" font-family="sans-serif" font-size="${FONT}" fill="#1f2328">${esc(line)}</text>`
      );
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX} ${minY} ${w} ${h}">${parts.join("")}</svg>`;
}
