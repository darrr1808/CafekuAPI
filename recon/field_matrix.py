"""Field-completeness matrix across sampled profile pages (from local HTML cache)."""
import re, json, glob, sys
from bs4 import BeautifulSoup
sys.path.insert(0, "recon")
from rsc import flight_stream

def analyze(path):
    html = open(path, encoding="utf-8").read()
    soup = BeautifulSoup(html, "lxml")
    stream, _ = flight_stream(html)
    r = {}
    # JSON-LD venue block
    ld = {}
    for s in soup.find_all("script", type="application/ld+json"):
        try:
            d = json.loads(s.string or "")
        except Exception:
            continue
        if isinstance(d, dict) and d.get("@type") in ("CafeOrCoffeeShop", "Restaurant", "LocalBusiness"):
            ld = d
    for k in ("name", "telephone", "priceRange", "servesCuisine", "description"):
        r["ld_" + k] = ld.get(k) is not None
    r["ld_address_parts"] = {k: (ld.get("address") or {}).get(k) for k in ("streetAddress", "postalCode", "addressLocality", "addressRegion")}
    r["ld_sameAs_n"] = len(ld.get("sameAs") or [])
    r["ld_geo"] = bool(ld.get("geo"))
    r["ld_rating"] = bool(ld.get("aggregateRating"))
    r["ld_hours"] = ld.get("openingHoursSpecification") is not None or ld.get("openingHours") is not None
    r["ld_images_n"] = len(ld.get("image") or [])
    r["ld_keys"] = sorted(ld.keys())
    # flight payloads
    r["popular_times"] = "popular_times_by_days" in stream
    n_days = len(re.findall(r'"(monday|tuesday|wednesday|thursday|friday|saturday|sunday)":\[', stream))
    r["popular_days"] = n_days
    # details dl rows
    rows = {}
    for dl in soup.find_all("dl"):
        for div in dl.find_all("div", recursive=False):
            dt, dd = div.find("dt"), div.find("dd")
            if dt and dd:
                rows[dt.get_text(" ", strip=True)] = dd.get_text(" ", strip=True)[:40]
    r["details_rows"] = list(rows.keys())
    # sections
    secs = [h.get_text(" ", strip=True) for h in soup.find_all("h2")]
    r["sections"] = secs
    # amenities chips
    am = None
    for h2 in soup.find_all("h2"):
        if h2.get_text(strip=True) == "Amenities":
            par = h2.find_parent(["section", "div"])
            am = par.get_text(" ", strip=True)[len("Amenities"):][:120] if par else None
    r["amenities_text"] = am
    # rating distribution (bar counts) from flight
    dist = re.findall(r'children":(\d+)\}\],\["\$","span",null,\{"className":"w-10 text-right text-smoke-500 tabular-nums"\],"children":(\d+)\}', stream)
    r["dist_pairs"] = dist
    return r

rows = []
for p in sorted(glob.glob("data/recon/profiles/*.html")):
    a = analyze(p)
    rows.append((p.split("\\")[-1], a))
    print(f"\n### {p.split(chr(92))[-1]}")
    for k in ("ld_keys", "ld_address_parts", "ld_sameAs_n", "ld_geo", "ld_rating", "ld_hours", "ld_priceRange",
              "popular_times", "popular_days", "details_rows", "amenities_text", "dist_pairs"):
        print(f"   {k}: {a[k]}")
