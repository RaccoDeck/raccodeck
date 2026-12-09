export function safeUrl(href: string, base: string = location.origin): URL | null {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

export function getFirstQueryParam(url: URL, keys: string[]): string | null {
  for (const key of keys) {
    const value = url.searchParams.get(key);
    if (value) return value;
  }

  return null;
}

/** Returns an absolute URL origin, preserving the caller's fallback on parse failure. */
export function getUrlOrigin(urlLike: string, fallback = location.origin): string {
  try {
    return new URL(urlLike).origin;
  } catch {
    return fallback;
  }
}

/** Returns a URL without its fragment while preserving its path and query. */
export function withoutUrlHash(url: URL): string {
  const normalized = new URL(url.href);
  normalized.hash = '';
  return normalized.href;
}
