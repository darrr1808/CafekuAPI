"""Normalize + dedupe + classify + validate + report (zero network, reads local cache only)."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import unicodedata
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wcm_extract import parse_profile, missing_fields  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CITY = os.environ.get("ATLAS_CITY", "jakarta")
DATA = os.path.join(ROOT, "data")
RAW = os.path.join(DATA, "raw", "worldcafemap", CITY)
PROFILE_DIR = os.path.join(RAW, "profiles")
REPORTS = os.path.join(DATA, "reports")
NORMALIZED = os.path.join(DATA, "normalized")
DB_PATH = os.path.join(DATA, "state.db")
JKT_TZ = timezone(timedelta(hours=7))

EXCLUDE_NAME_RE = re.compile(r"^(circle k|indomaret|alfamart|7-?eleven|familymart|lawson)\b", re.I)
GENERIC_FOOD_RE = re.compile(r"^(berbagai macam makanan|various foods?|makanan)$", re.I)
TEA_RE = re.compile(r"\b(bubble tea|boba|tea house|teahouse)\b", re.I)

CORE_METADATA = ["identity.name", "location.latitude", "location.longitude", "identity.venue_type", "location.address"]

COMPLETENESS_FIELDS = [
    "identity.name", "identity.brand_name", "identity.branch_name", "identity.venue_type",
    "identity.specialty_coffee", "identity.chain", "identity.description",
    "location.district", "location.neighborhood", "location.address", "location.postal_code",
    "location.latitude", "location.longitude", "location.nearest_landmark",
    "location.landmark_distance_m", "location.walking_time_minutes",
    "contact.phone", "contact.website", "contact.instagram", "contact.facebook",
    "contact.whatsapp", "contact.email",
    "rating.average", "rating.review_count", "rating.distribution.5", "rating.percentile",
    "coffee_profile.features", "amenities", "opening_hours",
    "customer_insights.themes", "customer_insights.busiest_day", "customer_insights.popular_times",
    "geographic_context.nearby_landmarks", "geographic_context.similar_venues",
]


def now_iso():
    return datetime.now(JKT_TZ).isoformat(timespec="seconds")


def get_path(rec, path):
    cur = rec
    for part in path.split("."):
        if isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
        if cur is None:
            return None
    return cur


def norm_text(s: str) -> str:
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9 ]+", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def norm_addr(s: str) -> str:
    """Address normalizer for the secondary duplicate check."""
    s = norm_text(s)
    s = re.sub(r"\b(rt|rw)\b\s*\d+", " ", s)
    s = re.sub(r"\bno\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def haversine_m(a, b):
    import math
    lat1, lon1 = a
    lat2, lon2 = b
    if None in (lat1, lon1, lat2, lon2):
        return None
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(h ** 0.5)


# ------------------------------------------------------------------ validation
def valid_url(u, expect_host=None):
    if not isinstance(u, str) or not u.strip():
        return False, "empty"
    p = urlparse(u)
    if p.scheme not in ("http", "https"):
        return False, "bad_scheme"
    if not p.netloc or "." not in p.netloc:
        return False, "bad_host"
    if " " in u:
        return False, "space_in_url"
    if expect_host and expect_host not in p.netloc.lower():
        return False, f"unexpected_host:{p.netloc}"
    return True, None


def valid_phone(p):
    if not p:
        return False, "missing"
    if "*" in p:
        return False, "masked_digits"
    digits = re.sub(r"\D", "", p)
    if len(digits) < 7:
        return False, "too_few_digits"
    if len(digits) > 15:
        return False, "too_many_digits"
    if not re.match(r"^[\+\(\d][\d\s\-\(\)\.]+$", p.strip()):
        return False, "bad_charset"
    return True, None


JKT_BBOX = (-6.45, -6.05, 106.60, 107.05)  # lat_min, lat_max, lng_min, lng_max


def validate_record(rec):
    """Return list of {code, field, value, severity} findings."""
    out = []
    name = get_path(rec, "identity.name")
    if not name or not str(name).strip():
        out.append({"code": "missing_name", "field": "identity.name", "value": name, "severity": "high"})

    r = rec.get("rating") or {}
    avg, cnt, dist = r.get("average"), r.get("review_count"), r.get("distribution") or {}
    if avg is not None:
        if not isinstance(avg, (int, float)) or not (0 < avg <= 5):
            out.append({"code": "invalid_rating", "field": "rating.average", "value": avg, "severity": "high"})
    if cnt is not None:
        if not isinstance(cnt, int) or isinstance(cnt, bool) or cnt < 0:
            out.append({"code": "invalid_review_count", "field": "rating.review_count", "value": cnt, "severity": "high"})
    for k, v in dist.items():
        if v is not None and (not isinstance(v, int) or v < 0):
            out.append({"code": "invalid_distribution_value", "field": f"rating.distribution.{k}", "value": v, "severity": "high"})
    dvals = [v for v in dist.values() if isinstance(v, int)]
    if dvals and cnt:
        if sum(dvals) != cnt:
            out.append({"code": "distribution_mismatch", "field": "rating.distribution",
                        "value": {"sum": sum(dvals), "review_count": cnt}, "severity": "medium"})

    lat, lng = get_path(rec, "location.latitude"), get_path(rec, "location.longitude")
    if lat is None or lng is None:
        out.append({"code": "missing_coordinates", "field": "location.latitude/longitude", "value": None, "severity": "high"})
    else:
        if not (-90 <= lat <= 90) or not (-180 <= lng <= 180):
            out.append({"code": "invalid_coordinates", "field": "location.latitude/longitude",
                        "value": [lat, lng], "severity": "high"})
        elif lat == 0 and lng == 0:
            out.append({"code": "null_island_coordinates", "field": "location.latitude/longitude", "value": [lat, lng], "severity": "high"})
        elif not (JKT_BBOX[0] <= lat <= JKT_BBOX[1] and JKT_BBOX[2] <= lng <= JKT_BBOX[3]):
            out.append({"code": "coordinates_outside_jakarta_bbox", "field": "location.latitude/longitude",
                        "value": [lat, lng], "severity": "medium"})

    ok, why = valid_url(get_path(rec, "source.profile_url"), "worldcafemap.com")
    if not ok:
        out.append({"code": "invalid_profile_url", "field": "source.profile_url",
                    "value": get_path(rec, "source.profile_url"), "severity": "high"})
    for f in ("contact.website", "contact.instagram", "contact.facebook", "contact.tiktok", "contact.youtube"):
        v = get_path(rec, f)
        if v:
            ok, why = valid_url(v)
            if not ok:
                out.append({"code": "invalid_social_url", "field": f, "value": v, "severity": "medium"})

    ph = get_path(rec, "contact.phone")
    if ph:
        ok, why = valid_phone(ph)
        if not ok:
            out.append({"code": "invalid_phone", "field": "contact.phone", "value": ph, "severity": "medium"})

    missing_core = [f for f in CORE_METADATA if not get_path(rec, f)]
    if missing_core:
        # address-only gaps are recorded but do not escalate the record: the source itself
        # leaves 63/194 Jakarta addresses empty (unavailable data, not a defect of the extraction)
        soft = missing_core == ["location.address"]
        out.append({"code": "missing_metadata", "field": ",".join(missing_core), "value": None,
                    "severity": "low" if soft else "medium"})
    return out


# ------------------------------------------------------------------ classification
def classify(rec):
    name = get_path(rec, "identity.name") or ""
    vtype = (get_path(rec, "identity.venue_type") or "")
    facets = (rec.get("_extras") or {}).get("facet_tags") or []
    areas = get_path(rec, "location.discovered_areas") or []
    reasons = []

    if EXCLUDE_NAME_RE.match(name.strip()):
        return "excluded", "convenience store, not a coffee venue"
    if GENERIC_FOOD_RE.match(name.strip()):
        return "excluded", "generic food listing without coffee identity"

    if any(t.startswith("tea-houses") for t in facets) or TEA_RE.search(vtype) or TEA_RE.search(name):
        reasons.append("listed under Tea Houses & Bubble Tea")
    if re.search(r"\b(bakery|restaurant)\b", vtype, re.I):
        reasons.append(f"source type is {vtype}")
    if any(t.startswith("area/") or t.startswith("near/") for t in areas) and not get_path(rec, "location.address"):
        pass
    if reasons:
        return "needs_review", "; ".join(reasons)
    return "relevant", None


# ------------------------------------------------------------------ dedupe
def dedupe(records):
    """Primary key = profile_url (merge silently). Secondary = normalized name + address:
    same name AND same address AND <=120 m apart -> flagged, not merged (branch safety)."""
    unique, duplicates = [], []
    seen_url, seen_name_addr = {}, {}
    for rec in records:
        purl = get_path(rec, "source.profile_url")
        if purl in seen_url:
            duplicates.append({"type": "identical_profile_url", "kept": seen_url[purl]["source"]["profile_url"],
                               "dropped": purl,
                               "names": [seen_url[purl]["identity"]["name"], rec["identity"]["name"]],
                               "action": "merged"})
            continue
        seen_url[purl] = rec
        unique.append(rec)

    for rec in unique:
        name_key = norm_text(get_path(rec, "identity.name") or "")
        if not name_key:
            continue
        addr_key = norm_addr(get_path(rec, "location.address") or "")
        prev, prev_addr = seen_name_addr.get(name_key, (None, None))
        if prev is None:
            seen_name_addr[name_key] = (rec, addr_key)
            continue
        d = haversine_m((get_path(prev, "location.latitude"), get_path(prev, "location.longitude")),
                        (get_path(rec, "location.latitude"), get_path(rec, "location.longitude")))
        same_address = bool(addr_key) and addr_key == prev_addr
        if same_address and (d is None or d <= 120):
            duplicates.append({
                "type": "same_normalized_name_and_address", "kept": prev["source"]["profile_url"],
                "dropped": None, "names": [prev["identity"]["name"], rec["identity"]["name"]],
                "address": addr_key, "distance_m": round(d, 1) if d else None,
                "action": "flagged_not_merged", "note": "both records kept; physical duplicate suspected"})
            rec["_duplicate_of"] = prev["source"]["profile_url"]
        else:
            duplicates.append({
                "type": "same_name_different_branch", "kept": prev["source"]["profile_url"],
                "dropped": None, "names": [prev["identity"]["name"], rec["identity"]["name"]],
                "address": [get_path(prev, "location.address"), get_path(rec, "location.address")],
                "distance_m": round(d, 1) if d else None, "action": "kept_separate",
                "note": "branches differ by address/coordinates - not merged"})
    return unique, duplicates


# ------------------------------------------------------------------ main
def main():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    os.makedirs(REPORTS, exist_ok=True)
    os.makedirs(NORMALIZED, exist_ok=True)

    rows = con.execute("SELECT * FROM venues ORDER BY profile_url").fetchall()
    directory_path = os.path.join(RAW, "directory.json")
    directory = json.load(open(directory_path, encoding="utf-8")) if os.path.exists(directory_path) else {}

    records, failed, duplicates, review = [], [], [], []
    seen_url, seen_name_addr = {}, {}

    for row in rows:
        slug = row["slug"]
        jpath = os.path.join(PROFILE_DIR, f"{slug}.json")
        hpath = os.path.join(PROFILE_DIR, f"{slug}.html")
        if row["status"] not in ("parsed", "fetched") or not (os.path.exists(jpath) or os.path.exists(hpath)):
            failed.append({"profile_url": row["profile_url"], "slug": slug, "name": row["name"],
                           "status": row["status"], "http_status": row["http_status"],
                           "error": row["error"], "attempts": row["attempts"]})
            continue
        listing = json.loads(row["listing_json"] or "{}")
        if os.path.exists(hpath):
            # zero-network re-parse from the raw cache (parser upgrades apply without refetching)
            rec = parse_profile(open(hpath, encoding="utf-8").read(), row["profile_url"], listing)
            rec["source"]["extracted_at"] = row["fetched_at"]
            rec["source"]["missing_fields"] = missing_fields(rec)
            with open(jpath, "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=1)
        else:
            rec = json.load(open(jpath, encoding="utf-8"))
        rec.setdefault("_extras", {})
        rec["_extras"]["facet_tags"] = json.loads(row["facet_tags"] or "[]")
        rec["location"]["discovered_areas"] = json.loads(row["area_tags"] or "[]")
        records.append(rec)

    # ---- dedupe: primary key profile_url, then normalized name + address
    unique, duplicates = dedupe(records)

    # ---- classification + validation + ids
    unique.sort(key=lambda r: r["source"]["profile_url"])
    findings_by_id = {}
    for i, rec in enumerate(unique, 1):
        rec["id"] = f"jkt-{i:06d}"
        rel, reason = classify(rec)
        findings = validate_record(rec)
        high = [f for f in findings if f["severity"] == "high"]
        rec["classification"]["coffee_relevance"] = rel
        rec["classification"]["exclusion_reason"] = reason
        if rel == "excluded":
            rec["classification"]["verification_status"] = "excluded"
        elif rel == "needs_review" or high or rec.get("_duplicate_of"):
            rec["classification"]["verification_status"] = "needs_review"
        else:
            rec["classification"]["verification_status"] = "verified"
        rec["source"]["missing_fields"] = sorted(set(rec["source"].get("missing_fields") or []))
        findings_by_id[rec["id"]] = findings

    # ---- percentile inside the "25+ ratings" comparison group (derived, documented)
    grp = [r for r in unique if isinstance(get_path(r, "rating.review_count"), int)
           and get_path(r, "rating.review_count") >= 25 and get_path(r, "rating.average") is not None]
    grp_sorted = sorted(grp, key=lambda r: r["rating"]["average"])
    for rec in unique:
        if rec in grp and len(grp) > 1:
            idx = grp_sorted.index(rec)
            rec["rating"]["percentile"] = round(100 * idx / (len(grp) - 1), 1)
            if rec["rating"].get("comparison_group_size") is None:
                rec["rating"]["comparison_group_size"] = len(grp)

    # ---- write normalized output
    out_path = os.path.join(NORMALIZED, f"{CITY}-coffee-shops.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(unique, f, ensure_ascii=False, indent=1)

    # ---- needs-review register: every non-verified record + every record with any finding
    for rec in unique:
        findings = findings_by_id.get(rec["id"], [])
        status = rec["classification"]["verification_status"]
        if status == "verified" and not findings:
            continue
        review.append({
            "id": rec["id"], "name": rec["identity"]["name"],
            "profile_url": rec["source"]["profile_url"],
            "verification_status": status,
            "coffee_relevance": rec["classification"]["coffee_relevance"],
            "exclusion_reason": rec["classification"]["exclusion_reason"],
            "duplicate_of": rec.get("_duplicate_of"),
            "findings": findings,
            "missing_fields_count": len(rec["source"]["missing_fields"]),
        })
    review.sort(key=lambda x: (x["verification_status"], x["id"]))

    # ---- summaries
    relevant = [r for r in unique if r["classification"]["coffee_relevance"] == "relevant"]
    needs = [r for r in unique if r["classification"]["coffee_relevance"] == "needs_review"]
    excluded = [r for r in unique if r["classification"]["coffee_relevance"] == "excluded"]

    completeness = {}
    for fpath in COMPLETENESS_FIELDS:
        have = sum(1 for r in unique if get_path(r, fpath) not in (None, [], {}, ""))
        completeness[fpath] = {"populated": have, "total": len(unique),
                               "percent": round(100 * have / len(unique), 1) if unique else 0.0}

    by_area, by_admin, by_district = {}, {}, {}
    by_facet = {}
    for r in unique:
        for a in r["location"].get("discovered_areas") or []:
            by_area[a] = by_area.get(a, 0) + 1
        for f in (r.get("_extras") or {}).get("facet_tags") or []:
            by_facet[f] = by_facet.get(f, 0) + 1
        admin = (r.get("_extras") or {}).get("admin_city") or "unknown/not stated"
        by_admin[admin] = by_admin.get(admin, 0) + 1
        d = r["location"].get("district") or "unknown/not stated"
        by_district[d] = by_district.get(d, 0) + 1

    finding_codes, finding_sev = {}, {}
    for rid, fs in findings_by_id.items():
        for f in fs:
            finding_codes[f["code"]] = finding_codes.get(f["code"], 0) + 1
            finding_sev[f["severity"]] = finding_sev.get(f["severity"], 0) + 1

    runs = [dict(r) for r in con.execute("SELECT phase, started, finished, meta FROM runs ORDER BY id")]
    durations, run_log = {}, []
    for r in runs:
        try:
            m = json.loads(r["meta"] or "{}")
        except Exception:
            m = {}
        secs = m.get("seconds", 0)
        if not secs:
            continue  # idle control runs (status checks, 0-venue passes)
        durations[r["phase"]] = round(durations.get(r["phase"], 0) + secs, 1)
        run_log.append({"phase": r["phase"], "started": r["started"], "finished": r["finished"],
                        "seconds": secs, "parsed": m.get("parsed"), "failed": m.get("failed"),
                        "interrupted": m.get("interrupted")})

    summary = {
        "generated_at": now_iso(),
        "city": CITY,
        "directory_url": f"https://worldcafemap.com/en/indonesia/{CITY}",
        "discovery": {
            "total_venues_discovered": directory.get("city_total_reported") or len(rows),
            "total_profile_urls_collected": len(rows),
            "hubs": {
                "civic_area_hubs": len([h for h in directory.get("hubs", []) if h.get("kind") == "area"]),
                "landmark_hubs": len([h for h in directory.get("hubs", []) if h.get("kind") == "near"]),
                "category_and_attribute_hubs": len([h for h in directory.get("hubs", [])
                                                   if h.get("kind") not in ("area", "near")]),
                "total": len(directory.get("hubs", [])),
            },
        },
        "extraction": {
            "total_successfully_extracted": len(unique),
            "total_failed": len(failed),
            "success_rate_percent": round(100 * len(unique) / len(rows), 1) if rows else 0.0,
        },
        "classification": {
            "relevant": len(relevant),
            "needs_review": len(needs),
            "excluded": len(excluded),
            "needs_review_findings": len(review),
        },
        "per_area_breakdown": {
            "official_area_hub_membership": dict(sorted(by_area.items(), key=lambda kv: -kv[1])),
            "admin_city_derived_from_address": dict(sorted(by_admin.items(), key=lambda kv: -kv[1])),
            "kecamatan_district_derived": dict(sorted(by_district.items(), key=lambda kv: -kv[1])),
            "category_and_attribute_hub_membership": dict(sorted(by_facet.items(), key=lambda kv: -kv[1])),
            "venues_with_no_area_tag": sum(1 for r in unique if not (r["location"].get("discovered_areas") or [])),
        },
        "validation": {
            "findings_by_code": dict(sorted(finding_codes.items(), key=lambda kv: -kv[1])),
            "findings_by_severity": finding_sev,
            "records_with_any_finding": len([r for r in unique if findings_by_id.get(r["id"])]),
            "distribution_mismatches": finding_codes.get("distribution_mismatch", 0),
            "records_with_unavailable_address": completeness["location.address"]["total"]
            - completeness["location.address"]["populated"],
            "records_with_unavailable_rating": completeness["rating.average"]["total"]
            - completeness["rating.average"]["populated"],
        },
        "field_completeness": completeness,
        "duplicate_count": len([d for d in duplicates if d["type"] != "same_name_different_branch"]),
        "duplicate_events": len(duplicates),
        "extraction_duration": {
            "per_phase_seconds": durations,
            "total_seconds": round(sum(durations.values()), 1),
            "total_human": f"{int(sum(durations.values()) // 60)}m {int(sum(durations.values()) % 60)}s",
            "note": "cumulative over all non-idle runs recorded in state.db, including "
                    "resume/interrupt tests; see runs for the per-run ledger",
            "runs": run_log,
        },
        "outputs": {
            "normalized": os.path.relpath(out_path, ROOT).replace("\\", "/"),
            "raw_profiles": len([f for f in os.listdir(PROFILE_DIR) if f.endswith(".html")]),
        },
    }
    json.dump(summary, open(os.path.join(REPORTS, "extraction-summary.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    json.dump(failed, open(os.path.join(REPORTS, "failed-records.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    json.dump(duplicates, open(os.path.join(REPORTS, "duplicate-records.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    json.dump(review, open(os.path.join(REPORTS, "needs-review.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)

    print(json.dumps({k: summary[k] for k in ("discovery", "extraction", "classification",
                                              "duplicate_count", "extraction_duration")},
                     ensure_ascii=False, indent=1))
    print(f"normalized -> {out_path}")
    print(f"reports    -> {REPORTS}")


if __name__ == "__main__":
    main()
