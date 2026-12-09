export type GroupInfo = {
  key: string;
  label: string;
};

export type ParsedAccountEnvironment = {
  env: 'PROD' | 'SB' | 'RP' | 'TSTDRV' | 'QA' | 'DM' | 'OTHER';
  label: 'PROD' | 'TSTDRV' | 'RP' | `SB${number}` | `RP${number}` | 'QA' | 'DM' | 'OTHER';
  sbIndex?: number;
};

export function parseAccountEnvironment(company: string | null): ParsedAccountEnvironment {
  if (!company) return { env: 'OTHER', label: 'OTHER' };

  const value = company.trim().replace(/-/g, '_');
  const upperValue = value.toUpperCase();
  if (/^(?:td|tstdrv)\d+$/i.test(value)) return { env: 'TSTDRV', label: 'TSTDRV' };
  if (/(?:^|_)QA(?:_|$)/.test(upperValue)) return { env: 'QA', label: 'QA' };
  if (/(?:^|_)DM(?:_|$)/.test(upperValue) || /(?:^|_)DEMO(?:_|$)/.test(upperValue)) {
    return { env: 'DM', label: 'DM' };
  }

  const match = value.match(/^(?:\d+|[a-z][a-z0-9]*(?:_[a-z0-9]+)*?)(?:_SB(\d+))?(?:_RP)?$/i);
  if (!match) return { env: 'OTHER', label: 'OTHER' };

  const sbIndex = match[1] ? Number.parseInt(match[1], 10) : undefined;
  const hasRp = /_RP$/i.test(value);

  if (sbIndex && hasRp) return { env: 'RP', label: `RP${sbIndex}`, sbIndex };
  if (sbIndex) return { env: 'SB', label: `SB${sbIndex}`, sbIndex };
  if (hasRp) return { env: 'RP', label: 'RP' };
  return { env: 'PROD', label: 'PROD' };
}

export function getAccountEnvironmentSortPriority(
  value: ParsedAccountEnvironment | string | null | undefined,
): number {
  const environment = typeof value === 'object' && value
    ? value
    : parseAccountEnvironment(value ?? null);

  if (environment.env === 'PROD') return 0;
  if (environment.env === 'RP' && !environment.sbIndex) return 1;
  if (environment.env === 'SB') return 2 + Math.max(0, (environment.sbIndex ?? 1) - 1) * 2;
  if (environment.env === 'RP' && environment.sbIndex) return 3 + Math.max(0, environment.sbIndex - 1) * 2;
  if (environment.env === 'TSTDRV') return 10_000;
  if (environment.env === 'QA') return 10_001;
  if (environment.env === 'DM') return 10_002;
  return Number.POSITIVE_INFINITY;
}
