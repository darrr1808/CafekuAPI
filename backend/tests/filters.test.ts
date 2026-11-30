import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDatasetFromFile, resolveDefaultDatasetPath } from "../src/data/dataset.js";

const store = loadDatasetFromFile(resolveDefaultDatasetPath());
const app = createApp({ store, config: { logRequests: false } });

describe("Filtering, sorting, and geographic queries", () => {
  it("filters by specialty_coffee boolean", async () => {
    const res = await request(app).get("/api/v1/shops?specialty_coffee=true&limit=100");
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBe(12);
    for (const shop of res.body.data) {
      expect(shop.specialty_coffee).toBe(true);
    }
  });

  it("filters by district using both full Kecamatan name and short name", async () => {
    const full = await request(app).get("/api/v1/shops?district=Kecamatan%20Menteng&limit=100");
    const short = await request(app).get("/api/v1/shops?district=Menteng&limit=100");

    expect(full.status).toBe(200);
    expect(short.status).toBe(200);
    expect(full.body.pagination.total).toBe(9);
    expect(short.body.pagination.total).toBe(9);
    expect(short.body.data).toEqual(full.body.data);
  });

  it("filters by multiple amenities with AND semantics using slugs or labels", async () => {
    const slugRes = await request(app).get(
      "/api/v1/shops?amenities=wifi,laptop_friendly&limit=100"
    );
    const labelRes = await request(app).get(
      "/api/v1/shops?amenities=Free%20Wi-Fi,Laptop%20friendly&limit=100"
    );

    expect(slugRes.status).toBe(200);
    expect(labelRes.status).toBe(200);
    expect(slugRes.body.pagination.total).toBeGreaterThan(0);
    expect(slugRes.body.data).toEqual(labelRes.body.data);

    for (const shop of slugRes.body.data) {
      expect(shop.amenities).toContain("Free Wi-Fi");
      expect(shop.amenities).toContain("Laptop friendly");
    }
  });

  it("filters by min_rating, min_reviews, and has_rating without treating null as zero", async () => {
    const unrated = await request(app).get("/api/v1/shops?has_rating=false&limit=100");
    expect(unrated.status).toBe(200);
    expect(unrated.body.pagination.total).toBe(140);
    for (const shop of unrated.body.data) {
      expect(shop.rating.average).toBeNull();
    }

    const rated = await request(app).get("/api/v1/shops?min_rating=4.7&min_reviews=100&limit=100");
    expect(rated.status).toBe(200);
    expect(rated.body.pagination.total).toBeGreaterThan(0);
    for (const shop of rated.body.data) {
      expect(shop.rating.average).toBeGreaterThanOrEqual(4.7);
      expect(shop.rating.review_count).toBeGreaterThanOrEqual(100);
    }
  });

  it("sorts by rating and review_count with missing values ALWAYS last in both asc and desc", async () => {
    const descRes = await request(app).get("/api/v1/shops?sort=rating&order=desc&limit=100&page=1");
    expect(descRes.status).toBe(200);
    const descRatings = descRes.body.data.map(
      (s: { rating: { average: number | null } }) => s.rating.average
    );
    // First 36 should be non-null descending, remaining should be null
    for (let i = 0; i < 36; i += 1) {
      expect(descRatings[i]).not.toBeNull();
      if (i > 0) {
        expect(descRatings[i - 1]).toBeGreaterThanOrEqual(descRatings[i]);
      }
    }
    for (let i = 36; i < descRatings.length; i += 1) {
      expect(descRatings[i]).toBeNull();
    }

    const ascRes = await request(app).get("/api/v1/shops?sort=rating&order=asc&limit=100&page=1");
    expect(ascRes.status).toBe(200);
    const ascRatings = ascRes.body.data.map(
      (s: { rating: { average: number | null } }) => s.rating.average
    );
    for (let i = 0; i < 36; i += 1) {
      expect(ascRatings[i]).not.toBeNull();
      if (i > 0) {
        expect(ascRatings[i - 1]).toBeLessThanOrEqual(ascRatings[i]);
      }
    }
    for (let i = 36; i < ascRatings.length; i += 1) {
      expect(ascRatings[i]).toBeNull();
    }
  });

  it("filters by geographic bounding box and rejects invalid bounding boxes", async () => {
    const res = await request(app).get(
      "/api/v1/shops?north=-6.18&south=-6.21&east=106.84&west=106.81&limit=100"
    );
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBeGreaterThan(0);
    for (const shop of res.body.data) {
      expect(shop.location.latitude).toBeGreaterThanOrEqual(-6.21);
      expect(shop.location.latitude).toBeLessThanOrEqual(-6.18);
      expect(shop.location.longitude).toBeGreaterThanOrEqual(106.81);
      expect(shop.location.longitude).toBeLessThanOrEqual(106.84);
    }

    const inverted = await request(app).get(
      "/api/v1/shops?north=-6.25&south=-6.15&east=106.84&west=106.81"
    );
    expect(inverted.status).toBe(400);
    expect(inverted.body.error.code).toBe("INVALID_COORDINATES");

    const partial = await request(app).get("/api/v1/shops?north=-6.15&south=-6.25");
    expect(partial.status).toBe(400);
    expect(partial.body.error.code).toBe("INVALID_COORDINATES");
  });

  it("filters by radius using Haversine distance and supports distance sorting", async () => {
    const res = await request(app).get(
      "/api/v1/shops?lat=-6.1977&lng=106.8240&radius_km=2&sort=distance&order=asc&limit=50"
    );
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBeGreaterThan(0);

    let prev = -1;
    for (const shop of res.body.data) {
      expect(typeof shop.distance_km).toBe("number");
      expect(shop.distance_km).toBeLessThanOrEqual(2);
      expect(shop.distance_km).toBeGreaterThanOrEqual(prev);
      prev = shop.distance_km;
    }

    const badRadius = await request(app).get(
      "/api/v1/shops?lat=-6.1977&lng=106.8240&radius_km=-5"
    );
    expect(badRadius.status).toBe(400);
    expect(badRadius.body.error.code).toBe("INVALID_COORDINATES");
  });

  it("rejects malformed boolean, rating, and sort parameters with 400 INVALID_QUERY", async () => {
    const badBool = await request(app).get("/api/v1/shops?specialty_coffee=yes");
    expect(badBool.status).toBe(400);
    expect(badBool.body.error.code).toBe("INVALID_QUERY");

    const badRating = await request(app).get("/api/v1/shops?min_rating=5.5");
    expect(badRating.status).toBe(400);
    expect(badRating.body.error.code).toBe("INVALID_QUERY");

    const badSort = await request(app).get("/api/v1/shops?sort=popularity");
    expect(badSort.status).toBe(400);
    expect(badSort.body.error.code).toBe("INVALID_QUERY");

    const distanceWithoutRadius = await request(app).get("/api/v1/shops?sort=distance");
    expect(distanceWithoutRadius.status).toBe(400);
    expect(distanceWithoutRadius.body.error.code).toBe("INVALID_QUERY");
  });
});
