"""Deep-dive one profile page: JSON-LD, flight payload keys, visible sections."""
import re, json, sys
from bs4 import BeautifulSoup
sys.path.insert(0, "recon")
from rsc import flight_stream

path = sys.argv[1]
html = open(path, encoding="utf-8").read()
soup = BeautifulSoup(html, "lxml")
stream, n = flight_stream(html)
print("len", len(html), "chunks", n, "stream", len(stream))

print("\n== JSON-LD ==")
for s in soup.find_all("script", type="application/ld+json"):
    try:
        d = json.loads(s.string or "")
    except Exception:
        continue
    print(json.dumps(d, ensure_ascii=False)[:1200])
    print("---")

print("\n== flight: which chunks contain 'slug' ==")
for m in re.finditer(r'(?:^|\n)([0-9a-f]{1,3}):', stream):
    cid = m.group(1); start = m.end()
    nxt = stream.find("\n", start)
    seg = stream[start: nxt if nxt > 0 else start + 4000]
    if "slug" in seg:
        print(f" chunk {cid} len={len(seg)} head={seg[:220]!r}")

print("\n== visible text signals ==")
txt = soup.get_text(" ", strip=True)
for kw in ["Popular times", "Phone", "WhatsApp", "Website", "Instagram", "Facebook", "TikTok",
           "Opening hours", "Amenities", "Nearby", "Similar", "Review", "★", "Price", "Updated",
           "Claimed", "Directions", "About", "Known for", "Specialty"]:
    print(f"  {kw:16s} {txt.count(kw)}")

print("\n== headings ==")
for h in soup.find_all(["h1", "h2", "h3"])[:25]:
    print("  ", h.name, "|", h.get_text(" ", strip=True)[:70])

print("\n== outbound non-worldcafemap links ==")
ext = {}
for a in soup.find_all("a", href=True):
    h = a["href"]
    if h.startswith("http") and "worldcafemap" not in h:
        ext.setdefault(h.split("?")[0], a.get_text(" ", strip=True)[:30])
for k, v in list(ext.items())[:15]:
    print("  ", k, "|", v)
