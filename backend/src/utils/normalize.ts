export function normalizeText(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeToken(value: string | null | undefined): string {
  const text = normalizeText(value);
  if (!text) return "";
  return text.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export function normalizeDistrict(value: string | null | undefined): string {
  const text = normalizeText(value);
  if (!text) return "";
  return text.replace(/^kecamatan\s+/, "");
}

export function normalizeProfileUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin.toLowerCase()}${pathname.toLowerCase()}`;
  } catch {
    return trimmed.replace(/\/+$/, "").toLowerCase();
  }
}

export function extractValidImageUrls(rawImages: unknown): string[] {
  if (!Array.isArray(rawImages)) {
    return [];
  }

  const valid: string[] = [];
  const seen = new Set<string>();

  for (const entry of rawImages) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          valid.push(trimmed);
        }
      }
    } catch {
      // Ignore malformed image URLs
    }
  }

  return valid;
}
