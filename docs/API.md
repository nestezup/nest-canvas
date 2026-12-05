# nest-canvas API 명세

Base URL: `http://localhost:8787`

## 공통 규칙

- 요청/응답 본문은 JSON (`content-type: application/json`). 폰트 업로드만 `multipart/form-data`.
- 브라우저 앱이 보내는 쓰기 요청에는 `x-client: web` 헤더를 붙인다. 이 헤더가 없는 쓰기는 **WebSocket으로 브로드캐스트**되어 다른 화면(사용자 화면, AI 작업)에 즉시 반영된다.
- 문서에는 **revision(`rev`)** 이 있다. `PUT /scene` 은 `baseRev`를 보내고, 현재 rev와 다르면 `409`로 거부되며 최신 씬을 돌려준다(낙관적 잠금).
- 오류 형식: `{ "error": "message" }` (검증 실패는 `details: string[]` 동봉).

```jsonc
// 409 응답
{ "error": "stale", "rev": 12, "scene": { "nodes": [], "edges": [] } }
```

---

## 1. 문서

| Method | Path | 설명 |
|---|---|---|
| GET | `/api/documents` | 목록 `[{id, name, nodeCount, updatedAt}]` |
| POST | `/api/documents` | 생성 `{name}` → `{id, scene}` (201) |
| GET | `/api/documents/:id` | `{id, scene, rev}` |
| PATCH | `/api/documents/:id` | 이름 변경 `{name}` → `{id, scene}` (파일명/ID도 변경됨) |
| DELETE | `/api/documents/:id` | 삭제 |

## 2. 씬 저장

| Method | Path | 설명 |
|---|---|---|
| PUT | `/api/documents/:id/scene` | `{scene, baseRev?}` → `{ok, rev}` / `409 {error:"stale", rev, scene}` |

- `scene` = JSON Canvas 문서 객체(`nodes`, `edges`, 그 외 확장 필드).
- 서버는 모든 쓰기를 검증·정규화한 뒤 500ms 디바운스로 `data/documents/<id>.canvas`에 기록한다.

## 3. 노드

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/documents/:id/nodes` | 배치 생성 `{nodes:[NodeInput...]}` → `{created, ids, errors}` (201) |
| PATCH | `/api/documents/:id/nodes` | 배치 수정 `{updates:[{id, patch}...]}` → `{results:[{id, ok, error?}]}` |
| DELETE | `/api/documents/:id/nodes?ids=a,b` | 삭제 (연결된 엣지도 함께) → `{deleted, remainingNodes}` |

**NodeInput** (생성 시 `id` 생략 가능 — 서버가 `n-xxxxxxxx` 발급)

| 필드 | 타입 | 설명 |
|---|---|---|
| `type` | `text\|file\|link\|group\|mermaid\|draw` | 기본 `text` |
| `x`, `y` | number | 좌상단 좌표(px, 반올림) |
| `width`, `height` | number | 기본값: text 320×200 · group 640×420 · link 300×130 · mermaid 460×320 · draw 160×80 |
| `color` | `"1"~"6"` 또는 `"#rrggbb"` | 1=빨강 2=주황 3=노랑 4=초록 5=하늘 6=보라 |
| `text` | string | text 노드 마크다운 |
| `label` | string | group 라벨 |
| `url` | string | link URL |
| `font` | string | 폰트 id(`GET /api/fonts`) |
| `fontSize` | number | px |
| `fontWeight` | number | 400/700 |
| `mermaid`, `mermaidTheme` | string | mermaid 노드 소스·테마 |
| `svg` | string | mermaid 노드의 렌더된 SVG |
| `stroke` | object | draw 노드: `{tool:"pen"\|"highlighter", points:[x,y,pressure,...], size, color}` (좌상단 기준 상대좌표) |
| `shape` | `rect\|ellipse\|arrow` | draw 노드의 도형(있으면 stroke.points 무시) |
| `flipX`, `flipY` | boolean | draw 도형 방향 |
| `diagramId` | string | mermaid 카드 변환 그룹 묶음용 |

## 4. 엣지

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/documents/:id/edges` | `{edges:[{fromNode, toNode, fromSide?, toSide?, label?, color?}...]}` → `{created, ids, errors}` |
| PATCH | `/api/documents/:id/edges` | `{updates:[{id, patch}...]}` |
| DELETE | `/api/documents/:id/edges?ids=a,b` | 삭제 |

- `fromSide`/`toSide`: `top|right|bottom|left` (잘못된 값은 무시)
- `fromNode`/`toNode`가 존재하지 않으면 400 + `details`로 알려준다.

## 5. 선택 / 뷰포트 (일시 상태)

| Method | Path | 설명 |
|---|---|---|
| PUT | `/api/documents/:id/selection` | `{ids: string[]}` → 사용자 화면에 선택 하이라이트(WebSocket `selection` 이벤트) |
| PUT | `/api/documents/:id/viewport` | `{x, y, zoom(0.1~4)}` → WebSocket `viewport` 이벤트 |

## 6. 스크린샷

| Method | Path | 설명 |
|---|---|---|
| GET | `/api/documents/:id/screenshot` | 씬을 단순화한 **SVG**로 렌더 (`image/svg+xml`) — 카드 텍스트·그룹·엣지 라벨·머메이드 포함 |

> AI가 "보고 고치는" 용도. 스케치 테두리/폰트는 반영하지 않는 구조 확인용 렌더.

## 7. 머메이드 → SVG 노드

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/documents/:id/mermaid` | `{code, theme?, x?, y?, width?, height?}` → `{created, type, width, height}` |

- Pele로 파싱/렌더해 `type:"mermaid"` 노드로 삽입(`svg`, `mermaid`, `mermaidTheme` 저장).
- 테마: `default|forest|sunset|pastel|paper|mono|dark|blueprint`
- 편집 가능한 카드 변환은 웹 앱에서 수행(플로우차트 전용, dagre 레이아웃).

## 8. 스냅샷 / 롤백

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/documents/:id/snapshots` | 현재 씬 스냅샷 저장 → `{id, createdAt}` |
| GET | `/api/documents/:id/snapshots` | 목록(최신순) |
| POST | `/api/documents/:id/snapshots/rollback` | `{id?}` (생략 시 최신) → 되돌리기 전 상태도 자동 스냅샷 |

## 9. 폰트

| Method | Path | 설명 |
|---|---|---|
| GET | `/api/fonts` | `[{id, kind:"stack"\|"file", family, displayName, file?}]` |
| POST | `/api/fonts` | multipart `file` (woff2/woff/ttf/otf) → `{id, ...}` |
| GET | `/api/fonts/:id/file` | 폰트 바이너리(`font/*`, 캐시 헤더) |
| DELETE | `/api/fonts/:id` | 업로드 폰트 삭제(내장 스택·번들 손글씨는 불가) |

## 10. WebSocket

`ws://localhost:8787/ws` — 연결 후 수신 메시지(서버 → 클라이언트):

```jsonc
{ "type": "scene", "docId": "내-캔버스", "scene": { ... }, "rev": 12 }
{ "type": "selection", "docId": "내-캔버스", "ids": ["n-1","n-2"] }
{ "type": "viewport", "docId": "내-캔버스", "viewport": { "x": 0, "y": 0, "zoom": 1 } }
```

## 11. JSON Canvas 문서 예시

```jsonc
{
  "name": "내 캔버스",
  "nodes": [
    { "id": "a", "type": "text", "x": 0, "y": 0, "width": 320, "height": 200,
      "color": "5", "text": "# 제목", "font": "pen-gaegu", "fontSize": 15 },
    { "id": "s1", "type": "draw", "x": 10, "y": 220, "width": 180, "height": 60,
      "stroke": { "tool": "pen", "points": [4,30,0.4, 60,8,0.9, 120,40,0.3], "size": 3.5, "color": "#1f2328" } }
  ],
  "edges": [
    { "id": "e1", "fromNode": "a", "toNode": "s1", "fromSide": "bottom", "toSide": "top", "label": "메모" }
  ]
}
```

## 12. MCP 도구

AI 에이전트용 19개 도구(문서/노드/엣지 CRUD, 선택·뷰포트, `run_mermaid`, 스냅샷, 스크린샷, 폰트)는 [`packages/mcp/README.md`](../packages/mcp/README.md) 참고.
