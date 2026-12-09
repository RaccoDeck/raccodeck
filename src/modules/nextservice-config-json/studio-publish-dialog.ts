import type { FsmDependencyValidationReport } from './studio-account-validator';
import {resolveSameOriginNetSuiteHttpsUrl} from '../../core/netsuite/hosts';
export {sanitizeConfigurationFileName} from './studio-file-name';

export const DEFAULT_FSM_NAMING_TEMPLATE = '{fsmVersion} - {date} - {initials} - {note}';

export interface FsmPublishPreferences {
  initials: string;
  lastFsmVersion: string;
  namingTemplate: string;
  strictValidation: boolean;
}

export interface FsmPublishFormValues {
  fsmVersion: string;
  date: string;
  initials: string;
  note: string;
  baseName?: string;
  retirePrevious: boolean;
  makeActive: boolean;
  updateLocalFile: boolean;
}

const STORAGE_KEY = 'nsp.fsm.publish.preferences.v1';

export function loadFsmPublishPreferences(storage?: Storage): FsmPublishPreferences {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) {
    return {
      initials: '',
      lastFsmVersion: '',
      namingTemplate: DEFAULT_FSM_NAMING_TEMPLATE,
      strictValidation: false,
    };
  }
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FsmPublishPreferences>;
      return {
        initials: typeof parsed.initials === 'string' ? parsed.initials : '',
        lastFsmVersion: typeof parsed.lastFsmVersion === 'string' ? parsed.lastFsmVersion : '',
        namingTemplate: typeof parsed.namingTemplate === 'string' && parsed.namingTemplate.trim() ? parsed.namingTemplate : DEFAULT_FSM_NAMING_TEMPLATE,
        strictValidation: Boolean(parsed.strictValidation),
      };
    }
  } catch {
    // Ignore storage parse errors
  }
  return {
    initials: '',
    lastFsmVersion: '',
    namingTemplate: DEFAULT_FSM_NAMING_TEMPLATE,
    strictValidation: false,
  };
}

export function saveFsmPublishPreferences(prefs: FsmPublishPreferences, storage?: Storage): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Formats a record name using the specified template and placeholders.
 * Replaces {fsmVersion}, {date}, {initials}, {note}, and {baseName}.
 * Truncates and sanitizes to NetSuite's 300 character name limit.
 */
export function formatFsmVersionName(template: string, values: {
  fsmVersion: string;
  date: string;
  initials: string;
  note: string;
  baseName?: string;
}): string {
  const tpl = template.trim() || DEFAULT_FSM_NAMING_TEMPLATE;
  let formatted = tpl
    .replaceAll('{fsmVersion}', values.fsmVersion.trim())
    .replaceAll('{date}', values.date.trim())
    .replaceAll('{initials}', values.initials.trim().toUpperCase())
    .replaceAll('{note}', values.note.trim())
    .replaceAll('{baseName}', (values.baseName ?? '').trim());

  // Clean up any remaining double separators if a token was empty
  formatted = formatted.replace(/\s+-\s+-\s+/g, ' - ').replace(/^-\s+|\s+-$/g, '').trim();

  // NetSuite record names have a 300 character limit and forbid control characters
  const clean = formatted.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return clean.slice(0, 300);
}

/**
 * Infers initial FSM version and base name from an existing record name.
 */
export function inferFsmVersionFromRecord(recordName: string): { fsmVersion?: string; baseName?: string } {
  if (!recordName) return {};
  // Check if matches e.g. "2024.2 - 2026-09-29 - FL - Notes" or "v3.2.0 - ..."
  const match = /^([vV]?\d+(?:\.\d+)*)\s*[-·_]\s*/.exec(recordName);
  if (match) {
    return {
      fsmVersion: match[1],
      baseName: recordName.slice(match[0].length).trim(),
    };
  }
  return { baseName: recordName.trim() };
}

export interface FsmPublishValidationStatus {
  canPublish: boolean;
  isBlockedByStrictValidation: boolean;
  warningCount: number;
  errorCount: number;
  warningMessage?: string;
}

export function evaluatePublishValidation(
  report: FsmDependencyValidationReport | null | undefined,
  strictValidation: boolean,
): FsmPublishValidationStatus {
  if (!report) {
    return {
      canPublish: !strictValidation,
      isBlockedByStrictValidation: strictValidation,
      warningCount: 1,
      errorCount: 0,
      warningMessage: 'Dependency validation is unavailable',
    };
  }

  const { inactiveCount, missingCount, undeployedCount, unverifiableCount } = report.summary;
  const warningCount = inactiveCount + undeployedCount + unverifiableCount;
  const errorCount = missingCount;
  const hasIssues = warningCount > 0 || errorCount > 0;

  let warningMessage: string | undefined;
  if (hasIssues) {
    const parts: string[] = [];
    if (inactiveCount > 0) parts.push(`${inactiveCount} inactive reference(s)`);
    if (missingCount > 0) parts.push(`${missingCount} missing object(s)`);
    if (undeployedCount > 0) parts.push(`${undeployedCount} undeployed script(s)`);
    if (unverifiableCount > 0) parts.push(`${unverifiableCount} unverifiable reference(s)`);
    warningMessage = parts.join(', ');
  }

  const isBlockedByStrictValidation = strictValidation && hasIssues;
  const canPublish = !isBlockedByStrictValidation;

  return {
    canPublish,
    isBlockedByStrictValidation,
    warningCount,
    errorCount,
    warningMessage,
  };
}

/**
 * Parses the installed Field Service Management / NextService bundle version from
 * NetSuite's /app/bundler/bundlelist.nl?type=I HTML page.
 */
export function parseInstalledBundleVersionFromHtml(html: string): string | null {
  if (!html || typeof html !== 'string') return null;
  try {
    const rowMatches = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
    const versions:string[]=[];
    for (const row of rowMatches) {
      if (/Field\s*Service\s*Management|NextService/i.test(row)) {
        const versionMatch = row.match(/>\s*v?(\d+\.\d+(?:\.\d+)*)\s*</i);
        if (versionMatch?.[1]) {
          versions.push(versionMatch[1]);
        }
      }
    }
    return versions.length===1?versions[0]:null;
  } catch {
    // Ignore parse errors
  }
  return null;
}

/**
 * Attempts to read the installed FSM bundle version from the current NetSuite account
 * via /app/bundler/bundlelist.nl?type=I. Returns null on timeout or failure.
 */
export async function fetchInstalledFsmBundleVersion(
  fetchFn?: typeof fetch,
  url = '/app/bundler/bundlelist.nl?type=I',
  options:{signal?:AbortSignal;isCurrent?:()=>boolean;timeoutMs?:number}={},
): Promise<string | null> {
  const runner = fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!runner) return null;
  const current=()=>!options.signal?.aborted&&(options.isCurrent?.()??true);
  const controller=new AbortController();let timeout:ReturnType<typeof setTimeout>|undefined;
  const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});
  try {
    const pageUrl=typeof window!=='undefined'?window.location.href:undefined;
    const target=pageUrl?resolveSameOriginNetSuiteHttpsUrl(url,pageUrl):undefined;
    if(!current()||!target||target.pathname!=='/app/bundler/bundlelist.nl'||target.search!=='?type=I'||target.hash)return null;
    const work=async()=>{
    const res = await runner(target.href, {
      credentials: 'include',
      redirect: 'error',
      headers: { Accept: 'text/html,application/xhtml+xml' },
      signal: controller.signal,
    });
    if (!current()||!res.ok||res.redirected||!/^text\/html\b|^application\/xhtml\+xml\b/i.test(res.headers.get('content-type')??'')||!res.body)return null;
    if(res.url&&res.url!==target.href)return null;
    const reader=res.body.getReader(),decoder=new TextDecoder();let html='',size=0;
    const cancelRead=()=>{void reader.cancel().catch(()=>undefined);};controller.signal.addEventListener('abort',cancelRead,{once:true});
    try{while(true){const part=await reader.read();if(!current()||controller.signal.aborted)return null;if(part.done)break;size+=part.value.byteLength;if(size>2_000_000)return null;html+=decoder.decode(part.value,{stream:true});}html+=decoder.decode();return parseInstalledBundleVersionFromHtml(html);}
    finally{controller.signal.removeEventListener('abort',cancelRead);await reader.cancel().catch(()=>undefined);}
    };
    return await Promise.race([work(),new Promise<null>(resolve=>{timeout=setTimeout(()=>{controller.abort();resolve(null);},Math.max(1,Math.min(options.timeoutMs??5000,5000)));})]);
  } catch {
    return null;
  } finally {
    if(timeout!==undefined)clearTimeout(timeout);options.signal?.removeEventListener('abort',abort);controller.abort();
  }
}
