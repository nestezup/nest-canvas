# nest-canvas MCP 서버

AI 에이전트(opencode / Claude Code 등)가 캔버스를 직접 읽고 그릴 수 있게 해주는 stdio MCP 서버입니다.
캔버스 앱이 `http://localhost:8787` 에 떠 있어야 합니다.

## 실행

```bash
bun run packages/mcp/src/index.ts
# 또는
cd packages/mcp && bun start
```

환경변수 `NEST_CANVAS_URL` 로 API 주소 변경 가능.

## 등록

### opencode (`~/.config/opencode/opencode.json`)

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "nest-canvas": {
      "type": "local",
      "command": ["bun", "run", "/path/to/nest-canvas/packages/mcp/src/index.ts"],
      "enabled": true
    }
  }
}
```

### Claude Code

```bash
claude mcp add nest-canvas -- bun run /path/to/nest-canvas/packages/mcp/src/index.ts
```

## 도구

| 도구 | 설명 |
|---|---|
| `list_documents` / `create_document` | 문서 목록 / 생성 |
| `get_scene` / `export_scene` | 씬 JSON 읽기 |
| `get_screenshot` | 씬을 SVG로 렌더 — 에이전트가 "보고" 고치는 용도 |
| `create_nodes` / `update_nodes` / `delete_nodes` | 카드(text)·그룹·링크·머메이드 노드 CRUD (배치) |
| `create_edges` / `update_edges` / `delete_edges` | 연결선 CRUD (핸들 방향·라벨·색) |
| `select_nodes` | 노드 선택 — 사용자 화면에 하이라이트 |
| `set_viewport` | 뷰포트 위치/줌 지정 |
| `run_mermaid` | 머메이드 코드를 SVG 다이어그램 노드로 삽입 (테마 지정 가능) |
| `import_scene` | JSON Canvas 병합 |
| `snapshot` / `list_snapshots` / `rollback` | 스냅샷 저장·목록·되돌리기 |
| `list_fonts` | 폰트 목록 (노드 `font` 필드에 id 사용) |

## 에이전트 운용 팁

1. 쓰기 전에 `snapshot` — 되돌리기가 쉬워진다.
2. 그린 뒤 `get_screenshot` 으로 확인 → 겹침/삐뚤빼짐을 스스로 교정.
3. 좌표는 좌상단 기준 px. 빈 공간에 그리려면 `get_scene` 으로 기존 최대 x를 확인하고 그 오른쪽부터.
4. 색은 `"1"~"6"`(빨/주/노/초/하늘/보라) 또는 `"#rrggbb"`.
5. 그림을 그린 뒤 `select_nodes` 로 방금 만든 카드를 선택해 두면 사용자가 바로 알아본다.

## 자유펜(draw) 노드

`create_nodes` 로 손그림 스트로크/도형을 추가할 수 있다.

```jsonc
// 필압 스트로크 (points는 노드 좌상단 기준 상대좌표 [x,y,pressure,...])
{ "type": "draw", "x": 100, "y": 100, "width": 200, "height": 80,
  "stroke": { "tool": "pen", "points": [10,40,0.5, 60,10,0.8, 120,50,0.3], "size": 3.5, "color": "#1f2328" } }

// 도형 (rect | ellipse | arrow, flipX/flipY로 방향)
{ "type": "draw", "shape": "ellipse", "x": 0, "y": 0, "width": 280, "height": 116,
  "stroke": { "tool": "pen", "size": 2.5, "color": "#e03e3e" } }
```

## 참고

- 앱 화면은 WebSocket(`/ws`)으로 실시간 갱신되므로, 에이전트가 API로 그리면 브라우저에 바로 나타난다 (새로고침 불필요).
- 유효성 오류(없는 노드 id 등)는 400과 함께 `details` 배열로 원인을 돌려준다.
