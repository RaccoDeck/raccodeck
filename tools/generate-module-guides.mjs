import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const modulesDir = join(root, 'src/modules');
const outputDir = join(root, 'src/core/generated');

const folders = readdirSync(modulesDir).filter((folder) => {
  return existsSync(join(modulesDir, folder, 'module.definition.ts'));
}).sort();

function extractSection(content, titleRegex) {
  // Fenced examples are not declarations of this module's documentation.
  const headings = []; let fenced = false;
  const lines = content.split(/\r?\n/); let offset = 0;
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && /^(#{2,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) headings.push({level:heading[1].length,title:heading[2].replace(/^\d+[.)]\s+/,''),start:offset,end:offset+line.length});
    offset += line.length + 1;
  }
  const index = headings.findIndex(heading => titleRegex.test(heading.title));
  if (index < 0) return '';
  const heading = headings[index], next = headings.slice(index+1).find(candidate => candidate.level <= heading.level);
  return content.slice(heading.end,next?.start ?? content.length).trim();
}

function extractProvenance(content) {
  const section = extractSection(content, /(?:provenance|inspirations?|cr[ée]dits?)/i);
  let unrelated = false; const result=[];
  for (const line of section.split('\n')) {
    if (/^#{3,6}\s+/.test(line)) unrelated = !/(?:provenance|inspirations?|cr[ée]dits?|clean.room)/i.test(line);
    if (unrelated && /^\s*[-*]\s+\*\*(?:Inspirations?|Gouvernance|Cr[ée]dits?)/i.test(line)) unrelated=false;
    if (!unrelated) result.push(line);
  }
  return result.join('\n').trim();
}

function extractListItems(text) {
  if (!text) return [];
  const lines = text.split('\n');
  const items = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || /^\d+\.\s+/.test(trimmed)) {
      items.push(trimmed.replace(/^[-*]\s+|\d+\.\s+/, '').trim());
    }
  }
  return items;
}

export function parseModuleReadme(folder) {
  const readmePath = join(modulesDir, folder, 'README.md');
  if (!existsSync(readmePath)) return null;

  const content = readFileSync(readmePath, 'utf8').replaceAll('\r\n','\n');
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : folder;

  const intentText = extractSection(content, /^(?:Intention|Intent\b|Purpose|Description)/i);
  const personasText = extractSection(content, /^Personas?/i);
  const compatText = extractSection(content, /^(?:Matrice|Compatibilit)/i);
  const guideText = extractSection(content, /^(?:Guide(?:\s+d['’]Utilisation)?\b|How\s+to\s+Use|Workflow)/i);
  const uatText = extractSection(content, /^(?:Cahier\s+de\s+Recette|UAT|Acceptance|Protocole(?:\s+de\s+recette)?)/i);
  const inspText = extractProvenance(content);
  const scaffold = /experimental; implementation and compatibility evidence pending|declare the business page family|implementation authors and maintainers require verification/i.test(guideText+'\n'+uatText);

  // Parse personas
  const personas = [];
  const lowerPersonas = personasText.toLowerCase();
  if (lowerPersonas.includes('développeur') || lowerPersonas.includes('developer') || lowerPersonas.includes('suitescript')) personas.push('developer');
  if (lowerPersonas.includes('administrateur') || lowerPersonas.includes('administrator') || /\badmin\b/.test(lowerPersonas)) personas.push('admin');
  if (lowerPersonas.includes('consultant')) personas.push('consultant');
  if (lowerPersonas.includes('finance') || lowerPersonas.includes('comptab') || lowerPersonas.includes('accountant')) personas.push('finance');
  if (lowerPersonas.includes('power user') || lowerPersonas.includes('opérations') || lowerPersonas.includes('operations')) personas.push('power-user');
  if (lowerPersonas.includes('support') || lowerPersonas.includes('helpdesk')) personas.push('support');

  // Detect DOM dependency and surface from manifest
  const manifestPath = join(modulesDir, folder, 'module.manifest.ts');
  let isDomDependent = false;
  let surface = 'content';
  if (existsSync(manifestPath)) {
    const manifestContent = readFileSync(manifestPath, 'utf8');
    const surfaceMatch = manifestContent.match(/surface:\s*'([^']+)'/);
    if (surfaceMatch) surface = surfaceMatch[1];
    isDomDependent = surface === 'content' || manifestContent.includes("'dom'") || manifestContent.includes('"dom"') || manifestContent.includes('cleanupRequired: true');
  }

  // Parse UAT details
  const passMatch = uatText.match(/(?:Pass\s+Criteria|Critères\s+de\s+succès)[\s\S]*?(?=(?:Fail\s+Signals|Signaux|$))/i);
  const failMatch = uatText.match(/(?:Fail\s+Signals|Signaux\s+d'échec)[\s\S]*$/i);

  const passCriteria = passMatch ? extractListItems(passMatch[0]) : [];
  const failSignals = failMatch ? extractListItems(failMatch[0]) : [];
  const uatSteps = scaffold ? [] : extractListItems(uatText).filter(s => !passCriteria.includes(s) && !failSignals.includes(s));
  const guideSteps = scaffold ? [] : extractListItems(guideText);

  // Parse style-specific UAT steps (Classic, Redwood, Next)
  const classicUatSteps = [];
  const redwoodUatSteps = [];
  const nextUatSteps = [];
  const commonUatSteps = [];

  for (const step of uatSteps) {
    const lower = step.toLowerCase().replace(/^[*_]+/, '');
    const isClassic = lower.startsWith('[classic]') || lower.includes('(classic)') || lower.includes('sur classic ui') || lower.includes('mode classic');
    const isRedwood = lower.startsWith('[redwood]') || lower.includes('(redwood)') || lower.includes('sur redwood ui') || lower.includes('mode redwood');
    const isNext = lower.startsWith('[next]') || lower.includes('(next)') || lower.includes('sur nextservice') || lower.includes('sur next ui') || lower.includes('mode next');

    if (isClassic) classicUatSteps.push(step);
    if (isRedwood) redwoodUatSteps.push(step);
    if (isNext) nextUatSteps.push(step);
    if (!isClassic && !isRedwood && !isNext) commonUatSteps.push(step);
  }


  const defPath = join(modulesDir, folder, 'module.definition.ts');
  const defContent = existsSync(defPath) ? readFileSync(defPath, 'utf8') : '';
  const isAbsorbed = defContent.includes("status: 'absorbed'");
  const successorMatch = defContent.match(/absorbedBy:\s*'([^']+)'/);
  const successor = successorMatch ? successorMatch[1] : undefined;

  if (isAbsorbed) {
    return {
      id: folder,
      title,
      intent: intentText || '',
      personas: [],
      compatibilitySummary: compatText || '',
      guideSteps: [],
      uatSteps: [],
      commonUatSteps: [],
      classicUatSteps: [],
      redwoodUatSteps: [],
      nextUatSteps: [],
      passCriteria: [],
      failSignals: [],
      inspirations: '',
      maturity: 'absorbed',
      isDomDependent: false,
      surface,
      successor,
    };
  }

  const hasIntent = intentText.length > 30;
  const hasPersonas = personas.length > 0;
  const hasGuide = !scaffold && (guideSteps.length > 0 || guideText.length > 50);
  const hasUat = uatSteps.length > 0;
  const hasCleanup = uatText.toLowerCase().includes('nettoyage') || uatText.toLowerCase().includes('cleanup') || uatText.toLowerCase().includes('zero-leakage');

  let maturity = 'bronze';
  if (hasIntent && hasPersonas && hasGuide) {
    maturity = (hasUat && hasCleanup) ? 'gold' : 'silver';
  }

  return {
    id: folder,
    title,
    intent: intentText || '',
    personas,
    compatibilitySummary: compatText || '',
    guideSteps: guideSteps.length > 0 ? guideSteps : (!scaffold && guideText ? [guideText] : []),
    uatSteps,
    commonUatSteps,
    classicUatSteps,
    redwoodUatSteps,
    nextUatSteps,
    passCriteria,
    failSignals,
    inspirations: inspText || '',
    maturity,
    isDomDependent,
    surface,
  };
}

export function generateModuleGuides({check=false}={}) {
const guidesMap = {};
const uatMatrixRows = [];

for (const folder of folders) {
  const guide = parseModuleReadme(folder);
  if (guide) {
    guidesMap[folder] = guide;
    uatMatrixRows.push({
      id: folder,
      title: guide.title,
      maturity: guide.maturity,
      successor: guide.successor,
      personas: guide.personas.join(', ') || (guide.maturity === 'absorbed' ? 'consolidé' : 'générique'),
      uatCount: guide.uatSteps.length,
      hasInspirations: !!guide.inspirations,
    });
  }
}

// Generate src/core/generated/module-guides.ts
const tsContent = `// Auto-generated by tools/generate-module-guides.mjs - DO NOT EDIT BY HAND
export type ModulePersona = 'developer' | 'admin' | 'consultant' | 'finance' | 'power-user' | 'support';
export type ModuleMaturity = 'bronze' | 'silver' | 'gold' | 'platinum' | 'absorbed';

export interface EnrichedModuleGuide {
  id: string;
  title: string;
  intent: string;
  personas: readonly ModulePersona[];
  compatibilitySummary: string;
  guideSteps: readonly string[];
  uatSteps: readonly string[];
  commonUatSteps: readonly string[];
  classicUatSteps: readonly string[];
  redwoodUatSteps: readonly string[];
  nextUatSteps: readonly string[];
  passCriteria: readonly string[];
  failSignals: readonly string[];
  inspirations: string;
  maturity: ModuleMaturity;
  isDomDependent: boolean;
  surface: string;
  successor?: string;
}

export const enrichedModuleGuides: Record<string, EnrichedModuleGuide> = ${JSON.stringify(guidesMap, null, 2)};

export function getEnrichedModuleGuide(moduleId: string): EnrichedModuleGuide | undefined {
  return enrichedModuleGuides[moduleId];
}
`;

const outputPath = join(outputDir, 'module-guides.ts');

// Update docs/UAT_MATRIX.md
const uatMatrixPath = join(root, 'docs/UAT_MATRIX.md');
const activeRows = uatMatrixRows.filter(r => r.maturity !== 'absorbed');
const absorbedRows = uatMatrixRows.filter(r => r.maturity === 'absorbed');

const uatMatrixContent = `# Couverture documentaire et scénarios de recette

Généré automatiquement par \`npm run docs:generate\`. 
Les niveaux Bronze/Silver/Gold décrivent uniquement le contenu des README. Ils ne prouvent aucune exécution ni qualification live. Les déclarations de compatibilité restent déclarées ; des reçus correspondant exactement à la source, au build, au navigateur et au profil sont nécessaires pour une qualification. Voir le [Guide de Contribution](CONTRIBUTING_DOCS_AND_UAT.md).

## Statistiques Globales de Recette

- **Définitions totales** : ${folders.length}
  - **Fiches actives présentes** : ${activeRows.length}
  - **Fiches consolidées présentes** : ${absorbedRows.length}
- **Fiches documentaires présentes** : ${Object.keys(guidesMap).length} / ${folders.length}
- **Modules Gold (Documentation avec scénarios et nettoyage)** : ${uatMatrixRows.filter(r => r.maturity === 'gold').length}
- **Modules Silver (Documentés avec Personas)** : ${uatMatrixRows.filter(r => r.maturity === 'silver').length}
- **Modules Bronze (En cours de formalisation)** : ${uatMatrixRows.filter(r => r.maturity === 'bronze').length}
- **Modules Consolidés (Absorbés par module parent)** : ${absorbedRows.length}

---

## Matrice de Recette par Module

| Module ID | Titre convivial | Couverture documentaire | Personas déclarés | Étapes prévues | Provenance déclarée |
| :--- | :--- | :---: | :--- | :---: | :---: |
${uatMatrixRows.map(r => {
  const badge = r.maturity === 'gold' ? 'Gold : scénarios documentés' : (r.maturity === 'silver' ? 'Silver : usage documenté' : (r.maturity === 'absorbed' ? 'Consolidé' : 'Bronze : partiel'));
  const personasText = r.maturity === 'absorbed' ? `Fusionné dans [\`${r.successor}\`](#)` : r.personas;
  return `| \`${r.id}\` | ${r.title} | ${badge} | ${personasText} | ${r.uatCount} | ${r.hasInspirations ? '✅ Oui' : '—'} |`;
}).join('\n')}
`;

const outputs=[[outputPath,tsContent],[uatMatrixPath,uatMatrixContent]];
const stale=[];
for(const [path,content] of outputs){
 if(check){if(!existsSync(path)||readFileSync(path,'utf8').replaceAll('\r\n','\n')!==content){stale.push(path);console.error(`Generated documentation stale: ${path.slice(root.length+1).replaceAll('\\','/')}. Run npm.cmd run docs:generate, then review its diff.`);}}
 else {mkdirSync(join(path,'..'),{recursive:true});writeFileSync(path,content,'utf8');console.log(`Generated: ${path}`);}
}
return {guides:guidesMap,stale};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(generateModuleGuides({check:process.argv.includes('--check')}).stale.length)process.exitCode=1;
}
