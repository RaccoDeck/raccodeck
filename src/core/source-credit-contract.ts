import type { FundingLink } from './feature-contract';

export type SourceCreditType = 'chrome-extension' | 'userscript' | 'historical-reference';
export type SourceCreditVerification = 'verified' | 'catalog-only' | 'unknown';
export type SourceCreditContactType = 'email' | 'website' | 'github' | 'linkedin' | 'custom';
export type SourceCreditLinkType = 'chrome-web-store' | 'homepage' | 'evidence' | Exclude<SourceCreditContactType, 'email'>;

export interface SourceCreditContact {
  label: string;
  type: SourceCreditContactType;
  value: string;
}

export interface SourceCreditLink {
  label: string;
  type: SourceCreditLinkType;
  url: string;
}

export interface SourceCreditReference {
  sourceId: string;
}

export interface SourceCreditProfile {
  id: string;
  name: string;
  creatorName?: string;
  sourceType?: SourceCreditType;
  chromeWebStoreUrl?: string;
  homepage?: string;
  evidenceUrl?: string;
  contacts?: readonly SourceCreditContact[];
  funding?: readonly FundingLink[];
  firstSeenDate?: string;
  verification?: SourceCreditVerification;
  commercialPriority?: boolean;
}

export interface SourceCredit
  extends Omit<SourceCreditProfile, 'commercialPriority' | 'creatorName' | 'contacts' | 'funding' | 'sourceType' | 'verification'> {
  commercialPriority: boolean;
  creatorName: string;
  contacts: readonly SourceCreditContact[];
  funding: readonly FundingLink[];
  sourceType: SourceCreditType;
  verification: SourceCreditVerification;
}
