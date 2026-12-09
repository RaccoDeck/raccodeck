import type { FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface SuiteScriptConversionOptions {
  apiVersion?: '2.0' | '2.1';
  entryPoint?: string;
  scriptType?: string;
}

export interface SuiteScriptConversion {
  modules: string[];
  output: string;
  transformations: string[];
}

const legacyToModule = [
  { api: 'nlapiLoadRecord', module: 'N/record' },
  { api: 'nlapiCreateRecord', module: 'N/record' },
  { api: 'nlapiSubmitRecord', module: 'N/record' },
  { api: 'nlapiSubmitField', module: 'N/record' },
  { api: 'nlapiDeleteRecord', module: 'N/record' },
  { api: 'nlapiGetFieldValue', module: 'N/currentRecord' },
  { api: 'nlapiSetFieldValue', module: 'N/currentRecord' },
  { api: 'nlapiLookupField', module: 'N/search' },
  { api: 'nlapiSearchRecord', module: 'N/search' },
] as const;

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function sanitizeSnippet(source: string): string {
  return source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

function moduleAlias(moduleName: string): string {
  return moduleName.split('/').pop() ?? moduleName;
}

function collectModules(source: string): string[] {
  const modules = new Set<string>();
  for (const { api, module } of legacyToModule) {
    if (source.includes(api)) modules.add(module);
  }
  if (!modules.size) modules.add('N/record');
  return uniqueSorted(modules);
}

function transformLegacyCalls(source: string): { code: string; transformations: string[] } {
  let code = source;
  const transformations = new Set<string>();

  code = code.replace(/\bnlapiLoadRecord\s*\(\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, type, id) => {
    transformations.add('nlapiLoadRecord -> record.load');
    return `record.load({ type: ${type.trim()}, id: ${id.trim()} })`;
  });
  code = code.replace(/\bnlapiCreateRecord\s*\(\s*([^)]+?)\s*\)/g, (_match, type) => {
    transformations.add('nlapiCreateRecord -> record.create');
    return `record.create({ type: ${type.trim()} })`;
  });
  code = code.replace(/\bnlapiSubmitRecord\s*\(\s*([^)]+?)\s*\)/g, (_match, recordRef) => {
    transformations.add('nlapiSubmitRecord -> record.save');
    return `${recordRef.trim()}.save()`;
  });
  code = code.replace(/\bnlapiSubmitField\s*\(\s*([^,\n]+)\s*,\s*([^,\n]+)\s*,\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, type, id, fieldId, value) => {
    transformations.add('nlapiSubmitField -> record.submitFields');
    return `record.submitFields({ type: ${type.trim()}, id: ${id.trim()}, values: { [${fieldId.trim()}]: ${value.trim()} } })`;
  });
  code = code.replace(/\bnlapiDeleteRecord\s*\(\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, type, id) => {
    transformations.add('nlapiDeleteRecord -> record.delete review stub');
    return `/* review before enabling destructive action: record.delete({ type: ${type.trim()}, id: ${id.trim()} }) */`;
  });
  code = code.replace(/\bnlapiGetFieldValue\s*\(\s*([^)]+?)\s*\)/g, (_match, fieldId) => {
    transformations.add('nlapiGetFieldValue -> currentRecord.getValue');
    return `currentRecord.getValue({ fieldId: ${fieldId.trim()} })`;
  });
  code = code.replace(/\bnlapiSetFieldValue\s*\(\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, fieldId, value) => {
    transformations.add('nlapiSetFieldValue -> currentRecord.setValue');
    return `currentRecord.setValue({ fieldId: ${fieldId.trim()}, value: ${value.trim()} })`;
  });
  code = code.replace(/\bnlapiLookupField\s*\(\s*([^,\n]+)\s*,\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, type, id, fieldId) => {
    transformations.add('nlapiLookupField -> search.lookupFields');
    return `search.lookupFields({ type: ${type.trim()}, id: ${id.trim()}, columns: [${fieldId.trim()}] })`;
  });
  code = code.replace(/\bnlapiSearchRecord\s*\(\s*([^,\n]+)\s*,\s*([^,\n]+)\s*,\s*([^,\n]+)\s*,\s*([^)]+?)\s*\)/g, (_match, type, _id, filters, columns) => {
    transformations.add('nlapiSearchRecord -> search.create');
    return `search.create({ type: ${type.trim()}, filters: ${filters.trim()}, columns: ${columns.trim()} }).run().getRange({ start: 0, end: 1000 })`;
  });

  return { code, transformations: [...transformations].sort() };
}

export function convertJavaScriptSnippetToSuiteScript(
  source: string,
  options: SuiteScriptConversionOptions = {},
): SuiteScriptConversion {
  const normalized = sanitizeSnippet(source);
  const modules = collectModules(normalized);
  const transformed = transformLegacyCalls(normalized);
  const apiVersion = options.apiVersion ?? '2.1';
  const scriptType = options.scriptType ?? 'UserEventScript';
  const entryPoint = options.entryPoint ?? 'beforeLoad';
  const aliases = modules.map(moduleAlias);
  const indentedSource = (transformed.code || '// Paste a JavaScript snippet to convert.').split('\n').map((line) => `    ${line}`).join('\n');
  const output = [
    '/**',
    ' * Clean-room SuiteScript starter generated by RaccoDeck.',
    ' * Review the output before use; destructive legacy APIs are left as comments.',
    ' */',
    `/** @NApiVersion ${apiVersion} */`,
    `/** @NScriptType ${scriptType} */`,
    `define(${JSON.stringify(modules)}, (${aliases.join(', ')}) => {`,
    `  function ${entryPoint}(context) {`,
    "    const currentRecord = context.newRecord || context.currentRecord || null;",
    indentedSource,
    '  }',
    '',
    `  return { ${entryPoint} };`,
    '});',
  ].join('\n');

  return {
    modules,
    output,
    transformations: transformed.transformations,
  };
}

function renderConversion(container: HTMLElement, source: HTMLTextAreaElement, output: HTMLTextAreaElement, summary: HTMLElement): void {
  const conversion = convertJavaScriptSnippetToSuiteScript(source.value);
  output.value = conversion.output;
  summary.textContent = conversion.transformations.length
    ? `Converted ${conversion.transformations.length} legacy API pattern(s): ${conversion.transformations.join(', ')}.`
    : 'Generated a clean SuiteScript 2.x starter wrapper. No legacy nlapi* APIs were detected.';
  container.dataset.nspSuiteScriptConverter = 'ready';
}

export function renderSuiteScriptConverterPanel(container: HTMLElement): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  const source = panelDocument.createElement('textarea');
  source.rows = 10;
  source.placeholder = "Paste JavaScript or SuiteScript 1.0-style nlapi* snippets here.";
  const toolbar = panelDocument.createElement('div');
  toolbar.className = 'toolbar';
  const convert = panelDocument.createElement('button');
  convert.type = 'button';
  convert.textContent = 'Convert';
  const copy = panelDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy SuiteScript';
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  const output = panelDocument.createElement('textarea');
  output.rows = 18;
  output.readOnly = true;

  convert.addEventListener('click', () => renderConversion(container, source, output, summary));
  copy.addEventListener('click', () => panelDocument.defaultView?.navigator.clipboard?.writeText(output.value).catch(() => undefined));
  toolbar.append(convert, copy);
  root.append(source, toolbar, summary, output);
  container.textContent = '';
  container.append(root);
  renderConversion(container, source, output, summary);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suitescript-converter', context });
  },
  renderPanel(container) {
    renderSuiteScriptConverterPanel(container);
  },
};

export default entry;
