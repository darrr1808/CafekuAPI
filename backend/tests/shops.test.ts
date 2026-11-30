import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());
const app = createApp({ store, config: { logRequests: false } });

describe("Core API endpoints: health, meta, shops list, shop detail", () => {
  it("GET /api/v1/health returns ok with no-store cache header", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({ data: { status: "ok" } });
  });

  it("GET /api/v1/meta returns live computed counts and metadata", async () => {
    const res = await request(app).get("/api/v1/meta");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.body.data).toMatchObject({
      dataset_name: "Jakarta Coffee Shops",
      source: "WorldCafeMap",
      total_records: 194,
      eligible_records: 176,
      dataset_version: "1.0.0"
    });
    expect(res.body.data.last_extracted_at).toBe("2026-11-23T02:44:23+07:00");
  });

  it("GET /api/v1/shops returns paginated lightweight summaries sorted by name asc by default", async () => {
    const res = await request(app).get("/api/v1/shops");
    expect(res.status).toBe(200);
    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 176,
      total_pages: 9
    });
    expect(res.body.data).toHaveLength(20);

    const first = res.body.data[0];
    expect(first).toHaveProperty("id");
    expect(first).toHaveProperty("name");
    expect(first).toHaveProperty("venue_type");
    expect(first).toHaveProperty("specialty_coffee");
    expect(first).toHaveProperty("rating");
    expect(first).toHaveProperty("amenities");
    expect(first).toHaveProperty("location");
    expect(first).toHaveProperty("image_url");
    // Must be lightweight projection (no full nested objects or internal extras)
    expect(first).not.toHaveProperty("_extras");
    expect(first).not.toHaveProperty("customer_insights");
    expect(first).not.toHaveProperty("source");
  });

  it("rejects invalid pagination parameters with 400 INVALID_PAGINATION", async () => {
    const badPage = await request(app).get("/api/v1/shops?page=0");
    expect(badPage.status).toBe(400);
    expect(badPage.body.error.code).toBe("INVALID_PAGINATION");

    const overLimit = await request(app).get("/api/v1/shops?limit=101");
    expect(overLimit.status).toBe(400);
    expect(overLimit.body.error.code).toBe("INVALID_PAGINATION");

    const nonNumeric = await request(app).get("/api/v1/shops?page=abc");
    expect(nonNumeric.status).toBe(400);
    expect(nonNumeric.body.error.code).toBe("INVALID_PAGINATION");
  });

  it("GET /api/v1/shops/:id returns full public venue profile without internal fields", async () => {
    const res = await request(app).get("/api/v1/shops/jkt-000001");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");

    const shop = res.body.data;
    expect(shop.id).toBe("jkt-000001");
    expect(shop.identity.name).toBe("1/15 Coffe Menteng");
    expect(shop.location.address).toBeNull();
    expect(shop.opening_hours).toEqual({});
    expect(Array.isArray(shop.images)).toBe(true);
    expect(shop.images.length).toBeGreaterThan(0);

    // Internal fields must never leak
    expect(shop).not.toHaveProperty("_extras");
    expect(shop.source).not.toHaveProperty("extraction_errors");
    expect(shop.source).not.toHaveProperty("missing_fields");
    expect(shop.source).not.toHaveProperty("extraction_status");
    expect(shop.source).toEqual({
      provider: "WorldCafeMap",
      profile_url: "https://worldcafemap.com/en/indonesia/jakarta/1-15-coffe-menteng",
      extracted_at: "2026-11-23T02:44:05+07:00",
      source_last_updated: null
    });
  });

  it("GET /api/v1/shops/:id returns 404 VENUE_NOT_FOUND for unknown or ineligible IDs", async () => {
    const missing = await request(app).get("/api/v1/shops/jkt-999999");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("VENUE_NOT_FOUND");

    // Find an excluded record and a needs_review record from allRecords
    const excluded = store.allRecords.find(
      (r) => r.classification.verification_status === "excluded"
    );
    const needsReview = store.allRecords.find(
      (r) => r.classification.verification_status === "needs_review"
    );

    expect(excluded).toBeDefined();
    expect(needsReview).toBeDefined();

    const excludedRes = await request(app).get(`/api/v1/shops/${excluded!.id}`);
    expect(excludedRes.status).toBe(404);
    expect(excludedRes.body.error.code).toBe("VENUE_NOT_FOUND");

    const reviewRes = await request(app).get(`/api/v1/shops/${needsReview!.id}`);
    expect(reviewRes.status).toBe(404);
    expect(reviewRes.body.error.code).toBe("VENUE_NOT_FOUND");
  });

  it("returns 404 ROUTE_NOT_FOUND for unknown routes", async () => {
    const res = await request(app).get("/api/v1/unknown-endpoint");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });
});
