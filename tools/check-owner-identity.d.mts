export interface IdentityRules {
  schemaVersion: number;
  authorName: string;
  authorEmail: string;
  forbiddenLiterals: string[];
}
export function validateIdentityRules(value: unknown): IdentityRules;
export function containsPrivateIdentity(bytes: Buffer, rules: IdentityRules): boolean;
export function scanOwnerIdentity(options?: { root?: string; index?: boolean; history?: boolean; messageFile?: string }): {
  ok: boolean; mode: string; scannedFiles: number; matchedFiles: number;
  identityValid: boolean; signingDisabled: boolean; messageClean: boolean; refsClean: boolean; historyMetadataChecked: boolean;
  historyMetadataClean: boolean | null;
};
