"""Profile page recon: what data do venue pages expose (JSON-LD vs RSC flight)?"""
import re, json, os, sys, time
from scrapling.fetchers import Fetcher
from bs4 import BeautifulSoup

sys.path.insert(0, "recon")
from rsc import flight_stream, find_array

OUT = "data/recon/profiles"
os.makedirs(OUT, exist_ok=True)

SAMPLES = json.load(open("data/recon/samples.json"))

def summarize_profile(slug_url):
    p = Fetcher.get(slug_url, impersonate="chrome", stealthy_headers=True, timeout=60)
    html = p.html_content
    slug = slug_url.rstrip("/").split("/")[-1]
    open(f"{OUT}/{slug}.html", "w", encoding="utf-8").write(html)
    soup = BeautifulSoup(html, "lxml")
    stream, nchunks = flight_stream(html)
    ld = []
    for s in soup.find_all("script", type="application/ld+json"):
        try:
            ld.append(json.loads(s.string or ""))
        except Exception:
            pass
    # find venue object in flight stream: look for '"venue":{' then decode
    venue = None
    dec = json.JSONDecoder()
    for m in re.finditer(r'"(venue|venueData|data)":\s*\{', stream):
        try:
            obj, _ = dec.raw_decode(stream, m.end() - 1)
            if isinstance(obj, dict) and ("name" in obj or "slug" in obj) and len(obj) > 5:
                venue = obj
                break
        except Exception:
            pass
    return {"status": p.status, "len": len(html), "chunks": nchunks, "ld_types": [d.get("@type") for d in ld if isinstance(d, dict)],
            "ld": ld, "venue": venue, "html": html}

res = []
for url in SAMPLES:
    try:
        r = summarize_profile(url)
        res.append((url, r))
        print(f"\n### {url}\n status={r['status']} len={r['len']} ld={r['ld_types']}")
        if r["venue"]:
            v = r["venue"]
            print(" venue keys:", list(v.keys()))
            print(" populated:", {k: (str(v[k])[:40]) for k in v if v[k] not in (None, [], {}, "")})
        else:
            print(" no venue object found in flight stream")
    except Exception as e:
        print("ERR", url, type(e).__name__, e)
    time.sleep(2)

json.dump([{"url": u, "ld": [x for x in r["ld"]], "venue_keys": list(r["venue"].keys()) if r["venue"] else None} for u, r in res],
          open(f"{OUT}/summary.json", "w"), ensure_ascii=False, indent=1)
