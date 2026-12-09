export interface AutomatedStringIdOptions {
  maxLength?: number;
  prefix?: string;
}

export interface AutomatedStringIdResult {
  generated?: string;
  reason?: 'empty-source' | 'invalid-prefix';
}

export interface AutomatedStringIdField {
  id: string;
  label: string;
  value: string;
}

export interface AutomatedStringIdFormFields {
  name?: AutomatedStringIdField;
  scriptId?: AutomatedStringIdField;
}

interface FormFieldPair {
  labelIds: readonly string[];
  paths: readonly string[];
  scriptIdIds: readonly string[];
}

const DEFAULT_MAX_LENGTH = 60;

const NETSUITE_FORM_FIELD_PAIRS: readonly FormFieldPair[] = [
  { paths: ['/app/common/scripting/scriptrecord.nl'], labelIds: ['title'], scriptIdIds: ['scriptid'] },
  { paths: ['/app/common/custom/subtab.nl'], labelIds: ['title'], scriptIdIds: ['scriptid'] },
  {
    paths: [
      '/app/common/custom/scriptcustfield.nl', '/app/common/custom/custreccustfield.nl',
      '/app/common/custom/segments/segment.nl', '/app/common/custom/entitycustfield.nl',
      '/app/common/custom/itemcustfield.nl', '/app/common/custom/eventcustfield.nl',
      '/app/common/custom/bodycustfield.nl', '/app/common/custom/columncustfield.nl',
      '/app/common/custom/itemnumbercustfield.nl', '/app/common/custom/itemoption.nl',
      '/app/common/custom/othercustfield.nl', '/app/common/custom/sublist.nl',
      '/app/common/custom/custcenter.nl', '/app/common/custom/custsection.nl',
      '/app/common/custom/custcategory.nl',
    ],
    labelIds: ['label'],
    scriptIdIds: ['scriptid'],
  },
  { paths: ['/app/common/custom/custrecord.nl'], labelIds: ['recordname'], scriptIdIds: ['scriptid'] },
  {
    paths: ['/app/common/custom/custform.nl', '/app/common/custom/custaddressentryform.nl', '/app/common/custom/custentryform.nl'],
    labelIds: ['formname'],
    scriptIdIds: ['scriptid'],
  },
  { paths: ['/app/common/custom/advancedprint/pdftemplate.nl'], labelIds: ['templatesetup-title'], scriptIdIds: ['templatesetup-scriptid'] },
  { paths: ['/app/common/search/search.nl'], labelIds: ['searchtitle'], scriptIdIds: ['scriptid'] },
  { paths: ['/app/setup/assistants/nsimport/importassistant.nl'], labelIds: ['mapname'], scriptIdIds: ['scriptid'] },
];

function normalizeToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pathFromUrl(url: string): string {
  try {
    return new URL(url).pathname.toLowerCase();
  } catch {
    return '';
  }
}

function uniqueFieldById(
  fields: readonly AutomatedStringIdField[],
  ids: readonly string[],
): AutomatedStringIdField | undefined {
  const idSet = new Set(ids.map((id) => id.toLowerCase()));
  const matches = fields.filter((field) => idSet.has(field.id.toLowerCase()));
  return matches.length === 1 ? matches[0] : undefined;
}

export function generateAutomatedStringId(source: string, options: AutomatedStringIdOptions = {}): AutomatedStringIdResult {
  const maxLength = Math.max(1, Math.floor(options.maxLength ?? DEFAULT_MAX_LENGTH));
  const prefix = options.prefix ? normalizeToken(options.prefix) : '';
  if (options.prefix && !prefix) return { reason: 'invalid-prefix' };

  const stem = normalizeToken(source);
  if (!stem) return { reason: 'empty-source' };

  const candidate = [prefix, stem].filter(Boolean).join('_');
  const generated = candidate.slice(0, maxLength).replace(/_+$/g, '');
  return generated ? { generated } : { reason: 'empty-source' };
}

export type AutomatedStringIdDefinitionKind = 'customRecord' | 'customTransaction';

export function inferAutomatedStringIdDefinitionKind(
  fields: readonly Pick<AutomatedStringIdField, 'id' | 'label'>[],
  url = typeof location === 'undefined' ? '' : location.href,
): AutomatedStringIdDefinitionKind | undefined {
  const visibleContext = `${url} ${fields.map((field) => `${field.id} ${field.label}`).join(' ')}`.toLowerCase();
  if (/custom\s*transaction|customtransaction/.test(visibleContext)) return 'customTransaction';
  if (/custom\s*record|customrecord/.test(visibleContext)) return 'customRecord';
  return undefined;
}

export function inferredAutomatedStringIdPrefix(kind: AutomatedStringIdDefinitionKind | undefined): string | undefined {
  return kind === 'customRecord' ? 'customrecord' : kind === 'customTransaction' ? 'customtransaction' : undefined;
}

export function resolveAutomatedStringIdPrefix(
  configuredPrefix: string | undefined,
  kind: AutomatedStringIdDefinitionKind | undefined,
): string | undefined {
  return configuredPrefix?.trim() || inferredAutomatedStringIdPrefix(kind);
}

export function shouldApplyAutomatedStringId(currentValue: string, generated: string | undefined): boolean {
  return Boolean(generated && !currentValue.trim());
}

export function findAutomatedStringIdFields(
  fields: readonly AutomatedStringIdField[],
  url = typeof location === 'undefined' ? '' : location.href,
): AutomatedStringIdFormFields {
  const path = pathFromUrl(url);
  const specific = NETSUITE_FORM_FIELD_PAIRS.find((pair) => pair.paths.includes(path));
  if (specific) {
    return {
      name: uniqueFieldById(fields, specific.labelIds),
      scriptId: uniqueFieldById(fields, specific.scriptIdIds),
    };
  }

  const names = fields.filter((field) => /^(name|nameorig)$/i.test(field.id) || /^name$/i.test(field.label.trim()));
  const ids = fields.filter((field) => /^(scriptid|script_id|id)$/i.test(field.id) || /^(script id|script identifier|id)$/i.test(field.label.trim()));
  return { name: names.length === 1 ? names[0] : undefined, scriptId: ids.length === 1 ? ids[0] : undefined };
}
