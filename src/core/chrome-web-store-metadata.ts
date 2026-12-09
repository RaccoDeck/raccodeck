import metadata from './chrome-web-store-metadata.json';

export interface ChromeWebStoreMetadata {
  checkedAt: string;
  developerEmail?: string;
  error?: string;
  offeredBy?: string;
  rating?: number;
  ratingCount?: number;
  status: 'available' | 'unavailable';
  storeName?: string;
  updated?: string;
  userCount?: number;
  userCountLabel?: string;
  version?: string;
}

const chromeWebStoreMetadata = metadata as Record<string, ChromeWebStoreMetadata>;

export function getChromeWebStoreMetadata(profileId: string): ChromeWebStoreMetadata | undefined {
  return chromeWebStoreMetadata[profileId];
}

export function formatStoreCount(value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
