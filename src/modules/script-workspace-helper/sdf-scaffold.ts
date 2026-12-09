import JSZip from 'jszip';
import type { ScriptWorkspaceContext } from '../../core/netsuite/script-workspace';

export interface SdfScaffoldFile {
  path: string;
  content: string;
}

export interface SdfProjectScaffold {
  projectName: string;
  scriptId: string;
  deployId: string;
  scriptTypeTag: string;
  scriptTypeLabel: string;
  scriptFilename: string;
  files: SdfScaffoldFile[];
  warnings: string[];
}

export interface InferredScriptMetadata {
  scriptId: string;
  deployId: string;
  scriptTypeTag: string;
  scriptTypeLabel: string;
  scriptFilename: string;
  scriptTitle: string;
}

const SCRIPT_TYPES = {
  suitelet: 'Suitelet', restlet: 'Restlet', usereventscript: 'UserEventScript',
  clientscript: 'ClientScript', mapreducescript: 'MapReduceScript', scheduledscript: 'ScheduledScript',
  workflowactionscript: 'WorkflowActionScript', portlet: 'Portlet',
} as const;
const RECORD_DEPLOYMENTS = new Set(['usereventscript', 'clientscript', 'workflowactionscript']);
function xmlValue(value: string): string {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value)) throw new Error('Invalid XML character.');
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
}
function validateId(value: string, prefix: string): string {
  if (!value.startsWith(prefix) || !/^[a-z0-9_]+$/.test(value) || value.length > 40 || value.length <= prefix.length) {
    throw new Error('Script and deployment IDs require a valid prefix and at most 40 characters.');
  }
  return value;
}
function validateMetadata(metadata: InferredScriptMetadata): void {
  if (!Object.hasOwn(SCRIPT_TYPES, metadata.scriptTypeTag)) throw new Error('Unsupported script type.');
  validateId(metadata.scriptId, 'customscript_'); validateId(metadata.deployId, 'customdeploy_');
  if (!metadata.scriptTitle.trim() || metadata.scriptTitle.length > 40) throw new Error('Script title must contain 1–40 characters.');
  if (!/\.js$/i.test(metadata.scriptFilename) || /[\/\\\[\]\u0000-\u001f]/.test(metadata.scriptFilename)
    || metadata.scriptFilename.length > 255 || metadata.scriptFilename.startsWith('.')) {
    throw new Error('A single JavaScript .js filename is required; TypeScript must be compiled first.');
  }
}

/**
 * Normalizes a script ID to NetSuite convention (starts with customscript_).
 */
export function normalizeScriptId(rawId?: string): string {
  if (!rawId || rawId.trim() === '') return 'customscript_sample_script';
  const clean = rawId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  return validateId(clean.startsWith('customscript_') ? clean : `customscript_${clean}`, 'customscript_');
}

/**
 * Normalizes a deployment ID to NetSuite convention (starts with customdeploy_).
 */
export function normalizeDeployId(rawId?: string): string {
  if (!rawId || rawId.trim() === '') return 'customdeploy_1';
  const clean = rawId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  return validateId(clean.startsWith('customdeploy_') ? clean : `customdeploy_${clean}`, 'customdeploy_');
}

/**
 * Infers script metadata from the collected script workspace context.
 */
export function inferScriptMetadata(context: ScriptWorkspaceContext): InferredScriptMetadata {
  const rawScriptId = context.scriptId
    ?? context.visibleFields['scriptid']
    ?? 'customscript_scaffold';
  const scriptId = normalizeScriptId(rawScriptId);

  const rawDeployId = context.deployId
    ?? context.visibleFields['deployid']
    ?? 'customdeploy_1';
  const deployId = normalizeDeployId(rawDeployId);

  const scriptTitle = context.visibleFields['name']
    ?? context.visibleFields['title']
    ?? scriptId.replace(/^customscript_/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  // A declared type takes precedence over helper function names in a source summary.
  const visibleType = (context.visibleFields['scripttype'] ?? context.visibleFields['type'] ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const allEntryPoints = context.sources.flatMap((s) => s.entryPoints.map((ep) => ep.toLowerCase()));
  const aliases: Record<string, keyof typeof SCRIPT_TYPES> = {
    suitelet: 'suitelet', restlet: 'restlet', userevent: 'usereventscript', usereventscript: 'usereventscript',
    client: 'clientscript', clientscript: 'clientscript', mapreduce: 'mapreducescript', mapreducescript: 'mapreducescript',
    scheduled: 'scheduledscript', scheduledscript: 'scheduledscript', workflowaction: 'workflowactionscript',
    workflowactionscript: 'workflowactionscript', portlet: 'portlet',
  };
  let scriptTypeTag = Object.hasOwn(aliases, visibleType) ? aliases[visibleType] : undefined;
  if (visibleType && !scriptTypeTag) throw new Error('The declared script type is unsupported.');
  if (!scriptTypeTag) {
    const matches: (keyof typeof SCRIPT_TYPES)[] = [];
    const add = (tag: keyof typeof SCRIPT_TYPES, entryPoints: string[]) => {
      if (allEntryPoints.some((point) => entryPoints.includes(point))) matches.push(tag);
    };
    add('restlet', ['get', 'post', 'put', 'delete']); add('usereventscript', ['beforeload', 'beforesubmit', 'aftersubmit']);
    add('clientscript', ['pageinit', 'fieldchanged', 'saverecord', 'validateline']);
    add('mapreducescript', ['getinputdata', 'map', 'reduce', 'summarize']); add('scheduledscript', ['execute']);
    add('workflowactionscript', ['onaction']); add('portlet', ['render']); add('suitelet', ['onrequest']);
    if (context.pageKind === 'restlet' || context.pageKind === 'suitelet') matches.push(context.pageKind);
    const unique = [...new Set(matches)];
    if (unique.length !== 1) throw new Error('Script type is unknown or ambiguous.');
    scriptTypeTag = unique[0];
  }
  const scriptTypeLabel = SCRIPT_TYPES[scriptTypeTag];

  // Infer filename
  let scriptFilename = `${scriptId.replace(/^customscript_/, '')}.js`;
  const firstSourceLabel = context.sources[0]?.label;
  if (firstSourceLabel && /\.(?:js|ts|mjs)$/i.test(firstSourceLabel)) {
    scriptFilename = firstSourceLabel.split('/').pop()?.split('\\').pop() ?? scriptFilename;
  } else if (context.visibleFields['scriptfile']) {
    const raw = context.visibleFields['scriptfile'];
    const parts = raw.split(/[\/\\]/);
    const candidate = parts[parts.length - 1];
    if (/\.(?:js|ts|mjs)$/i.test(candidate)) {
      scriptFilename = candidate;
    }
  }

  const metadata = {
    scriptId,
    deployId,
    scriptTypeTag,
    scriptTypeLabel,
    scriptFilename,
    scriptTitle,
  };
  validateMetadata(metadata);
  return metadata;
}

/**
 * Generates standard SuiteCloud SDF manifest.xml.
 */
export function generateSdfManifestXml(projectName: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest projecttype="ACCOUNTCUSTOMIZATION">
    <projectname>${xmlValue(projectName)}</projectname>
    <frameworkversion>1.0</frameworkversion>
    <dependencies>
        <features>
            <feature required="true">SERVERSIDESCRIPTING</feature>
        </features>
    </dependencies>
</manifest>
`;
}

/**
 * Generates standard SuiteCloud SDF deploy.xml.
 */
export function generateSdfDeployXml(scriptFilename: string, scriptId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<deploy>
    <files>
        <path>~/FileCabinet/SuiteScripts/${xmlValue(scriptFilename)}</path>
    </files>
    <objects>
        <path>~/Objects/${xmlValue(scriptId)}.xml</path>
    </objects>
</deploy>
`;
}

/**
 * Generates NetSuite SDF Script Object XML definition.
 */
export function generateSdfObjectXml(metadata: InferredScriptMetadata): string {
  validateMetadata(metadata);
  const { scriptId, deployId, scriptTypeTag, scriptFilename, scriptTitle } = metadata;
  const deployment = RECORD_DEPLOYMENTS.has(scriptTypeTag) ? '' : `    <scriptdeployments>
        <scriptdeployment scriptid="${xmlValue(deployId)}">
            <isdeployed>F</isdeployed>
            <loglevel>DEBUG</loglevel>
            <status>${['scheduledscript', 'mapreducescript'].includes(scriptTypeTag) ? 'NOTSCHEDULED' : 'TESTING'}</status>
            <title>${xmlValue(scriptTitle)}</title>
        </scriptdeployment>
    </scriptdeployments>
`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${scriptTypeTag} scriptid="${scriptId}">
    <name>${xmlValue(scriptTitle)}</name>
    <notifyadmins>F</notifyadmins>
    <notifyowner>T</notifyowner>
    <notifyuser>F</notifyuser>
${scriptTypeTag === 'portlet' ? '    <portlettype>HTML</portlettype>\n' : ''}    <scriptfile>[/SuiteScripts/${xmlValue(scriptFilename)}]</scriptfile>
${deployment}</${scriptTypeTag}>
`;
}

/**
 * Generates boilerplate SuiteScript 2.1 code according to the script type.
 */
export function generateSuiteScriptBoilerplate(metadata: InferredScriptMetadata): string {
  validateMetadata(metadata);
  const scriptTypeLabel = SCRIPT_TYPES[metadata.scriptTypeTag as keyof typeof SCRIPT_TYPES];

  let body = '';
  switch (metadata.scriptTypeTag) {
    case 'suitelet':
      body = `    /**
     * Defines the Suitelet entry point.
     * @param {Object} scriptContext
     * @param {ServerRequest} scriptContext.request - Incoming request
     * @param {ServerResponse} scriptContext.response - Suitelet response
     * @since 2024.1
     */
    const onRequest = (scriptContext) => {
        const { request, response } = scriptContext;
        if (request.method === 'GET') {
            log.audit({ title: 'Suitelet Invoked', details: 'GET request processed' });
            response.write({ output: 'Hello from SuiteCloud SDF!' });
        }
    };

    return { onRequest };`;
      break;

    case 'usereventscript':
      body = `    /**
     * Defines the function definition that is executed before record is loaded.
     * @param {Object} scriptContext
     * @param {Record} scriptContext.newRecord - New record
     * @param {string} scriptContext.type - Trigger type
     */
    const beforeLoad = (scriptContext) => {
        log.debug({ title: 'beforeLoad', details: \`Type: \${scriptContext.type}\` });
    };

    /**
     * Defines the function definition that is executed before record is submitted.
     */
    const beforeSubmit = (scriptContext) => {
        log.debug({ title: 'beforeSubmit', details: \`Type: \${scriptContext.type}\` });
    };

    /**
     * Defines the function definition that is executed after record is submitted.
     */
    const afterSubmit = (scriptContext) => {
        log.debug({ title: 'afterSubmit', details: \`Type: \${scriptContext.type}\` });
    };

    return { beforeLoad, beforeSubmit, afterSubmit };`;
      break;

    case 'clientscript':
      body = `    /**
     * Function to be executed after page is initialized.
     * @param {Object} scriptContext
     */
    const pageInit = (scriptContext) => {
        console.log('Client script initialized on record', scriptContext.currentRecord.id);
    };

    /**
     * Function to be executed when field is changed.
     */
    const fieldChanged = (scriptContext) => {
        console.log('Field changed:', scriptContext.fieldId);
    };

    return { pageInit, fieldChanged };`;
      break;

    case 'restlet':
      body = `    /**
     * Defines the RESTlet entry points.
     */
    const get = (requestParams) => {
        log.audit({ title: 'RESTlet GET', details: requestParams });
        return { status: 'success', data: requestParams };
    };

    const post = (requestBody) => {
        log.audit({ title: 'RESTlet POST', details: requestBody });
        return { status: 'created', received: requestBody };
    };

    return { get, post };`;
      break;

    case 'mapreducescript':
      body = `    const getInputData = () => {
        return search.create({
            type: search.Type.CUSTOMER,
            filters: [['isinactive', 'is', 'F']],
            columns: ['internalid', 'entityid']
        });
    };

    const map = (mapContext) => {
        const result = JSON.parse(mapContext.value);
        mapContext.write({ key: result.id, value: result.values });
    };

    const summarize = (summaryContext) => {
        log.audit({ title: 'Map/Reduce Execution Finished', details: summaryContext });
    };

    return { getInputData, map, summarize };`;
      break;

    case 'workflowactionscript':
      body = `    const onAction = (scriptContext) => {
        // Review the workflow target, return type and behavior before deploying.
    };

    return { onAction };`;
      break;

    case 'portlet':
      body = `    const render = (scriptContext) => {
        scriptContext.portlet.title = 'Example portlet';
        scriptContext.portlet.html = '<p>Review this generated template before deployment.</p>';
    };

    return { render };`;
      break;

    case 'scheduledscript':
      body = `    /**
     * Defines the Scheduled script entry point.
     * @param {Object} scriptContext
     */
    const execute = (scriptContext) => {
        log.audit({ title: 'Execution Started', details: scriptContext });
    };

    return { execute };`;
      break;
  }

  return `/**
 * @NApiVersion 2.1
 * @NScriptType ${scriptTypeLabel}
 * @NModuleScope SameAccount
 *
 * Generated by RaccoDeck SuiteCloud SDF Packager
 */
define(['N/record', 'N/search', 'N/log'], (record, search, log) => {
${body}
});
`;
}

/**
 * Generates standard .gitignore for SuiteCloud projects.
 */
export function generateGitignore(): string {
  return `# SuiteCloud Developer Framework & Node
node_modules/
.suitecloud-sdk/
dist/
*.log
.env
.DS_Store
Thumbs.db
`;
}

/**
 * Generates minimal package.json for SuiteCloud project.
 */
export function generatePackageJson(projectName: string): string {
  return JSON.stringify(
    {
      name: projectName,
      version: '1.0.0',
      description: 'SuiteCloud SDF customization project scaffolded by RaccoDeck',
      scripts: {
        'project:deploy': 'suitecloud project:deploy',
        'project:validate': 'suitecloud project:validate',
        'account:setup': 'suitecloud account:setup',
      },
      devDependencies: {
        '@oracle/suitecloud-cli': '^1.6.0',
      },
    },
    null,
    2,
  ) + '\n';
}

/**
 * Builds the complete list of project scaffold files from context.
 */
export function buildSdfProjectScaffold(context: ScriptWorkspaceContext): SdfProjectScaffold {
  const metadata = inferScriptMetadata(context);
  const projectName = metadata.scriptId;

  const manifestXml = generateSdfManifestXml(projectName);
  const deployXml = generateSdfDeployXml(metadata.scriptFilename, metadata.scriptId);
  const objectXml = generateSdfObjectXml(metadata);
  const scriptCode = generateSuiteScriptBoilerplate(metadata);
  const gitignore = generateGitignore();
  const packageJson = generatePackageJson(projectName);
  const warnings = ['generated-template-not-original-source', 'not-account-validated'];
  if (RECORD_DEPLOYMENTS.has(metadata.scriptTypeTag)) warnings.push('deployment-record-type-required');

  const files: SdfScaffoldFile[] = [
    { path: 'src/manifest.xml', content: manifestXml },
    { path: 'src/deploy.xml', content: deployXml },
    { path: 'src/project.json', content: '{}\n' },
    { path: 'suitecloud.config.js', content: "module.exports = { defaultProjectFolder: 'src', commands: {} };\n" },
    { path: 'README.md', content: `# Generated SDF template\n\nThis is new example code, not an export of the original script.\nNot validated against any account; review IDs, dependencies, API version and behavior.\nDeployments are disabled; record-bound deployments are omitted until their target record type is known.\nRun SuiteCloud validation in your own development workflow before considering deployment.\n\nLimitations: ${warnings.join(', ')}\n` },
    { path: '.gitignore', content: gitignore },
    { path: 'package.json', content: packageJson },
    { path: `src/Objects/${metadata.scriptId}.xml`, content: objectXml },
    { path: `src/FileCabinet/SuiteScripts/${metadata.scriptFilename}`, content: scriptCode },
  ];

  return {
    projectName,
    scriptId: metadata.scriptId,
    deployId: metadata.deployId,
    scriptTypeTag: metadata.scriptTypeTag,
    scriptTypeLabel: metadata.scriptTypeLabel,
    scriptFilename: metadata.scriptFilename,
    files,
    warnings,
  };
}

/**
 * Bundles the scaffold into a ZIP archive using JSZip.
 */
export async function createSdfZipArchive(scaffold: SdfProjectScaffold): Promise<Blob> {
  const zip = new JSZip();
  for (const file of scaffold.files) {
    zip.file(file.path, file.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

/**
 * Triggers a clean file download in the browser.
 */
export function downloadBlob(doc: Document, blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
