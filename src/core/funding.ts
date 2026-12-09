import type { FundingLink } from './feature-contract';

export function isSafeFundingUrl(url: string): boolean {
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === 'https:' && Boolean(parsedUrl.hostname);
  } catch {
    return false;
  }
}

export function getSafeFundingLinks(funding?: readonly FundingLink[]): FundingLink[] {
  if (!funding?.length) return [];

  const seenUrls = new Set<string>();
  const links: FundingLink[] = [];

  for (const link of funding) {
    const label = link.label.trim();
    const url = link.url.trim();

    if (!label || !isSafeFundingUrl(url) || seenUrls.has(url)) continue;

    seenUrls.add(url);
    links.push({ ...link, label, url });
  }

  return links;
}
