import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());
const app = createApp({ store, config: { logRequests: false } });

describe("GET /api/v1/insights and dataset performance sanity", () => {
  it("computes accurate aggregate statistics over eligible records only", async () => {
    const res = await request(app).get("/api/v1/insights");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");

    const data = res.body.data;
    expect(data.total_venues).toBe(176);
    expect(data.specialty_coffee_venues).toBe(12);
    expect(data.venue_type_distribution).toEqual({
      "Coffee Shops": 104,
      "Cafes & Coffee Shops": 72
    });
    expect(data.district_distribution["Kecamatan Menteng"]).toBe(9);
    // Must not invent "Unknown" districts
    expect(data.district_distribution).not.toHaveProperty("unknown");
    expect(data.district_distribution).not.toHaveProperty("null");

    expect(data.amenity_distribution["Free Wi-Fi"]).toBe(63);
    expect(data.rating_summary.rated_venues).toBe(36);
    expect(data.rating_summary.unrated_venues).toBe(140);
    expect(data.rating_summary.average_rating).toBeGreaterThan(4.0);
    expect(data.rating_summary.average_rating).toBeLessThanOrEqual(5.0);
    expect(data.rating_summary.total_reviews).toBeGreaterThan(0);

    expect(data.geographic_summary).toEqual({
      venues_with_coordinates: 176,
      venues_without_coordinates: 0
    });
  });

  it("executes core query operations quickly on the full dataset", async () => {
    const t0 = performance.now();
    const [listRes, searchRes, filterRes, detailRes, similarRes, insightsRes] =
      await Promise.all([
        request(app).get("/api/v1/shops?page=1&limit=20"),
        request(app).get("/api/v1/shops?q=coffee&sort=rating&order=desc"),
        request(app).get(
          "/api/v1/shops?amenities=wifi,outdoor_seating&lat=-6.20&lng=106.82&radius_km=5"
        ),
        request(app).get("/api/v1/shops/jkt-000001"),
        request(app).get("/api/v1/shops/jkt-000001/similar"),
        request(app).get("/api/v1/insights")
      ]);
    const elapsedMs = performance.now() - t0;

    expect(listRes.status).toBe(200);
    expect(searchRes.status).toBe(200);
    expect(filterRes.status).toBe(200);
    expect(detailRes.status).toBe(200);
    expect(similarRes.status).toBe(200);
    expect(insightsRes.status).toBe(200);
    expect(elapsedMs).toBeLessThan(2000);
  });
});
