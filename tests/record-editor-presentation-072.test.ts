// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ storage: {} as Record<string, unknown>, send: vi.fn(), listeners: new Set<Function>() }));
vi.mock('wxt/browser', () => ({ browser: {
 runtime: { id: 'editor-presentation-072', getURL: (p: string) => p, sendMessage: native.send },
 i18n: { getMessage: () => '', getUILanguage: () => 'en' },
 storage: { local: { get: async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(k => Object.hasOwn(native.storage, k)).map(k => [k, structuredClone(native.storage[k])])), set: async (items: object) => Object.assign(native.storage, structuredClone(items)) }, onChanged: { addListener: (fn: Function) => native.listeners.add(fn), removeListener: (fn: Function) => native.listeners.delete(fn) } },
} }));
// Frozen bilingual fixture labels fill only keys absent from the real catalogue.
const editorLabels = vi.hoisted(() => ({
  "recordEditorDisabledTitle": {
    "en": "Record Editor module disabled",
    "fr": "Module Record Editor désactivé"
  },
  "recordEditorDisabledHelp": {
    "en": "Enable Record Editor to prepare one scoped mutation at a time.",
    "fr": "Activez Record Editor pour préparer une modification ciblée à la fois."
  },
  "recordEditorInspectorBoundary": {
    "en": "The Record Inspector remains read-only. This editor validates targets and before-state before writing.",
    "fr": "Record Inspector reste en lecture seule. Cet éditeur vérifie la cible et son état initial avant toute écriture."
  },
  "recordEditorAuditTitle": {
    "en": "Audit",
    "fr": "Audit"
  },
  "recordEditorAuditEmpty": {
    "en": "No local write audit entries yet.",
    "fr": "Aucune entrée d’audit locale pour le moment."
  },
  "recordEditorAuditCaption": {
    "en": "Latest local audit entries; these do not establish a restorable backup.",
    "fr": "Dernières entrées d’audit locales ; elles ne constituent pas une sauvegarde restaurable."
  },
  "recordEditorAuditTime": {
    "en": "Time",
    "fr": "Date"
  },
  "recordEditorAuditStatus": {
    "en": "Status",
    "fr": "État"
  },
  "recordEditorAuditCapability": {
    "en": "Capability",
    "fr": "Capacité"
  },
  "recordEditorAuditRecord": {
    "en": "Record",
    "fr": "Enregistrement"
  },
  "recordEditorTarget": {
    "en": "Target",
    "fr": "Cible"
  },
  "recordEditorAuditError": {
    "en": "Error",
    "fr": "Erreur"
  },
  "recordEditorOwnerUnavailable": {
    "en": "Original Editor owner is unavailable in this document.",
    "fr": "Le propriétaire initial de l’éditeur est indisponible dans ce document."
  },
  "recordEditorTemplatesTitle": {
    "en": "Record value templates",
    "fr": "Modèles de valeurs"
  },
  "recordEditorTemplatesHelp": {
    "en": "Templates are stored locally and apply only their explicit field/value assignments to the current record.",
    "fr": "Les modèles sont stockés localement et appliquent uniquement leurs affectations explicites de champs et valeurs à l’enregistrement courant."
  },
  "recordEditorTemplateName": {
    "en": "Template name",
    "fr": "Nom du modèle"
  },
  "recordEditorTemplateField": {
    "en": "Template field",
    "fr": "Champ du modèle"
  },
  "recordEditorTemplateValue": {
    "en": "Template value",
    "fr": "Valeur du modèle"
  },
  "recordEditorAdditionalFields": {
    "en": "Additional fields",
    "fr": "Champs supplémentaires"
  },
  "recordEditorAssignmentsPlaceholder": {
    "en": "fieldid=value, one per line",
    "fr": "fieldid=valeur, un par ligne"
  },
  "recordEditorSaveTemplate": {
    "en": "Save local template",
    "fr": "Enregistrer le modèle local"
  },
  "recordEditorTemplateSaved": {
    "en": "Local template saved.",
    "fr": "Modèle local enregistré."
  },
  "recordEditorTemplatesEmpty": {
    "en": "No local templates saved yet.",
    "fr": "Aucun modèle local enregistré."
  },
  "recordEditorSavedTemplate": {
    "en": "Saved template",
    "fr": "Modèle enregistré"
  },
  "recordEditorApplyTemplate": {
    "en": "Apply template",
    "fr": "Appliquer le modèle"
  },
  "recordEditorBatchTitle": {
    "en": "Sublist batch edits",
    "fr": "Modifications par lot de sous-liste"
  },
  "recordEditorBatchHelp": {
    "en": "Batch edits run one cell at a time, stop on first error, and re-read stale values before each submit.",
    "fr": "Les modifications s’exécutent cellule par cellule, s’arrêtent à la première erreur et relisent les valeurs initiales avant chaque envoi."
  },
  "recordEditorSublistEmpty": {
    "en": "No sublist rows were captured for this record snapshot.",
    "fr": "Aucune ligne de sous-liste capturée dans cet aperçu."
  },
  "recordEditorSublist": {
    "en": "Sublist",
    "fr": "Sous-liste"
  },
  "recordEditorDefaultColumn": {
    "en": "Default column",
    "fr": "Colonne par défaut"
  },
  "recordEditorBatchLines": {
    "en": "Batch lines",
    "fr": "Lignes du lot"
  },
  "recordEditorBatchPlaceholder": {
    "en": "1=3 or 1.quantity=3 or 1,quantity,3",
    "fr": "1=3 ou 1.quantity=3 ou 1,quantity,3"
  },
  "recordEditorApplyBatch": {
    "en": "Apply sublist batch",
    "fr": "Appliquer le lot de sous-liste"
  },
  "recordEditorBatchEmpty": {
    "en": "No valid batch edits parsed yet.",
    "fr": "Aucune modification valide du lot pour le moment."
  },
  "recordEditorNavigationTitle": {
    "en": "Create, copy, and edit helpers",
    "fr": "Aides de création, copie et modification"
  },
  "recordEditorNavigationHelp": {
    "en": "These helpers only navigate to native NetSuite pages; they do not submit or save records.",
    "fr": "Ces aides ouvrent uniquement les pages natives NetSuite ; elles ne soumettent et n’enregistrent aucun enregistrement."
  },
  "recordEditorOpenEdit": {
    "en": "Open Edit mode",
    "fr": "Ouvrir le mode modification"
  },
  "recordEditorOpenCreate": {
    "en": "Open Create helper",
    "fr": "Ouvrir l’aide de création"
  },
  "recordEditorOpenCopy": {
    "en": "Open Copy helper",
    "fr": "Ouvrir l’aide de copie"
  },
  "recordEditorCleanupTitle": {
    "en": "Disposable record cleanup",
    "fr": "Suppression d’un enregistrement de test"
  },
  "recordEditorCleanupUnavailable": {
    "en": "No disposable UAT marker was found in memo/comment fields. This cleanup action remains unavailable.",
    "fr": "Aucun marqueur UAT de test trouvé dans les champs mémo ou commentaire. Cette suppression reste indisponible."
  },
  "recordEditorDelete": {
    "en": "Delete record",
    "fr": "Supprimer l’enregistrement"
  },
  "recordEditorSummaryTitle": {
    "en": "Record summary",
    "fr": "Résumé de l’enregistrement"
  },
  "recordEditorUnknownType": {
    "en": "(unknown type)",
    "fr": "(type inconnu)"
  },
  "recordEditorUnknownId": {
    "en": "(unknown id)",
    "fr": "(identifiant inconnu)"
  },
  "recordEditorSummaryHelp": {
    "en": "Every mutation is explicit, scoped to the current record, and audited locally.",
    "fr": "Chaque modification est explicite, limitée à l’enregistrement courant et auditée localement."
  },
  "recordEditorSnapshotUnavailable": {
    "en": "Snapshot unavailable",
    "fr": "Aperçu indisponible"
  },
  "recordEditorDraftTitle": {
    "en": "Draft change",
    "fr": "Préparer une modification"
  },
  "recordEditorBodyField": {
    "en": "Body field",
    "fr": "Champ principal"
  },
  "recordEditorSublistField": {
    "en": "Sublist field",
    "fr": "Champ de sous-liste"
  },
  "recordEditorField": {
    "en": "Field",
    "fr": "Champ"
  },
  "recordEditorLine": {
    "en": "Line",
    "fr": "Ligne"
  },
  "recordEditorColumn": {
    "en": "Column",
    "fr": "Colonne"
  },
  "recordEditorNewValue": {
    "en": "New value",
    "fr": "Nouvelle valeur"
  },
  "recordEditorApplyTitle": {
    "en": "Apply draft",
    "fr": "Appliquer la modification préparée"
  },
  "recordEditorApplyHelp": {
    "en": "The explicit target and before/after values above are sent through the scoped write runner.",
    "fr": "La cible explicite et les valeurs avant et après ci-dessus sont envoyées par l’exécuteur d’écriture ciblée."
  },
  "recordEditorApply": {
    "en": "Apply change",
    "fr": "Appliquer la modification"
  },
  "recordEditorApplying": {
    "en": "Applying...",
    "fr": "Application…"
  },
  "recordEditorAppliedRefreshed": {
    "en": "Change applied. Snapshot refreshed.",
    "fr": "Modification appliquée. Aperçu actualisé."
  },
  "recordEditorCancel": {
    "en": "Cancel draft",
    "fr": "Annuler la modification préparée"
  },
  "recordEditorPreparing": {
    "en": "Preparing Record Editor...",
    "fr": "Préparation de Record Editor…"
  },
  "recordEditorChecking": {
    "en": "Checking module toggle and record snapshot...",
    "fr": "Vérification du module et de l’aperçu de l’enregistrement…"
  },
  "recordEditorJsonDraftLabel": {
    "en": "Body-field JSON draft",
    "fr": "Modification JSON des champs principaux"
  },
  "recordEditorFieldsCount": {
    "en": "fields",
    "fr": "champs"
  },
  "recordEditorLinesCount": {
    "en": "lines",
    "fr": "lignes"
  },
  "recordEditorMarker": {
    "en": "Marker",
    "fr": "Marqueur"
  },
  "recordEditorMarkerFoundIn": {
    "en": "found in",
    "fr": "trouvé dans"
  },
  "recordEditorAuditState_success": {
    "en": "success",
    "fr": "réussite"
  },
  "recordEditorAuditState_error": {
    "en": "error",
    "fr": "erreur"
  },
  "recordEditorAuditState_blocked": {
    "en": "blocked",
    "fr": "bloqué"
  },
  "recordEditorAuditState_cancelled": {
    "en": "cancelled",
    "fr": "annulé"
  },
  "recordEditorAuditState_unknown": {
    "en": "unknown",
    "fr": "inconnu"
  },
  "recordEditorAuditState_intent_recorded": {
    "en": "intent-recorded",
    "fr": "intention enregistrée"
  },
  "recordEditorAuditState_delegated_unobservable": {
    "en": "delegated-unobservable",
    "fr": "délégué, résultat non observable"
  }
}));
vi.mock('../public/_locales/en/messages.json', async original => {
 const actual = await original<{ default: Record<string, unknown> }>();
 return { default: { ...actual.default, ...Object.fromEntries(Object.entries(editorLabels).filter(([key]) => !Object.hasOwn(actual.default, key)).map(([key,pair]) => [key,{ message: pair.en }])) } };
});
vi.mock('../public/_locales/fr/messages.json', async original => {
 const actual = await original<{ default: Record<string, unknown> }>();
 return { default: { ...actual.default, ...Object.fromEntries(Object.entries(editorLabels).filter(([key]) => !Object.hasOwn(actual.default, key)).map(([key,pair]) => [key,{ message: pair.fr }])) } };
});
import { renderRecordEditorPowerModePanel, buildRecordObjectDraft } from '../src/modules/record-editor-power-mode/module.entry';
import { setTestLocale, disposeLocaleRuntime } from '../src/ui/i18n';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import type { FeatureContext } from '../src/core/feature-contract';
import type { RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import type { WriteAuditEntry } from '../src/core/storage/write-power-mode';
const snapshot: RecordObjectSnapshot = { id: '123', type: 'salesorder', fields: [{ id: 'memo', value: 'Before 漢', text: '' }, { id: 'entity', value: '999', text: 'Source name' }], sublists: [{ id: 'item', fields: ['quantity'], lineCount: 1, fieldLimit: 40, lineLimit: 100, rows: [{ line: 0, values: { quantity: { value: '2', text: '' } } }], source: 'xml', truncated: false, warnings: [] }], metadata: { source: 'xml', suiteScript1Enriched: true, usedEditMode: false }, warnings: [] };
type Options = NonNullable<Parameters<typeof renderRecordEditorPowerModePanel>[4]>;
let container: HTMLDivElement;
let scope: LifecycleScope;
let uninstall: () => void;
function node<T extends HTMLElement>(id: string): T { const n = container.querySelector(`[data-testid="${id}"]`); if (!n) throw new Error(`Missing ${id}`); return n as T; }
function mount(options: Options = {}, state: Parameters<typeof renderRecordEditorPowerModePanel>[3] = {}, context: FeatureContext = { url: location.href, scope }) {
 renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, { afterValue: 'Prepared 漢', batchLinesText: '1=3', ...state }, { templates: [], ...options });
}
beforeEach(() => {
 (window as any).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123');
 document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
 native.storage = {}; native.send.mockReset(); native.listeners.clear(); setTestLocale('en'); scope = new LifecycleScope(); container = document.createElement('div'); container.style.width = '390px'; document.body.append(container);
 const executor = new AuditStorageMutationExecutor({ get: async () => structuredClone(native.storage), set: async items => { Object.assign(native.storage, structuredClone(items)); } });
 uninstall = installLocalAuditStorageMutationExecutor(mutation => executor.execute(mutation));
});
afterEach(async () => { await scope.dispose(); uninstall(); disposeLocaleRuntime(); container.remove(); vi.restoreAllMocks(); });

describe('actual Record Editor presentation', () => {
 it.each(['en', 'fr'] as const)('translates hyphenated audit statuses through valid browser message keys in %s without changing entries', locale => {
  setTestLocale(locale);
  const entries = ['intent-recorded', 'delegated-unobservable'].map(status => Object.freeze({ timestamp: '2026-10-03T00:00:00Z', status, operation: 'bodyField', recordType: 'salesorder', recordId: '123', fieldId: 'memo' } as WriteAuditEntry));
  mount({ auditEntries: entries });
  const statusCells = Array.from(container.querySelectorAll('table tbody tr'), row => row.children[1]?.textContent);
  expect(statusCells).toEqual(locale === 'fr' ? ['intention enregistrée', 'délégué, résultat non observable'] : ['intent-recorded', 'delegated-unobservable']);
  expect(entries.map(entry => entry.status)).toEqual(['intent-recorded', 'delegated-unobservable']);
  expect(native.send).not.toHaveBeenCalled();
 });
 it.each(['en', 'fr'] as const)('renders %s labels while preserving source identifiers, values, JSON and links', locale => {
  setTestLocale(locale); mount();
  expect(container.querySelector('h3')?.textContent).toBe(locale === 'fr' ? 'Résumé de l’enregistrement' : 'Record summary');
  expect(node<HTMLSelectElement>('record-editor-body-field').value).toBe('memo'); expect(node<HTMLInputElement>('record-editor-after-value').value).toBe('Prepared 漢');
  expect(node<HTMLTextAreaElement>('record-object-json').value).toBe(buildRecordObjectDraft(snapshot));
  expect(node<HTMLAnchorElement>('record-helper-edit').href).toContain('id=123&e=T'); expect(node<HTMLAnchorElement>('record-helper-copy').href).toContain('cp=T');
  expect(node('record-editor-apply').textContent).toBe(locale === 'fr' ? 'Appliquer la modification' : 'Apply change'); expect(native.send).not.toHaveBeenCalled();
 });
 it('does not infer success from English words without an explicit typed tone', () => {
  mount({ statusText: 'success applied saved deleted refreshed' }); const status = node('record-editor-status'); expect(status.className).toBe('muted'); expect(status.getAttribute('role')).toBe('status'); expect(status.getAttribute('aria-live')).toBe('polite'); expect(status.getAttribute('aria-atomic')).toBe('true');
 });
 it.each(['en','fr'] as const)('keeps unknown/unconfirmed/audit-pending status warning in %s', locale => {
  setTestLocale(locale); const text = locale === 'fr' ? 'Résultat inconnu, non confirmé ; audit final en attente.' : 'Outcome unknown, unconfirmed; terminal audit pending.'; mount({ statusText: text, statusTone: 'warning' }); expect(node('record-editor-status').className).toBe('warning'); expect(node('record-editor-status').textContent).toBe(text); expect(native.send).not.toHaveBeenCalled();
 });
 it.each(['neutral','success','warning','error'] as const)('renders supplied %s state without changing its text', tone => {
  mount({ statusText: 'État fourni par le producteur', statusTone: tone }); expect(node('record-editor-status').className).toBe(tone === 'neutral' ? 'muted' : tone); expect(node('record-editor-status').textContent).toBe('État fourni par le producteur');
 });
 it.each(['en','fr'] as const)('shows disabled entry without any mutation controls in %s', locale => {
  setTestLocale(locale); mount({ recordEditorEnabled: false }); expect(container.textContent).toContain(locale === 'fr' ? 'Module Record Editor désactivé' : 'Record Editor module disabled'); expect(container.querySelector('[data-testid="record-editor-apply"]')).toBeNull(); expect(native.send).not.toHaveBeenCalled();
 });
 it('keeps unavailable and unknown record identity separate from empty data', () => {
  setTestLocale('fr'); renderRecordEditorPowerModePanel(container, { ok: false, error: 'Authoritative reader failure' }, { url: location.href, scope }); expect(container.textContent).toContain('Aperçu indisponible'); expect(container.textContent).toContain('type inconnu'); expect(container.textContent).toContain('Authoritative reader failure'); expect(container.querySelector('[data-testid="record-editor-apply"]')).toBeNull();
 });
 it('retains empty snapshot limits and disables actual Apply', () => {
  renderRecordEditorPowerModePanel(container, { ok: true, data: { ...snapshot, fields: [], sublists: [] } }, { url: location.href, scope }); expect(node<HTMLButtonElement>('record-editor-apply').disabled).toBe(true); expect(container.textContent).toContain('No sublist rows were captured'); expect(container.querySelector('[data-testid="record-delete-apply"]')).toBeNull();
 });
 it.each(['record-editor-after-value','record-template-name','record-template-value','record-template-fields','record-batch-lines','record-object-json'])('retains %s node, caret and composition without a native message', id => {
  setTestLocale('fr'); mount(); const input = node<HTMLInputElement | HTMLTextAreaElement>(id); input.focus(); input.value = 'Nouveau 漢 draft'; input.setSelectionRange(2,7); input.dispatchEvent(new CompositionEvent('compositionstart',{ bubbles:true })); input.dispatchEvent(new InputEvent('input',{ bubbles:true,isComposing:true })); expect(node(id)).toBe(input); expect(document.activeElement).toBe(input); expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(7); expect(node<HTMLButtonElement>('record-editor-apply').disabled).toBe(id === 'record-editor-after-value'); input.dispatchEvent(new CompositionEvent('compositionend',{ bubbles:true })); expect(node(id)).toBe(input); expect(input.value).toBe('Nouveau 漢 draft'); expect(native.send).not.toHaveBeenCalled();
 });
 it('uses actual JSON review and parser to disable invalid and unchanged drafts', () => {
  mount(); const json = node<HTMLTextAreaElement>('record-object-json'); json.value = '{invalid'; json.dispatchEvent(new InputEvent('input',{ bubbles:true })); node('record-object-review').click(); expect(node<HTMLButtonElement>('record-object-apply').disabled).toBe(true); json.value = buildRecordObjectDraft(snapshot); json.dispatchEvent(new InputEvent('input',{ bubbles:true })); node('record-object-review').click(); expect(node<HTMLButtonElement>('record-object-apply').disabled).toBe(true); expect(container.textContent).toContain('no field changes'); expect(native.send).not.toHaveBeenCalled();
 });
 it('keeps actual field labels, table caption/headers and bounded textarea styles on a narrow owned host', () => {
  const audit = { timestamp: '2026-10-02T00:00:00Z', status: 'error', operation: 'bodyField', recordType: 'salesorder', recordId: '123', fieldId: 'memo', beforePreview: 'Before', afterPreview: 'After', error: 'Unconfirmed' } as WriteAuditEntry;
  mount({ auditEntries: [audit] }); for (const control of container.querySelectorAll('input,select,textarea')) expect(control.closest('label')).not.toBeNull(); expect(container.querySelector('table caption')?.textContent).toContain('not establish a restorable backup'); for (const th of container.querySelectorAll('th')) expect(th.getAttribute('scope')).toBe('col');
  const textarea = node<HTMLTextAreaElement>('record-object-json'); expect(getComputedStyle(textarea).width).toBe('100%'); expect(getComputedStyle(textarea).maxHeight).toBe('320px'); expect(getComputedStyle(textarea).boxSizing).toBe('border-box'); expect(getComputedStyle(container.querySelector('.grid')!).display).toBe('grid'); expect(getComputedStyle(container.querySelector('.nsp-record-editor')!).overflowWrap).toBe('anywhere');
 });
 it('localizes the real unavailable-owner failure with genuine durable audit and no native dispatch', async () => {
  setTestLocale('fr'); mount({}, {}, { url: location.href }); node('record-editor-apply').click(); await vi.waitFor(() => expect(container.textContent).toContain('Le propriétaire initial de l’éditeur est indisponible')); expect(native.send).not.toHaveBeenCalled(); expect(native.storage.highRiskAuditLog).toBeDefined(); expect(container.querySelector('[role="status"]')?.className).toBe('warning');
 });
});
