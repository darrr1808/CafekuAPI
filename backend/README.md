# Jakarta Coffee Atlas — Backend REST API

Read-only REST API for Jakarta Coffee Atlas built with **Node.js**, **Express.js**, and **TypeScript**, designed for **Vercel** serverless deployment over the repository's static JSON dataset.

- **API Base Path:** `/api/v1`
- **Data Source:** `../data/normalized/jakarta-coffee-shops.json` (read-only single source of truth, loaded once per instance)
- **Database:** None (in-memory read-only indexing)

---

## Technology Stack

- **Runtime:** Node.js (`>=20`)
- **Framework:** Express 5 (`express`)
- **Language:** TypeScript (`NodeNext` ESM)
- **Validation:** Zod 4 (`zod`)
- **Testing:** Vitest 5 + Supertest (`0` known vulnerabilities in `npm audit`)
- **Linting:** ESLint 9 + `typescript-eslint`
- **Deployment Target:** Vercel Serverless Functions (`api/index.ts` + `vercel.json`)

---

## Setup & Local Development

```bash
cd backend
npm install
```

### Environment Variables

All environment variables are optional (see `.env.example`):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port for local server (`npm run dev` / `npm start`) |
| `DATASET_PATH` | Auto-resolved (`../data/normalized/jakarta-coffee-shops.json`) | Explicit path override for the static JSON dataset |
| `INCLUDE_NEEDS_REVIEW` | `false` | If `true`, allows `relevant` records with `verification_status: "needs_review"` |
| `CORS_ORIGINS` | `*` (production) | Comma-separated browser origin allow list, or `*` for any origin. Empty = CORS disabled. Wildcard is safe here: read-only, no auth, no credentials (`Access-Control-Allow-Credentials` is never sent). |
| `CACHE_SHORT_SECONDS` | `300` | `max-age` for `/meta` and `/shops` |
| `CACHE_LONG_SECONDS` | `3600` | `max-age` for `/shops/:id`, `/shops/:id/similar`, and `/insights` |
| `LOG_REQUESTS` | `true` (`false` in tests) | Enable HTTP request duration logging |

### Commands

```bash
npm run dev        # Start local dev server with tsx watch (http://localhost:3000/api/v1)
npm run build      # Compile TypeScript to dist/
npm start          # Run compiled production server (dist/src/server.js)
npm test           # Run Vitest automated test suite
npm run lint       # Run ESLint across src/, tests/, and api/
npm run typecheck  # Run tsc --noEmit
npm run vercel:dev # Test Vercel serverless runtime locally (requires Vercel CLI)
```

---

## Vercel Deployment

The repository root (`C:\Users\darre\jakarta-coffee-atlas`) is linked to the Vercel project **`jakarta-coffee-atlas-api`** with:

- **Framework Preset:** `express`
- **Root Directory:** `backend`
- **Function Region:** `sin1` (Singapore) — closest to Jakarta; ~40% lower TTFB than `iad1`
- **Node Version:** `26.x`
- **Include source files outside of the Root Directory:** enabled (`sourceFilesOutsideRootDirectory: true`)
- **Git Repository:** `darrr1808/CafekuAPI` (GitHub), production branch `main`, auto-deploy on push enabled
- **Ignore rules:** root `.vercelignore` excludes `.venv/`, `data/raw/`, `data/reports/`, `data/state.db`, `docs/`, `pipeline/`, `recon/`, `backend/node_modules/`, `backend/dist/`, and `backend/tests/`
- **Function bundling:** `backend/vercel.json` includes `../data/normalized/jakarta-coffee-shops.json` in `api/index.ts`

Deploys happen automatically on push to `main`:

```bash
git push origin main          # Vercel builds from the Git clone
```

Pull requests produce preview deployments (which sit behind Vercel Deployment Protection).

For a one-off deploy straight from the working tree, bypassing Git:

```bash
cd C:\Users\darre\jakarta-coffee-atlas
vercel deploy --prod
```

> Because the Root Directory is `backend` and the dataset lives in `../data`, the project relies on
> **"Include source files outside of the Root Directory"**. If you ever change the Root Directory or
> move the dataset, the function will fail with `503 DATASET_UNAVAILABLE`.

Verify the live deployment:
- `GET https://jakarta-coffee-atlas-api.vercel.app/api/v1/health`
- `GET https://jakarta-coffee-atlas-api.vercel.app/api/v1/meta` (`total_records: 194`, `eligible_records: 176`)

> **Note:** The static dataset is never exposed via `express.static()`.

---

## API Reference

**Production Base URL:** `https://jakarta-coffee-atlas-api.vercel.app/api/v1`  
**Interactive Docs (Scalar):** `https://jakarta-coffee-atlas-api.vercel.app/docs`  
**OpenAPI 3.1 JSON:** `https://jakarta-coffee-atlas-api.vercel.app/api/v1/openapi.json`  
**OpenAPI 3.1 YAML:** [`openapi.yaml`](./openapi.yaml)  
**Canonical Markdown Reference:** [`../docs/API.md`](../docs/API.md)

### 1. Health Check

`GET /api/v1/health`

Checks API availability without requiring dataset initialization (`Cache-Control: no-store`).

```json
{
  "data": {
    "status": "ok"
  }
}
```

### 2. Dataset Metadata

`GET /api/v1/meta`

Returns live computed counts and source provenance derived directly from the dataset.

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

### 3. List, Search, Filter & Geo-Query Coffee Shops

`GET /api/v1/shops`

Returns a paginated lightweight projection of publicly eligible coffee shops. All supplied filters combine with **AND** semantics.

#### Query Parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `q` | string (<= 200 chars) | — | Case-insensitive, whitespace-normalized multi-token search across name, brand, branch, categories, district, neighborhood, address, coffee profile, and amenities |
| `venue_type` | string | — | Exact normalized match (e.g. `Coffee Shops`, `Cafes & Coffee Shops`, or `coffee_shops`) |
| `specialty_coffee` | boolean | — | Strict `"true"` or `"false"` |
| `district` | string | — | Matches full `Kecamatan ...` or short district name (e.g. `Menteng` matches `Kecamatan Menteng`) |
| `neighborhood` | string | — | Case-insensitive match (e.g. `Menteng`, `Senayan`) |
| `category` | string | — | Matches any entry in `identity.categories` |
| `amenities` | CSV string | — | Comma-separated **AND** filter; matches both human labels (`Free Wi-Fi`, `Laptop friendly`) and feature slugs (`wifi`, `laptop_friendly`) |
| `min_rating` | number (`0..5`) | — | Minimum average rating (excludes unrated venues) |
| `min_reviews` | integer (`>= 0`) | — | Minimum review count (excludes venues without reviews) |
| `has_rating` | boolean | — | `"true"` for rated venues only; `"false"` for unrated venues only |
| `has_coordinates` | boolean | — | `"true"` requires valid lat/lng; `"false"` returns venues without valid coords |
| `north`, `south`, `east`, `west` | numbers | — | Bounding-box filter; all four required when any is provided (`south <= north`, `west <= east`) |
| `lat`, `lng`, `radius_km` | numbers | — | Haversine radius search (`0 < radius_km <= 200`); all three required when any is provided; adds `distance_km` to each item |
| `sort` | enum | `name` | `name`, `rating`, `review_count`, or `distance` (when radius search is active) |
| `order` | enum | `asc` | `asc` or `desc` |
| `page` | integer (`>= 1`) | `1` | Page number |
| `limit` | integer (`1..100`) | `20` | Items per page |

> **Sorting null-handling rule:** Venues with missing `rating.average` or `rating.review_count` always appear **last**, regardless of `order=asc` or `order=desc`.

#### Example Request

```http
GET /api/v1/shops?q=menteng&amenities=wifi,laptop_friendly&sort=rating&order=desc&page=1&limit=20
```

#### Example Response

```json
{
  "data": [
    {
      "id": "jkt-000042",
      "name": "Djournal Coffee at Cafe Kissa",
      "venue_type": "Coffee Shops",
      "specialty_coffee": true,
      "district": null,
      "neighborhood": "Menteng",
      "rating": {
        "average": 5,
        "review_count": 2784
      },
      "amenities": [
        "Breakfast",
        "Delivery",
        "Takeaway",
        "Laptop friendly",
        "Brunch"
      ],
      "location": {
        "latitude": -6.196466699999999,
        "longitude": 106.82213
      },
      "image_url": "https://img.worldcafemap.com/venues/3141879/0c545..."
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "total_pages": 1
  }
}
```

### 4. Get Coffee Shop Detail

`GET /api/v1/shops/:id`

Returns the complete approved public profile for an eligible coffee shop (`404 VENUE_NOT_FOUND` if unknown or ineligible).

- Preserves nullable fields (`null`), empty arrays (`[]`), empty objects (`{}`), and booleans (`false`).
- Resolves `geographic_context.similar_venues` in memory from `profile_url` (or `coffee_shop_id`) to canonical `{ coffee_shop_id }` references, isolating unresolved links under `{ coffee_shop_id: null, unresolved: { name, source_profile_url } }`.
- Exposes validated `images: string[]` extracted from `_extras.images`.
- Strips internal fields (`_extras`, `source.extraction_errors`, `source.missing_fields`, `source.extraction_status`, `classification.exclusion_reason`).

### 5. Get Similar Coffee Shops

`GET /api/v1/shops/:id/similar`

Resolves `geographic_context.similar_venues` via the startup in-memory `profile_url -> id` and `id -> venue` indexes and returns lightweight summaries of **eligible, deduplicated, non-self** venues only. Unresolved, dangling, and ineligible references are excluded. Never resolves recursively.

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
      "rating": {
        "average": 4.7,
        "review_count": 732
      },
      "image_url": "https://img.worldcafemap.com/venues/3141918/5684bfc5fd643cae.jpg"
    }
  ]
}
```

### 6. Aggregate Dataset Insights

`GET /api/v1/insights`

Returns precomputed aggregate metrics over publicly eligible venues only:

- `total_venues`, `specialty_coffee_venues`
- `venue_type_distribution`, `district_distribution`, `neighborhood_distribution`, `amenity_distribution`
- `rating_summary`: `rated_venues`, `unrated_venues`, `average_rating` (`null` if 0 rated), `total_reviews`, `rating_distribution` (`5`..`1`)
- `geographic_summary`: `venues_with_coordinates`, `venues_without_coordinates`

Missing ratings are never treated as zero, missing districts/neighborhoods are never fabricated, and each venue is counted at most once per amenity.

---

## Error Responses

All errors use the envelope `{ "error": { "code": "...", "message": "..." } }`:

| HTTP Status | Code | When |
|---|---|---|
| `400` | `INVALID_QUERY` | Malformed search, boolean, rating, review, or sort parameter |
| `400` | `INVALID_PAGINATION` | Invalid `page` (`< 1`) or `limit` (`< 1` or `> 100`) |
| `400` | `INVALID_COORDINATES` | Invalid/incomplete bounding box or radius coordinates |
| `404` | `ROUTE_NOT_FOUND` | Unknown API path |
| `404` | `VENUE_NOT_FOUND` | Venue ID does not exist or is not publicly eligible |
| `500` | `INTERNAL_SERVER_ERROR` | Unexpected server error (no stack trace exposed) |
| `503` | `DATASET_UNAVAILABLE` | Static dataset file could not be loaded or validated |

---

## Dataset Eligibility & Missing-Value Rules

- **Source file:** `data/normalized/jakarta-coffee-shops.json` (194 records, unmodified).
- **Eligibility policy (centralized in `src/data/dataset.ts`):**
  - `classification.coffee_relevance === "relevant"`
  - `classification.verification_status !== "excluded"`
  - `classification.verification_status !== "needs_review"` (unless `INCLUDE_NEEDS_REVIEW=true`)
  - On the current dataset: **176** eligible (`relevant`/`verified`), **16** `needs_review` (Tea Houses & Bubble Tea), **2** `excluded`.
- **Missing-value semantics:** `null` (unavailable), `[]` (no items), `{}` (no structured hours/data — empty `opening_hours` does not mean closed; `"closed"` explicitly indicates closed), `false` (explicitly false), `0` (numeric zero).

---

## iOS Client Alignment Map (Legacy Proposal → Canonical `/api/v1`)

If integrating with the iOS PRD v1.2 (which drafted unversioned `/api/*` paths), map endpoints as follows:

| iOS Feature | Legacy Draft Path | Canonical Backend Endpoint |
|---|---|---|
| Home / Explore / Search | `/api/coffee-shops`, `/api/search` | `GET /api/v1/shops` (`q`, filters, `sort`, `order`, `page`, `limit`) |
| Atlas Map Markers | `/api/atlas` | `GET /api/v1/shops?has_coordinates=true&limit=100` (+ optional `north`/`south`/`east`/`west`) |
| Nearby Discovery | `/api/coffee-shops/nearby` | `GET /api/v1/shops?lat=...&lng=...&radius_km=...&sort=distance&order=asc` |
| Coffee Shop Detail | `/api/coffee-shops/:id` | `GET /api/v1/shops/:id` |
| Related Venues | `/api/coffee-shops/:id/related` | `GET /api/v1/shops/:id/similar` |
| Intelligence Charts | `/api/statistics` | `GET /api/v1/insights` |
| About / Dataset Info | `/api/metadata` | `GET /api/v1/meta` |
| Health Check | `/api/health` | `GET /api/v1/health` |
