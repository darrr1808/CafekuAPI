# Jakarta Coffee Atlas — API Contract (Canonical)

**Status:** Implemented and deployed
**Base URL (production):** `https://jakarta-coffee-atlas-api.vercel.app/api/v1`
**Interactive Docs:** `https://jakarta-coffee-atlas-api.vercel.app/docs`
**OpenAPI 3.1 Spec:** `https://jakarta-coffee-atlas-api.vercel.app/api/v1/openapi.json` (source: [`backend/openapi.yaml`](../backend/openapi.yaml))
**Base URL (local):** `http://localhost:3000/api/v1`
**Runtime:** Node.js + Express 5 + TypeScript on Vercel serverless (`iad1`)
**Data source:** `data/normalized/jakarta-coffee-shops.json` (static JSON, read-only, no database)

> This document supersedes the earlier draft that proposed unversioned paths such as
> `/api/coffee-shops`, `/api/search`, `/api/atlas`, `/api/statistics`, `/api/metadata`,
> `/api/coffee-shops/:id/related`, and `/api/coffee-shops/nearby`.
> Those capabilities all exist — they are consolidated under `/api/v1`.

---

## 1. Conventions

- All successful responses: `{ "data": ... }`
- Paginated responses: `{ "data": [...], "pagination": { page, limit, total, total_pages } }`
- All errors: `{ "error": { "code": "...", "message": "..." } }`
- Dataset values are preserved verbatim. `null` means **unavailable**, not zero. Empty `opening_hours`
  (`{}`) does **not** mean closed; the literal string `"closed"` does.
- The dataset JSON is never served as a static asset.

---

## 2. Endpoint Summary

| Method | Endpoint | Purpose | Cache |
|---|---|---|---|
| GET | `/health` | Liveness check (does not load the dataset) | `no-store` |
| GET | `/meta` | Dataset metadata and live counts | 300s |
| GET | `/shops` | List / search / filter / sort / paginate | 300s |
| GET | `/shops/:id` | Full public venue profile | 3600s |
| GET | `/shops/:id/similar` | Resolved similar venues | 3600s |
| GET | `/insights` | Aggregate statistics | 3600s |
| GET | `/docs` | Interactive HTML API reference | 300s |
| GET | `/openapi.json` | OpenAPI 3 document | 300s |

`/docs` and `/openapi.json` are served both at the root and under `/api/v1`. The root path `/`
redirects (302) to `/docs`.

Only `GET`, `HEAD`, and `OPTIONS` are meaningful. Any other method on a known path returns
`404 ROUTE_NOT_FOUND` (there is no `405` in this contract).

---

## 2.1 CORS

CORS is **enabled with a wildcard** in production (`CORS_ORIGINS=*`), so any browser origin can
read responses. This is safe here because the API is entirely read-only, requires no
authentication, and accepts no cookies or credentials — `Access-Control-Allow-Credentials` is
never sent, so a wildcard cannot be used to attach a user's session.

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET,HEAD,OPTIONS
Access-Control-Max-Age: 86400
```

Preflight `OPTIONS` requests return `204`. To restrict CORS to specific origins instead, set
`CORS_ORIGINS` to a comma-separated allow list (e.g.
`https://app.example.com,http://localhost:3000`); setting it to an empty value disables CORS
entirely, which is what a native-only client would want.

---

## 3. `GET /health`

```json
{ "data": { "status": "ok" } }
```

Always available, even when the dataset failed to load. Use this for uptime probes;
use `/shops` or `/meta` to assert dataset health.

---

## 4. `GET /meta`

Values are computed at runtime — never hardcoded.

```json
{
  "data": {
    "dataset_name": "Jakarta Coffee Shops",
    "source": "WorldCafeMap",
    "total_records": 194,
    "eligible_records": 176,
    "last_extracted_at": "2026-11-23T02:44:23+07:00",
    "dataset_version": "1.0.0"
  }
}
```

`last_extracted_at` is the maximum `source.extracted_at` across all records.

---

## 5. `GET /shops`

Returns a **lightweight projection** (never the full nested venue object).

### Projection shape

```json
{
  "id": "jkt-000042",
  "name": "Djournal Coffee at Cafe Kissa",
  "venue_type": "Coffee Shops",
  "specialty_coffee": true,
  "district": null,
  "neighborhood": "Menteng",
  "rating": { "average": 5, "review_count": 2784 },
  "amenities": ["Breakfast", "Delivery", "Takeaway", "Laptop friendly", "Brunch"],
  "location": { "latitude": -6.196466699999999, "longitude": 106.82213 },
  "image_url": "https://img.worldcafemap.com/venues/3141879/0c5457bfc6d08ec1.jpg"
}
```

`distance_km` (2 decimals) is added **only** when a radius search is active.

### Query parameters

All supplied filters combine with **AND**.

| Parameter | Type | Default | Notes |
|---|---|---|---|
| `q` | string ≤200 | — | Case-insensitive, whitespace-normalized; multi-token AND across name, brand, branch, categories, district, neighborhood, address, coffee profile, amenities |
| `venue_type` | string | — | `Coffee Shops` / `Cafes & Coffee Shops`; accepts normalized slugs too |
| `specialty_coffee` | `true`\|`false` | — | Strict boolean strings |
| `district` | string | — | Accepts `Kecamatan Menteng` or `Menteng` |
| `neighborhood` | string | — | e.g. `Senayan`, `Menteng` |
| `category` | string | — | Any entry in `identity.categories` |
| `amenities` | CSV | — | **AND** semantics; accepts labels (`Free Wi-Fi`) or slugs (`wifi`) |
| `min_rating` | number 0–5 | — | Excludes unrated venues |
| `min_reviews` | integer ≥0 | — | Excludes venues without review counts |
| `has_rating` | `true`\|`false` | — | `false` returns only unrated venues |
| `has_coordinates` | `true`\|`false` | — | `false` returns only venues without valid lat/lng |
| `north`,`south`,`east`,`west` | number | — | Bounding box; all four required; `south ≤ north`, `west ≤ east` |
| `lat`,`lng`,`radius_km` | number | — | Haversine radius; all three required; `0 < radius_km ≤ 200` |
| `sort` | enum | `name` | `name`, `rating`, `review_count`, `distance` |
| `order` | enum | `asc` | `asc`, `desc` |
| `page` | integer ≥1 | `1` | |
| `limit` | integer 1–100 | `20` | |

### Rules

- **Null ordering:** venues missing `rating.average` or `rating.review_count` always sort **last**,
  in both `asc` and `desc`. They are never coerced to `0`.
- `sort=distance` **requires** `lat`+`lng`+`radius_km`, otherwise `400 INVALID_QUERY`.
- `total_pages` is `0` when `total` is `0`. A page beyond the end returns `data: []`.

### Examples

```http
GET /api/v1/shops?q=menteng&amenities=wifi,laptop_friendly&sort=rating&order=desc&page=1&limit=20
GET /api/v1/shops?district=Menteng&specialty_coffee=true
GET /api/v1/shops?north=-6.18&south=-6.21&east=106.84&west=106.81
GET /api/v1/shops?lat=-6.1977&lng=106.8240&radius_km=2&sort=distance&order=asc
GET /api/v1/shops?has_coordinates=true&limit=100          # map viewport / Atlas
```

---

## 6. `GET /shops/:id`

Full public profile. Returns `404 VENUE_NOT_FOUND` if the ID is unknown **or not publicly eligible**.

### Top-level shape

```json
{
  "data": {
    "id": "jkt-000001",
    "identity": {},
    "location": {},
    "contact": {},
    "rating": {},
    "coffee_profile": {},
    "amenities": [],
    "opening_hours": {},
    "customer_insights": {},
    "geographic_context": {},
    "classification": {},
    "source": {},
    "images": []
  }
}
```

### Deliberate differences from the raw dataset

| Raw field | In the API |
|---|---|
| `_extras` | Removed entirely; validated `_extras.images` URLs surface as top-level `images: string[]` |
| `source.extraction_errors` | Removed |
| `source.missing_fields` | Removed |
| `source.extraction_status` | Removed |
| `classification.exclusion_reason` | Removed (internal moderation field) |
| `geographic_context.similar_venues` | Normalized: resolved entries become `{ "coffee_shop_id": "jkt-..." }`; unresolved entries become `{ "coffee_shop_id": null, "unresolved": { "name", "source_profile_url" } }` |

Everything else is preserved as-is, including `null`s, `[]`, `{}`, and `false`.

---

## 7. `GET /shops/:id/similar`

Resolves `geographic_context.similar_venues` server-side. References are matched by
`coffee_shop_id` or by `profile_url` against the canonical ID index built at startup.

Excluded from results: unresolved references, dangling IDs, IDs that are not publicly eligible,
self-references, and duplicates. Resolution is **not** recursive.

```json
{
  "data": [
    {
      "id": "jkt-000052",
      "name": "Glasmacher Coffee Cempaka Putih",
      "venue_type": "Coffee Shops",
      "specialty_coffee": false,
      "district": null,
      "neighborhood": "Cempaka Putih Timur",
      "rating": { "average": 4.7, "review_count": 732 },
      "image_url": "https://img.worldcafemap.com/venues/3141918/5684bfc5fd643cae.jpg"
    }
  ]
}
```

---

## 8. `GET /insights`

```json
{
  "data": {
    "total_venues": 176,
    "specialty_coffee_venues": 12,
    "venue_type_distribution": { "Coffee Shops": 104, "Cafes & Coffee Shops": 72 },
    "district_distribution": { "Kecamatan Menteng": 9, "Kecamatan Tanah Abang": 9 },
    "neighborhood_distribution": { "Menteng": 6 },
    "amenity_distribution": { "Free Wi-Fi": 63 },
    "rating_summary": {
      "rated_venues": 36,
      "unrated_venues": 140,
      "average_rating": 4.62,
      "total_reviews": 59783,
      "rating_distribution": { "1": 0, "2": 0, "3": 0, "4": 34, "5": 2 }
    },
    "geographic_summary": { "venues_with_coordinates": 176, "venues_without_coordinates": 0 }
  }
}
```

Rules: eligible venues only; missing ratings are excluded from the average (never zero);
missing districts/neighborhoods are never fabricated as `"Unknown"`; each venue counts at most
once per amenity.

---

## 9. Errors

| Status | Code | Trigger |
|---|---|---|
| 400 | `INVALID_QUERY` | Malformed `q`, boolean, rating, review, sort, or order parameter |
| 400 | `INVALID_PAGINATION` | `page < 1`, `limit < 1`, `limit > 100`, non-integer |
| 400 | `INVALID_COORDINATES` | Incomplete/invalid bbox or radius; out-of-range lat/lng; `radius_km ≤ 0` or `> 200` |
| 404 | `ROUTE_NOT_FOUND` | Unknown path; also non-GET method on a known path |
| 404 | `VENUE_NOT_FOUND` | Unknown or non-eligible venue ID |
| 500 | `INTERNAL_SERVER_ERROR` | Unexpected failure (no stack traces or paths exposed) |
| 503 | `DATASET_UNAVAILABLE` | Dataset missing, unparseable, or invalid |

---

## 10. Eligibility policy

A record is publicly visible only when:

- `classification.coffee_relevance === "relevant"`, **and**
- `classification.verification_status !== "excluded"`, **and**
- `classification.verification_status !== "needs_review"` (unless `INCLUDE_NEEDS_REVIEW=true`)

Current dataset: **194** total → **176** eligible, 16 `needs_review` (tea houses / bubble tea),
2 `excluded`. The same rule applies to listing, search, detail, similar, and insights —
no endpoint leaks a non-eligible record.
