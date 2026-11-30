"""Extract Next.js RSC flight payload from a saved page; dump venue array schema."""
import re, json, sys

def flight_stream(html):
    parts = re.findall(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', html, re.S)
    out = []
    for p in parts:
        try:
            out.append(json.loads(p))
        except Exception:
            pass
    return "".join(out), len(parts)

def find_array(stream, key):
    """Return all JSON arrays that follow \"key\": in the decoded stream."""
    res = []
    dec = json.JSONDecoder()
    for m in re.finditer(r'"%s":\s*\[' % re.escape(key), stream):
        start = m.end() - 1
        try:
            arr, _ = dec.raw_decode(stream, start)
            res.append(arr)
        except Exception:
            pass
    return res

if __name__ == "__main__":
    html = open(sys.argv[1], encoding="utf-8").read()
    stream, n = flight_stream(html)
    print("flight push chunks:", n, "decoded stream len:", len(stream))
    for key in ("venues", "markers", "areas"):
        arrs = find_array(stream, key)
        print(f"\n== '{key}' arrays: {len(arrs)} sizes={[len(a) for a in arrs]}")
        if arrs:
            v = arrs[0][0]
            if isinstance(v, dict):
                print("  first item keys:", list(v.keys()))
                print("  sample:", json.dumps({k: v[k] for k in list(v)[:14]}, ensure_ascii=False)[:600])
    # also scan for other dict keys with 'slug'
    print("\n== top-level flight chunk ids ==")
    ids = re.findall(r'(?:^|\n)([0-9a-f]{1,3}):', stream)
    print(len(ids), ids[:25])
