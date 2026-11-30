import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  DatasetStore,
  loadDatasetFromFile,
  resolveDefaultDatasetPath
} from "../src/data/dataset.js";
import { validateDataset } from "../src/data/dataset-validator.js";

describe("Dataset loading, validation, and eligibility", () => {
  const datasetPath = resolveDefaultDatasetPath();

  it("loads and validates the real Jakarta coffee shops JSON dataset", () => {
    const store = loadDatasetFromFile(datasetPath);

    expect(store.allRecords.length).toBe(194);
    expect(store.eligibleRecords.length).toBe(176);
    expect(store.venueById.size).toBe(194);
    expect(store.eligibleById.size).toBe(176);
    expect(store.meta.total_records).toBe(194);
    expect(store.meta.eligible_records).toBe(176);
    expect(store.meta.source).toBe("WorldCafeMap");
    expect(store.meta.last_extracted_at).toBeTruthy();
    expect(store.warnings).toHaveLength(0);
  });

  it("applies public eligibility policy and allows configurable needs_review inclusion", () => {
    const defaultStore = loadDatasetFromFile(datasetPath, { includeNeedsReview: false });
    const withReviewStore = loadDatasetFromFile(datasetPath, { includeNeedsReview: true });

    expect(defaultStore.eligibleRecords.length).toBe(176);
    // 16 needs_review records have coffee_relevance = "needs_review" in this dataset, so only relevant records pass
    expect(withReviewStore.eligibleRecords.length).toBe(176);

    for (const venue of defaultStore.eligibleRecords) {
      expect(venue.classification.coffee_relevance).toBe("relevant");
      expect(venue.classification.verification_status).not.toBe("excluded");
      expect(venue.classification.verification_status).not.toBe("needs_review");
    }
  });

  it("rejects non-array root and duplicate IDs in validator", () => {
    const nonArray = validateDataset({ not: "an array" });
    expect(nonArray.valid).toBe(false);
    expect(nonArray.errors.length).toBeGreaterThan(0);

    const dup = validateDataset([
      {
        id: "jkt-dup",
        identity: { name: "A" },
        location: { latitude: -6.2, longitude: 106.8 },
        classification: { coffee_relevance: "relevant", verification_status: "verified" }
      },
      {
        id: "jkt-dup",
        identity: { name: "B" },
        location: { latitude: -6.2, longitude: 106.8 },
        classification: { coffee_relevance: "relevant", verification_status: "verified" }
      }
    ]);
    expect(dup.valid).toBe(false);
    expect(dup.errors.some((e) => e.includes("Duplicate canonical id"))).toBe(true);
  });

  it("accepts nullable fields without failing validation", () => {
    const result = validateDataset([
      {
        id: "jkt-null-test",
        identity: {
          name: null,
          brand_name: null,
          branch_name: null,
          venue_type: "Coffee Shops",
          categories: [],
          specialty_coffee: null,
          chain: null,
          description: null,
          known_for: []
        },
        location: {
          country: "Indonesia",
          province: "DKI Jakarta",
          city: "Jakarta",
          district: null,
          neighborhood: null,
          discovered_areas: [],
          address: null,
          postal_code: null,
          latitude: null,
          longitude: null,
          nearest_landmark: null,
          landmark_distance_m: null,
          walking_time_minutes: null
        },
        contact: {
          phone: null,
          website: null,
          instagram: null,
          facebook: null,
          tiktok: null,
          youtube: null,
          whatsapp: null,
          email: null
        },
        rating: {
          average: null,
          review_count: null,
          distribution: null,
          distribution_matches_total: null,
          percentile: null,
          comparison_group_size: null
        },
        coffee_profile: {
          known_for: [],
          signature_drinks: [],
          brewing_methods: [],
          roasting_information: [],
          features: []
        },
        amenities: [],
        opening_hours: {},
        customer_insights: {
          themes: [],
          busiest_day: null,
          busiest_period: null,
          quietest_day: null,
          quietest_period: null,
          popular_times: {}
        },
        geographic_context: {
          nearby_landmarks: [],
          nearby_specialty_coffee_shops: null,
          similar_venues: []
        },
        classification: {
          coffee_relevance: "relevant",
          verification_status: "verified",
          exclusion_reason: null
        },
        source: {
          provider: "WorldCafeMap",
          profile_url: null,
          extracted_at: null,
          source_last_updated: null
        }
      }
    ]);

    expect(result.valid).toBe(true);
    expect(result.warnings).toHaveLength(0);

    const store = new DatasetStore(result.records);
    expect(store.eligibleRecords).toHaveLength(1);
    expect(store.insights.rating_summary.average_rating).toBeNull();
    expect(store.insights.geographic_summary.venues_without_coordinates).toBe(1);
  });

  it("returns 503 DATASET_UNAVAILABLE without leaking filesystem paths when dataset is missing or invalid", async () => {
    const missingPath = path.join(os.tmpdir(), "nonexistent-jca-dataset-99999.json");
    const app = createApp({
      config: { datasetPath: missingPath, logRequests: false }
    });

    // Health endpoint must still work without requiring the dataset
    const healthRes = await request(app).get("/api/v1/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({ data: { status: "ok" } });

    const shopsRes = await request(app).get("/api/v1/shops");
    expect(shopsRes.status).toBe(503);
    expect(shopsRes.body).toEqual({
      error: {
        code: "DATASET_UNAVAILABLE",
        message: "The dataset is currently unavailable."
      }
    });
    expect(JSON.stringify(shopsRes.body)).not.toContain(missingPath);

    // Also verify malformed JSON produces controlled 503
    const badJsonPath = path.join(os.tmpdir(), `bad-jca-${Date.now()}.json`);
    fs.writeFileSync(badJsonPath, "{ broken json", "utf-8");
    try {
      const brokenApp = createApp({
        config: { datasetPath: badJsonPath, logRequests: false }
      });
      const metaRes = await request(brokenApp).get("/api/v1/meta");
      expect(metaRes.status).toBe(503);
      expect(metaRes.body.error.code).toBe("DATASET_UNAVAILABLE");
    } finally {
      fs.rmSync(badJsonPath, { force: true });
    }
  });
});
