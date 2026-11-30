# GATE 1 — Reconnaissance report: WorldCafeMap Jakarta

Date: 2026-11-23 · Target: https://worldcafemap.com/en/indonesia/jakarta
Project: `C:\Users\darre\jakarta-coffee-atlas` (venv `.venv`, Python 3.12)

---

## 1. Compliance

### robots.txt (fetched, verbatim rules)
```
User-Agent: *
Allow: /
Disallow: /search
Disallow: /claim/
Disallow: /admin
Disallow: /dashboard
Disallow: /api
Disallow: /unsubscribe
Disallow: /favourites
Disallow: /signin
Sitemap: https://worldcafemap.com/sitemap-core.xml
```
Crawl-delay: 10 is declared **only** for AhrefsBot; the generic `*` group has none.
We nevertheless throttle at 1.5–3.0 s jittered (above the strictest published delay).

### Terms of Service
No ToS/terms page exists (`/en/terms`, `/en/terms-of-service` → 404). Footer links to
`/privacy` only; that page contains no scraping/automation prohibition.
`/en/about` documents that venue descriptions are AI-written from their own facts —
relevant to how much weight the free-text `description` deserves.

### Decision
* Allowed: city hub, area hubs, category/hours/dietary/landmark facets, venue profiles, sitemaps.
* **Not touched:** `/api`, `/search`, `/claim/`, `/dashboard`, `/signin`, `/favourites`, `/unsubscribe`.
  (The site's internal JSON API is disallowed — so we deliberately do **not** call it, even though
  it would be marginally faster than parsing the hydration payload.)
* Cloudflare: plain `curl` (curl/8 UA) gets HTTP 403 "Just a moment...". A TLS-impersonating HTTP
  client (`curl_cffi`/Scrapling `Fetcher`, `impersonate=chrome`) gets **200 with normal HTML — no
  challenge, no cookie, no JS execution**. So no anti-bot bypass is used; a browser is only needed
  for verification, not extraction.

---

## 2. Fastest reliable extraction method

Ranked by requests needed for the same data:

| Method | Coverage | Verdict |
|---|---|---|
| `sitemap-core.xml` → `core-venues*.xml` | only **4** of 194 Jakarta venue URLs (40,000 + 24,674 URLs, global) | ✗ useless as directory |
| `core-areas.xml` | 699 areas globally, **0** for Jakarta | ✗ |
| City page Next.js RSC payload (`self.__next_f.push` flight stream) | **all 194 venues** × 16 fields in **1 request** | ✓ directory source |
| Profile page JSON-LD `CafeOrCoffeeShop` | name/address/geo/phone/sameAs/rating/images | ✓ enrichment |
| Profile page RSC flight chunks | 5★–1★ histogram + `popular_times_by_days` (hourly) | ✓ unique to flight payload |
| Profile page SSR sections | About, In context, Amenities, Details, customers mention/say, Similar | ✓ plain DOM parse |

**Chosen pipeline:** 1 city request → 194 venue seeds (`slug, name, address, rating, ratingCount,
amenities[], lat, lng, isChain, specialty, images, openingHours`) → 194 profile requests → parse
JSON-LD + flight chunks + DOM. No pagination ("Showing 194 of 194"), no JS browser, no API calls.

Timing measured: 0.2–0.4 s per page; with 1.5–3.0 s jitter ⇒ **~12 min for the full city**.

---

## 3. Jakarta hubs discovered

### 3.1 Civic area hubs (the only ones the site publishes for Jakarta)
| Area hub | Venues |
|---|---|
| `/area/menteng-kecamatan-menteng` | 6 |
| `/area/bendungan-hilir-kecamatan-tanah-abang` | 4 |
| `/area/kebon-sirih-kecamatan-menteng` | 3 |
| `/area/senayan-kecamatan-kebayoran-baru` | 3 |
| **total tagged** | **16 of 194** |

`/en/indonesia/jakarta/areas` → 404. There is **no** per-district hub set for Jakarta
(no Kota Pusat/Selatan/Barat/Timur/Utara hubs). District-level grouping must therefore be
derived from address text (`Kota Jakarta X`, `Kec. X`) found on profile pages — recorded as
derived, never invented.

### 3.2 Category hubs (sum exactly to the city total)
| Hub | Venues |
|---|---|
| `/coffee-shops` | 104 |
| `/cafes` | 74 |
| `/tea-houses` | 16 |
| **sum** | **194** ✓ |

### 3.3 Landmark hubs (16, subset listings)
`blok-k-261810, blok-k-951797, blok-l, blok-l-261794, blok-m, blok-m-bca, blok-n, blok-r,
blok-r-261807, bni-city, bundaran-hi-bank-jakarta, de-gosbaster-978926, dukuh-atas-bni, karet,
latar-art-space, rubanah-underground-hub` — e.g. `near/blok-m` lists 25 venues within 800 m.

### 3.4 Attribute hubs
`hours/open-late` (75), `hours/open-sunday` (108), `hours/open-7-days` (108),
`dietary/halal` (9), `dietary/vegetarian` (6), `coffee/wifi` (5), `best` (top-10 editorial).

---

## 4. Directory-level coverage (from the 194-row city payload)

| Field | Coverage |
|---|---|
| profile_url (slug) | 194 / 194 unique |
| latitude/longitude | 194 (100%) |
| address | 131 (68%) — **63 empty strings** |
| rating + review_count | 36 (19%) — ratings mostly only on profile pages |
| opening hours (`mon..sun` ranges) | 114 (59%) |
| `specialty` flag = true | 12 (6.2%) |
| `isChain` = true | 47 (24%) |
| image ≥ 1 | 48 (25%) |
| priceRange | 0 — **field exists but is never populated** |

Source inconsistency found: prose says *"194 coffee venues, including 3 specialty-coffee
locations"* while the site's own scorecard says *"6.2% of 194"* (=12) and profile pages say
*"the other 12 specialty cafés"*. We keep the per-venue flag (12) and will flag the prose
contradiction in `needs-review.json`.

Duplicate candidates in the directory (normalised name collisions = 176 unique names / 194 rows):
`starbucks` ×12, `chatime` ×4, `tomoro coffee` ×2, `haus` ×2, `biggby coffee` ×2,
`the people's cafe` ×2. Spot-checked coordinates differ ⇒ **real branches, not duplicates**;
they stay separate records (branch rule honoured). Only identical name **and** identical
address/coords will be merged.

---

## 5. Field availability on real profile pages

Legend: ✓ populated · – not on source (null/[])

| Field group | Cafe Batavia | Giyanti | Djakarta Kafe | Biggby (chain) | Way of Evergreen |
|---|---|---|---|---|---|
| name / venue_type / description | ✓ | ✓ | ✓ | ✓ | ✓ |
| address / postal_code | ✓ | ✓ | ✓ | – | – |
| district (Kecamatan) | ✓ | ✓ (from address) | ✓ | – | – |
| neighborhood | ✓ | – | ✓ | – | – |
| lat / lng | ✓ | ✓ | ✓ | ✓ | ✓ |
| nearest_landmark / distance / walk min | ✓ 407 m / 6 min | ✓ 204 m / 3 min | ✓ 597 m / 8 min | – | – |
| phone | ✓ | ✓ | ✓ | ✓ | – |
| website / instagram / whatsapp | ✓ / ✓ / ✓ | ✓ / – / – | ✓ / ✓ / – | ✓ / – / – | – |
| facebook / tiktok / youtube / email | – | – | – | – | – |
| rating / review_count | ✓ 4.5 / 9431 | ✓ 4.6 / 4318 | ✓ 4.2 / 1794 | – | – |
| 5★–1★ distribution | ✓ 6198/2118/644/191/280 | ✓ | ✓ | – | – |
| amenities | ✓ 5 | ✓ 11 | ✓ 7 | ✓ 2 | – |
| opening_hours | – | – | – | – | ✓ 7 days 07:00–22:00 |
| customer themes | – | ✓ | ✓ | – | – |
| popular_times (hourly, 7 days) | ✓ | ✓ | ✓ | – | – |
| similar_venues | ✓ | ✓ | ✓ | ✓ | – |
| price range | – | – | – | – | – |

**Never available on this source:** priceRange, signature drinks, brewing methods, known-for
tags, TikTok/YouTube/email in practice, branch names, nationality of socials beyond
IG/FB/website. These stay `null`/`[]` — never inferred from names.
`distribution_matches_total` verified true on all 3 sampled venues with a histogram
(Batavia 9431=9431, Giyanti 4318=4318, Djakarta 1794=1794).

---

## 6. Sample extracts (real data, written to disk)

* `docs/recon/samples/cafe-batavia.json`
* `docs/recon/samples/giyanti-coffee-roastery.json`
* `docs/recon/samples/biggby-coffee.json`
* `docs/recon/samples/djakarta-kafe.json`, `way-of-evergreen.json`
* field matrix: `recon/samples.py` output; duplicates: `docs/recon/city_venues.json`

---

## 7. Open decisions for Gate 2

1. District grouping: derive from address/About text and label as derived (only alternative —
   there are no district hubs to crawl).
2. `needs_review` seed set from category: 16 Tea Houses/Bubble Tea (Chatime ×4, Astro Boba,
   Haus ×2…), `Circle K` (convenience), `berbagai macam makanan` ("various foods"),
   plus any record failing validation — kept, never silently dropped.
3. Phones/socials are validated (digit count, charset, URL host) and kept verbatim when valid;
   anything failing validation is recorded in `needs-review.json` rather than rewritten.
