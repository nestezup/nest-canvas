import { describe, expect, it } from "bun:test";
import { app } from "../src/index";

describe("GET /api/health", () => {
  it("returns ok", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      app: "nest-canvas",
      version: "0.1.0",
    });
  });
});
