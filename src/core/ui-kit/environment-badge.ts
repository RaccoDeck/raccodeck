export type EnvironmentBadgeKind = 'PROD' | 'RP' | 'SB' | 'TSTDRV' | 'UNKNOWN';

export interface EnvironmentBadgePalette {
  background: string;
  border: string;
  label: string;
}

const PALETTES: Record<EnvironmentBadgeKind, EnvironmentBadgePalette> = {
  PROD: { background: 'transparent', border: '#5b616b', label: 'Production' },
  RP: { background: '#607799', border: '#607799', label: 'Release Preview' },
  SB: { background: '#e99700', border: '#e99700', label: 'Sandbox' },
  TSTDRV: { background: '#b3261e', border: '#b3261e', label: 'Test Drive' },
  UNKNOWN: { background: '#7b8794', border: '#7b8794', label: 'Unknown environment' },
};

export function getEnvironmentBadgePalette(kind: EnvironmentBadgeKind): EnvironmentBadgePalette {
  return PALETTES[kind];
}

export function getEnvironmentBadgeKind(environment: string | undefined): EnvironmentBadgeKind {
  const value = (environment ?? '').toLowerCase();
  if (value === 'production') return 'PROD';
  if (value === 'release-preview') return 'RP';
  if (value === 'test-drive') return 'TSTDRV';
  if (/(?:sandbox|sb)(?:\s*#?\s*)?\d+/i.test(value)) return 'SB';
  return 'UNKNOWN';
}
