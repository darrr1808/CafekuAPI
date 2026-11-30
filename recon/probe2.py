"""Recon probe v2: correct scrapling 0.5.x API for raw HTML + structure scan."""
import sys, json, re, time

def get_html(url):
    from scrapling.fetchers import Fetcher
    t0 = time.time()
    p = Fetcher.get(url, impersonate="chrome", stealthy_headers=True, timeout=40)
    dt = round(time.time() - t0, 1)
    html = None
    for attr in ("html_content", "text", "body"):
        v = getattr(p, attr, None)
        if isinstance(v, str) and len(v) > 100:
            html = v
            break
    if html is None:
        html = p.get() if hasattr(p, "get") else str(p)
    return p, html, dt

if __name__ == "__main__":
    url = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else None
    p, html, dt = get_html(url)
    print("status", p.status, "secs", dt, "len", len(html), "type", type(p).__name__)
    if out:
        open(out, "w", encoding="utf-8").write(html)
        print("saved", out)
    print("attrs:", [a for a in dir(p) if not a.startswith("_")][:25])
    print("has __NEXT_DATA__:", "__NEXT_DATA__" in html, "| ld+json:", len(re.findall(r'application/ld\+json', html)),
          "| __NUXT__:", "__NUXT__" in html, "| astro:", "astro-island" in html)
    apis = sorted(set(re.findall(r'/api/[a-zA-Z0-9_\-/.]*', html)))
    print("api paths:", apis[:10])
    print("sitemap refs:", len(re.findall(r'sitemap', html)))
