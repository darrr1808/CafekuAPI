import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());

const appWithoutCors = createApp({ store, config: { logRequests: false } });
const appWithWildcard = createApp({
  store,
  config: { logRequests: false, corsOrigins: ["*"] }
});
const appWithAllowList = createApp({
  store,
  config: { logRequests: false, corsOrigins: ["https://app.example.com"] }
});

describe("CORS policy", () => {
  it("sends no CORS headers when no origins are configured", async () => {
    const res = await request(appWithoutCors)
      .get("/api/v1/meta")
      .set("Origin", "https://example.com");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers browser preflight with a wildcard when CORS_ORIGINS=*", async () => {
    const res = await request(appWithWildcard)
      .options("/api/v1/shops")
      .set("Origin", "https://example.com")
      .set("Access-Control-Request-Method", "GET");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers["access-control-allow-methods"]).toContain("GET");
  });

  it("exposes the wildcard origin on normal responses", async () => {
    const res = await request(appWithWildcard)
      .get("/api/v1/shops?limit=1")
      .set("Origin", "https://anything.example.org");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    // No credentials are ever allowed alongside a wildcard origin.
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("still enforces an explicit allow list when one is configured", async () => {
    const allowed = await request(appWithAllowList)
      .get("/api/v1/meta")
      .set("Origin", "https://app.example.com");
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://app.example.com");

    const blocked = await request(appWithAllowList)
      .get("/api/v1/meta")
      .set("Origin", "https://evil.example.com");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
