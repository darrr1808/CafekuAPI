import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());
const app = createApp({ store, config: { logRequests: false } });

describe("API documentation and OpenAPI specification routes", () => {
  it("GET / redirects to /docs", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/docs");
  });

  it("GET /docs and GET /api/v1/docs serve interactive HTML referencing /api/v1/openapi.json", async () => {
    for (const path of ["/docs", "/api/v1/docs"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
      expect(res.text).toContain("Jakarta Coffee Atlas");
      expect(res.text).toContain("/api/v1/openapi.json");
      expect(res.text).toContain("@scalar/api-reference");
    }
  });

  it("GET /api/v1/openapi.json and GET /openapi.json serve valid OpenAPI 3.1 spec covering all routes", async () => {
    for (const path of ["/api/v1/openapi.json", "/openapi.json"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.body.openapi).toBe("3.1.0");
      expect(res.body.info.title).toBe("Jakarta Coffee Atlas API");
      expect(Object.keys(res.body.paths)).toEqual([
        "/health",
        "/meta",
        "/shops",
        "/shops/{id}",
        "/shops/{id}/similar",
        "/insights"
      ]);
      expect(res.body.components.schemas).toHaveProperty("ShopSummary");
      expect(res.body.components.schemas).toHaveProperty("PublicVenueDetail");
      expect(res.body.components.schemas).toHaveProperty("DatasetInsights");
      expect(res.body.components.schemas).toHaveProperty("ApiError");
    }
  });
});
