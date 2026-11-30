# iOS Client — Integration Notes (reconciled to `/api/v1`)

Companion to `docs/API.md`. This replaces the endpoint references in the earlier iOS PRD draft
(v1.2), which assumed unversioned `/api/*` paths with `has_next` / `has_previous` pagination.

**Everything else in that PRD still applies:** MVVM, SwiftUI, Core Data for bookmarks, MapKit,
Swift Charts, `@Observable` view models, offline behaviour limited to bookmarks + summaries.

---

## 1. Base URL and configuration

```swift
enum APIConfig {
    #if DEBUG
    static let baseURL = URL(string: "http://localhost:3000/api/v1")!
    #else
    static let baseURL = URL(string: "https://jakarta-coffee-atlas-api.vercel.app/api/v1")!
    #endif
}
```

The production host is plain HTTPS with no auth header required and no cookies.
Do not hardcode an API key — there is none.

---

## 2. Endpoint mapping (old draft → actual)

| Screen | Draft path (do not use) | Actual endpoint |
|---|---|---|
| Home / Explore | `/api/coffee-shops` | `GET /shops` |
| Search | `/api/search?q=` | `GET /shops?q=` |
| Atlas markers | `/api/atlas` | `GET /shops?has_coordinates=true&limit=100` |
| Nearby | `/api/coffee-shops/nearby` | `GET /shops?lat=&lng=&radius_km=&sort=distance&order=asc` |
| Detail | `/api/coffee-shops/:id` | `GET /shops/:id` |
| Related | `/api/coffee-shops/:id/related` | `GET /shops/:id/similar` |
| Intelligence | `/api/statistics` | `GET /insights` |
| About / Settings | `/api/metadata` | `GET /meta` |
| Health | `/api/health` | `GET /health` |

---

## 3. Pagination model

The draft expected `has_next` / `has_previous`. The API returns counts instead:

```swift
struct Pagination: Decodable {
    let page: Int
    let limit: Int
    let total: Int
    let totalPages: Int   // snake_case `total_pages` via .convertFromSnakeCase
}
```

Compute the flags client-side — do not expect them on the wire:

```swift
extension Pagination {
    var hasNext: Bool { page < totalPages }
    var hasPrevious: Bool { page > 1 }
}
```

`totalPages == 0` means no results at all. Loading a page past the end returns an empty
`data` array rather than an error — treat it as end-of-list, not a failure.

---

## 4. Decoding strategy

`JSONDecoder` with `.convertFromSnakeCase` handles every field in this API
(`venue_type`, `specialty_coffee`, `image_url`, `distance_km`, `total_pages`, …).

### Listing model

```swift
struct ShopSummary: Decodable, Identifiable {
    let id: String
    let name: String?
    let venueType: String?
    let specialtyCoffee: Bool?
    let district: String?
    let neighborhood: String?
    let rating: Rating?
    let amenities: [String]
    let location: Coordinate?
    let imageUrl: URL?
    let distanceKm: Double?      // present only for radius queries

    struct Rating: Decodable {
        let average: Double?
        let reviewCount: Int?
    }

    struct Coordinate: Decodable {
        let latitude: Double?
        let longitude: Double?
    }
}
```

### Detail model

`GET /shops/:id` returns the full nested venue, so model it as nested structs
(`identity`, `location`, `contact`, `rating`, `coffee_profile`, `amenities`,
`opening_hours`, `customer_insights`, `geographic_context`, `classification`, `source`)
plus a top-level `images: [URL]`.

**Rules that matter for correctness:**

- Treat every scalar as optional. `null` is genuinely unknown — never map it to `0`,
  `"Unknown"`, or an empty image placeholder that implies real content.
- `openingHours` being `[:]` (empty dictionary) means **no hours data**, not "closed".
  Only the literal `"closed"` value means closed.
- `amenities` uses display labels (`"Free Wi-Fi"`, `"Laptop friendly"`), while the filter
  parameter accepts either those labels or slugs. Prefer sending slugs from your filter UI
  (`wifi`, `laptop_friendly`) — both are supported.
- `district` is `null` for ~82% of venues. Design the card and detail layouts to degrade
  gracefully to `neighborhood` when `district` is missing.

---

## 5. Filters and the "no client-side global sorting" rule

Every filter and `sort`/`order` is applied server-side **before** pagination. Do not sort or
filter the current page locally and present it as a global result — always re-request with
new query items and reset `page` to `1`.

Recommended pattern:

```swift
struct ShopsQuery {
    var q: String?
    var district: String?
    var amenities: [String] = []
    var specialtyCoffee: Bool?
    var sort: String = "name"
    var order: String = "asc"
    var page: Int = 1
    var limit: Int = 20

    var queryItems: [URLQueryItem] {
        var items = [
            URLQueryItem(name: "page", value: String(page)),
            URLQueryItem(name: "limit", value: String(limit)),
            URLQueryItem(name: "sort", value: sort),
            URLQueryItem(name: "order", value: order)
        ]
        if let q, !q.isEmpty { items.append(.init(name: "q", value: q)) }
        if let district { items.append(.init(name: "district", value: district)) }
        if let specialtyCoffee { items.append(.init(name: "specialty_coffee", value: specialtyCoffee ? "true" : "false")) }
        if !amenities.isEmpty { items.append(.init(name: "amenities", value: amenities.joined(separator: ","))) }
        return items
    }
}
```

Because results are paginated, "Sort by rating" must be a server `sort=rating&order=desc`
request — never a local `sorted(by:)` over the loaded page.

> Note: `sort=distance` is rejected unless `lat`, `lng`, and `radius_km` are all supplied.

---

## 6. Atlas (MapKit)

Use one call, then filter nothing locally:

```http
GET /shops?has_coordinates=true&limit=100
```

For viewport-based loading, pass the visible map rect as `north`/`south`/`east`/`west`
(all four together) and keep `has_coordinates=true`.

Only render a marker when both `location.latitude` and `location.longitude` are non-nil —
the API already nulls out invalid pairs, but keep the guard.

---

## 7. Nearby

```swift
var components = URLComponents(url: APIConfig.baseURL.appendingPathComponent("shops"), resolvingAgainstBaseURL: false)!
components.queryItems = [
    .init(name: "lat", value: String(location.coordinate.latitude)),
    .init(name: "lng", value: String(location.coordinate.longitude)),
    .init(name: "radius_km", value: "3"),
    .init(name: "sort", value: "distance"),
    .init(name: "order", value: "asc"),
    .init(name: "limit", value: "20")
]
```

`distanceKm` is returned pre-rounded to 2 decimals. Request CoreLocation permission **only**
when the user opens this screen — the rest of the app needs no location access.

---

## 8. Insights (Swift Charts)

`GET /insights` returns ready-made distributions, so no client aggregation is needed:

- `venueTypeDistribution`, `districtDistribution`, `neighborhoodDistribution`,
  `amenityDistribution` — `[String: Int]`, sort entries by count descending for charts.
- `ratingSummary.averageRating` is `Double?` — render `"Not enough ratings"` when `nil`
  instead of showing `0.0`.
- Only chart what is present. `districtDistribution` legitimately covers 8 districts and
  `neighborhoodDistribution` 16 neighborhoods out of the 176 venues; do not fabricate the
  missing ones as zero-height bars labelled "Unknown".

---

## 9. Error handling

```swift
struct APIErrorEnvelope: Decodable {
    struct Payload: Decodable {
        let code: String
        let message: String
    }
    let error: Payload
}
```

Map codes to UI states:

| Code | UI behaviour |
|---|---|
| `INVALID_QUERY`, `INVALID_PAGINATION`, `INVALID_COORDINATES` | Developer error — log; show generic retry, don't blame the user |
| `VENUE_NOT_FOUND`, `ROUTE_NOT_FOUND` | Show "This coffee shop is no longer available" and pop back |
| `DATASET_UNAVAILABLE` (503) | Show a maintenance message with retry; fall back to Core Data bookmarks |
| Network/timeout | Offer retry, keep existing content on screen |

Always check the HTTP status **and** decode the envelope on non-2xx — decoding the success
shape on an error response is the most common crash source here.

---

## 10. Core Data (unchanged from the PRD)

Bookmarks stay local, keyed by the canonical `id` (`jkt-000001` style):

- Entity `SavedCoffeeShop` with `coffeeShopID` (unique constraint), `name`, `district` (optional), `savedAt`.
- Store only enough for the Saved list to render offline (`id`, `name`, `district`, `savedAt`).
- Re-fetch the detail from `/shops/:id` when online; if it returns `404 VENUE_NOT_FOUND`,
  mark the bookmark stale rather than deleting silently.
- Never persist the whole catalogue — the API is the source of truth.

---

## 11. Caching

The API already sets cache headers (`max-age=300` for `/shops` and `/meta`, `3600` for detail,
similar, and insights). Use `URLCache` with a sensible `memoryCapacity`/`diskCapacity` and let
`URLSession` honour them; there is no need for a custom cache layer in the MVP.

`/health` is `no-store` — never cache it.

---

## 12. Performance expectations

Measured from Jakarta against the production deployment (`sin1`):

- Server-side handling: ~30–55 ms per request on the 194-record dataset
- End-to-end TTFB including TLS handshake: ~165–250 ms on a fresh connection
- With HTTP keep-alive (default in `URLSession`), expect ~40–80 ms per call

Which means: paginate at `limit=20`, never request `limit=100` for a scrolling list, and
debounce search input (~300 ms) before firing `/shops?q=`.
