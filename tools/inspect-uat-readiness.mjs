import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const modulesDir = join(root, 'src/modules');

const folders = readdirSync(modulesDir).filter((folder) => {
  return existsSync(join(modulesDir, folder, 'module.definition.ts'));
}).sort();

console.log(`Found ${folders.length} module definition folders.`);

const categories = {
  absorbed: [],
  shellAgnostic: [], // Tools in popup, options, workbench, background, independent shadow DOM
  headerNavigation: [], // Target header, role switcher, navigation menu, omnibox
  recordForm: [], // Target transaction & entity forms, fields, record header
  sublistGrids: [], // Target sublists, lines, tables
  developerTools: [], // SuiteScript, logs, debugger, SDF, AST
  searchAnalytics: [], // Saved searches, analytics, workbooks, SuiteQL
  fileCabinet: [], // File cabinet pages
  adminSecurity: [], // Setup, roles, permissions, login, MFA
  specialized: [], // Other domain-specific tools
};

const moduleData = [];

for (const folder of folders) {
  const dir = join(modulesDir, folder);
  const defPath = join(dir, 'module.definition.ts');
  const manifestPath = join(dir, 'module.manifest.ts');
  const entryPath = join(dir, 'module.entry.ts');
  const readmePath = join(dir, 'README.md');

  const defContent = existsSync(defPath) ? readFileSync(defPath, 'utf8') : '';
  const manifestContent = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : '';
  const entryContent = existsSync(entryPath) ? readFileSync(entryPath, 'utf8') : '';
  const readmeContent = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';

  const isAbsorbed = defContent.includes("status: 'absorbed'");
  const absorbedByMatch = defContent.match(/absorbedBy:\s*'([^']+)'/);
  const absorbedBy = absorbedByMatch ? absorbedByMatch[1] : undefined;

  const idMatch = manifestContent.match(/id:\s*'([^']+)'/) || defContent.match(/id:\s*'([^']+)'/);
  const id = idMatch ? idMatch[1] : folder;

  const nameMatch = manifestContent.match(/name:\s*'([^']+)'/) || readmeContent.match(/^#\s+(.+)$/m);
  const name = nameMatch ? nameMatch[1].trim() : folder;

  const surfaceMatch = manifestContent.match(/surface:\s*'([^']+)'/);
  const surface = surfaceMatch ? surfaceMatch[1] : 'inline';

  const typeMatch = manifestContent.match(/type:\s*'([^']+)'/);
  const type = typeMatch ? typeMatch[1] : 'auto';

  const groupKeyMatch = manifestContent.match(/groupKey:\s*'([^']+)'/);
  const groupKey = groupKeyMatch ? groupKeyMatch[1] : 'qol';

  // UiSupport
  const uiSupportClassicMatch = manifestContent.match(/classic:\s*'([^']+)'/);
  const uiSupportRedwoodMatch = manifestContent.match(/redwood:\s*'([^']+)'/);
  const uiSupportNextMatch = manifestContent.match(/next:\s*'([^']+)'/);

  const uiSupport = {
    classic: uiSupportClassicMatch ? uiSupportClassicMatch[1] : undefined,
    redwood: uiSupportRedwoodMatch ? uiSupportRedwoodMatch[1] : undefined,
    next: uiSupportNextMatch ? uiSupportNextMatch[1] : undefined,
  };

  // Next DOM classification
  let nextCompatibility = 'needs-uat';
  let nextMechanism = 'unknown';

  if (isAbsorbed) {
    nextCompatibility = 'absorbed';
    nextMechanism = `Consolidé dans ${absorbedBy}`;
  } else if (surface === 'background' || surface === 'popup' || surface === 'workbench' || surface === 'options' || surface === 'sidepanel') {
    nextCompatibility = 'supported';
    nextMechanism = 'Shell-Agnostic (Surface autonome isolée en Shadow DOM ou page d extension)';
  } else if (entryContent.includes('classicIframe') || entryContent.includes('embedded-classic-document') || entryContent.includes('allFrames: true')) {
    nextCompatibility = 'supported';
    nextMechanism = 'Pont #classicIframe (Injection multi-frame avec iframe classique)';
  } else if (entryContent.includes('oj-') || entryContent.includes('ns-ui-') || entryContent.includes('data-netsuite-next') || entryContent.includes('omni-box')) {
    nextCompatibility = 'supported';
    nextMechanism = 'Support natif Next JET (<ns-ui-host>, omni-box, oj-*)';
  } else if (entryContent.includes('#div__header') || entryContent.includes('uif') || entryContent.includes('ApplicationHeader')) {
    nextCompatibility = 'limited';
    nextMechanism = 'Header Redwood/Classique (Nécessite adaptation sélecteurs barre basse Next)';
  } else if (entryContent.includes('.uir-machine') || entryContent.includes('headerrow') || entryContent.includes('_splits')) {
    nextCompatibility = 'supported-via-iframe';
    nextMechanism = 'Grille sous-liste classique (Exécuté dans #classicIframe en mode Next)';
  } else if (entryContent.includes('.uir-field') || entryContent.includes('_fs') || entryContent.includes('.uir-field-wrapper')) {
    nextCompatibility = 'supported-via-iframe';
    nextMechanism = 'Champs de formulaire transactionnels (Exécuté dans #classicIframe en mode Next)';
  } else {
    nextMechanism = 'Analyse de sélecteur DOM générique';
  }

  const modInfo = {
    id,
    name,
    folder,
    isAbsorbed,
    absorbedBy,
    surface,
    type,
    groupKey,
    uiSupport,
    nextCompatibility,
    nextMechanism,
  };

  moduleData.push(modInfo);

  if (isAbsorbed) {
    categories.absorbed.push(modInfo);
  } else if (nextMechanism.startsWith('Shell-Agnostic')) {
    categories.shellAgnostic.push(modInfo);
  } else if (groupKey === 'developer' || folder.includes('script') || folder.includes('debugger') || folder.includes('sdf') || folder.includes('code')) {
    categories.developerTools.push(modInfo);
  } else if (groupKey === 'search' || folder.includes('search') || folder.includes('suiteql') || folder.includes('report') || folder.includes('workbook')) {
    categories.searchAnalytics.push(modInfo);
  } else if (folder.includes('sublist') || folder.includes('line') || folder.includes('table') || folder.includes('column')) {
    categories.sublistGrids.push(modInfo);
  } else if (folder.includes('field') || folder.includes('form') || folder.includes('record')) {
    categories.recordForm.push(modInfo);
  } else if (folder.includes('header') || folder.includes('menu') || folder.includes('nav') || folder.includes('role') || folder.includes('account')) {
    categories.headerNavigation.push(modInfo);
  } else if (folder.includes('file-cabinet') || folder.includes('filing')) {
    categories.fileCabinet.push(modInfo);
  } else if (groupKey === 'admin' || folder.includes('admin') || folder.includes('permission') || folder.includes('mfa')) {
    categories.adminSecurity.push(modInfo);
  } else {
    categories.specialized.push(modInfo);
  }
}

console.log('\n--- RÉPARTITION PAR CATÉGORIE FONCTIONNELLE ---');
for (const [cat, list] of Object.entries(categories)) {
  console.log(`- ${cat}: ${list.length} modules`);
}

console.log('\n--- MÉCANISMES NETSUITE NEXT DÉTECTÉS ---');
const mechanisms = {};
for (const m of moduleData) {
  mechanisms[m.nextMechanism] = (mechanisms[m.nextMechanism] || 0) + 1;
}
for (const [mech, count] of Object.entries(mechanisms)) {
  console.log(`- ${mech}: ${count} modules`);
}

const uiSupportStats = {
  classic: {},
  redwood: {},
  next: {},
};

for (const m of moduleData) {
  if (m.isAbsorbed) continue;
  const c = m.uiSupport.classic || 'undeclared (needs-uat)';
  const r = m.uiSupport.redwood || 'undeclared (needs-uat)';
  const n = m.uiSupport.next || 'undeclared (needs-uat)';
  uiSupportStats.classic[c] = (uiSupportStats.classic[c] || 0) + 1;
  uiSupportStats.redwood[r] = (uiSupportStats.redwood[r] || 0) + 1;
  uiSupportStats.next[n] = (uiSupportStats.next[n] || 0) + 1;
}

console.log('\n--- DÉCLARATION UI SUPPORT DANS LES MANIFESTES (182 MODULES ACTIFS) ---');
console.log('Classic:', uiSupportStats.classic);
console.log('Redwood:', uiSupportStats.redwood);
console.log('Next:', uiSupportStats.next);

