import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  DatasetStore,
  loadDatasetFromFile,
  resolveDefaultDatasetPath
} from "../src/data/dataset.js";
import type { RawVenue } from "../src/types/venue.js";

const realStore = loadDatasetFromFile(resolveDefaultDatasetPath());
const realApp = createApp({ store: realStore, config: { logRequests: false } });

function makeMinimalVenue(overrides: Partial<RawVenue> & { id: string }): RawVenue {
  return {
    id: overrides.id,
    identity: {
      name: `Venue ${overrides.id}`,
      brand_name: null,
      branch_name: null,
      venue_type: "Coffee Shops",
      categories: ["Coffee"],
      specialty_coffee: false,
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
      latitude: -6.2,
      longitude: 106.8,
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
      average: 4.5,
      review_count: 100,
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
      profile_url: `https://worldcafemap.com/en/indonesia/jakarta/${overrides.id}`,
      extracted_at: "2026-11-23T02:00:00+07:00",
      source_last_updated: null
    },
    ...overrides
  };
}

describe("Similar venue relationship resolution", () => {
  it("resolves real profile_url references to eligible coffee_shop_id summaries", async () => {
    // Pick an eligible venue known to have at least one resolved similar venue
    const sampleId = [...realStore.resolvedSimilarIdsById.entries()].find(
      ([, ids]) => ids.length > 0
    )?.[0];

    expect(sampleId).toBeDefined();

    const res = await request(realApp).get(`/api/v1/shops/${sampleId}/similar`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);

    const returnedIds = res.body.data.map((item: { id: string }) => item.id);
    // No duplicates, no self-references, all eligible
    expect(new Set(returnedIds).size).toBe(returnedIds.length);
    expect(returnedIds).not.toContain(sampleId);
    for (const id of returnedIds) {
      expect(realStore.eligibleById.has(id)).toBe(true);
    }
  });

  it("ignores unresolved, dangling, duplicate, self, and ineligible references", async () => {
    const venueA = makeMinimalVenue({
      id: "jkt-a",
      geographic_context: {
        nearby_landmarks: [],
        nearby_specialty_coffee_shops: null,
        similar_venues: [
          { coffee_shop_id: "jkt-b" },
          { profile_url: "https://worldcafemap.com/en/indonesia/jakarta/jkt-b/" }, // duplicate via URL
          { coffee_shop_id: "jkt-a" }, // self reference
          { coffee_shop_id: "jkt-dangling" }, // dangling ID
          { coffee_shop_id: "jkt-excluded" }, // ineligible target
          {
            coffee_shop_id: null,
            unresolved: {
              name: "Unresolved Cafe",
              source_profile_url: "https://worldcafemap.com/en/indonesia/jakarta/missing"
            }
          }
        ]
      }
    });
    const venueB = makeMinimalVenue({ id: "jkt-b" });
    const venueExcluded = makeMinimalVenue({
      id: "jkt-excluded",
      classification: {
        coffee_relevance: "relevant",
        verification_status: "excluded",
        exclusion_reason: "not a coffee shop"
      }
    });

    const syntheticStore = new DatasetStore([venueA, venueB, venueExcluded]);
    const syntheticApp = createApp({ store: syntheticStore, config: { logRequests: false } });

    const res = await request(syntheticApp).get("/api/v1/shops/jkt-a/similar");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe("jkt-b");
    // Must not recursively include geographic_context/similar_venues
    expect(res.body.data[0]).not.toHaveProperty("geographic_context");
  });

  it("returns 404 VENUE_NOT_FOUND for unknown or ineligible shop IDs", async () => {
    const res = await request(realApp).get("/api/v1/shops/jkt-unknown/similar");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("VENUE_NOT_FOUND");
  });
});
