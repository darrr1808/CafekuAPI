"""WorldCafeMap profile extractor — parses cached HTML into the Jakarta Coffee Atlas schema.

Source strategy (verified in recon):
  * JSON-LD CafeOrCoffeeShop  -> name, address, phone, geo, sameAs, aggregateRating, images
  * BreadcrumbList            -> venue_type + category URL
  * RSC flight stream         -> rating histogram 5..1, popular_times_by_days
  * SSR text sections         -> About description, In context, Amenities, Details, customers mention/say
Nothing here invents values: every field is either parsed from the page or left null/[].
"""
from __future__ import annotations
import json
import re
from urllib.parse import urlparse, urlunparse

from bs4 import BeautifulSoup

DAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
SOCIAL_HOSTS = {
    "instagram": ("instagram.com",),
    "facebook": ("facebook.com", "fb.com"),
    "tiktok": ("tiktok.com",),
    "youtube": ("youtube.com", "youtu.be"),
}

AMENITY_NORMALIZE = {
    "free wi-fi": "wifi", "wifi": "wifi", "wi-fi": "wifi",
    "outdoor seating": "outdoor_seating", "wheelchair access": "wheelchair",
    "takes reservations": "reservations", "reservations": "reservations",
    "serves alcohol": "alcohol", "live music": "live_music",
    "air conditioning": "air_conditioning", "air-con": "air_conditioning",
    "laptop friendly": "laptop_friendly", "plant milk available": "plant_milk",
    "roasts on-site": "roasts_on_site", "drive-through": "drive_through",
    "takeaway": "takeaway", "delivery": "delivery", "parking": "parking",
    "breakfast": "breakfast", "brunch": "brunch", "family": "family",
    "bar": "bar",
}

NON_COFFEE_TYPES = ("tea house", "bubble tea", "restaurant", "bakery", "food court", "convenience")


def canon_url(url: str) -> str:
    if not url:
        return ""
    p = urlparse(url if url.startswith("http") else "https://worldcafemap.com" + url)
    host = p.netloc.lower().replace("www.", "")
    path = re.sub(r"/+$", "", p.path).lower()
    return urlunparse(("https", host, path, "", "", ""))


def flight_stream(html: str) -> str:
    parts = re.findall(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', html, re.S)
    out = []
    for p in parts:
        try:
            out.append(json.loads(p))
        except Exception:
            pass
    return "".join(out)


def _ld_blocks(soup):
    out = []
    for s in soup.find_all("script", type="application/ld+json"):
        try:
            d = json.loads(s.string or "")
        except Exception:
            continue
        if isinstance(d, dict):
            out.append(d)
    return out


def _pick_venue_ld(soup):
    for d in _ld_blocks(soup):
        t = d.get("@type")
        if t in ("CafeOrCoffeeShop", "Restaurant", "LocalBusiness", "CoffeeShop"):
            return d
        if isinstance(t, list) and any(x in ("CafeOrCoffeeShop", "Restaurant") for x in t):
            return d
    return {}


def _pick_breadcrumb(soup):
    for d in _ld_blocks(soup):
        if d.get("@type") == "BreadcrumbList":
            return d
    return {}


def _section_text(soup, heading: str, maxlen: int = 600):
    for h in soup.find_all(["h2", "h3"]):
        if h.get_text(" ", strip=True).lower() == heading.lower():
            par = h.find_parent(["section", "div"])
            if par:
                return par.get_text(" ", strip=True)[len(heading):].strip()[:maxlen]
    return None


def _chips(soup, heading: str):
    for h in soup.find_all("h2"):
        if h.get_text(" ", strip=True).lower() == heading.lower():
            par = h.find_parent(["section", "div"])
            if not par:
                continue
            return [s.get_text(" ", strip=True) for s in par.find_all("span") if s.get_text(strip=True)]
    return []


def _details_rows(soup):
    rows = {}
    for dl in soup.find_all("dl"):
        for div in dl.find_all("div", recursive=False):
            dt, dd = div.find("dt"), div.find("dd")
            if dt and dd:
                rows[dt.get_text(" ", strip=True)] = dd.get_text(" ", strip=True)
    return rows


def parse_histogram(stream: str):
    """5..1 star counts straight from the RSC rating-histogram element tree."""
    dist = {}
    for m in re.finditer(
        r'"div","([1-5])",\{"className":"flex items-center gap-2 text-sm".*?width":"([\d.]+)%"'
        r'.*?tabular-nums","children":(\d+)', stream, re.S):
        stars, pct, count = m.group(1), float(m.group(2)), int(m.group(3))
        dist[stars] = count
    return {k: dist.get(k) for k in ("5", "4", "3", "2", "1")}


def parse_popular_times(stream: str):
    m = re.search(r'"popular_times_by_days":\{', stream)
    if not m:
        return None
    dec = json.JSONDecoder()
    try:
        obj, _ = dec.raw_decode(stream, m.end() - 1)
    except Exception:
        return None
    return obj if isinstance(obj, dict) else None


def _busiest_quietest(pt_by_day):
    """Mean popular_index per day, plus the peak hour on the busiest day."""
    if not pt_by_day:
        return None
    means = {}
    for day, slots in pt_by_day.items():
        if not isinstance(slots, list):
            continue
        vals = [s.get("popular_index") for s in slots if isinstance(s, dict) and s.get("popular_index") is not None]
        if vals:
            means[day.lower()] = (sum(vals) / len(vals), slots)
    if not means:
        return None
    busiest_day = max(means, key=lambda d: means[d][0])
    quietest_day = min(means, key=lambda d: means[d][0])
    slots = means[busiest_day][1]
    peak = max((s for s in slots if s.get("popular_index") is not None),
               key=lambda s: s["popular_index"], default=None)
    period = None
    if peak:
        hr = (peak.get("time") or {}).get("hour")
        if hr is not None:
            period = f"{hr:02d}:00-{(hr + 1) % 24:02d}:00"
    return {"busiest_day": busiest_day, "quietest_day": quietest_day, "busiest_period": period}


def _parse_address_admin(addr: str):
    """Fallback extraction of administrative names straight from the address string on the page."""
    out = {"kecamatan": None, "kelurahan": None, "admin_city": None}
    if not addr:
        return out
    m = re.search(r"Kec(?:amatan)?\.?\s+([A-Za-z .']+?)(?:,|$)", addr)
    if m:
        out["kecamatan"] = "Kecamatan " + m.group(1).strip()
    m = re.search(r"Kota (Jakarta (?:Pusat|Selatan|Barat|Timur|Utara))", addr)
    if m:
        out["admin_city"] = m.group(1)
    else:
        m = re.search(r"\b(Central|South|North|West|East) Jakarta\b", addr)
        mapping = {"central": "Jakarta Pusat", "south": "Jakarta Selatan", "north": "Jakarta Utara",
                   "west": "Jakarta Barat", "east": "Jakarta Timur"}
        if m:
            out["admin_city"] = mapping[m.group(1).lower()]
    return out


def _parse_about(about: str):
    """Pull structured bits out of the AI-written About paragraph (source text, not inference)."""
    out = {"venue_type": None, "neighborhood": None, "kecamatan": None, "quietest_day": None, "hours_note": None}
    if not about:
        return out
    m = re.search(r"is (?:a|an) ([A-Za-z &]+?) (?:located )?in ([^,.]+), (Kecamatan [^,]+), Jakarta", about)
    if m:
        out["venue_type"] = m.group(1).strip()
        out["neighborhood"] = m.group(2).strip()
        out["kecamatan"] = m.group(3).strip()
    else:
        m2 = re.search(r"is (?:a|an) ([A-Za-z &]+?) (?:based )?in Jakarta", about)
        if m2:
            out["venue_type"] = m2.group(1).strip()
        # "located in Kebon Melati, Jakarta" -> kelurahan known, kecamatan not stated
        m3 = re.search(r"is (?:a|an) [A-Za-z &]+? located in ([^,.]+), Jakarta", about)
        if m3:
            out["neighborhood"] = m3.group(1).strip()
    q = re.search(r"quieter visit[^.]*?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)", about)
    if q:
        out["quietest_day"] = q.group(1).lower()
    h = re.search(r"(?:open|until)\D{0,12}(\d{1,2}:\d{2})", about)
    if h:
        out["hours_note"] = h.group(1)
    return out


def _parse_context(ctx: str):
    out = {"comparison_group_size": None, "nearest_landmark": None, "landmark_distance_m": None,
           "walking_time_minutes": None, "specialty_within_500m": None}
    if not ctx:
        return out
    m = re.search(r"compared with (\d+) caf[eé]s in ([A-Za-z ]+) with (\d+) or more ratings", ctx)
    if m:
        out["comparison_group_size"] = int(m.group(1))
    m = re.search(r"About (\d+) min walk from ([^(]+)\((\d+) m", ctx)
    if m:
        out["walking_time_minutes"] = int(m.group(1))
        out["nearest_landmark"] = m.group(2).strip()
        out["landmark_distance_m"] = int(m.group(3))
    m = re.search(r"None of the other (\d+) specialty caf[eé]s.*within (\d+) ?m", ctx)
    if m:
        out["specialty_within_500m"] = 0
    else:
        m = re.search(r"(\d+) of the other (\d+) specialty caf[eé]s.*within (\d+) ?m", ctx)
        if m:
            out["specialty_within_500m"] = int(m.group(1))
    return out


def _parse_customers(soup):
    """'What customers mention' theme bars + 'What customers say' summary."""
    themes = []
    for h in soup.find_all("h2"):
        if h.get_text(" ", strip=True).lower() == "what customers mention":
            par = h.find_parent(["section", "div"])
            for li in par.find_all("li") if par else []:
                spans = [s.get_text(" ", strip=True) for s in li.find_all("span")]
                if len(spans) >= 2 and spans[0]:
                    try:
                        themes.append({"theme": spans[0], "mentions": int(spans[1])})
                    except ValueError:
                        pass
    say = _section_text(soup, "What customers say", 400)
    busiest_day = busiest_period = None
    if say:
        m = re.search(r"busiest on (\w+) in the (morning|afternoon|evening|night)", say, re.I)
        if m:
            busiest_day, busiest_period = m.group(1).lower(), m.group(2).lower()
    return themes, say, busiest_day, busiest_period


def _socials(urls):
    out = {"website": None, "instagram": None, "facebook": None, "tiktok": None, "youtube": None}
    for u in urls:
        if not u:
            continue
        host = urlparse(u).netloc.lower().replace("www.", "")
        matched = False
        for key, hosts in SOCIAL_HOSTS.items():
            if any(h in host for h in hosts):
                # only real profile links, never bare instagram.com
                path = urlparse(u).path.strip("/")
                if path and out[key] is None:
                    out[key] = u
                matched = True
                break
        if not matched and host and out["website"] is None:
            out["website"] = u
    return out


def parse_profile(html: str, profile_url: str, listing: dict | None = None) -> dict:
    listing = listing or {}
    soup = BeautifulSoup(html, "lxml")
    stream = flight_stream(html)
    ld = _pick_venue_ld(soup)
    bc = _pick_breadcrumb(soup)
    errors = []

    about = _section_text(soup, "About", 700) or ""
    ctx = _section_text(soup, "In context", 400) or ""
    about_bits = _parse_about(about)
    context_bits = _parse_context(ctx)
    rows = _details_rows(soup)
    admin = _parse_address_admin((ld.get("address") or {}).get("streetAddress") or "")
    amenities_raw = [c for c in _chips(soup, "Amenities")]
    dietary_raw = [c for c in _chips(soup, "Dietary options")]
    themes, say, say_day, say_period = _parse_customers(soup)

    addr = ld.get("address") or {}
    street = (addr.get("streetAddress") or "").strip() or rows.get("Address") or None

    cat_name = None
    cat_url = None
    items = bc.get("itemListElement") or []
    for it in items:
        item_url = it.get("item") or ""
        if "/jakarta/" in item_url and item_url.rstrip("/") != canon_url(profile_url):
            cat_name, cat_url = it.get("name"), item_url
    if items:
        cat_name = items[-2].get("name") if len(items) >= 2 else cat_name
        cat_url = items[-2].get("item") if len(items) >= 2 else cat_url

    same_as = [u for u in (ld.get("sameAs") or []) if isinstance(u, str)]
    socials = _socials(same_as)
    wa = ld.get("acceptsReservations") or ""
    whatsapp = wa if "wa.me" in wa or "whatsapp" in wa.lower() else None
    email = None
    for a in soup.find_all("a", href=True):
        if a["href"].lower().startswith("mailto:"):
            email = a["href"].split(":", 1)[1].split("?")[0]
            break

    agg = ld.get("aggregateRating") or {}
    hist = parse_histogram(stream)
    hist_sum = sum(v for v in hist.values() if isinstance(v, int)) if any(hist.values()) else None
    review_count = agg.get("reviewCount")
    if review_count is None and listing.get("ratingCount") is not None:
        review_count = listing.get("ratingCount")
    rating_avg = agg.get("ratingValue", listing.get("rating"))

    dist_matches = None
    if hist_sum is not None and review_count:
        dist_matches = (hist_sum == int(review_count))

    pt = parse_popular_times(stream)
    pt_stats = _busiest_quietest(pt) or {}

    geo = ld.get("geo") or {}
    lat = geo.get("latitude", listing.get("lat"))
    lng = geo.get("longitude", listing.get("lng"))

    similar = []
    for h in soup.find_all("h2"):
        if h.get_text(" ", strip=True).lower() == "similar coffee shops":
            sec = h.find_parent(["section", "div"])
            for a in sec.find_all("a", href=True) if sec else []:
                if "/jakarta/" not in a["href"]:
                    continue
                nm = a.find(class_=re.compile("font-display|font-semibold"))
                if nm:
                    name = nm.get_text(" ", strip=True)
                else:
                    name = re.split(r"★", a.get_text(" ", strip=True))[0].strip() or None
                similar.append({"name": name, "profile_url": canon_url(a["href"])})

    # opening hours: only what the source exposes (listing day->range map)
    hours = {}
    oh = listing.get("openingHours")
    if isinstance(oh, dict):
        for k in DAY_ORDER:
            key3 = k[:3]
            if oh.get(key3):
                hours[k] = oh[key3]
    elif isinstance(oh, str) and oh.strip():
        hours["raw"] = oh.strip()

    venue_type = cat_name or about_bits["venue_type"]
    dtype = (venue_type or "").lower()
    coffee_relevance = "relevant"
    exclusion_reason = None
    if any(t in dtype for t in NON_COFFEE_TYPES):
        coffee_relevance = "needs_review"
        exclusion_reason = f"non-coffee category on source: {venue_type}"
    if not ld.get("name"):
        coffee_relevance = "needs_review"
        exclusion_reason = exclusion_reason or "name missing on profile page"

    rec = {
        "identity": {
            "name": ld.get("name"),
            "brand_name": (ld.get("brand") or {}).get("name") if isinstance(ld.get("brand"), dict) else None,
            "branch_name": None,
            "venue_type": venue_type,
            "categories": [c for c in {cat_name, ld.get("servesCuisine")} if c] or [],
            "specialty_coffee": listing.get("specialty"),
            "chain": rows.get("Chain"),
            "description": about or None,
            "known_for": [],
        },
        "location": {
            "country": "Indonesia",
            "province": "DKI Jakarta",
            "city": "Jakarta",
            "district": about_bits["kecamatan"] or admin["kecamatan"],
            "neighborhood": about_bits["neighborhood"] or admin["kelurahan"],
            "discovered_areas": [],
            "address": street,
            "postal_code": addr.get("postalCode"),
            "latitude": lat,
            "longitude": lng,
            "nearest_landmark": context_bits["nearest_landmark"],
            "landmark_distance_m": context_bits["landmark_distance_m"],
            "walking_time_minutes": context_bits["walking_time_minutes"],
        },
        "contact": {
            "phone": ld.get("telephone") or rows.get("Phone"),
            "website": socials["website"],
            "instagram": socials["instagram"],
            "facebook": socials["facebook"],
            "tiktok": socials["tiktok"],
            "youtube": socials["youtube"],
            "whatsapp": whatsapp,
            "email": email,
        },
        "rating": {
            "average": rating_avg,
            "review_count": review_count,
            "distribution": hist if any(hist.values()) else {"5": None, "4": None, "3": None, "2": None, "1": None},
            "distribution_matches_total": dist_matches,
            "percentile": None,
            "comparison_group_size": context_bits["comparison_group_size"],
        },
        "coffee_profile": {
            "known_for": [],
            "signature_drinks": [],
            "brewing_methods": [],
            "roasting_information": [a for a in amenities_raw if "roast" in a.lower()],
            "features": [AMENITY_NORMALIZE.get(a.lower(), a.lower().replace(" ", "_")) for a in amenities_raw],
        },
        "amenities": amenities_raw,
        "opening_hours": hours,
        "customer_insights": {
            "themes": themes,
            "busiest_day": say_day or pt_stats.get("busiest_day"),
            "busiest_period": say_period or pt_stats.get("busiest_period"),
            "quietest_day": about_bits["quietest_day"] or pt_stats.get("quietest_day"),
            "quietest_period": None,
            "popular_times": pt or [],
        },
        "geographic_context": {
            "nearby_landmarks": [context_bits["nearest_landmark"]] if context_bits["nearest_landmark"] else [],
            "nearby_specialty_coffee_shops": context_bits["specialty_within_500m"],
            "similar_venues": similar,
        },
        "classification": {
            "coffee_relevance": coffee_relevance,
            "verification_status": "needs_review" if coffee_relevance == "needs_review" else "verified",
            "exclusion_reason": exclusion_reason,
        },
        "source": {
            "provider": "WorldCafeMap",
            "directory_url": "https://worldcafemap.com/en/indonesia/jakarta",
            "profile_url": canon_url(profile_url),
            "extracted_at": None,
            "source_last_updated": None,
            "extraction_status": "parsed",
            "missing_fields": [],
            "extraction_errors": errors,
        },
        "_extras": {
            "category_url": cat_url,
            "dietary_raw": dietary_raw,
            "customers_say": say,
            "admin_city": admin["admin_city"],
            "hours_note": about_bits["hours_note"],
            "listing_id": listing.get("id"),
            "images": ld.get("image") or [],
        },
    }
    return rec


def missing_fields(rec: dict) -> list:
    """Collect dotted paths whose value is None/[]/{} — used for completeness + needs_review."""
    out = []

    def walk(prefix, val):
        if isinstance(val, dict):
            for k, v in val.items():
                walk(f"{prefix}.{k}" if prefix else k, v)
        elif isinstance(val, list):
            if not val and prefix not in ("identity.known_for", "source.extraction_errors", "location.discovered_areas"):
                out.append(prefix)
        elif val is None:
            out.append(prefix)

    for k in ("identity", "location", "contact", "rating", "coffee_profile", "opening_hours",
              "customer_insights", "geographic_context"):
        walk(k, rec.get(k))
    return out
