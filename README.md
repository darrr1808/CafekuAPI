# Jakarta Coffee Atlas — WorldCafeMap extraction pipeline

Resumable, area-first extractor for `https://worldcafemap.com/en/indonesia/jakarta`.
Runs on Python 3.12 (`.venv`), Scrapling `Fetcher` (HTTP with TLS impersonation), BeautifulSoup, sqlite3.

**Live API:** <https://jakarta-coffee-atlas-api.vercel.app/docs> ·
[OpenAPI](https://jakarta-coffee-atlas-api.vercel.app/openapi.json) ·
[API contract](docs/API.md) · [iOS integration notes](docs/IOS-INTEGRATION.md)

The `backend/` directory holds a read-only Node.js + Express + TypeScript REST API that serves the
normalized dataset on `/api/v1` (deployed on Vercel). See [`backend/README.md`](backend/README.md).

## Output layout

```
data/
├── state.db                        # sqlite: hubs, venues(queue+cache state), runs(ledger)
├── raw/worldcafemap/jakarta/
│   ├── directory.json              # hubs + 194 canonical profile URLs + area/facet tags
│   ├── directory-city.html         # the single city-hub response
│   └── profiles/<slug>.html|.json  # immutable raw HTML + parse-level JSON per venue
├── normalized/
│   └── jakarta-coffee-shops.json   # 194 records, final schema, ids jkt-000001..jkt-000194
└── reports/
    ├── extraction-summary.json     # counts, per-area breakdown, completeness, duplicates, duration
    ├── failed-records.json
    ├── duplicate-records.json
    └── needs-review.json
```

## Commands

```bash
.venv/Scripts/python.exe pipeline/atlas.py --discover              # city hub + 30 facet hubs -> queue
.venv/Scripts/python.exe pipeline/atlas.py --all                   # scrape every pending venue
.venv/Scripts/python.exe pipeline/atlas.py --area area/menteng-kecamatan-menteng
.venv/Scripts/python.exe pipeline/atlas.py --retry-failed          # only status='failed'
.venv/Scripts/python.exe pipeline/atlas.py --normalize             # zero network: re-parse cache, rebuild reports
.venv/Scripts/python.exe pipeline/atlas.py --status                # queue counts + run ledger
.venv/Scripts/python.exe pipeline/atlas.py --city bandung --discover   # another Indonesian city
```

`--normalize` never touches the network: it re-reads `profiles/*.json`, so schema changes are free to iterate.

## Tests

```bash
.venv/Scripts/python.exe pipeline/test_validation.py   # 27 offline checks: validation + dedupe + classification
.venv/Scripts/python.exe pipeline/test_interrupt.py    # Ctrl+Break mid-run -> state flushed, queue resumable
```

## Resumability & safety

* Per-venue transaction: HTML is written to disk, then `status='fetched'` is committed **before** parsing;
  after parsing `status='parsed'` + the parsed JSON are committed. A crash loses at most one in-flight page.
* `--all` queues only `status='pending'`; `--area` re-checks the cache and skips anything already on disk.
* Ctrl+C / `CTRL_BREAK_EVENT` sets a flag, finishes the current venue, writes the run ledger with
  `interrupted: true` and leaves the queue consistent (`pipeline/test_interrupt.py` asserts this).
* 1.5–3.0 s jittered delay, exponential backoff on 429/5xx, 3 attempts.

## Compliance

`robots.txt` allows crawling except `/search`, `/claim/`, `/admin`, `/dashboard`, `/api`, `/unsubscribe`,
`/favourites`, `/signin` — none of those are requested, so the site's internal JSON API is deliberately
unused and the same data is parsed from the server-rendered payload. No ToS page exists. Cloudflare is not
bypassed: a TLS-impersonating HTTP client gets plain 200s (verified), so no browser or solver is used.

## Extraction decisions (auditable)

| Decision | Why |
|---|---|
| Directory = city page's RSC `venues` array (194) | only complete list; sitemaps expose 4/194 Jakarta URLs |
| `venue_type` from breadcrumb LD (`Coffee Shops`/`Cafes & Coffee Shops`/`Tea Houses & Bubble Tea`) | category hubs sum to 194 = city total |
| rating 5★–1★ histogram parsed from the RSC flight tree | sums equal `review_count` on all 36 rated venues; mismatches would be flagged, not fixed |
| `district` = Kecamatan, `neighborhood` = kelurahan | taken from the About text, falling back to `Kec.` in the address |
| `admin_city` (Jakarta Pusat/Selatan/…) kept in `_extras` | address only states the kota for 51 venues; not forced into `district` |
| `specialty_coffee` = the site's per-venue flag | source prose contradicts itself (3 vs 12); flag used, contradiction reported |
| missing address kept as `null` | 63/194 source listings ship an empty address — unavailable, not fabricated |
| name collisions (Starbucks ×12, Chatime ×4, …) kept separate | different coordinates ⇒ different branches, never merged |
| `needs_review` for Tea Houses/Bubble Tea; `excluded` for Circle K + generic food listing | per inclusion rules; nothing silently dropped |

Fields the source never provides stay `null`/`[]`: `priceRange`, `signature_drinks`, `brewing_methods`,
`known_for`, `branch_name`, `email`, TikTok/YouTube. `percentile` is computed inside the ≥25-rating group
(the same comparison group the site uses) and is labelled derived in the summary.

## Gate-1 evidence

`docs/GATE1-recon.md` — robots/ToS findings, method comparison, hub inventory, sample extracts.
`docs/recon/` — cached recon artifacts; `recon/` — the throwaway probe scripts used for Gate 1.

## Backend REST API & Documentation

- **Live Base URL:** `https://jakarta-coffee-atlas-api.vercel.app/api/v1`
- **API Reference:** [`docs/API.md`](docs/API.md)
- **OpenAPI 3.1 Spec:** [`backend/openapi.yaml`](backend/openapi.yaml)
- **Backend Setup & Tests:** [`backend/README.md`](backend/README.md)
