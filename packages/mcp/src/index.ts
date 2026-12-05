import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API = process.env.NEST_CANVAS_URL ?? "http://localhost:8787";

async function call(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(`${res.status} ${JSON.stringify(data).slice(0, 500)}`);
  }
  return data;
}

type DocMeta = { id: string; name: string; nodeCount: number };

async function resolveDocId(documentId?: string): Promise<string> {
  const docs = (await call("/api/documents")) as DocMeta[];
  if (documentId) {
    if (!docs.some((d) => d.id === documentId)) {
      throw new Error(
        `문서 '${documentId}' 없음. 사용 가능: ${docs.map((d) => d.id).join(", ") || "(없음)"}`
      );
    }
    return documentId;
  }
  if (docs.length > 0) return docs[0].id;
  const created = (await call("/api/documents", {
    method: "POST",
    body: JSON.stringify({ name: "AI 캔버스" }),
  })) as { id: string };
  return created.id;
}

const text = (data: unknown) => ({
  content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});

const docField = z
  .string()
  .optional()
  .describe("문서 id (생략 시 최근 문서, 없으면 자동 생성)");

const nodeShape = z
  .object({
    id: z.string().optional(),
    type: z.enum(["text", "file", "link", "group", "mermaid", "draw"]).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    text: z.string().optional().describe("text 노드의 마크다운 내용"),
    label: z.string().optional().describe("group 라벨"),
    url: z.string().optional().describe("link 노드 URL"),
    color: z
      .string()
      .optional()
      .describe('색: "1"~"6" 프리셋 또는 "#rrggbb". 1=빨강 2=주황 3=노랑 4=초록 5=하늘 6=보라'),
    font: z.string().optional().describe("폰트 id (list_fonts로 확인)"),
    fontSize: z.number().optional(),
    fontWeight: z.number().optional(),
    shape: z.enum(["rect", "ellipse", "arrow"]).optional().describe("type=draw일 때 도형 종류"),
    stroke: z
      .object({
        tool: z.enum(["pen", "highlighter"]).optional(),
        points: z.array(z.number()).optional().describe("상대좌표 [x,y,pressure,...] 평탄 배열"),
        size: z.number().optional(),
        color: z.string().optional(),
      })
      .passthrough()
      .optional()
      .describe("type=draw일 때 필압 스트로크"),
    flipX: z.boolean().optional(),
    flipY: z.boolean().optional(),
  })
  .passthrough();

const edgeShape = z
  .object({
    fromNode: z.string(),
    toNode: z.string(),
    fromSide: z.enum(["top", "right", "bottom", "left"]).optional(),
    toSide: z.enum(["top", "right", "bottom", "left"]).optional(),
    label: z.string().optional(),
    color: z.string().optional(),
  })
  .passthrough();

const server = new McpServer({ name: "nest-canvas", version: "0.1.0" });

server.tool(
  "list_documents",
  "캔버스 문서 목록을 가져온다",
  {},
  async () => text(await call("/api/documents"))
);

server.tool(
  "get_scene",
  "문서의 전체 씬(nodes/edges JSON)을 가져온다. 좌표는 좌상단 기준 px.",
  { documentId: docField },
  async ({ documentId }) => {
    const id = await resolveDocId(documentId);
    return text(await call(`/api/documents/${encodeURIComponent(id)}`));
  }
);

server.tool(
  "get_screenshot",
  "캔버스의 현재 모습을 SVG로 렌더링해 돌려준다. 작업 후 스스로 확인(눈)하는 용도.",
  { documentId: docField },
  async ({ documentId }) => {
    const id = await resolveDocId(documentId);
    const svg = await call(`/api/documents/${encodeURIComponent(id)}/screenshot`);
    return text(svg);
  }
);

server.tool(
  "create_document",
  "새 캔버스 문서를 만든다",
  { name: z.string().describe("문서 이름") },
  async ({ name }) =>
    text(
      await call("/api/documents", {
        method: "POST",
        body: JSON.stringify({ name }),
      })
    )
);

server.tool(
  "create_nodes",
  "카드/그룹/링크 노드를 만든다. x,y는 좌상단 좌표. 캔버스에 보이도록 빈 공간(기존 내용 오른쪽)에 배치할 것.",
  { documentId: docField, nodes: z.array(nodeShape).min(1) },
  async ({ documentId, nodes }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/nodes`, {
        method: "POST",
        body: JSON.stringify({ nodes }),
      })
    );
  }
);

server.tool(
  "update_nodes",
  "노드를 수정한다(부분 패치). 존재하지 않는 id는 오류로 돌려준다.",
  {
    documentId: docField,
    updates: z.array(z.object({ id: z.string(), patch: nodeShape })).min(1),
  },
  async ({ documentId, updates }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/nodes`, {
        method: "PATCH",
        body: JSON.stringify({ updates }),
      })
    );
  }
);

server.tool(
  "delete_nodes",
  "노드를 삭제한다. 연결된 엣지도 함께 삭제된다.",
  { documentId: docField, ids: z.array(z.string()).min(1) },
  async ({ documentId, ids }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(
        `/api/documents/${encodeURIComponent(id)}/nodes?ids=${ids.map(encodeURIComponent).join(",")}`,
        { method: "DELETE" }
      )
    );
  }
);

server.tool(
  "create_edges",
  "두 노드를 연결한다. 핸들(위/오른쪽/아래/왼쪽)을 지정할 수 있다.",
  { documentId: docField, edges: z.array(edgeShape).min(1) },
  async ({ documentId, edges }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/edges`, {
        method: "POST",
        body: JSON.stringify({ edges }),
      })
    );
  }
);

server.tool(
  "update_edges",
  "엣지 라벨·색을 수정한다",
  {
    documentId: docField,
    updates: z.array(z.object({ id: z.string(), patch: edgeShape.partial() })).min(1),
  },
  async ({ documentId, updates }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/edges`, {
        method: "PATCH",
        body: JSON.stringify({ updates }),
      })
    );
  }
);

server.tool(
  "delete_edges",
  "엣지를 삭제한다",
  { documentId: docField, ids: z.array(z.string()).min(1) },
  async ({ documentId, ids }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(
        `/api/documents/${encodeURIComponent(id)}/edges?ids=${ids.map(encodeURIComponent).join(",")}`,
        { method: "DELETE" }
      )
    );
  }
);

server.tool(
  "select_nodes",
  "노드를 선택 상태로 만든다(사용자 화면에 하이라이트). 비우려면 빈 배열.",
  { documentId: docField, ids: z.array(z.string()) },
  async ({ documentId, ids }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/selection`, {
        method: "PUT",
        body: JSON.stringify({ ids }),
      })
    );
  }
);

server.tool(
  "set_viewport",
  "캔버스 뷰포트(스크롤 위치/줌)를 지정한다",
  {
    documentId: docField,
    x: z.number(),
    y: z.number(),
    zoom: z.number().min(0.1).max(4),
  },
  async ({ documentId, x, y, zoom }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/viewport`, {
        method: "PUT",
        body: JSON.stringify({ x, y, zoom }),
      })
    );
  }
);

server.tool(
  "run_mermaid",
  "머메이드 코드를 SVG 다이어그램 노드로 삽입한다(모든 다이어그램 타입).",
  {
    documentId: docField,
    code: z.string().describe("머메이드 코드"),
    theme: z
      .enum(["default", "forest", "sunset", "pastel", "paper", "mono", "dark", "blueprint"])
      .optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async ({ documentId, code, theme, x, y }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/mermaid`, {
        method: "POST",
        body: JSON.stringify({ code, theme, x, y }),
      })
    );
  }
);

server.tool(
  "import_scene",
  "JSON Canvas(nodes/edges)를 현재 문서에 병합한다(기존 내용 오른쪽 배치).",
  {
    documentId: docField,
    json: z.string().describe("JSON Canvas 텍스트"),
  },
  async ({ documentId, json }) => {
    const id = await resolveDocId(documentId);
    const doc = (await call(`/api/documents/${encodeURIComponent(id)}`)) as {
      scene: { nodes?: { x: number; width: number }[]; edges?: unknown[] };
    };
    let parsed: { nodes?: unknown[]; edges?: unknown[] };
    try {
      parsed = JSON.parse(json);
    } catch (e) {
      throw new Error(`JSON 파싱 실패: ${e instanceof Error ? e.message : e}`);
    }
    const curNodes = doc.scene.nodes ?? [];
    const curMaxX = curNodes.length
      ? Math.max(...curNodes.map((n) => n.x + (n.width ?? 0)))
      : 0;
    const created = (await call(`/api/documents/${encodeURIComponent(id)}/nodes`, {
      method: "POST",
      body: JSON.stringify({
        nodes: (parsed.nodes ?? []).map((n: any) => ({ ...n, x: (Number(n.x) || 0) + curMaxX + 160 })),
      }),
    })) as { created: { id: string }[] };
    return text(created);
  }
);

server.tool(
  "export_scene",
  "현재 씬을 JSON Canvas 텍스트로 내보낸다",
  { documentId: docField },
  async ({ documentId }) => {
    const id = await resolveDocId(documentId);
    const doc = (await call(`/api/documents/${encodeURIComponent(id)}`)) as {
      scene: Record<string, unknown>;
    };
    return text({ nodes: doc.scene.nodes ?? [], edges: doc.scene.edges ?? [] });
  }
);

server.tool(
  "snapshot",
  "현재 씬의 스냅샷을 저장한다(작업 전 안전장치).",
  { documentId: docField },
  async ({ documentId }) => {
    const id = await resolveDocId(documentId);
    return text(await call(`/api/documents/${encodeURIComponent(id)}/snapshots`, { method: "POST" }));
  }
);

server.tool(
  "list_snapshots",
  "스냅샷 목록",
  { documentId: docField },
  async ({ documentId }) => {
    const id = await resolveDocId(documentId);
    return text(await call(`/api/documents/${encodeURIComponent(id)}/snapshots`));
  }
);

server.tool(
  "rollback",
  "스냅샷으로 되돌린다(생략 시 최신). 되돌리기 전 현재 상태도 스냅샷으로 남긴다.",
  { documentId: docField, snapshotId: z.string().optional() },
  async ({ documentId, snapshotId }) => {
    const id = await resolveDocId(documentId);
    return text(
      await call(`/api/documents/${encodeURIComponent(id)}/snapshots/rollback`, {
        method: "POST",
        body: JSON.stringify({ id: snapshotId }),
      })
    );
  }
);

server.tool(
  "list_fonts",
  "사용 가능한 폰트 목록(id, 이름). 노드의 font 필드에 id를 넣는다.",
  {},
  async () => text(await call("/api/fonts"))
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`nest-canvas MCP ready (API: ${API})`);
}

main().catch((e) => {
  console.error("MCP server failed:", e);
  process.exit(1);
});
