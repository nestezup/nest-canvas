# nest-canvas 구현 계획

작성: 2026-11-19 · 개인용 로컬 캔버스 앱 (1인 사용)

## 0. 한눈에 보는 결정

| 항목 | 결정 | 한 줄 근거 |
|---|---|---|
| 캔버스 엔진 | **React Flow (@xyflow/react)** | 옵시디언식 카드+엣지+그룹에 최적, DOM 기반이라 **커스텀 폰트가 자유로움**(핵심 요구), MIT |
| 문서 포맷 | **JSON Canvas 1.0 (.canvas)** | 옵시디언과 파일 호환, 구조 단순(nodes/edges 2배열), 알려진 필드 보존 원칙으로 확장 가능 |
| 런타임/서버 | **Bun + Hono** (단일 프로세스) | SSR 불필요한 로컬 앱, bun:sqlite로 DB 확장 경로 확보 |
| 프론트 | **Vite + React 18+** | 모든 캔버스 엔진이 React 요구 → React는 필수, Next.js는 과투자 |
| AI 접근 | **REST + WebSocket + MCP 서버** | 서버가 씬 정본을 들고, opencode/Claude Code가 MCP로 도형 선택·생성·수정 |
| 머메이드 | **Pele(미리보기) + 파서→노드 변환(편집)** | 붙여넣기 → 라이브 미리보기 → 편집 가능 노드/SVG 노드 선택 삽입 |
| 저장 | 파일 기반(MVP) → SQLite 복합(확장) | .canvas 파일이 곧 상호운용성, DB는 메타·히스토리 담당 |

---

## 1. 요구사항 정리

1. **Excalidraw처럼** — 무한 캔버스, 손그림/도형/텍스트, 가볍게 스케치
2. **폰트 여러 개 추가** — 사용자가 폰트 파일을 올리고 텍스트에 적용
3. **AI가 접근해 도형 선택·그리기** — 코딩 에이전트(opencode/Claude Code)가 캔버스를 프로그래밍 방식으로 조작
4. **옵시디언 캔버스 기능** — 카드(텍스트/파일/링크) + 연결선 + 그룹, 무한 팬/줌
5. **코드 → 미리보기 → 업데이트** — 캔버스 JSON 코드나 머메이드 코드를 붙여넣으면 미리보고, 편집 가능한 요소로 추가/갱신
6. 1인 로컬 사용, 추후 DB 연결 확장 고려

## 2. 조사 결과 요약 (2026-11 기준)

### 2.1 캔버스 엔진 3종 비교

| | tldraw v5 | Excalidraw 0.18 | React Flow 12/13 |
|---|---|---|---|
| 라이선스 | ⚠️ 프로덕션 키 필수(4.0부터), hobby 키=워터마크, 상업 ~$6k/yr 보도 | ✅ MIT | ✅ MIT (변경 이력 0) |
| 카드/엣지/그룹 | ✅ 내장 | △ arrow 약함, frame 제한적 | ✅✅ 최적 (v13에서 그룹 대폭 개선) |
| 커스텀 폰트 | △ v5 테마 시스템 경로 | ❌ **공식 미지원**(이슈 #7721, fork 필요) | ✅ 노드가 DOM이라 CSS로 완전 자유 |
| 프리핸드 드로잉 | ✅ 내장 | ✅✅ 내장 | ❌ 직접 구현 (perfect-freehand) |
| AI/헤드리스 API | ✅✅ Agent 킷·@tldraw/driver·@tldraw/mermaid | ✅ excalidrawAPI + element skeleton | ✅ 그래프 상태를 직접 소유(단순) |

- **tldraw**: 기능은 최강이나 라이선스가 걸림돌. `@tldraw/mermaid`, Agent starter kit, "Mermaid를 도형으로 변환하는 4단계 파이프라인" 블로그는 구현 레퍼런스로 활용.
- **Excalidraw**: MIT이지만 커스텀 폰트 공식 미지원(요구사항 2와 충돌), 노드 그래프 UX 부적합.
- **React Flow**: 옵시디언 캔버스 스타일 재현에 최적. **SideNotes** 상용 앱이 "React Flow + Obsidian .canvas 포맷 그대로 읽고 쓰기"를 실증. 드로잉만 직접 구현 부담.

### 2.2 JSON Canvas 포맷

- 공식 오픈 스펙: https://jsoncanvas.org/spec/1.0 (MIT, 2024~)
- 구조: `{ nodes[], edges[] }`. 노드 타입 `text|file|link|group` + 공통(id/x/y/width/height/color 1~6 프리셋). 엣지는 fromNode/toNode/fromSide/toSide/label/color.
- **알 수 없는 필드를 보존**하는 게 옵시디언의 규칙 → 우리 확장 필드(font, draw 스트로크 등)를 얹어도 옵시디언에서 깨지지 않음.
- 파서: `@trbn/jsoncanvas`(TS 데이터 모델) 사용, 렌더링은 React Flow로 직접.

### 2.3 머메이드

- **Pele** (obsidianmd/pele): 의존성 0, mermaid 대비 6배 작고 수백 배 빠른 렌더러. mermaid-to-excalidraw v3의 엔진. → **미리보기/SVG 노드**용.
- **mermaid-ast** (@emily/mermaid-ast): mermaid 텍스트 ↔ AST 왕복 보장. → **편집 가능 노드 변환 + 코드 역방향 내보내기**용.
- 편집 가능 변환의 정석 파이프라인(의미론 파싱 + 레이아웃 → 노드/엣지): tldraw 블로그 https://tldraw.dev/blog/turning-mermaid-code-into-shapes — 컨버터 설계의 최고 레퍼런스.
- UX 레퍼런스: mermaid.live(분할 뷰 실시간 갱신), draw.io의 "Diagram(도형 변환)/Image(SVG)" 이중 모드.

### 2.4 AI 캔버스 제어 선행 사례

| 사례 | 구조 | 참고 포인트 |
|---|---|---|
| yctimlin/mcp_excalidraw | 캔버스 서버(REST+WS) ← MCP/CLI/HTTP 3개 인터페이스 | **우리 아키텍처의 원형**. 스크린샷으로 AI가 보고 수정, 스냅샷/롤백 |
| devdotfast/whiteboard | 앱 내장 로컬 MCP 서버 → 캔버스 렌더링 | 앱-에이전트 동거 구조 |
| kamiazya/whiteboard | MCP(stdio) → 데몬 → 브라우저, 문서를 **JSON Canvas 파일**로 저장 | 포맷 호환 저장 실증 |
| tldraw Agent starter kit | 스크린샷+구조화 데이터=눈, 검증된 액션=손 | MCP 도구 스키마 설계 참고 |

### 2.5 스택 비교 결론

- **Bun+Hono+Vite+React**(bhvr 패턴): 정착된 조합, Hono RPC 타입 API, bun:sqlite+Drizzle 1급 지원.
- **Next.js**: SSR/SEO 불필요한 로컬 앱에선 커뮤니티 평가도 "Vite 우선". 채택 안 함.
- **Laravel**: 캔버스 SDK가 전부 React 컴포워넌트라 임베드 방식만 가능(filament-excalidraw). AI/씬 API를 JS로 짜야 하는데 PHP 우위가 없음. 채택 안 함.
- **파일 vs SQLite**: 씬 자체는 .canvas 파일(상호운용), 메타·버전·인덱스는 SQLite — tldraw/여러 로컬 앱의 하이브리드 패턴.

## 3. 아키텍처

```
┌─────────────────────────── Bun 단일 프로세스 (nest-canvas) ───────────────────────────┐
│                                                                                       │
│  Hono 서버                                                                             │
│  ├─ GET  /            → Vite 빌드 정적 파일(프론트)                                       │
│  ├─ /api/*            → REST 씬 API (문서·노드·엣지·폰트·머메이드·스냅샷)                    │
│  ├─ /ws               → WebSocket (서버→프론트 씬 브로드캐스트 / 프론트→서버 편집 전송)        │
│  └─ /api/screenshot   → 헤드리스 캔버스 렌더 → PNG (AI가 "보는" 눈)                        │
│                                                                                       │
│  씬 스토어(메모리 정본) ── 저장 ──▶ data/documents/*.canvas (JSON Canvas + 확장 필드)      │
│  폰트 레지스트리       ── 저장 ──▶ data/fonts/*.{woff2,ttf,otf}                          │
│                                                                                       │
│  MCP 서버 (stdio, 같은 프로세스에서 spawn 또는 별도 엔트리)                                │
│  └─ HTTP로 /api 호출 → opencode/Claude Code가 도구로 캔버스 조작                           │
└───────────────────────────────────────────────────────────────────────────────────────┘
        ▲                                    ▲
   브라우저 (React Flow UI)              코딩 에이전트 (MCP)
```

핵심 원칙
- **서버가 씬의 단일 정본.** 브라우저 편집도 AI 편집도 모두 서버를 거쳐 → WebSocket으로 전 뷰에 브로드캐스트. 1인 사용이라 CRDT 불필요(버전 카운터 + 스냅샷으로 충돌 완화).
- **.canvas 파일이 진실.** 서버 재시작해도 파일에서 복원. 확장 데이터는 JSON Canvas 비표준 필드(`font`, `strokes` 등) — 옵시디언은 알려진 필드만 쓰고 나머지를 보존하므로 양립.

## 4. 데이터 모델

### 문서 = JSON Canvas 1.0 + 확장 필드

```jsonc
{
  "nodes": [
    { "id": "...", "type": "text", "x": 0, "y": 0, "width": 400, "height": 300,
      "color": "4", "text": "# 마크다운 카드",
      "font": "Pretendard" },          // 확장: 폰트 레지스트리 이름
    { "id": "...", "type": "group", "label": "아이디어" },
    { "id": "...", "type": "link", "url": "https://..." },
    { "id": "...", "type": "draw",      // 확장: 프리핸드/도형 스트로크 노드
      "stroke": { "tool": "pen", "points": [[x,y,p],...], "color": "#000", "size": 4 } }
  ],
  "edges": [
    { "id": "...", "fromNode": "a", "fromSide": "right", "toNode": "b", "toSide": "left",
      "label": "이끈다" }
  ]
}
```

- 노드 내부 매핑: text=카드(마크다운 렌더 + 더블클릭 편집), group=React Flow parent 노드, draw=perfect-freehand path를 그린 커스텀 노드.
- z-index는 배열 순서 = 스펙 그대로.

### 폰트 레지스트리

```
data/fonts/
  Pretendard-Regular.woff2
  Gloock-Regular.ttf
fonts.json   // [{ id, family, displayName, file, weight, style }]
```

- 업로드 API가 파일 저장 + fonts.json 갱신 + 프론트에 브로드캐스트 → 프론트에서 `FontFace` API로 동적 로드.
- 텍스트 노드 속성 패널의 폰트 드롭다운에 즉시 반영.

## 5. API / MCP 도구 설계

### REST (프론트·MCP 공용)

```
문서    GET/POST /api/documents          씬   GET /api/documents/:id/scene
        PATCH/DELETE /api/documents/:id        PUT /api/documents/:id/scene (전체 교체·import)
노드    POST /api/documents/:id/nodes
        PATCH /api/documents/:id/nodes/:nodeId   (배치 PATCH 지원)
        DELETE /api/documents/:id/nodes?ids=a,b
엣지    POST/PATCH/DELETE /api/documents/:id/edges...
셀렉션  PUT  /api/documents/:id/selection  { ids: [...] }   → 프론트에 반영(AI "도형 선택")
뷰포트  PUT  /api/documents/:id/viewport   { x, y, zoom }
폰트    GET/POST/DELETE /api/fonts
머메이드 POST /api/mermaid/preview   { code } → SVG(Pele)
        POST /api/mermaid/to-nodes  { code, docId?, target? } → nodes/edges로 변환해 삽입
스냅샷  POST /api/documents/:id/snapshots  · GET .../snapshots  · POST .../rollback
스크린샷 GET /api/documents/:id/screenshot?node=... → PNG
```

### MCP 도구 (stdio → 내부적으로 /api 호출)

`canvas_list_documents`, `canvas_get_scene`, `canvas_get_screenshot`, `canvas_create_node`, `canvas_update_nodes`, `canvas_delete_nodes`, `canvas_create_edge`, `canvas_update_edge`, `canvas_delete_edge`, `canvas_select`, `canvas_set_viewport`, `canvas_run_mermaid`, `canvas_import_json`, `canvas_export_json`, `canvas_snapshot`, `canvas_rollback`, `canvas_list_fonts`, `canvas_add_font`

- 도구 스키마는 tldraw Agent 킷 방식 채택: **액션별 입력 검증 + 좌표 정규화 + 없는 ID 교정** → LLM이 흘리는 좌표/ID 오류를 서버가 흡수.
- AI 루프: 그리기 → 스크린샷으로 확인 → 수정 (yctimlin 패턴).

## 6. 단계별 구현 계획

각 단계 종료 기준(✓)을 채우고 다음으로. 전부 파일 저장만으로 동작(DB는 7단계).

### Phase 0 — 스캐폴드 (반나절) ✅ 2026-11-19
- [x] bun init, 워크스페이스: `apps/web`(Vite+React+TS), `apps/server`(Hono), `packages/mcp`
- [x] dev 스크립트: `bun dev` = Hono(포트 8787) + Vite dev 프록시(5273)
- [x] 프로덕션: Vite 빌드 결과를 Hono가 정적 서빙
- ✓ `bun dev`로 빈 캔버스 페이지가 뜨고 /api/health 응답

### Phase 1 — 코어 캔버스: 옵시디언 기능 (2~3일) ✅ 2026-11-19
- [x] React Flow 설치(v13, 2026-11-17 릴리즈 — 그룹 개선. 초기 문제 시 v12로 하향 마이그레이션 가이드 있음) → **v12.12.1로 시작(안정)**, 필요시 v3 상향
- [x] text 카드 노드: 마크다운 렌더(marked+DOMPurify) + 더블클릭 편집, file/link/group 노드, 엣지(사이드 지정·인라인 라벨 에디터·색 1~6)
- [x] 팬/줌/미니맵/멀티셀렉트/그룹핑, 색 프리셋 팔레트, 빈 곳 더블클릭 카드 추가
- [x] 문서 목록 사이드바(생성/이름변경/삭제/전환)
- [x] 저장: 서버 메모리 정본 + `data/documents/*.canvas` 쓰기(디바운스 500ms), 시작 시 로드
- ✓ 카드를 만들고 연결하고 그룹으로 묶고, 재시작 후에도 그대로. 파일을 옵시디언에서 열어도 열림 — **브라우저 E2E 검증 완료(노드 드래그만 실물 마우스 확인 대기)**

### Phase 2 — 폰트 시스템 (1일) ✅ 2026-11-19
- [x] 폰트 업로드 API + fonts.json 레지스트리 + FontFace 동적 로드
- [x] 텍스트 노드 툴바: 폰트/크기/굵기 선택, `font`/`fontSize`/`fontWeight` 필드 저장
- [x] 기본 폰트 내장 — 파일 대신 시스템 폰트 스택 3종(기본/명조/모노, 한글 포함) + 업로드 폰트
- ✓ woff2/ttf를 올리면 드롭다운에 나타나고 노드에 즉시 적용, 옵시디언에서도 해당 필드가 보존됨 — **NotoSerifKR 업로드→적용→리로드 지속 E2E 검증 완료**

### Phase 3 — 코드 인터페이스: 캔버스 JSON (1일) ✅ 2026-11-19
- [x] "코드 붙여넣기" 모달: JSON Canvas 텍스트/파일 붙여넣기 → 검증 → **미리보기(읽기전용 렌더, 선택 필터)**
- [x] 액션: 새 문서로 열기 / 현재 문서에 병합(좌표 오프셋 + ID 충돌 재매핑) / 선택 노드만 가져오기
- [x] 내보내기: 문서 → .canvas 파일 다운로드, 씬 → 클립보드 JSON 복사
- ✓ 옵시디언에서 만든 .canvas를 붙여넣어 그대로 열리고, 반대로도 가능 — **E2E 검증 완료** (도중 onSelectionChange 재발행 루프 버그 발견·수정)

### Phase 4 — 머메이드 (2~3일) ✅ 2026-11-19
- [x] 붙여넣기 감지(`graph TD|flowchart|sequenceDiagram|...` 정규식) → 변환 다이얼로그 (전역 paste 리스너, 입력창에서는 제외)
- [x] 라이브 미리보기: 좌 코드 에디터 / 우 **Pele** SVG 렌더(mermaid.live UX, 250ms 디바운스)
- [x] 삽입 2모드: **(a) SVG 노드**(어떤 다이어그램이든 — 시퀀스 등) / **(b) 편집 가능 노드**(Pele 파싱 그래프 → dagre 오토레이아웃 → 카드+엣지, 서브그래프→그룹, flowchart만)
- [x] 업데이트: 다이어그램 내 아무 노드 선택 → "⌨ 머메이드" 또는 SVG 노드 더블클릭 → 코드 수정 → 재변환. `diagramId`로 묶어 **기존 자리에서 내용만 갱신**
- [x] **테마 8종**(기본/숲/노을/파스텔/종이/모노/다크/블루프린트): Pele CSS 변수 기반, 다이얼로그에서 실시간 전환. `mermaidTheme` 필드로 저장 → SVG 노드는 변수로 즉시 반영, 편집 노드는 카드 배경/보더/accent 색에 반영. 재편집 시 테마 프리필
- [ ] 역방향(선택): 카드+엣지 → mermaid 코드 내보내기 — 미구현(다음 단계 후보)
- ✓ 머메이드 코드를 붙여넣어 편집 가능한 카드 그래프가 되고, 코드를 고쳐 다시 변환하면 같은 자리에서 갱신 — **E2E 검증 완료.** pele/dagre는 지연 로딩(초기 번들 +276KB gz 절감). pele.render가 Bun에서도 동작 → Phase 5 서버측 변환 가능

### Phase 5 — AI 캔버스 서비스 (2~3일) ✅ 2026-11-19
- [x] REST 씬 API 전체 + WebSocket 브로드캐스트(프론트 실시간 반영 — 새로고침 없이 카드 등장 확인)
- [x] selection/viewport API → 프론트 하이라이트(AI가 선택한 노드가 화면에 보임)
- [x] 스크린샷 API — 서버측 씬→SVG 렌더(pele 없이 자체 렌더러, 텍스트/그룹/엣지/머메이드 포함)
- [x] 스냅샷/롤백(파일 히스토리, 되돌리기 전 현재 상태도 자동 스냅샷)
- [x] **낙관적 잠금**: 문서 rev + baseRev, stale 저장은 409로 거부하고 최신 씬을 돌려줌 → 브라우저가 오래된 상태로 AI 작업을 덮어쓰는 사고 방지
- [x] MCP 서버(`packages/mcp`, stdio, 19도구) + 등록 안내(README). 도구: 문서/노드/엣지 CRUD, 선택·뷰포트, run_mermaid(서버 렌더), import/export, 스냅샷/롤백, 폰트
- [x] 검증 레이어: 좌표/크기 정규화, 없는 id는 400 + `details`로 원인 안내, 엣지 양끝 존재 검사
- ✓ 에이전트가 MCP로 "플로우차트 그려줘" → 카드/엣지가 실시간으로 생기고, 스크린샷을 보고 다듬는 루프 — **스모크 스크립트로 검증 완료** (opencode/Claude Code 등록은 README 참고, 전역 설정은 사용자 승인 필요)

### Phase 6 — 프리핸드 드로잉 (2일) ✅ 2026-11-19
- [x] perfect-freehand 기반 펜/하이라이터(필압 `e.pressure`, Apple Pencil 대응), 지우개(세그먼트 거리 히트 테스트)
- [x] 스트로크를 `type: "draw"` 노드로 저장 — 로컬 좌표 + 노드 bbox(드래그/선택/undo/JSON Canvas 확장 필드). 미리보기는 ViewportPortal
- [x] 도형 스케치 도구: 사각형/원/화살표(rough.js 손그림 stroke)
- [x] 드로잉 레이어가 카드 뒤(z-index 0)로 가게 배치
- ✓ 자유롭게 그려지고 저장(필압 0.2~1.0 보존 확인), AI가 type=draw 노드로 스트로크/도형을 그릴 수 있음(REST 검증 완료, MCP 스키마는 다음 세션부터)
- 참고: iPad는 같은 Wi-Fi에서 `http://<맥IP>:5273` 접속(개발) 또는 :8787(빌드) — Pointer Events 필압·터치 지원, LAN http에서는 클립보드 API 제한

### Phase 7 — DB 확장 (1~2일, 나중에)
- [ ] Drizzle + bun:sqlite(`data/index.db`)
- [ ] 테이블: documents(메타·태그·썸네일), snapshots(히스토리 검색), fonts, 나중에 assets
- [ ] .canvas 파일은 그대로 두고 DB는 인덱스/메타 역할(파일 상호운용 유지) — 씬 본체를 DB로 옮길지는 그때 결정
- ✓ 문서 검색·버전 타임라인 UI 동작

## 7. 리스크와 대안

| 리스크 | 대응 |
|---|---|
| React Flow v13 초기 불안정(릴리즈 3일됨) | v12.12.1로 시작해도 무방(마이그레이션 가이드 공개). 그룹 기능이 필요한 시점(Phase 1)에 판단 |
| 프리핸드-팬줌 동기화 복잡도 | Phase 6으로 미룸(핵심 가치 아님). 실패 시 draw 노드를 카드처럼 취급해 우회. 불타olerant하게 완전 탈락해도 앱은 성립 |
| 머메이드→노드 변환 품질(레이아웃 어긋남) | SVG 노드 모드가 항상 폴백. 변환은 flowchart/sequence/state만 1차 지원 범위 명시 |
| AI가 캔버스를 그르침 | 모든 AI 쓰기 전 스냅샷 자동 생성 + 롤백 도구. 쓰기 도구는 검증 레이어 통과 |
| tldraw가 부러워질 때 | 라이선스 수락 가능해지면 이식 고려. JSON Canvas 저장 포맷을 유지하는 한 엔진 교체 비용은 렌더링 레이어로 국한 |

## 8. 참고 링크

- 엔진: https://reactflow.dev · https://tldraw.dev/docs/ai · https://www.npmjs.com/package/@excalidraw/excalidraw
- 포맷: https://jsoncanvas.org/spec/1.0 · https://github.com/obsidianmd/jsoncanvas · https://www.npmjs.com/package/@trbn/jsoncanvas
- 머메이드: https://pele.run · https://jsr.io/@emily/mermaid-ast · https://tldraw.dev/blog/turning-mermaid-code-into-shapes · https://github.com/mermaid-js/mermaid-live-editor
- AI 캔버스: https://github.com/yctimlin/mcp_excalidraw · https://tldraw.dev/starter-kits/agent · https://github.com/kamiazya/whiteboard · https://github.com/devdotfast/whiteboard
- 스택: https://github.com/michaelhthomas/bhvr · https://orm.drizzle.team/docs/get-started/bun-sqlite-new
- 실증: https://sidenotes.me/docs (React Flow + .canvas) · https://xyflow.com/blog/react-flow-13-major-release
