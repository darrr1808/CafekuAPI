"""Offline unit checks for the validation + dedupe rules (no network, no state mutation)."""
import copy
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import normalize as N

FAILS = []


def check(label, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + label + (f"  {detail}" if detail else ""))
    if not cond:
        FAILS.append(label)


def base_rec():
    """A minimal record shaped like parse_profile output."""
    return {
        "identity": {"name": "Test Cafe", "brand_name": None, "branch_name": None,
                     "venue_type": "Cafes & Coffee Shops", "categories": ["Cafes & Coffee Shops"],
                     "specialty_coffee": False, "chain": None, "description": "d", "known_for": []},
        "location": {"country": "Indonesia", "province": "DKI Jakarta", "city": "Jakarta",
                     "district": "Kecamatan Menteng", "neighborhood": "Menteng", "discovered_areas": [],
                     "address": "Jl. Test No.1, Menteng", "postal_code": "10310",
                     "latitude": -6.19, "longitude": 106.83, "nearest_landmark": None,
                     "landmark_distance_m": None, "walking_time_minutes": None},
        "contact": {"phone": "(021) 1234567", "website": "https://example.com", "instagram": None,
                    "facebook": None, "tiktok": None, "youtube": None, "whatsapp": None, "email": None},
        "rating": {"average": 4.5, "review_count": 100,
                   "distribution": {"5": 70, "4": 20, "3": 6, "2": 2, "1": 2},
                   "distribution_matches_total": True, "percentile": None, "comparison_group_size": None},
        "coffee_profile": {"known_for": [], "signature_drinks": [], "brewing_methods": [],
                           "roasting_information": [], "features": ["wifi"]},
        "amenities": ["Free Wi-Fi"], "opening_hours": {"monday": "08:00-22:00"},
        "customer_insights": {"themes": [], "busiest_day": None, "busiest_period": None,
                              "quietest_day": None, "quietest_period": None, "popular_times": []},
        "geographic_context": {"nearby_landmarks": [], "nearby_specialty_coffee_shops": None,
                               "similar_venues": []},
        "classification": {"coffee_relevance": "relevant", "verification_status": "verified",
                           "exclusion_reason": None},
        "source": {"provider": "WorldCafeMap", "directory_url": "https://worldcafemap.com/en/indonesia/jakarta",
                   "profile_url": "https://worldcafemap.com/en/indonesia/jakarta/test-cafe",
                   "extracted_at": None, "source_last_updated": None, "extraction_status": "parsed",
                   "missing_fields": [], "extraction_errors": []},
        "_extras": {"facet_tags": [], "admin_city": "Jakarta Pusat"},
    }


def codes(rec):
    return [f["code"] for f in N.validate_record(rec)]


# 1. clean record raises nothing
r = base_rec()
check("clean record has no findings", codes(r) == [], codes(r))

# 2. distribution mismatch is flagged, source numbers untouched
r = base_rec()
r["rating"]["distribution"] = {"5": 70, "4": 20, "3": 6, "2": 2, "1": 0}
f = [x for x in N.validate_record(r) if x["code"] == "distribution_mismatch"]
check("distribution mismatch detected", bool(f), f)
check("distribution values not altered", r["rating"]["distribution"]["1"] == 0)

# 3. invalid rating / review count
r = base_rec(); r["rating"]["average"] = 7.4
check("rating > 5 flagged", "invalid_rating" in codes(r))
r = base_rec(); r["rating"]["review_count"] = -3
check("negative review count flagged", "invalid_review_count" in codes(r))

# 4. coordinates
r = base_rec(); r["location"]["latitude"] = 91
check("out-of-range latitude flagged", "invalid_coordinates" in codes(r))
r = base_rec(); r["location"]["latitude"] = 0; r["location"]["longitude"] = 0
check("null-island flagged", "null_island_coordinates" in codes(r))
r = base_rec(); r["location"]["latitude"] = -7.9; r["location"]["longitude"] = 112.6
check("outside Jakarta bbox flagged", "coordinates_outside_jakarta_bbox" in codes(r))

# 5. urls
for bad in ("ftp://x.com", "not-a-url", "https://"):
    r = base_rec(); r["contact"]["website"] = bad
    check(f"bad website flagged: {bad!r}", "invalid_social_url" in codes(r))
r = base_rec(); r["source"]["profile_url"] = "https://example.com/x"
check("wrong profile_url host flagged", "invalid_profile_url" in codes(r))

# 6. phones
for bad, why in (("123", "too short"), ("+62***5190", "masked"), ("call me", "charset")):
    ok, reason = N.valid_phone(bad)
    check(f"invalid phone rejected ({why})", ok is False, reason)
for good in ("(021) 6915534", "+62 812-8500-4309", "081234567890"):
    ok, reason = N.valid_phone(good)
    check(f"valid phone accepted: {good}", ok is True, reason)

# 7. missing name / metadata
r = base_rec(); r["identity"]["name"] = None
check("missing name flagged", "missing_name" in codes(r))
r = base_rec(); r["location"]["address"] = None
f = [x for x in N.validate_record(r) if x["code"] == "missing_metadata"]
check("address-only gap is low severity", bool(f) and f[0]["severity"] == "low", f)

# 8. dedupe: identical profile_url merges
a, b = base_rec(), base_rec()
uniq, dups = N.dedupe([a, b])
check("identical profile_url merged", len(uniq) == 1 and dups[0]["type"] == "identical_profile_url", dups)

# 9. dedupe: same name+address, 30 m apart -> flagged, not merged
a = base_rec()
b = base_rec()
b["source"]["profile_url"] = "https://worldcafemap.com/en/indonesia/jakarta/test-cafe-2"
b["location"]["latitude"] = -6.19025  # ~28 m
uniq, dups = N.dedupe([a, b])
check("same name+addr+coords flagged not merged",
      len(uniq) == 2 and dups[0]["type"] == "same_normalized_name_and_address", dups)
check("duplicate pointer recorded", uniq[1].get("_duplicate_of") == a["source"]["profile_url"])

# 10. dedupe: same name, different address/coords -> branches kept separate
a = base_rec()
b = base_rec()
b["source"]["profile_url"] = "https://worldcafemap.com/en/indonesia/jakarta/test-cafe-3"
b["location"]["address"] = "Jl. Lain No.9, Kebayoran"
b["location"]["latitude"] = -6.24
uniq, dups = N.dedupe([a, b])
check("different branch kept separate",
      len(uniq) == 2 and dups[0]["type"] == "same_name_different_branch", dups)

# 11. classification
r = base_rec(); r["identity"]["name"] = "Circle K"
check("convenience store excluded", N.classify(r)[0] == "excluded", N.classify(r))
r = base_rec(); r["_extras"]["facet_tags"] = ["tea-houses"]
check("tea house -> needs_review", N.classify(r)[0] == "needs_review", N.classify(r))

print("\n" + ("ALL CHECKS PASSED" if not FAILS else f"{len(FAILS)} FAILED: {FAILS}"))
sys.exit(1 if FAILS else 0)
