import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getFeatureContentDocument as getContentDocument } from '../../core/dom/document';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface ScriptAnalysis {
  apiVersions: string[];
  entryPoints: string[];
  fieldIds: string[];
  fileReferences: string[];
  modules: string[];
  recordApis: string[];
  recordTypes: string[];
  searchApis: string[];
}

export function analyzeSuiteScript(source: string): ScriptAnalysis {
  const apiVersions = new Set<string>();
  const entryPoints = new Set<string>();
  const fieldIds = new Set<string>();
  const fileReferences = new Set<string>();
  const modules = new Set<string>();
  const recordApis = new Set<string>();
  const recordTypes = new Set<string>();
  const searchApis = new Set<string>();

  for (const match of source.matchAll(/['"](N\/[^'"]+)['"]/g)) {
    modules.add(match[1]);
  }

  for (const match of source.matchAll(/@NApiVersion\s+([0-9.x]+)/gi)) {
    apiVersions.add(match[1]);
  }

  for (const match of source.matchAll(/\b(beforeLoad|beforeSubmit|afterSubmit|pageInit|fieldChanged|saveRecord|validateField|validateLine|lineInit|postSourcing|sublistChanged|suitelet|onRequest|execute|map|reduce|summarize|getInputData)\b/g)) {
    entryPoints.add(match[1]);
  }

  for (const match of source.matchAll(/\brecord\.(load|create|copy|transform|submitFields|delete|save)\b/g)) {
    recordApis.add(match[0]);
  }

  for (const match of source.matchAll(/\bsearch\.(create|load|lookupFields|runPaged)\b/g)) {
    searchApis.add(match[0]);
  }

  for (const match of source.matchAll(/\b(?:record|search)\.Type\.([A-Z_]+)\b/g)) {
    recordTypes.add(match[1].toLowerCase());
  }
  for (const match of source.matchAll(/\btype\s*:\s*['"]([a-z][a-z0-9_]+)['"]/gi)) {
    recordTypes.add(match[1]);
  }

  for (const match of source.matchAll(/['"]((?:cust(?:body|col|entity|event|item|record|page|script|deploy|form|list)|tranid|entity|subsidiary|location|department|class)[a-z0-9_]*)['"]/gi)) {
    fieldIds.add(match[1]);
  }

  for (const match of source.matchAll(/\bfile\.(?:load|create)\s*\(\s*(?:\{[^}]*\bid\s*:\s*)?['"]([^'"]+)['"]/g)) {
    fileReferences.add(match[1]);
  }
  for (const match of source.matchAll(/['"]((?:\.{1,2}\/|\/SuiteScripts\/|SuiteScripts\/)[^'"]+\.(?:js|json|xml|txt|html|ftl))['"]/gi)) {
    fileReferences.add(match[1]);
  }

  return {
    apiVersions: [...apiVersions].sort(),
    entryPoints: [...entryPoints].sort(),
    fieldIds: [...fieldIds].sort(),
    fileReferences: [...fileReferences].sort(),
    modules: [...modules].sort(),
    recordApis: [...recordApis].sort(),
    recordTypes: [...recordTypes].sort(),
    searchApis: [...searchApis].sort(),
  };
}

function readVisibleScriptSource(root: ParentNode = document): string {
  const textareas = Array.from(root.querySelectorAll<HTMLTextAreaElement>('textarea'));
  const largestTextarea = textareas.sort((a, b) => b.value.length - a.value.length)[0];
  if (largestTextarea?.value) return largestTextarea.value;

  const codeBlocks = Array.from(root.querySelectorAll<HTMLElement>('pre,code'));
  const largestCodeBlock = codeBlocks.sort((a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0))[0];
  return largestCodeBlock?.textContent ?? '';
}

function renderAnalysis(output: HTMLElement, source: string): void {
  const analysis = analyzeSuiteScript(source);
  const root = output.ownerDocument;
  output.textContent = '';

  for (const [label, values] of [
    ['SuiteScript versions', analysis.apiVersions],
    ['N modules', analysis.modules],
    ['Entry points', analysis.entryPoints],
    ['Record types', analysis.recordTypes],
    ['Field IDs', analysis.fieldIds],
    ['Linked files', analysis.fileReferences],
    ['Record API calls', analysis.recordApis],
    ['Search API calls', analysis.searchApis],
  ] as const) {
    const paragraph = root.createElement('p');
    const strong = root.createElement('strong');
    strong.textContent = `${label}: `;
    paragraph.append(strong);

    if (!values.length) {
      paragraph.append('None found');
    } else {
      for (const value of values) {
        const code = root.createElement('code');
        code.textContent = value;
        paragraph.append(code, ' ');
      }
    }

    output.appendChild(paragraph);
  }
}

export function renderScriptAnalyzerLitePanel(
  container: HTMLElement,
  sourceDocument: Document = document,
): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  const source = panelDocument.createElement('textarea');
  source.rows = 12;
  source.placeholder = 'Paste SuiteScript code here, or analyze the largest visible code block.';
  source.value = readVisibleScriptSource(sourceDocument);
  const analyze = panelDocument.createElement('button');
  analyze.type = 'button';
  analyze.textContent = 'Analyze';
  const output = panelDocument.createElement('div');

  analyze.addEventListener('click', () => renderAnalysis(output, source.value));
  root.append(source, analyze, output);
  renderAnalysis(output, source.value);
  container.textContent = '';
  container.appendChild(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-analyzer-lite', context });
  },
  renderPanel(container, context) {
    renderScriptAnalyzerLitePanel(container, getContentDocument(context));
  },
};

export default entry;
