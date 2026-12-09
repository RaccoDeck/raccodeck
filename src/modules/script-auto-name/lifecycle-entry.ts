import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveFeatureLifecycleScope } from '../../core/lifecycle-scope-utils';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  beginHighRiskAction,
  completeHighRiskAction,
} from '../../core/storage/write-power-mode';

const BUTTON_ID = 'nsp-script-auto-name-button';
const SCRIPT_PATH = '/app/common/scripting/script.nl';
const SCRIPT_PREFIXES: Readonly<Record<string, string>> = Object.freeze({
  UE_: 'User Event',
  CS_: 'Client',
  SU_: 'Suitelet',
  MR_: 'Map/Reduce',
  SS_: 'Scheduled',
  RL_: 'RESTlet',
  WA_: 'Workflow Action',
  PL_: 'Portlet',
  SDF_: 'SDF',
  bundle_: 'Bundle',
});

let directScope: LifecycleScope | undefined;
let activeDocument: Document | undefined;

const lifecycle = (context: FeatureContext): LifecycleScope =>
  resolveFeatureLifecycleScope(context, directScope, (scope) => { directScope = scope; });

function isScriptPage(urlText: string, baseUrl: string): boolean {
  try {
    return new URL(urlText, baseUrl).pathname.toLowerCase() === SCRIPT_PATH;
  } catch {
    return false;
  }
}

function selectedScriptFileName(root: ParentNode = document): string {
  const display = root.querySelector<HTMLInputElement>('#scriptfile_display');
  if (display?.value) return display.value;
  const select = root.querySelector<HTMLSelectElement>('select#scriptfile, select[name="scriptfile"]');
  return select?.selectedOptions.item(0)?.textContent?.trim() ?? '';
}

function namesFromFile(fileName: string): { name: string; scriptId: string } | undefined {
  let cleanName = fileName.trim().split(/[\\/]/).pop()?.replace(/\.js$/i, '').trim() ?? '';
  if (!cleanName) return undefined;
  let typeDescription = '';
  for (const [prefix, description] of Object.entries(SCRIPT_PREFIXES)) {
    if (!cleanName.toUpperCase().startsWith(prefix.toUpperCase())) continue;
    typeDescription = description;
    cleanName = cleanName.slice(prefix.length);
    break;
  }
  cleanName = cleanName
    .replace(/[-_]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
    .join(' ');
  const name = typeDescription ? `${typeDescription} - ${cleanName}` : cleanName;
  const scriptId = `customscript_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`.slice(0, 40);
  return { name, scriptId };
}

function mountScriptAutoNaming(context: FeatureContext): void {
  const pageDocument = context.uiAdapter?.contentDocument ?? document;
  const pageWindow = pageDocument.defaultView ?? window;
  const PageEvent = (pageWindow as Window & typeof globalThis).Event;
  const PageMutationObserver = (pageWindow as Window & typeof globalThis).MutationObserver;
  const url = context.url || pageDocument.location.href;
  if (!isScriptPage(url, pageDocument.location.href) && !isScriptPage(pageDocument.location.href, url)) return;
  activeDocument = pageDocument;
  const nameInput = pageDocument.querySelector<HTMLInputElement>('#name');
  const idInput = pageDocument.querySelector<HTMLInputElement>('#scriptid');
  const nameCell = nameInput?.closest('td, [role="cell"], .uir-field-wrapper');
  if (!nameInput || !idInput || !nameCell) return;
  const scope = lifecycle(context);

  pageDocument.getElementById(BUTTON_ID)?.remove();
  let pending = false;
  const regenerate = (): void => {
    if (pending) return;
    const fileDisplay = pageDocument.querySelector<HTMLInputElement>('#scriptfile_display');
    const fileSelect = pageDocument.querySelector<HTMLSelectElement>('select#scriptfile, select[name="scriptfile"]');
    const fileName = selectedScriptFileName(pageDocument);
    const names = namesFromFile(fileName);
    if (!names) return;
    const documentUrl = pageDocument.location.href;
    const before = JSON.stringify({ name: nameInput.value, scriptId: idInput.value });
    const after = JSON.stringify({ name: names.name, scriptId: names.scriptId });
    if (after === before) return;
    const role = buildFeatureExclusionContext(url, pageDocument).role;
    pending = true;
    void (async () => {
      const intent = await beginHighRiskAction({
        actionId: 'apply-generated-script-names',
        featureId: 'script-auto-name',
        operation: 'recordTemplateApply',
        pageUrl: url,
        result: 'Script field update intent recorded; outcome pending.',
        riskLevel: 'write',
        role,
        safeguards: {
          backup: { hash: 'not-applicable', state: 'not-created' },
          dryRun: false,
          payload: {
            hash: `sha256:${sha256Hex(JSON.stringify({ after, before }))}`,
            marker: 'script-fields:name-scriptid',
          },
        },
        target: 'script-metadata-fields',
        targetUrl: url,
      });
      const contextIsCurrent = (): boolean =>
        !scope.signal.aborted &&
        pageDocument.location.href === documentUrl &&
        pageDocument.querySelector<HTMLInputElement>('#name') === nameInput &&
        pageDocument.querySelector<HTMLInputElement>('#scriptid') === idInput &&
        pageDocument.querySelector<HTMLInputElement>('#scriptfile_display') === fileDisplay &&
        pageDocument.querySelector<HTMLSelectElement>('select#scriptfile, select[name="scriptfile"]') === fileSelect &&
        nameInput.isConnected &&
        idInput.isConnected &&
        selectedScriptFileName(pageDocument) === fileName;
      if (!contextIsCurrent() ||
        before !== JSON.stringify({ name: nameInput.value, scriptId: idInput.value })) {
        await completeHighRiskAction(intent, {
          result: 'Script field update blocked because the target changed.',
          status: 'blocked',
        }).catch(() => undefined);
        return;
      }
      try {
        nameInput.value = names.name;
        nameInput.dispatchEvent(new PageEvent('input', { bubbles: true }));
        nameInput.dispatchEvent(new PageEvent('change', { bubbles: true }));
        if (!contextIsCurrent()) {
          await completeHighRiskAction(intent, {
            result: 'Script field update stopped because native events changed the target.',
            status: 'error',
          }).catch(() => undefined);
          return;
        }
        idInput.value = names.scriptId;
        idInput.dispatchEvent(new PageEvent('input', { bubbles: true }));
        idInput.dispatchEvent(new PageEvent('change', { bubbles: true }));
      } catch (error) {
        await completeHighRiskAction(intent, {
          result: 'Script field update failed.',
          status: 'error',
        }).catch(() => undefined);
        throw error;
      }
      const applied = contextIsCurrent() && after === JSON.stringify({
        name: nameInput.value,
        scriptId: idInput.value,
      });
      await completeHighRiskAction(intent, {
        result: applied
          ? 'Two script metadata fields updated on the current unsaved form.'
          : 'Script metadata fields changed during native form events.',
        status: applied ? 'success' : 'error',
      });
    })()
      .catch((error) => console.error(error))
      .finally(() => {
        pending = false;
      });
  };
  const fillWhenEmpty = (): void => {
    if (!nameInput.value.trim()) regenerate();
  };

  const button = pageDocument.createElement('button');
  button.id = BUTTON_ID;
  button.type = 'button';
  button.textContent = 'Auto-Name';
  button.className = 'nsp-button-secondary';
  button.style.fontSize = '11px';
  button.style.marginLeft = '8px';
  button.style.padding = '2px 6px';
  nameCell.append(button);
  scope.trackNode(button);
  scope.listen(button, 'click', (event) => {
    event.preventDefault();
    regenerate();
  });

  const display = pageDocument.querySelector<HTMLInputElement>('#scriptfile_display');
  const select = pageDocument.querySelector<HTMLSelectElement>('select#scriptfile, select[name="scriptfile"]');
  if (display) {
    scope.listen(display, 'input', fillWhenEmpty);
    scope.listen(display, 'change', fillWhenEmpty);
    scope.observe(new PageMutationObserver(fillWhenEmpty), display, {
      attributes: true,
      attributeFilter: ['value'],
    });
  } else if (select) {
    scope.listen(select, 'change', fillWhenEmpty);
  }
}

const entry: FeatureEntry = {
  onPageLoad: mountScriptAutoNaming,
  async onDisable(context) {
    const contextDocument = context.uiAdapter?.contentDocument ?? document;
    activeDocument?.getElementById(BUTTON_ID)?.remove();
    if (contextDocument !== activeDocument) contextDocument.getElementById(BUTTON_ID)?.remove();
    await directScope?.dispose();
    directScope = undefined;
    activeDocument = undefined;
  },
};

export default entry;
