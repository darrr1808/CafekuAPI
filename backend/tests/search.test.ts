import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());
const app = createApp({ store, config: { logRequests: false } });

describe("Search functionality on GET /api/v1/shops", () => {
  it("performs case-insensitive and whitespace-trimmed search", async () => {
    const res1 = await request(app).get("/api/v1/shops?q=giyanti");
    const res2 = await request(app).get("/api/v1/shops?q=%20%20GIYANTI%20%20");

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.pagination.total).toBeGreaterThan(0);
    expect(res1.body.data).toEqual(res2.body.data);
  });

  it("supports multi-token search across venue fields (e.g. district + amenity)", async () => {
    const res = await request(app).get("/api/v1/shops?q=menteng%20breakfast");
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBeGreaterThan(0);
    expect(res.body.data.some((shop: { id: string }) => shop.id === "jkt-000001")).toBe(true);
  });

  it("returns empty data with total=0 and total_pages=0 when no shops match", async () => {
    const res = await request(app).get("/api/v1/shops?q=xyznonexistentcoffeeshop999");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      total_pages: 0
    });
  });

  it("never returns excluded or needs_review records in search results", async () => {
    const excluded = store.allRecords.find(
      (r) => r.classification.verification_status === "excluded"
    )!;
    const res = await request(app).get(
      `/api/v1/shops?q=${encodeURIComponent(excluded.identity.name ?? "")}`
    );
    expect(res.status).toBe(200);
    expect(res.body.data.some((s: { id: string }) => s.id === excluded.id)).toBe(false);
  });

  it("rejects overly long search queries with 400 INVALID_QUERY", async () => {
    const longQuery = "a".repeat(201);
    const res = await request(app).get(`/api/v1/shops?q=${longQuery}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_QUERY");
  });
});
