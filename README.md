# nest-canvas

1인용 무한 캔버스 — 옵시디언 호환 JSON Canvas 포맷, 머메이드, 손그림/필압 드로잉, 그리고 **AI(MCP)가 직접 그리는** 캔버스.

```
브라우저 (React Flow)  ⇄  Hono 서버 (:8787, WebSocket/API)  ⇄  data/*.canvas
                              ⇅ MCP(19도구)
                        opencode / Claude Code
```

## 스크린샷

**캔버스 — 손그림 테두리 · 손글씨 · 필압 스트로크 · 연결선**

![캔버스 메인](docs/images/canvas-main.png)

**머메이드 — 붙여넣으면 라이브 미리보기 → 편집 가능한 카드로 변환 (테마 8종)**

![머메이드 다이얼로그](docs/images/mermaid-dialog.png)

**기능 지도 (앱에서 MCP로 그린 문서)**

![기능 지도](docs/images/feature-map.png)

## 주요 기능

**캔버스**
- 마크다운 카드 · 연결선(4방향 핸들, 인라인 라벨, 색) · 그룹(내부 카드 동반 이동, 선택 감싸기) · 링크 카드
- Undo/Redo (⌘Z / ⌘⇧Z, 60단계 — AI 변경도 되돌림)
- 자유펜: **필압 스트로크**(Apple Pencil), 형광펜, 지우개, 손그림 도형(사각/원/화살)
- 손그림 테두리/연결선 스타일 토글 (rough.js)

**머메이드**
- 붙여넣기 자동 감지 → 라이브 미리보기(Pele)
- SVG 노드 삽입 / **편집 가능한 카드 그래프로 변환**(플로우차트, dagre 레이아웃)
- 테마 8종 · 재변환 시 기존 위치에서 내용만 갱신

**파일**
- 문서 포맷 = **JSON Canvas(.canvas)** — 옵시디언 호환, 알 수 없는 필드 보존
- 붙여넣기/파일 열기 → 미리보기 → 새 문서/현재 문서 병합(선택 노드만)
- `.canvas` 다운로드 · JSON 클립보드 복사 · 폰트 업로드(woff2/ttf/otf) + 손글씨 3종 내장

**AI (MCP)**
- MCP 도구 19개: 노드/엣지 CRUD, 선택·뷰포트, `run_mermaid`, 스냅샷/롤백, 스크린샷(SVG), 폰트
- AI가 그리면 **WebSocket으로 실시간 반영**, 스크린샷으로 확인 후 스스로 수정
- `rev` 낙관적 잠금으로 AI 변경과 브라우저 저장의 덮어쓰기 충돌 방지

## 시작하기

```bash
bun install
bun dev          # web http://localhost:5273 · api http://localhost:8787
```

프로덕션:

```bash
bun run build
bun run start    # http://localhost:8787 (정적 파일+API+WS 한 포트)
```

### iPad / 다른 기기

- 같은 Wi-Fi: `http://<맥 LAN IP>:5273` (dev) 또는 `:8787` (빌드)
- 원격: Tailscale IP 사용
- Apple Pencil 필압 지원 · 터치 취소 안전망 포함
- LAN `http://` 에서는 클립보드 API가 제한됩니다(파일 다운로드는 정상)

## MCP 등록

`packages/mcp`는 stdio MCP 서버입니다. 앱이 `:8787`에 떠 있어야 합니다.

```jsonc
// opencode: ~/.config/opencode/opencode.json
"mcp": {
  "nest-canvas": {
    "type": "local",
    "command": ["bun", "run", "/path/to/nest-canvas/packages/mcp/src/index.ts"],
    "enabled": true
  }
}
```

```bash
# Claude Code
claude mcp add nest-canvas -- bun run /path/to/nest-canvas/packages/mcp/src/index.ts
```

자세한 도구 목록과 사용 팁은 [`packages/mcp/README.md`](packages/mcp/README.md).

## 가져다 고쳐 쓰기 / PR

- **포크해서 쓰기**: `git clone` → `bun install` → `bun dev`. 데이터는 `data/`에 쌓이므로 커밋할 필요 없음(gitignore).
- **기능 추가 지점**
  - 새 노드 타입: `apps/web/src/canvas/nodes.tsx`(렌더러) + `apps/server/src/types.ts`·`routes/sceneOps.ts`(검증) + `toRFNode` 매핑
  - 새 API: `apps/server/src/routes/` 라우터 추가 → MCP 도구도 `packages/mcp/src/index.ts`에 추가하면 AI가 바로 사용
  - 디자인 시스템: `styles.css` · 스케치 렌더 `canvas/sketch.tsx` · 테마 `mermaidThemes.ts`
- **PR 환영**: 테스트(`bun test`)와 타입체크(`bunx tsc --noEmit`)를 통과시켜 주세요. 동작 변경은 API 명세(`docs/API.md`)도 함께 갱신합니다.

## Docker (선택)

개인 로컬 사용에는 Docker가 필요 없습니다. 다른 기기·서버에 상시 띄울 때만:

```bash
docker compose up -d --build   # http://localhost:8787, ./data 볼륨에 문서 저장
```

## API 명세

REST 엔드포인트·WebSocket 이벤트·노드 스키마·에러(409) 규칙: [`docs/API.md`](docs/API.md)

## 구조

```
apps/
  web/      Vite + React 19 + React Flow + rough.js + perfect-freehand
  server/   Bun + Hono · 씬 API · WebSocket · 스냅샷 · SVG 스크린샷 · 폰트
packages/
  mcp/      stdio MCP 서버 (REST API 클라이언트)
data/       (git 제외) documents/*.canvas · fonts/ · snapshots/
```

**씬 저장 규칙**
- 서버 메모리가 정본, 500ms 디바운스로 `.canvas` 파일 기록
- 모든 쓰기는 `rev` 검사(409)로 충돌 방지
- 확장 필드: `font`/`fontSize`/`fontWeight`, `mermaid`/`mermaidTheme`/`diagramId`, `type: "draw"`(stroke/shape) — 옵시디언에서는 무시되고 보존됨

## 테스트

```bash
bun test    # 서버 14 · 웹 17 (변환/병합/충돌/드로잉 헬퍼)
```

## 라이선스

[MIT](LICENSE) — 포크·수정·재배포 자유. 다만 번들된 손글씨 폰트(Gaegu·Nanum Pen Script·Single Day)는 각각 SIL Open Font License를 따릅니다.
