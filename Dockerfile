# Dockerfile (선택) — 서버에 상시 띄울 때 사용
FROM oven/bun:1 AS base
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/mcp/package.json packages/mcp/
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

ENV PORT=8787
EXPOSE 8787
VOLUME ["/app/data"]
CMD ["bun", "run", "apps/server/src/index.ts"]
