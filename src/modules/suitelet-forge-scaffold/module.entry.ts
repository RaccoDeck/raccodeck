import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';

export type SuiteletTemplateType = 'form' | 'json-api' | 'search-viewer' | 'assistant';

export interface SuiteletFieldConfig {
  id: string;
  isMandatory?: boolean;
  label: string;
  type: 'TEXT' | 'INTEGER' | 'CURRENCY' | 'DATE' | 'SELECT' | 'MULTISELECT' | 'CHECKBOX' | 'LONGTEXT';
}

export interface SuiteletForgeConfig {
  clientScriptPath?: string;
  fields: SuiteletFieldConfig[];
  hasSublist?: boolean;
  pageTitle: string;
  scriptDescription?: string;
  scriptName: string;
  sublistId?: string;
  sublistLabel?: string;
  templateType: SuiteletTemplateType;
}

export const DEFAULT_SUITELET_CONFIG: SuiteletForgeConfig = {
  clientScriptPath: '',
  fields: [
    { id: 'custpage_entity', label: 'Customer / Entity', type: 'SELECT', isMandatory: true },
    { id: 'custpage_start_date', label: 'Start Date', type: 'DATE' },
    { id: 'custpage_memo', label: 'Notes / Memo', type: 'LONGTEXT' },
  ],
  hasSublist: true,
  pageTitle: 'Custom Utility Suitelet',
  scriptDescription: 'Generated SuiteScript 2.1 Suitelet Scaffold via RaccoDeck',
  scriptName: 'custom_utility_sl',
  sublistId: 'custpage_items',
  sublistLabel: 'Processed Lines',
  templateType: 'form',
};

export function generateSuiteletCode(config: SuiteletForgeConfig = DEFAULT_SUITELET_CONFIG): string {
  switch (config.templateType) {
    case 'json-api':
      return generateJsonApiSuitelet(config);
    case 'search-viewer':
      return generateSearchSuitelet(config);
    case 'assistant':
      return generateAssistantSuitelet(config);
    case 'form':
    default:
      return generateFormSuitelet(config);
  }
}

function generateFormSuitelet(config: SuiteletForgeConfig): string {
  const fieldsCode = config.fields
    .map(
      (f) => `    const ${f.id} = form.addField({
      id: '${f.id}',
      type: serverWidget.FieldType.${f.type},
      label: '${f.label}',
    });${f.isMandatory ? `\n    ${f.id}.isMandatory = true;` : ''}`,
    )
    .join('\n\n');

  let sublistCode = '';
  if (config.hasSublist) {
    sublistCode = `
    // Sublist Definition
    const sublist = form.addSublist({
      id: '${config.sublistId || 'custpage_sublist'}',
      type: serverWidget.SublistType.LIST,
      label: '${config.sublistLabel || 'Lines'}',
    });
    sublist.addField({ id: 'custpage_col_id', type: serverWidget.FieldType.TEXT, label: 'ID' });
    sublist.addField({ id: 'custpage_col_name', type: serverWidget.FieldType.TEXT, label: 'Name / Description' });
    sublist.addField({ id: 'custpage_col_status', type: serverWidget.FieldType.TEXT, label: 'Status' });
`;
  }

  let clientScriptCode = '';
  if (config.clientScriptPath) {
    clientScriptCode = `\n    form.clientScriptModulePath = '${config.clientScriptPath}';`;
  }

  return `/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 *
 * Description: ${config.scriptDescription || config.pageTitle}
 */
define(['N/ui/serverWidget', 'N/log'], (serverWidget, log) => {
  /**
   * Defines the Suitelet entry point.
   * @param {Object} scriptContext
   * @param {ServerRequest} scriptContext.request - The incoming request
   * @param {ServerResponse} scriptContext.response - The Suitelet response
   */
  const onRequest = (scriptContext) => {
    const { request, response } = scriptContext;

    if (request.method === 'GET') {
      try {
        const form = serverWidget.createForm({
          title: '${config.pageTitle}',
        });
${clientScriptCode}
${fieldsCode}
${sublistCode}
        form.addSubmitButton({
          label: 'Submit',
        });
        form.addButton({
          id: 'custpage_btn_cancel',
          label: 'Cancel',
          functionName: 'history.back()',
        });

        response.writePage(form);
      } catch (error) {
        log.error({ title: 'Error in Suitelet GET', details: error });
        response.write(\`<h3>An error occurred: \${error.message}</h3>\`);
      }
    } else {
      // POST Handling
      try {
        const params = request.parameters;
        log.audit({ title: 'Suitelet Submitted Data', details: params });

        // Build Confirmation Form
        const form = serverWidget.createForm({
          title: '${config.pageTitle} - Success',
        });
        const successMsg = form.addField({
          id: 'custpage_success_msg',
          type: serverWidget.FieldType.INLINEHTML,
          label: ' ',
        });
        successMsg.defaultValue = '<div style="padding: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; color: #065f46; font-size: 14px;"><strong>Success!</strong> Request has been processed successfully.</div>';

        form.addButton({
          id: 'custpage_btn_back',
          label: 'Go Back',
          functionName: 'history.back()',
        });

        response.writePage(form);
      } catch (error) {
        log.error({ title: 'Error in Suitelet POST', details: error });
        response.write(\`<h3>Error processing request: \${error.message}</h3>\`);
      }
    }
  };

  return { onRequest };
});
`;
}

function generateJsonApiSuitelet(config: SuiteletForgeConfig): string {
  return `/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 *
 * Description: REST/JSON Endpoint Suitelet
 */
define(['N/log'], (log) => {
  const onRequest = (scriptContext) => {
    const { request, response } = scriptContext;
    response.setHeader({
      name: 'Content-Type',
      value: 'application/json',
    });

    try {
      if (request.method === 'GET') {
        const id = request.parameters.id;
        const result = {
          success: true,
          timestamp: new Date().toISOString(),
          requestedId: id ?? null,
          data: { status: 'active', message: 'Ready' },
        };
        response.write(JSON.stringify(result));
      } else if (request.method === 'POST') {
        const body = request.body ? JSON.parse(request.body) : {};
        log.audit({ title: 'API Payload Received', details: body });

        const result = {
          success: true,
          action: body.action || 'default',
          recordsProcessed: Array.isArray(body.items) ? body.items.length : 0,
        };
        response.write(JSON.stringify(result));
      } else {
        response.write(JSON.stringify({ error: \`Method \${request.method} not allowed\` }));
      }
    } catch (error) {
      log.error({ title: 'JSON API Suitelet Exception', details: error });
      response.write(JSON.stringify({
        success: false,
        error: error.message,
      }));
    }
  };

  return { onRequest };
});
`;
}

function generateSearchSuitelet(config: SuiteletForgeConfig): string {
  return `/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 *
 * Description: Paginated Query / Search Results Viewer Suitelet
 */
define(['N/ui/serverWidget', 'N/query', 'N/log'], (serverWidget, query, log) => {
  const onRequest = (scriptContext) => {
    const { request, response } = scriptContext;

    try {
      const form = serverWidget.createForm({
        title: '${config.pageTitle} - Search Viewer',
      });

      const sublist = form.addSublist({
        id: 'custpage_results_sublist',
        type: serverWidget.SublistType.LIST,
        label: 'Results (Top 50)',
      });

      sublist.addField({ id: 'custpage_id', type: serverWidget.FieldType.TEXT, label: 'ID' });
      sublist.addField({ id: 'custpage_name', type: serverWidget.FieldType.TEXT, label: 'Name / Title' });
      sublist.addField({ id: 'custpage_email', type: serverWidget.FieldType.TEXT, label: 'Email / Details' });

      // Run SuiteQL Query
      const sql = "SELECT id, entityid AS name, email FROM customer WHERE isinactive = 'F' FETCH FIRST 50 ROWS ONLY";
      const queryResults = query.runSuiteQL({ query: sql }).asMappedResults();

      queryResults.forEach((row, index) => {
        if (row.id) sublist.setSublistValue({ id: 'custpage_id', line: index, value: String(row.id) });
        if (row.name) sublist.setSublistValue({ id: 'custpage_name', line: index, value: String(row.name) });
        if (row.email) sublist.setSublistValue({ id: 'custpage_email', line: index, value: String(row.email) });
      });

      response.writePage(form);
    } catch (error) {
      log.error({ title: 'Search Viewer Error', details: error });
      response.write(\`<h3>Query Error: \${error.message}</h3>\`);
    }
  };

  return { onRequest };
});
`;
}

function generateAssistantSuitelet(config: SuiteletForgeConfig): string {
  return `/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 *
 * Description: Step-by-step Assistant / Wizard Suitelet
 */
define(['N/ui/serverWidget', 'N/log'], (serverWidget, log) => {
  const onRequest = (scriptContext) => {
    const { request, response } = scriptContext;

    try {
      const assistant = serverWidget.createAssistant({
        title: '${config.pageTitle} - Setup Wizard',
      });

      const step1 = assistant.addStep({ id: 'step_primary', label: '1. Primary Information' });
      const step2 = assistant.addStep({ id: 'step_options', label: '2. Configuration Options' });
      const step3 = assistant.addStep({ id: 'step_review', label: '3. Review & Confirm' });

      const currentStep = assistant.currentStep;

      if (!currentStep || currentStep.id === 'step_primary') {
        assistant.addField({ id: 'custpage_name', type: serverWidget.FieldType.TEXT, label: 'Batch Name' });
        assistant.addField({ id: 'custpage_date', type: serverWidget.FieldType.DATE, label: 'Execution Date' });
      } else if (currentStep.id === 'step_options') {
        assistant.addField({ id: 'custpage_notify', type: serverWidget.FieldType.CHECKBOX, label: 'Send Email Notification on Complete' });
      }

      response.writePage(assistant);
    } catch (error) {
      log.error({ title: 'Assistant Suitelet Error', details: error });
      response.write(\`<h3>Wizard Error: \${error.message}</h3>\`);
    }
  };

  return { onRequest };
});
`;
}

export const entry: FeatureEntry = {
  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const panelDocument = container.ownerDocument;
    const panelWindow = panelDocument.defaultView ?? window;

    let currentConfig: SuiteletForgeConfig = { ...DEFAULT_SUITELET_CONFIG };

    const wrapper = panelDocument.createElement('div');
    wrapper.className = 'nsp-suitelet-forge-panel';
    wrapper.setAttribute('data-testid', 'suitelet-forge-panel');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b; max-height: 80vh; overflow-y: auto;';

    const header = panelDocument.createElement('div');
    header.style.cssText = 'font-weight: 600; font-size: 15px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; display: flex; justify-content: space-between; align-items: center;';
    header.innerHTML = '<span>⚡ Suitelet Forge 2.1 Scaffolder</span>';
    wrapper.appendChild(header);

    // Controls Row
    const controls = panelDocument.createElement('div');
    controls.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px;';

    // Type Selector
    const typeGroup = panelDocument.createElement('div');
    typeGroup.innerHTML = '<label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 4px;">Template Type:</label>';
    const typeSelect = panelDocument.createElement('select');
    typeSelect.setAttribute('data-testid', 'suitelet-forge-type-select');
    typeSelect.style.cssText = 'width: 100%; padding: 4px 6px; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 4px;';
    typeSelect.innerHTML = `
      <option value="form">Standard Form Suitelet (UI & Submit)</option>
      <option value="json-api">REST / JSON Endpoint Suitelet</option>
      <option value="search-viewer">Search & SuiteQL Viewer Suitelet</option>
      <option value="assistant">Multi-step Wizard Assistant Suitelet</option>
    `;
    typeGroup.appendChild(typeSelect);
    controls.appendChild(typeGroup);

    // Title Input
    const titleGroup = panelDocument.createElement('div');
    titleGroup.innerHTML = '<label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 4px;">Page Title:</label>';
    const titleInput = panelDocument.createElement('input');
    titleInput.setAttribute('data-testid', 'suitelet-forge-title-input');
    titleInput.style.cssText = 'width: 100%; padding: 4px 6px; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 4px; box-sizing: border-box;';
    titleInput.value = currentConfig.pageTitle;
    titleGroup.appendChild(titleInput);
    controls.appendChild(titleGroup);

    wrapper.appendChild(controls);

    // Code Box
    const codeArea = panelDocument.createElement('textarea');
    codeArea.setAttribute('data-testid', 'suitelet-forge-code-output');
    codeArea.style.cssText = 'width: 100%; height: 280px; font-family: monospace; font-size: 11px; background: #0f172a; color: #f8fafc; padding: 10px; border-radius: 6px; border: 1px solid #334155; box-sizing: border-box; resize: vertical;';
    codeArea.readOnly = true;
    codeArea.value = generateSuiteletCode(currentConfig);
    wrapper.appendChild(codeArea);

    // Action buttons
    const actions = panelDocument.createElement('div');
    actions.style.cssText = 'display: flex; gap: 8px; justify-content: flex-end; align-items: center;';

    const copyBtn = panelDocument.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('data-testid', 'suitelet-forge-copy-btn');
    copyBtn.className = 'nsp-suitelet-forge-btn is-primary';
    copyBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white;';
    copyBtn.textContent = '📋 Copy Suitelet Code';
    copyBtn.onclick = async () => {
      if (panelWindow.navigator.clipboard?.writeText) {
        await panelWindow.navigator.clipboard.writeText(codeArea.value);
        helpers.setStatus({ iconKey: 'check', text: 'Suitelet code copied to clipboard!', tone: 'success' });
      }
    };
    actions.appendChild(copyBtn);

    const downloadBtn = panelDocument.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.setAttribute('data-testid', 'suitelet-forge-download-btn');
    downloadBtn.className = 'nsp-suitelet-forge-btn';
    downloadBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white; color: #1e293b;';
    downloadBtn.textContent = '💾 Download .js File';
    downloadBtn.onclick = () => {
      const blob = new panelWindow.Blob([codeArea.value], { type: 'application/javascript' });
      const url = panelWindow.URL.createObjectURL(blob);
      const a = panelDocument.createElement('a');
      a.href = url;
      a.download = `${currentConfig.scriptName || 'suitelet'}.js`;
      a.click();
      panelWindow.URL.revokeObjectURL(url);
      helpers.setStatus({ iconKey: 'check', text: `Downloaded ${a.download}`, tone: 'success' });
    };
    actions.appendChild(downloadBtn);

    wrapper.appendChild(actions);

    // Wire events
    const updateCode = () => {
      currentConfig.templateType = typeSelect.value as SuiteletTemplateType;
      currentConfig.pageTitle = titleInput.value || 'Custom Utility Suitelet';
      codeArea.value = generateSuiteletCode(currentConfig);
    };

    typeSelect.addEventListener('change', updateCode);
    titleInput.addEventListener('input', updateCode);

    container.appendChild(wrapper);
  },
};

export default entry;
