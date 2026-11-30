"""Jakarta Coffee Atlas — resumable WorldCafeMap extraction pipeline.

Phases
  --discover          city page + facet hubs -> directory.json + state.db queue
  --all               scrape every queued venue (skips anything already cached)
  --area <slug>       scrape only venues tagged to one area hub
  --retry-failed      retry venues whose last attempt failed
  --normalize         re-parse cached raw files, dedupe, classify, validate, report (no network)
  --status            print queue counts / progress

Compliance: only paths allowed by robots.txt are requested (no /api, /search, /claim, /dashboard,
/signin, /favourites, /unsubscribe). 1.5-3.0s jittered delay, exponential backoff on 429/5xx.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import re
import signal
import sqlite3
import sys
import time
import unicodedata
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wcm_extract import parse_profile, missing_fields, canon_url, flight_stream  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CITY = os.environ.get("ATLAS_CITY", "jakarta")
BASE = "https://worldcafemap.com"
CITY_URL = f"{BASE}/en/indonesia/{CITY}"
DATA = os.path.join(ROOT, "data")
RAW = os.path.join(DATA, "raw", "worldcafemap", CITY)
PROFILE_DIR = os.path.join(RAW, "profiles")
REPORTS = os.path.join(DATA, "reports")
NORMALIZED = os.path.join(DATA, "normalized")
DB_PATH = os.path.join(DATA, "state.db")
JKT_TZ = timezone(timedelta(hours=7))

UA_IMPERSONATE = "chrome"
MIN_DELAY, MAX_DELAY = 1.5, 3.0
MAX_ATTEMPTS = 3


def now_iso() -> str:
    return datetime.now(JKT_TZ).isoformat(timespec="seconds")


def log(msg: str) -> None:
    print(f"[{datetime.now(JKT_TZ).strftime('%H:%M:%S')}] {msg}", flush=True)


# ---------------------------------------------------------------- http
def fetch(url: str, tries: int = MAX_ATTEMPTS):
    """Single GET with exponential backoff. Returns (status, html_or_None, error)."""
    from scrapling.fetchers import Fetcher
    last = None
    for attempt in range(1, tries + 1):
        try:
            p = Fetcher.get(url, impersonate=UA_IMPERSONATE, stealthy_headers=True, timeout=60)
            status = getattr(p, "status", None) or getattr(p, "status_code", None)
            if status == 200:
                return 200, p.html_content, None
            if status in (429, 500, 502, 503, 504):
                last = f"HTTP {status}"
                sleep = min(30, 2 ** attempt) + random.uniform(0.5, 1.5)
                log(f"  backoff {sleep:.1f}s after {status} ({attempt}/{tries}) {url}")
                time.sleep(sleep)
                continue
            return status, None, f"HTTP {status}"
        except Exception as e:  # network/timeout
            last = f"{type(e).__name__}: {e}"
            sleep = min(30, 2 ** attempt) + random.uniform(0.5, 1.5)
            log(f"  retry in {sleep:.1f}s ({attempt}/{tries}) {last}")
            time.sleep(sleep)
    return None, None, last or "unknown error"


def polite_sleep() -> None:
    time.sleep(random.uniform(MIN_DELAY, MAX_DELAY))


# ---------------------------------------------------------------- db
SCHEMA = """
CREATE TABLE IF NOT EXISTS hubs (
  url TEXT PRIMARY KEY, kind TEXT, h1 TEXT, total INTEGER, showing INTEGER, fetched_at TEXT);
CREATE TABLE IF NOT EXISTS venues (
  profile_url TEXT PRIMARY KEY, slug TEXT, name TEXT, listing_json TEXT, area_tags TEXT,
  facet_tags TEXT, status TEXT DEFAULT 'pending', http_status INTEGER, bytes INTEGER,
  attempts INTEGER DEFAULT 0, fetched_at TEXT, error TEXT, parsed INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, phase TEXT, started TEXT, finished TEXT, meta TEXT);
CREATE INDEX IF NOT EXISTS ix_venues_status ON venues(status);
"""


def db():
    os.makedirs(DATA, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=30)
    con.executescript(SCHEMA)
    return con


def run_start(con, phase):
    cur = con.execute("INSERT INTO runs(phase, started) VALUES (?,?)", (phase, now_iso()))
    con.commit()
    return cur.lastrowid


def run_end(con, rid, meta):
    con.execute("UPDATE runs SET finished=?, meta=? WHERE id=?", (now_iso(), json.dumps(meta), rid))
    con.commit()


# ---------------------------------------------------------------- discovery
FACET_KINDS = ("area", "near", "hours", "dietary", "coffee")
CATEGORY_HUBS = ("cafes", "coffee-shops", "tea-houses")


def extract_listing(html: str):
    """Return (venues, hubs_links) from a listing/hub page."""
    from bs4 import BeautifulSoup
    from wcm_extract import flight_stream as fs
    stream = fs(html)
    venues = []
    dec = json.JSONDecoder()
    m = re.search(r'"venues":\s*\[', stream)
    if m:
        try:
            venues, _ = dec.raw_decode(stream, m.end() - 1)
        except Exception:
            venues = []
    soup = BeautifulSoup(html, "lxml")
    text = soup.get_text(" ", strip=True)
    sm = re.search(r"Showing (\d+) of (\d+)", text)
    h1 = soup.find("h1")
    links = {a["href"].split("?")[0] for a in soup.find_all("a", href=True)
             if a["href"].startswith(f"/en/indonesia/{CITY}/")}
    # profile slugs reachable by link (near/landmark hubs carry no venues array)
    linked_slugs = []
    for l in links:
        tail = l.split(f"/en/indonesia/{CITY}/")[-1].strip("/")
        if tail and "/" not in tail and tail.split("/")[0] not in FACET_KINDS + CATEGORY_HUBS + ("best", "areas"):
            linked_slugs.append(tail)
    return venues, {
        "h1": h1.get_text(" ", strip=True) if h1 else None,
        "showing": int(sm.group(1)) if sm else None,
        "total": int(sm.group(2)) if sm else None,
        "links": links,
        "linked_slugs": sorted(set(linked_slugs)),
    }


def discover(con) -> None:
    rid = run_start(con, "discover")
    t0 = time.time()
    os.makedirs(PROFILE_DIR, exist_ok=True)
    os.makedirs(REPORTS, exist_ok=True)
    os.makedirs(NORMALIZED, exist_ok=True)

    log(f"discover: city hub {CITY_URL}")
    status, html, err = fetch(CITY_URL)
    if status != 200:
        raise SystemExit(f"city hub failed: {status} {err}")
    with open(os.path.join(RAW, "directory-city.html"), "w", encoding="utf-8") as f:
        f.write(html)
    venues, meta = extract_listing(html)
    log(f"discover: city payload -> {len(venues)} venues (Showing {meta['showing']} of {meta['total']})")
    if not venues:
        raise SystemExit("no venues in city payload — source layout changed")

    hub_urls = {}
    for link in meta["links"]:
        tail = link.split(f"/en/indonesia/{CITY}/")[-1]
        first = tail.split("/")[0]
        if first in FACET_KINDS or first in CATEGORY_HUBS or tail == "best":
            hub_urls[link] = first
    # category hubs are only linked from profile breadcrumbs, so probe them explicitly
    for cat in CATEGORY_HUBS:
        hub_urls.setdefault(f"/en/indonesia/{CITY}/{cat}", cat)

    hub_rows = {}
    for path, kind in sorted(hub_urls.items()):
        url = BASE + path
        st, h, e = fetch(url)
        if st != 200:
            log(f"  hub skip {path} -> {st} {e}")
            continue
        hv, hmeta = extract_listing(h)
        slugs = [v.get("slug") for v in hv if isinstance(v, dict) and v.get("slug")]
        if not slugs:
            slugs = hmeta["linked_slugs"]
        hub_rows[url] = {"url": url, "kind": kind, "h1": hmeta["h1"],
                         "total": hmeta["total"], "showing": hmeta["showing"], "fetched_at": now_iso(),
                         "venue_slugs": slugs}
        con.execute("INSERT OR REPLACE INTO hubs(url,kind,h1,total,showing,fetched_at) VALUES (?,?,?,?,?,?)",
                    (url, kind, hmeta["h1"], hmeta["total"], hmeta["showing"], now_iso()))
        con.commit()
        log(f"  hub {kind:8s} {hmeta['showing']}/{hmeta['total']} {path}")
        polite_sleep()

    # tag venues with hub membership
    area_tags, facet_tags = {}, {}
    for url, info in hub_rows.items():
        kind = info["kind"]
        for slug in info["venue_slugs"]:
            if not slug:
                continue
            if kind == "area":
                area_tags.setdefault(slug, []).append(url.rstrip("/").split(f"/{CITY}/")[-1])
            else:
                facet_tags.setdefault(slug, []).append(url.rstrip("/").split(f"/{CITY}/")[-1])

    directory = {
        "provider": "WorldCafeMap",
        "city": CITY,
        "directory_url": CITY_URL,
        "discovered_at": now_iso(),
        "city_total_reported": meta["total"],
        "hubs": [{k: v for k, v in info.items() if k != "venue_slugs"} for info in hub_rows.values()],
        "venues": [],
    }
    for v in venues:
        slug = v.get("slug")
        purl = canon_url(f"{CITY_URL}/{slug}")
        row = {
            "profile_url": purl, "slug": slug, "name": v.get("name"),
            "area_tags": sorted(set(area_tags.get(slug, []))),
            "facet_tags": sorted(set(facet_tags.get(slug, []))),
            "listing": v,
        }
        directory["venues"].append(row)
        con.execute(
            """INSERT INTO venues(profile_url, slug, name, listing_json, area_tags, facet_tags, status)
               VALUES (?,?,?,?,?,?, 'pending')
               ON CONFLICT(profile_url) DO UPDATE SET
                 name=excluded.name, listing_json=excluded.listing_json,
                 area_tags=excluded.area_tags, facet_tags=excluded.facet_tags""",
            (purl, slug, v.get("name"), json.dumps(v, ensure_ascii=False),
             json.dumps(row["area_tags"]), json.dumps(row["facet_tags"])))
    con.commit()
    with open(os.path.join(RAW, "directory.json"), "w", encoding="utf-8") as f:
        json.dump(directory, f, ensure_ascii=False, indent=1)

    meta_out = {"venues": len(directory["venues"]), "hubs": len(hub_rows),
                "seconds": round(time.time() - t0, 1)}
    run_end(con, rid, meta_out)
    log(f"discover done: {meta_out}")


# ---------------------------------------------------------------- extraction
STOP = {"flag": False}


def _sigint(signum, frame):
    STOP["flag"] = True
    log("SIGINT received — finishing current venue, state is already flushed")


def queue(con, area=None, retry_failed=False):
    if retry_failed:
        rows = con.execute("SELECT profile_url, slug, listing_json FROM venues WHERE status='failed'").fetchall()
    elif area:
        rows = con.execute("SELECT profile_url, slug, listing_json FROM venues").fetchall()
        rows = [r for r in rows
                if area in json.loads(con.execute(
                    "SELECT area_tags FROM venues WHERE profile_url=?", (r[0],)).fetchone()[0] or "[]")]
    else:
        rows = con.execute(
            "SELECT profile_url, slug, listing_json FROM venues WHERE status IN ('pending')").fetchall()
    return rows


def extract(con, area=None, retry_failed=False):
    signal.signal(signal.SIGINT, _sigint)
    if hasattr(signal, "SIGBREAK"):  # Windows: CTRL_BREAK from a process group / taskkill
        signal.signal(signal.SIGBREAK, _sigint)
    rid = run_start(con, "extract")
    t0 = time.time()
    rows = queue(con, area=area, retry_failed=retry_failed)
    log(f"extract: {len(rows)} venue(s) queued (area={area}, retry_failed={retry_failed})")
    ok = fail = skipped = 0
    for i, (purl, slug, listing_json) in enumerate(rows, 1):
        if STOP["flag"]:
            log("  stopping early")
            break
        listing = json.loads(listing_json)
        html_path = os.path.join(PROFILE_DIR, f"{slug}.html")
        json_path = os.path.join(PROFILE_DIR, f"{slug}.json")
        if os.path.exists(json_path) and os.path.exists(html_path) \
                and con.execute("SELECT status FROM venues WHERE profile_url=?", (purl,)).fetchone()[0] in ("parsed", "fetched"):
            skipped += 1
            continue
        attempts = con.execute("SELECT attempts FROM venues WHERE profile_url=?", (purl,)).fetchone()[0] or 0
        con.execute("UPDATE venues SET attempts=?, status='fetching' WHERE profile_url=?", (attempts + 1, purl))
        con.commit()
        status, html, err = fetch(purl)
        if status != 200 or not html:
            con.execute("UPDATE venues SET status='failed', http_status=?, error=? WHERE profile_url=?",
                        (status, err, purl))
            con.commit()
            fail += 1
            log(f"  [{i}/{len(rows)}] FAIL {status} {slug} :: {err}")
            polite_sleep()
            continue
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html)
        con.execute("UPDATE venues SET status='fetched', http_status=?, bytes=?, fetched_at=? WHERE profile_url=?",
                    (status, len(html), now_iso(), purl))
        con.commit()  # crash-safe: html on disk + status flushed before parsing
        try:
            rec = parse_profile(html, purl, listing)
            rec["id"] = None
            rec["source"]["extracted_at"] = now_iso()
            rec["source"]["missing_fields"] = missing_fields(rec)
            rec["source"]["extraction_status"] = "parsed"
            rec["location"]["discovered_areas"] = json.loads(
                con.execute("SELECT area_tags FROM venues WHERE profile_url=?", (purl,)).fetchone()[0] or "[]")
            rec["_extras"]["facet_tags"] = json.loads(
                con.execute("SELECT facet_tags FROM venues WHERE profile_url=?", (purl,)).fetchone()[0] or "[]")
            with open(json_path, "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=1)
            con.execute("UPDATE venues SET status='parsed', parsed=1, error=NULL WHERE profile_url=?", (purl,))
            con.commit()
            ok += 1
            if ok % 20 == 0:
                log(f"  progress {i}/{len(rows)} — parsed={ok} failed={fail} skipped={skipped}")
        except Exception as e:
            con.execute("UPDATE venues SET status='failed', error=? WHERE profile_url=?",
                        (f"parse: {type(e).__name__}: {e}", purl))
            con.commit()
            fail += 1
            log(f"  [{i}/{len(rows)}] PARSE-FAIL {slug} :: {e}")
        polite_sleep()

    meta_out = {"queued": len(rows), "parsed": ok, "failed": fail, "skipped_cached": skipped,
                "seconds": round(time.time() - t0, 1), "interrupted": STOP["flag"]}
    run_end(con, rid, meta_out)
    log(f"extract done: {meta_out}")


def status(con):
    rows = con.execute("SELECT status, COUNT(*) FROM venues GROUP BY status").fetchall()
    log("queue status: " + ", ".join(f"{s}={n}" for s, n in rows))
    tot = con.execute("SELECT COUNT(*) FROM venues").fetchone()[0]
    log(f"total venues: {tot}")
    for r in con.execute("SELECT phase, started, finished, meta FROM runs ORDER BY id DESC LIMIT 5"):
        log(f"  run {r[0]:9s} {r[2] or 'running'} {r[3] or ''}")


# ---------------------------------------------------------------- cli
def main(argv=None):
    ap = argparse.ArgumentParser(description="Jakarta Coffee Atlas pipeline (WorldCafeMap)")
    ap.add_argument("--discover", action="store_true", help="build/update hubs + venue queue")
    ap.add_argument("--all", action="store_true", help="scrape every queued venue")
    ap.add_argument("--area", help="scrape only venues tagged to this area hub slug")
    ap.add_argument("--retry-failed", action="store_true", help="retry only failed venues")
    ap.add_argument("--normalize", action="store_true", help="re-parse cache -> normalized + reports")
    ap.add_argument("--status", action="store_true", help="print queue status")
    ap.add_argument("--city", help="city slug (default jakarta)")
    args = ap.parse_args(argv)

    if args.city:
        global CITY, CITY_URL, RAW, PROFILE_DIR
        CITY = args.city
        CITY_URL = f"{BASE}/en/indonesia/{CITY}"
        RAW = os.path.join(DATA, "raw", "worldcafemap", CITY)
        PROFILE_DIR = os.path.join(RAW, "profiles")

    con = db()
    did = False
    if args.discover:
        discover(con); did = True
    if args.all or args.area or args.retry_failed:
        extract(con, area=args.area, retry_failed=args.retry_failed); did = True
    if args.status:
        status(con); did = True
    if args.normalize:
        import subprocess
        env = dict(os.environ)
        cmd = [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "normalize.py")]
        subprocess.run(cmd, check=True, env=env); did = True
    if not did:
        ap.print_help()
    con.close()


if __name__ == "__main__":
    main()
