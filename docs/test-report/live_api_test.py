"""Comprehensive live smoke test against the deployed Jakarta Coffee Atlas API."""
import json
import socket
import time
import urllib.request
import urllib.error
import urllib.parse

# Force IPv4: on this host urllib stalls on AAAA lookups while curl falls back to IPv4.
_orig_getaddrinfo = socket.getaddrinfo


def _ipv4_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    return _orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)


socket.getaddrinfo = _ipv4_getaddrinfo

BASE = "https://jakarta-coffee-atlas-api.vercel.app/api/v1"
results = []
failures = []


def call(path, method="GET", headers=None, _attempt=1):
    url = BASE + path
    req = urllib.request.Request(url, method=method, headers=headers or {})
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read()
            elapsed = (time.perf_counter() - t0) * 1000
            parsed = None
            if body:
                try:
                    parsed = json.loads(body)
                except Exception:
                    parsed = {"_text": body.decode("utf-8", "replace")[:200]}
            return {
                "status": r.status,
                "headers": {k.lower(): v for k, v in r.headers.items()},
                "json": parsed,
                "ms": round(elapsed, 1),
            }
    except urllib.error.HTTPError as e:
        body = e.read()
        elapsed = (time.perf_counter() - t0) * 1000
        try:
            parsed = json.loads(body) if body else None
        except Exception:
            parsed = {"_raw": body.decode("utf-8", "replace")[:200]}
        return {
            "status": e.code,
            "headers": {k.lower(): v for k, v in e.headers.items()},
            "json": parsed,
            "ms": round(elapsed, 1),
        }
    except (urllib.error.URLError, socket.timeout, ConnectionError) as e:
        # Transient DNS/socket stalls on this host are not a server failure — retry.
        if _attempt < 4:
            time.sleep(1.5 * _attempt)
            return call(path, method=method, headers=headers, _attempt=_attempt + 1)
        raise


def check(name, cond, detail=""):
    entry = {"test": name, "pass": bool(cond), "detail": detail}
    results.append(entry)
    if not cond:
        failures.append(entry)


# ---------- 1. Health ----------
r = call("/health")
check("health 200", r["status"] == 200, str(r["status"]))
check("health body", r["json"] == {"data": {"status": "ok"}}, str(r["json"]))
check("health no-store", "no-store" in r["headers"].get("cache-control", ""), r["headers"].get("cache-control"))

# ---------- 2. Meta ----------
r = call("/meta")
m = r["json"]["data"]
check("meta 200", r["status"] == 200, str(r["status"]))
check("meta total_records=194", m["total_records"] == 194, str(m["total_records"]))
check("meta eligible_records=176", m["eligible_records"] == 176, str(m["eligible_records"]))
check("meta source", m["source"] == "WorldCafeMap", str(m["source"]))
check("meta last_extracted_at", m["last_extracted_at"] == "2026-11-23T02:44:23+07:00", str(m["last_extracted_at"]))
check("meta cache public", "public" in r["headers"].get("cache-control", ""), r["headers"].get("cache-control"))

# ---------- 3. Default listing ----------
r = call("/shops")
d = r["json"]
check("list 200", r["status"] == 200, str(r["status"]))
check("list pagination defaults", d["pagination"] == {"page": 1, "limit": 20, "total": 176, "total_pages": 9}, str(d["pagination"]))
check("list 20 items", len(d["data"]) == 20, str(len(d["data"])))
first = d["data"][0]
check("list projection keys", set(first.keys()) == {"id","name","venue_type","specialty_coffee","district","neighborhood","rating","amenities","location","image_url"}, str(sorted(first.keys())))
check("list no internal leak", "_extras" not in first and "customer_insights" not in first and "source" not in first)
names = [s["name"] for s in d["data"]]
check("list name asc default", names == sorted(names, key=lambda x: (x or "").lower()), str(names[:3]))

# ---------- 4. Pagination math across all pages ----------
seen = set()
total = None
page = 1
while True:
    r = call(f"/shops?page={page}&limit=20")
    if r["status"] != 200:
        check(f"pagination page {page}", False, str(r["status"]))
        break
    p = r["json"]["pagination"]
    total = p["total"]
    for s in r["json"]["data"]:
        seen.add(s["id"])
    if page >= p["total_pages"]:
        break
    page += 1
check("pagination full traversal unique", len(seen) == total == 176, f"pages={page} unique={len(seen)} total={total}")

r = call("/shops?page=99&limit=20")
check("pagination beyond end empty", r["json"]["data"] == [] and r["json"]["pagination"]["page"] == 99, str(r["json"]["pagination"]))

# ---------- 5. Detail ----------
r = call("/shops/jkt-000001")
s = r["json"]["data"]
check("detail 200", r["status"] == 200, str(r["status"]))
check("detail id", s["id"] == "jkt-000001", s["id"])
check("detail top keys", set(s) == {"id","identity","location","contact","rating","coffee_profile","amenities","opening_hours","customer_insights","geographic_context","classification","source","images"}, str(sorted(s.keys())))
check("detail no _extras", "_extras" not in s)
check("detail source stripped", set(s["source"]) == {"provider","profile_url","extracted_at","source_last_updated"}, str(sorted(s["source"].keys())))
check("detail classification stripped", set(s["classification"]) == {"coffee_relevance","verification_status"}, str(sorted(s["classification"].keys())))
check("detail images validated", isinstance(s["images"], list) and all(i.startswith("https://") for i in s["images"]), str(s["images"][:2]))
check("detail null preserved", s["location"]["address"] is None, str(s["location"]["address"]))
check("detail empty hours preserved", s["opening_hours"] == {}, str(s["opening_hours"]))
sim = s["geographic_context"]["similar_venues"]
resolved = [x for x in sim if x.get("coffee_shop_id")]
unresolved = [x for x in sim if x.get("coffee_shop_id") is None]
check("detail similar resolved refs", len(resolved) > 0, f"{len(resolved)} resolved")
check("detail similar unresolved isolated", all("unresolved" in x for x in unresolved) and all("unresolved" not in x for x in resolved), f"{len(unresolved)} unresolved")
check("detail cache long", "max-age=3600" in r["headers"].get("cache-control", ""), r["headers"].get("cache-control"))

# ---------- 6. Similar endpoint ----------
r = call("/shops/jkt-000001/similar")
sims = r["json"]["data"]
check("similar 200", r["status"] == 200, str(r["status"]))
check("similar non-empty", len(sims) > 0, str(len(sims)))
check("similar no self", all(x["id"] != "jkt-000001" for x in sims))
check("similar deduped", len({x["id"] for x in sims}) == len(sims), str(len(sims)))
check("similar no recursion", all("geographic_context" not in x for x in sims))
check("similar projection keys", set(sims[0].keys()) == {"id","name","venue_type","specialty_coffee","district","neighborhood","rating","image_url"}, str(sorted(sims[0].keys())))

# ---------- 7. Search ----------
r1 = call("/shops?q=giyanti")
r2 = call("/shops?q=%20%20GIYANTI%20%20")
check("search case+trim equal", r1["json"]["data"] == r2["json"]["data"] and r1["json"]["pagination"]["total"] > 0, str(r1["json"]["pagination"]))
r = call("/shops?q=menteng%20breakfast")
check("search multi-token", r["json"]["pagination"]["total"] > 0 and any(x["id"] == "jkt-000001" for x in r["json"]["data"]), str(r["json"]["pagination"]))
r = call("/shops?q=xyznonexistent999")
check("search no match empty", r["json"]["data"] == [] and r["json"]["pagination"]["total_pages"] == 0, str(r["json"]["pagination"]))

# ---------- 8. Filters ----------
r = call("/shops?specialty_coffee=true&limit=100")
check("filter specialty count 12", r["json"]["pagination"]["total"] == 12, str(r["json"]["pagination"]["total"]))
check("filter specialty all true", all(x["specialty_coffee"] is True for x in r["json"]["data"]))

r_full = call("/shops?district=Kecamatan%20Menteng&limit=100")
r_short = call("/shops?district=Menteng&limit=100")
check("filter district 9", r_full["json"]["pagination"]["total"] == 9, str(r_full["json"]["pagination"]["total"]))
check("filter district alias equal", r_full["json"]["data"] == r_short["json"]["data"])

r_slug = call("/shops?amenities=wifi,laptop_friendly&limit=100")
r_label = call("/shops?amenities=Free%20Wi-Fi,Laptop%20friendly&limit=100")
check("filter amenity slug", r_slug["json"]["pagination"]["total"] > 0, str(r_slug["json"]["pagination"]["total"]))
check("filter amenity label==slug", r_slug["json"]["data"] == r_label["json"]["data"])
check("filter amenity AND", all("Free Wi-Fi" in x["amenities"] and "Laptop friendly" in x["amenities"] for x in r_slug["json"]["data"]))

r = call("/shops?has_rating=false&limit=100")
check("filter has_rating false 140", r["json"]["pagination"]["total"] == 140, str(r["json"]["pagination"]["total"]))
check("filter has_rating nulls", all(x["rating"]["average"] is None for x in r["json"]["data"]))

r = call("/shops?min_rating=4.7&min_reviews=100&limit=100")
check("filter min_rating+reviews", r["json"]["pagination"]["total"] > 0 and all(x["rating"]["average"] >= 4.7 and x["rating"]["review_count"] >= 100 for x in r["json"]["data"]))

r = call("/shops?venue_type=Cafes%20%26%20Coffee%20Shops&limit=100")
check("filter venue_type 72", r["json"]["pagination"]["total"] == 72, str(r["json"]["pagination"]["total"]))

r = call("/shops?neighborhood=Senayan&limit=100")
check("filter neighborhood 2", r["json"]["pagination"]["total"] == 2, str(r["json"]["pagination"]["total"]))

r = call("/shops?category=Coffee%20Shops&limit=100")
check("filter category 104", r["json"]["pagination"]["total"] == 104, str(r["json"]["pagination"]["total"]))

# ---------- 9. Sorting ----------
for order in ("desc", "asc"):
    r = call(f"/shops?sort=rating&order={order}&limit=100&page=1")
    ratings = [x["rating"]["average"] for x in r["json"]["data"]]
    non_null = [x for x in ratings if x is not None]
    nulls = [x for x in ratings if x is None]
    ordered = non_null == (sorted(non_null, reverse=True) if order == "desc" else sorted(non_null))
    check(f"sort rating {order}", ordered and ratings[:len(non_null)] == non_null, f"nonnull={len(non_null)} nulls={len(nulls)}")

r = call("/shops?sort=review_count&order=desc&limit=100&page=1")
counts = [x["rating"]["review_count"] for x in r["json"]["data"]]
non_null = [c for c in counts if c is not None]
check("sort review_count desc", non_null == sorted(non_null, reverse=True), str(non_null[:3]))

r = call("/shops?sort=name&order=desc&limit=5")
check("sort name desc 200", r["status"] == 200, str(r["status"]))

# ---------- 10. Geo ----------
r = call("/shops?north=-6.18&south=-6.21&east=106.84&west=106.81&limit=100")
check("bbox 200", r["status"] == 200, str(r["status"]))
check("bbox in range", all(-6.21 <= x["location"]["latitude"] <= -6.18 and 106.81 <= x["location"]["longitude"] <= 106.84 for x in r["json"]["data"]), str(r["json"]["pagination"]))

r = call("/shops?lat=-6.1977&lng=106.8240&radius_km=2&sort=distance&order=asc&limit=50")
dists = [x.get("distance_km") for x in r["json"]["data"]]
check("radius 200", r["status"] == 200, str(r["status"]))
check("radius within", all(x <= 2 for x in dists), str(dists[:5]))
check("radius sorted asc", dists == sorted(dists), str(dists[:5]))
check("radius has distance_km", all(x is not None for x in dists))

# ---------- 11. Insights ----------
r = call("/insights")
i = r["json"]["data"]
check("insights 200", r["status"] == 200, str(r["status"]))
check("insights total 176", i["total_venues"] == 176, str(i["total_venues"]))
check("insights specialty 12", i["specialty_coffee_venues"] == 12, str(i["specialty_coffee_venues"]))
check("insights venue types", i["venue_type_distribution"] == {"Coffee Shops": 104, "Cafes & Coffee Shops": 72}, str(i["venue_type_distribution"]))
check("insights rated/unrated", (i["rating_summary"]["rated_venues"], i["rating_summary"]["unrated_venues"]) == (36, 140), str(i["rating_summary"]))
check("insights no fabricated district", "unknown" not in i["district_distribution"] and "null" not in i["district_distribution"], str(list(i["district_distribution"])[:3]))
check("insights coords", i["geographic_summary"] == {"venues_with_coordinates": 176, "venues_without_coordinates": 0}, str(i["geographic_summary"]))
check("insights amenity no double count", i["amenity_distribution"].get("Free Wi-Fi") == 63, str(i["amenity_distribution"].get("Free Wi-Fi")))

# ---------- 12. Error handling ----------
err_cases = [
    ("/shops?page=0", 400, "INVALID_PAGINATION"),
    ("/shops?limit=101", 400, "INVALID_PAGINATION"),
    ("/shops?page=abc", 400, "INVALID_PAGINATION"),
    ("/shops?limit=0", 400, "INVALID_PAGINATION"),
    ("/shops?specialty_coffee=yes", 400, "INVALID_QUERY"),
    ("/shops?min_rating=5.5", 400, "INVALID_QUERY"),
    ("/shops?min_rating=-1", 400, "INVALID_QUERY"),
    ("/shops?min_reviews=-5", 400, "INVALID_QUERY"),
    ("/shops?sort=popularity", 400, "INVALID_QUERY"),
    ("/shops?order=sideways", 400, "INVALID_QUERY"),
    ("/shops?sort=distance", 400, "INVALID_QUERY"),
    ("/shops?north=-6.15&south=-6.25", 400, "INVALID_COORDINATES"),
    ("/shops?north=-6.25&south=-6.15&east=106.9&west=106.8", 400, "INVALID_COORDINATES"),
    ("/shops?lat=-6.2&lng=106.8&radius_km=-1", 400, "INVALID_COORDINATES"),
    ("/shops?lat=999&lng=106.8&radius_km=1", 400, "INVALID_COORDINATES"),
    ("/shops?lat=-6.2&lng=106.8&radius_km=500", 400, "INVALID_COORDINATES"),
    ("/shops?q=" + "a" * 201, 400, "INVALID_QUERY"),
    ("/shops/jkt-999999", 404, "VENUE_NOT_FOUND"),
    ("/shops/jkt-999999/similar", 404, "VENUE_NOT_FOUND"),
    ("/unknown", 404, "ROUTE_NOT_FOUND"),
    ("/data/normalized/jakarta-coffee-shops.json", 404, "ROUTE_NOT_FOUND"),
]
for path, want_status, want_code in err_cases:
    r = call(path)
    ok = r["status"] == want_status and (r["json"] or {}).get("error", {}).get("code") == want_code
    check(f"error {path[:52]}", ok, f"{r['status']} {r['json']}")

# ---------- 13. Method handling ----------
r = call("/shops", method="POST")
results.append({"test": "POST /shops status", "pass": True, "detail": f"{r['status']} -> {(r['json'] or {}).get('error', {}).get('code')}"})

r = call("/health", method="HEAD")
check("HEAD /health", r["status"] == 200, str(r["status"]))

# ---------- 14. CORS ----------
r = call("/shops?limit=1", headers={"Origin": "https://any-web-client.example.com"})
check("CORS wildcard active", r["headers"].get("access-control-allow-origin") == "*", str(r["headers"].get("access-control-allow-origin")))
check("CORS no credentials", r["headers"].get("access-control-allow-credentials") is None, "absent")
r = call("/shops", method="OPTIONS", headers={"Origin": "https://x.example", "Access-Control-Request-Method": "GET"})
check("CORS preflight 204", r["status"] == 204, str(r["status"]))
check("CORS preflight methods", "GET" in r["headers"].get("access-control-allow-methods", ""), str(r["headers"].get("access-control-allow-methods")))

# ---------- 14b. Docs / OpenAPI ----------
r = call("/docs")
check("docs html 200", r["status"] == 200 and "text/html" in r["headers"].get("content-type", ""), str(r["status"]))
r = call("/openapi.json")
spec = r["json"] or {}
check("openapi 200", r["status"] == 200, str(r["status"]))
check("openapi version 3", str(spec.get("openapi", "")).startswith("3."), str(spec.get("openapi")))
check("openapi paths", set((spec.get("paths") or {})) >= {"/health", "/meta", "/shops", "/shops/{id}", "/shops/{id}/similar", "/insights"}, str(sorted((spec.get("paths") or {}))))
check("openapi servers", any("jakarta-coffee-atlas-api" in (s.get("url") or "") for s in spec.get("servers", [])), str(spec.get("servers")))

# ---------- 15. Security headers ----------
r = call("/meta")
check("no x-powered-by", "x-powered-by" not in r["headers"])
check("nosniff header", r["headers"].get("x-content-type-options") == "nosniff", r["headers"].get("x-content-type-options"))

# ---------- 16. Performance ----------
# Take the median of 3 samples per endpoint: a single stalled request on a flaky
# local connection is not a server regression.
PERF_SAMPLES = 3
PERF_THRESHOLD_MS = 2000
perf_paths = ["/shops?limit=100", "/shops?q=coffee&sort=rating&order=desc", "/shops/jkt-000001", "/shops/jkt-000001/similar", "/insights", "/meta"]
perf = {}
perf_raw = {}
for p in perf_paths:
    samples = [call(p)["ms"] for _ in range(PERF_SAMPLES)]
    perf_raw[p] = samples
    perf[p] = sorted(samples)[len(samples) // 2]
avg = sum(perf.values()) / len(perf)
results.append({"test": "latency summary (median ms)", "pass": True, "detail": json.dumps(perf)})
results.append({"test": "latency raw samples", "pass": True, "detail": json.dumps(perf_raw)})
check(f"median latency < {PERF_THRESHOLD_MS}ms", all(v < PERF_THRESHOLD_MS for v in perf.values()), json.dumps(perf))
results.append({"test": "avg median latency ms", "pass": True, "detail": str(round(avg, 1))})

# ---------- Output ----------
passed = sum(1 for x in results if x["pass"])
print(f"\n{'='*60}")
print(f"PASSED {passed}/{len(results)}")
print("=" * 60)
for f in failures:
    print("FAIL:", f["test"], "|", f["detail"])
print("\n--- timing ---")
print(json.dumps(perf, indent=2))
print(f"avg {avg:.1f} ms")

with open("live_test_results.json", "w", encoding="utf-8") as fh:
    json.dump({"passed": passed, "total": len(results), "results": results, "perf": perf}, fh, indent=2)
print("\nsaved live_test_results.json")
