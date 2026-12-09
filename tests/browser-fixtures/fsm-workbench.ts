import {createHighRiskAuditEntryV2} from '../../src/core/storage/high-risk-audit';
import type {FsmAccountHostOptions} from '../../src/modules/nextservice-config-json/studio-account-host';
import { presentWorkbench } from '../../src/core/ui-kit/workbench';
import { initializeLocale, setLocalePreference } from '../../src/ui/i18n';
import type { FeaturePanelHelpers } from '../../src/core/feature-contract';
import type { EditorView } from '@codemirror/view';
import type { PageReadOperationRequest } from '../../src/core/messaging/page-read-operations';

// Synthetic source only. No account configuration, forms, records or network data.
const sample = '{\n  "routes/mobile": {"work": {"label": "Work", "element": {"notes": {"type": "textarea", "label": "Notes", "required": true}}}},\n  "dispatch": {"start": "08:00", "end": "17:00"},\n  "models": {"task": {"defaults": {"status": "open"}}},\n  "opaque": 9007199254740993, "exponent": 1e+400, "escaped": "\\u0061"\n}';
const accountContext = { accountId: 'FIXTURE_SB1', roleId: '1042' };
const snapshots = [
  { id: '101', name: 'Field service', isInactive: false, externalId: '', version: null, source: sample, context: accountContext },
  { id: '102', name: 'Field service — v002', isInactive: true, externalId: 'raccodeck:fsm:v1:101:version:2:source:101', version: { kind: 'version', familyId: '101', version: 2, sourceId: '101' }, source: sample.replace('"Work"', '"Planned work"'), context: accountContext },
  { id: '103', name: 'Field service — backup', isInactive: true, externalId: 'raccodeck:fsm:v1:101:backup:7f7587fb-bec2-49e3-b020-0f69a8e90763:source:101', version: { kind: 'backup', familyId: '101', nonce: '7f7587fb-bec2-49e3-b020-0f69a8e90763', sourceId: '101' }, source: sample.replace('"Work"', '"Earlier work"'), context: accountContext },
];
const root = () => document.getElementById('nsp-command-center')?.shadowRoot;
const control = <T extends HTMLElement = HTMLButtonElement>(id: string) => root()?.querySelector<T>(`[data-testid="${id}"]`);
let capturedSource: HTMLElement | undefined;
let sourceView: EditorView | undefined;
let capturedStudio: Element | undefined;
let capturedHelpers: FeaturePanelHelpers | undefined;

declare global {
  interface Window {
    fsmFixtureHelpers?: FeaturePanelHelpers;
    fsmFixtureDisposed?: number;
    fsmFixtureMessages?: number;
    fsmFixtureWrites?: number;
    fsmFixtureReadCommands?: string[];
    fsmFixtureBridge(request: PageReadOperationRequest): Promise<unknown>;
    fsmWorkbenchFixture: typeof fixture;
  }
}

// Only API 2-shaped read replies are stubbed. Any attempted mutation fails the fixture.
window.fsmFixtureBridge = async request => {
  window.fsmFixtureMessages = (window.fsmFixtureMessages ?? 0) + 1;
  if (request.type !== 'nsp:page-read-operation' || !['listFsmConfigurations', 'readFsmConfiguration'].includes(request.command)) {
    window.fsmFixtureWrites = (window.fsmFixtureWrites ?? 0) + 1; throw new Error('Fixture forbids write and unexpected runtime operations.');
  }
  (window.fsmFixtureReadCommands ??= []).push(request.command);
  const snapshot = snapshots.find(item => item.id === (request.payload as { id?: string }).id);
  const data = request.command === 'listFsmConfigurations'
    ? { status: 'complete', items: snapshots.map(({ source: _source, context: _context, ...item }) => item), nextCursor: null, context: accountContext }
    : { status: snapshot ? 'complete' : 'unavailable', snapshot: snapshot ?? null, context: accountContext };
  return { command: request.command, correlationId: request.correlationId, source: 'nsp:page-read-operation-response', result: { ok: true, data } };
};

let mutationFixture=false,finishMutation:(()=>void)|undefined;
const fixture = {
  enableMutationFixture:()=>{mutationFixture=true;},
  finishMutationFixture:()=>finishMutation?.(),
  hostOptions:():FsmAccountHostOptions|undefined=>mutationFixture?{
    beginHighRiskAction:async input=>createHighRiskAuditEntryV2({...input,id:'fixture-audit',status:'intent-recorded',result:'Synthetic intent'}),
    completeHighRiskAction:async(intent,update)=>({...intent,status:update.status??intent.status,resultPreview:update.result??intent.resultPreview}),
    readAudit:async()=>[],recoveryStorage:{get:async()=>({}),set:async()=>{},remove:async()=>{}},
    runFsmOperation:operation=>new Promise(resolve=>{finishMutation=()=>resolve({ok:true,data:{kind:operation.kind,operationId:operation.operationId,recordId:operation.expected.id,status:'partial',outcome:'unknown',observed:[],versionId:'104',message:'Synthetic verification mismatch',diagnostic:{stage:'verify-copy',reason:'source-mismatch',recordId:'104'}}});})
  }:undefined,
  selectFirstSection:()=>{root()?.querySelectorAll<HTMLButtonElement>('.nsp-fsm-sidebar button')[1]?.click();control('fsm-identifier')?.scrollIntoView({block:'center'});},
  initialize: async () => { await initializeLocale(); await setLocalePreference('en'); },
  open: (featureId = 'nextservice-config-json') => {
    presentWorkbench({ initialFeatureId: featureId, context: { url: 'https://1234567.app.netsuite.com/app/center/card.nl', frame: { isTopFrame: true } } });
  },
  click: (id: string) => control(id)?.click(),
  selectAccount: (id: string) => { const select = control<HTMLSelectElement>('fsm-account-select')!; select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); },
  searchAccount: (query: string) => { const search = control<HTMLInputElement>('fsm-account-search')!; search.value = query; search.dispatchEvent(new Event('input', { bubbles: true })); },
  loadFilters: () => {
    control('fsm-paste')!.click();
    control<HTMLTextAreaElement>('fsm-paste-input')!.value = JSON.stringify({filters:[['isinactive','is','F'],'and',["formulatext:{name}||' '||NVL({custrecord_demo_serial}, '')",'contains',"${ options.search || '' }"]]});
    control('fsm-load-paste')!.click();
  },
  selectFilters: () => { [...root()!.querySelectorAll<HTMLButtonElement>('.nsp-fsm-sidebar button')].find(button=>button.textContent==='filters')!.click(); control('fsm-filters')!.scrollIntoView({block:'start'}); },
  editFilter: () => { (root()!.querySelectorAll('[data-filter-edit]')[1] as HTMLButtonElement).click(); },
  filterValue: (value:string) => { const input=control<HTMLTextAreaElement>('fsm-filter-value')!;input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus(); },
  filterState: () => ({
    text: control('fsm-filters')?.textContent??'',
    field:control<HTMLTextAreaElement>('fsm-filter-formula')?.value,
    value:control<HTMLTextAreaElement>('fsm-filter-value')?.value,
    focused:root()?.activeElement===control('fsm-filter-value'),
    overflow:document.body.scrollWidth>innerWidth,
    inspectorHidden:root()?.querySelector<HTMLElement>('.nsp-fsm-inspector')?.hidden,
  }),
  loadSample: () => {
    control('fsm-paste')!.click();
    control<HTMLTextAreaElement>('fsm-paste-input')!.value = sample;
    control('fsm-load-paste')!.click();
  },
  capture: () => {
    capturedStudio = root()?.querySelector('.nsp-fsm-studio') ?? undefined;
    capturedHelpers = window.fsmFixtureHelpers;
  },
  source: () => control('fsm-source-view')!.click(),
  focusSource: async () => {
    const { EditorView } = await import('@codemirror/view');
    sourceView = EditorView.findFromDOM(root()!.querySelector('.cm-editor')!) ?? undefined;
    capturedSource = sourceView!.contentDOM; sourceView!.dispatch({ selection: { anchor: 1 } }); sourceView!.focus();
  },
  findSource: (query: string, previous = false) => { const search = control<HTMLInputElement>('fsm-source-find')!; search.value = query; control(previous ? 'fsm-source-find-previous' : 'fsm-source-find-next')!.click(); },
  editSource: () => { if (!sourceView) throw new Error('Source editor not ready'); const position = sourceView.state.sliceDoc().indexOf('true'); if(position<0)throw new Error('Synthetic boolean missing');sourceView.dispatch({ changes: { from: position, to: position + 4, insert: 'false' } }); },
  language: (language: 'en' | 'fr') => setLocalePreference(language),
  theme: (theme: 'light' | 'dark') => {
    // Synthetic shell palette change, never an FSM setting. Tests inheritance
    // independently of the actual Workbench's currently light default palette.
    const host = document.getElementById('nsp-command-center')!;
    const tokens = {'text-primary':'#f4f1ec','text-secondary':'#c1bcb5','surface-page':'#1b1b19','surface-base':'#262522','surface-subtle':'#32312d','surface-selected':'#25434e','field-surface':'#22221f','border-divider':'#77716a','text-link':'#8dd8f2','text-success':'#aed786','text-warning':'#ffd39a','text-info':'#8dd8f2'};
    for(const [key,value] of Object.entries(tokens)){
      if(theme==='dark')host.style.setProperty('--nsp-rds-'+key,value);else host.style.removeProperty('--nsp-rds-'+key);
    }
    host.style.colorScheme=theme;
  },
  browse: () => root()?.querySelector<HTMLButtonElement>('[data-nsp-workbench-browse-all]')?.click(),
  chooseOther: () => root()?.querySelector<HTMLButtonElement>('[data-feature-id="command-palette"]')?.click(),
  staleExpansion: () => capturedHelpers?.setExpanded?.(true),
  state: () => {
    const shadow = root(), dialog = shadow?.querySelector<HTMLElement>('.workbench');
    const studio = shadow?.querySelector<HTMLElement>('.nsp-fsm-studio');
    const draft = control<HTMLTextAreaElement>('nextservice-draft');
    const cm = shadow?.querySelector<HTMLElement>('.cm-content');
    const box = dialog?.getBoundingClientRect();
    return {
      identifierVisible:(()=>{const input=control<HTMLInputElement>('fsm-identifier');return !!input&&input.getBoundingClientRect().height>0&&!input.closest('details:not([open])');})(),
      progressVisible:control('fsm-account-progress')?.hidden===false,
      progressText:control('fsm-account-progress')?.textContent??'',progressRole:control('fsm-account-progress')?.getAttribute('role'),notice:control('fsm-account-notice')?.textContent??'',
      mounted: !!studio, expanded: dialog?.classList.contains('is-expanded') ?? false,
      busy: dialog?.getAttribute('aria-busy'), other: !!shadow?.querySelector('[data-testid="fsm-fixture-other"]'),
      source: draft?.value, sameSource: !!cm && cm === capturedSource, sourceFocused: !!cm && shadow?.activeElement === cm,
      sourceSelection: sourceView ? [sourceView.state.selection.main.from, sourceView.state.selection.main.to] : [],
      selectedText: sourceView?.state.sliceDoc(sourceView.state.selection.main.from, sourceView.state.selection.main.to),
      codeMirror: !!shadow?.querySelector('.cm-editor'), folded: shadow?.querySelectorAll('.cm-foldPlaceholder').length ?? 0,
      sourceFormatLabel: control('fsm-source-format')?.textContent,
      catalogue: Array.from(control<HTMLSelectElement>('fsm-account-select')?.options ?? []).map(option => ({ id: option.value, text: option.textContent })),
      selectedConfiguration: control<HTMLSelectElement>('fsm-account-select')?.value,
      themeSelector: !!control('fsm-theme'),
      studioColor: studio ? getComputedStyle(studio).color : null,
      sourceBackground: shadow?.querySelector('.cm-editor') ? getComputedStyle(shadow.querySelector('.cm-editor')!).backgroundColor : null,
      catalogueVisible: (()=>{const bounds=control('fsm-account-select')?.getBoundingClientRect();return !!bounds&&bounds.top>=112&&bounds.bottom<innerHeight;})(),
      target: control('fsm-account-target')?.textContent, accountStatus: control('fsm-account-status')?.textContent,
      saveEnabled: !control<HTMLButtonElement>('fsm-account-save')?.disabled,
      accountDialog: control('fsm-account-dialog')?.textContent ?? '', exactDiff: control('fsm-account-exact-diff')?.textContent ?? '',
      locale: studio?.lang, theme: studio?.dataset.theme,
      apply: !!control('nextservice-apply'), oldStudioConnected: capturedStudio?.isConnected ?? false,
      oldStudioEmpty: (capturedStudio?.parentElement?.childElementCount ?? 0) === 0,
      studios: shadow?.querySelectorAll('.nsp-fsm-studio').length ?? 0,
      editorStyles: shadow?.querySelectorAll('.nsp-fsm-studio style').length ?? 0,
      leakedStyles: document.querySelectorAll('.nsp-fsm-studio, .nsp-fsm-host, style[data-nsp-fsm]').length,
      bodyOverflow: document.body.scrollWidth > innerWidth,
      bounds: box ? { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width } : null,
      viewport: { width: innerWidth, height: innerHeight },
      nativeText: document.getElementById('fixture-native')?.textContent,
      nativeFocused: document.activeElement?.id === 'fixture-native-focus',
      hostCount: document.querySelectorAll('#nsp-command-center').length,
      disposed: window.fsmFixtureDisposed ?? 0, messages: window.fsmFixtureMessages ?? 0, writes: window.fsmFixtureWrites ?? 0, reads: window.fsmFixtureReadCommands ?? [],
      text: studio?.textContent?.slice(0, 1000),
    };
  },
};
window.fsmWorkbenchFixture = fixture;
