"""Recon probe: test fetch strategies against worldcafemap.com."""
import sys, json, re, time

URL_CITY = "https://worldcafemap.com/en/indonesia/jakarta"

def try_fetcher(url):
    from scrapling.fetchers import Fetcher
    t0 = time.time()
    try:
        p = Fetcher.get(url, impersonate="chrome", stealthy_headers=True, timeout=40)
        return p, round(time.time() - t0, 1), None
    except Exception as e:
        return None, round(time.time() - t0, 1), f"{type(e).__name__}: {e}"

if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else URL_CITY
    page, dt, err = try_fetcher(url)
    if page is None:
        print("FETCH_ERROR", err, dt)
        sys.exit(1)
    html = str(page)
    print("status", page.status, "secs", dt, "len", len(html), "final", getattr(page, "url", "?"))
    title = page.css("title::text").get()
    print("title:", title)
    # signal detection
    print("has __NEXT_DATA__:", "__NEXT_DATA__" in html)
    print("ld+json blocks:", len(re.findall(r'application/ld\+json', html)))
    print("has __NUXT__:", "__NUXT__" in html)
    print("has astro-island:", "astro-island" in html)
    print("/api/ refs:", len(set(re.findall(r'/api/[a-zA-Z0-9_\-/.]+', html))))
