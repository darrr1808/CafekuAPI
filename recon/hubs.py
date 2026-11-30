"""Enumerate every Jakarta sub-hub (area / landmark / category / hours / dietary) with venue counts."""
import json, os, re, sys, time
from collections import Counter
from bs4 import BeautifulSoup
from scrapling.fetchers import Fetcher

sys.path.insert(0, "pipeline")
sys.path.insert(0, "recon")
from wcm_extract import flight_stream, canon_url
from rsc import find_array

BASE = "https://worldcafemap.com"
CITY = BASE + "/en/indonesia/jakarta"
OUT = "data/recon/hubs"

os.makedirs(OUT, exist_ok=True)


def fetch(url):
    p = Fetcher.get(url, impersonate="chrome", stealthy_headers=True, timeout=60)
    return p.status, p.html_content


def hub_info(html):
    soup = BeautifulSoup(html, "lxml")
    t = soup.get_text(" ", strip=True)
    m = re.search(r"Showing (\d+) of (\d+)", t)
    h1 = soup.find("h1")
    stream = flight_stream(html)
    venues = find_array(stream, "venues")
    slugs = []
    if venues:
        slugs = [v.get("slug") for v in venues[0] if isinstance(v, dict) and v.get("slug")]
    return {
        "h1": h1.get_text(" ", strip=True) if h1 else None,
        "showing": int(m.group(1)) if m else None,
        "total": int(m.group(2)) if m else None,
        "array_len": len(venues[0]) if venues else 0,
        "slugs": slugs,
    }


st, city_html = fetch(CITY)
soup = BeautifulSoup(city_html, "lxml")
facet_links = Counter()
for a in soup.find_all("a", href=True):
    hp = a["href"].split("?")[0]
    if hp.startswith("/en/indonesia/jakarta/") and not hp.rstrip("/") == "/en/indonesia/jakarta":
        seg = hp.split("/en/indonesia/jakarta/")[1].split("/")
        if len(seg) >= 1:
            facet_links[hp] += 1

# known category facet roots to probe even if not linked from the city page
extra = ["/en/indonesia/jakarta/coffee-shops", "/en/indonesia/jakarta/cafes",
         "/en/indonesia/jakarta/tea-houses", "/en/indonesia/jakarta/areas"]
FACET_PREFIXES = ("area/", "near/", "hours/", "dietary/", "coffee/")
targets = sorted(set(facet_links) | {x for x in extra})
targets = [t for t in targets
           if any(t.split("/en/indonesia/jakarta/")[-1].startswith(p) for p in FACET_PREFIXES)
           or t.split("/en/indonesia/jakarta/")[-1] in ("cafes", "coffee-shops", "tea-houses", "best", "areas")]
hubs = {}
for path in targets:
    url = BASE + path
    try:
        st, html = fetch(url)
        if st != 200:
            print(f"SKIP {path} status={st}")
            continue
        info = hub_info(html)
        hubs[path] = {"status": st, **{k: v for k, v in info.items() if k != "slugs"},
                      "venue_slugs": info["slugs"]}
        print(f"{path:62s} status={st} h1={info['h1']!r} showing={info['showing']}/{info['total']} array={info['array_len']}")
    except Exception as e:
        print("ERR", path, type(e).__name__, e)
    time.sleep(1.8)

json.dump(hubs, open(f"{OUT}/hubs.json", "w"), indent=1)
print("\nsaved hubs.json with", len(hubs), "hubs")
