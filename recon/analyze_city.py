"""Analyze saved city HTML: link patterns, JSON-LD types, venue card structure."""
import re, json, sys
from collections import Counter
from urllib.parse import urlparse
from bs4 import BeautifulSoup

path = sys.argv[1] if len(sys.argv) > 1 else "recon/city.html"
html = open(path, encoding="utf-8").read()
soup = BeautifulSoup(html, "lxml")

links = [a.get("href") for a in soup.find_all("a", href=True)]
paths = Counter()
for l in links:
    p = urlparse(l).path
    if not p:
        continue
    seg = p.strip("/").split("/")
    if len(seg) >= 4:
        paths["/" + "/".join(seg[:4]) + ("/…" if len(seg) > 4 else "")] += 1
print("== link path shapes (top 12) ==")
for k, v in paths.most_common(12):
    print(f"  {v:4d}  {k}")

vendor = [l for l in links if "/en/indonesia/jakarta/" in l]
print("\nvenue-ish links under jakarta:", len(vendor))
print("sample:", sorted(set(vendor))[:6])
area = [l for l in links if "/area/" in l]
print("area links:", len(area), sorted(set(area))[:8])

print("\n== JSON-LD ==")
for i, s in enumerate(soup.find_all("script", type="application/ld+json")):
    try:
        d = json.loads(s.string or "")
    except Exception as e:
        print(f"  [{i}] parse-fail {e}"); continue
    t = d.get("@type") if isinstance(d, dict) else [x.get("@type") for x in d] if isinstance(d, list) else type(d)
    keys = list(d.keys())[:8] if isinstance(d, dict) else None
    print(f"  [{i}] type={t} keys={keys} len={len(s.string or '')}")

print("\n== script tags (non-ld) sizes ==")
for s in soup.find_all("script"):
    txt = s.string or ""
    if len(txt) > 2000 and not s.get("type"):
        head = txt[:120].replace("\n", " ")
        print(f"  len={len(txt):7d} id={s.get('id')} src={s.get('src')} :: {head}")

print("\n== headings ==")
for h in soup.find_all(["h1", "h2"])[:8]:
    print(" ", h.name, "|", h.get_text(" ", strip=True)[:80])
