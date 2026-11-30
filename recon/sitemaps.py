"""Fetch sitemaps and inventory Jakarta URL coverage."""
import re, json, time, io, sys
from scrapling.fetchers import Fetcher

BASE = "https://worldcafemap.com"
OUT = "data/recon/sitemaps"

def get(url):
    p = Fetcher.get(url, impersonate="chrome", stealthy_headers=True, timeout=60)
    return p.status, (p.html_content if isinstance(getattr(p, "html_content", None), str) else str(p.body))

def locs(xml):
    return re.findall(r"<loc>(.*?)</loc>", xml)

def lastmods(xml):
    return re.findall(r"<lastmod>(.*?)</lastmod>", xml)

import os
os.makedirs(OUT, exist_ok=True)

idx_status, idx_xml = get(BASE + "/sitemap-core.xml")
subs = locs(idx_xml)
print("index status", idx_status, "sub-sitemaps:", len(subs), subs)

report = {}
for s in subs:
    name = s.rstrip("/").split("/")[-1]
    st, xml = get(s)
    L = locs(xml)
    jak = [u for u in L if "/indonesia/jakarta" in u]
    open(f"{OUT}/{name}", "w", encoding="utf-8").write(xml)
    report[name] = {"status": st, "total": len(L), "jakarta": len(jak)}
    print(f"{name}: status={st} total={len(L)} jakarta={len(jak)}")
    if jak:
        # breakdown by url shape
        from collections import Counter
        c = Counter()
        for u in jak:
            p = u.replace(BASE + "/en/indonesia/jakarta", "")
            seg = [x for x in p.split("/") if x]
            c["/" + "/".join(seg[:-1]) if len(seg) > 1 else "venue"] += 1
        print("   shapes:", dict(c.most_common(8)))
        print("   sample:", jak[:3], "| lastmods sample:", lastmods(xml)[:3])
    time.sleep(1.5)
json.dump(report, open(f"{OUT}/inventory.json", "w"), indent=1)
