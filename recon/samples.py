"""Build GATE-1 sample extracts + field-completeness matrix from the cached profiles."""
import glob, json, os, sys
sys.path.insert(0, "pipeline")
from wcm_extract import parse_profile, missing_fields

OUTDIR = "data/recon/samples"
os.makedirs(OUTDIR, exist_ok=True)
listing = {v["slug"]: v for v in json.load(open("data/recon/city_venues.json"))}

FIELDS = [
    ("identity.name", lambda r: r["identity"]["name"]),
    ("identity.venue_type", lambda r: r["identity"]["venue_type"]),
    ("identity.description", lambda r: r["identity"]["description"]),
    ("identity.chain", lambda r: r["identity"]["chain"]),
    ("identity.specialty_coffee", lambda r: r["identity"]["specialty_coffee"]),
    ("location.address", lambda r: r["location"]["address"]),
    ("location.district", lambda r: r["location"]["district"]),
    ("location.neighborhood", lambda r: r["location"]["neighborhood"]),
    ("location.postal_code", lambda r: r["location"]["postal_code"]),
    ("location.lat", lambda r: r["location"]["latitude"]),
    ("location.nearest_landmark", lambda r: r["location"]["nearest_landmark"]),
    ("contact.phone", lambda r: r["contact"]["phone"]),
    ("contact.website", lambda r: r["contact"]["website"]),
    ("contact.instagram", lambda r: r["contact"]["instagram"]),
    ("contact.whatsapp", lambda r: r["contact"]["whatsapp"]),
    ("rating.average", lambda r: r["rating"]["average"]),
    ("rating.review_count", lambda r: r["rating"]["review_count"]),
    ("rating.distribution", lambda r: any(v for v in r["rating"]["distribution"].values())),
    ("amenities", lambda r: r["amenities"]),
    ("opening_hours", lambda r: r["opening_hours"]),
    ("customer_insights.themes", lambda r: r["customer_insights"]["themes"]),
    ("customer_insights.popular_times", lambda r: r["customer_insights"]["popular_times"]),
    ("geo.similar_venues", lambda r: r["geographic_context"]["similar_venues"]),
]

recs = {}
for p in sorted(glob.glob("data/recon/profiles/*.html")):
    slug = p.replace("\\", "/").split("/")[-1].replace(".html", "")
    rec = parse_profile(open(p, encoding="utf-8").read(),
                        f"https://worldcafemap.com/en/indonesia/jakarta/{slug}", listing.get(slug))
    rec["id"] = "jkt-SAMPLE"
    rec["source"]["extracted_at"] = "2026-11-23T01:55:00+07:00"
    rec["source"]["missing_fields"] = missing_fields(rec)
    recs[slug] = rec

for slug in ("cafe-batavia", "giyanti-coffee-roastery", "biggby-coffee", "way-of-evergreen", "djakarta-kafe"):
    if slug in recs:
        json.dump(recs[slug], open(f"{OUTDIR}/{slug}.json", "w"), ensure_ascii=False, indent=1)

print(f"{'field':32s} " + " ".join(f"{s[:14]:14s}" for s in recs))
for name, fn in FIELDS:
    row = []
    for slug, r in recs.items():
        v = fn(r)
        row.append("YES" if (v not in (None, [], {}, "") and v is not False) else "—")
    print(f"{name:32s} " + " ".join(f"{c:14s}" for c in row))

print("\nmissing-field counts:", {s: len(r["source"]["missing_fields"]) for s, r in recs.items()})
print("samples written to", OUTDIR)
