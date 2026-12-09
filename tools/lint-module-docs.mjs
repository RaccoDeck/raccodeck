import {readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {parseModuleReadme,generateModuleGuides} from './generate-module-guides.mjs';

const modulesDir=join(process.cwd(),'src/modules');
if(!existsSync(modulesDir))throw new Error(`Modules directory not found: ${modulesDir}`);
const folders=readdirSync(modulesDir).filter(folder=>existsSync(join(modulesDir,folder,'module.definition.ts'))).sort();
const results=folders.map(folder=>({folder,guide:parseModuleReadme(folder)}));
const counts=Object.fromEntries(['bronze','silver','gold','platinum','absorbed'].map(maturity=>[maturity,results.filter(item=>item.guide?.maturity===maturity).length]));
const missing=results.filter(item=>!item.guide);
console.log(`Documentary coverage: ${results.length-missing.length}/${folders.length} READMEs present; ${counts.gold} Gold (scenarios and cleanup documented), ${counts.silver} Silver (usage documented), ${counts.bronze} Bronze (partial), ${counts.absorbed} absorbed.`);
console.log('README content and planned checklists are documentation, not proof of executed UAT or release qualification. Compatibility remains declared until matching execution receipts exist.');
for(const item of missing)console.error(`Missing README: src/modules/${item.folder}/README.md`);
if(process.argv.includes('--verbose'))for(const {folder,guide} of results){
 if(!guide||guide.maturity==='absorbed')continue;
 const gaps=[...(!guide.intent?['intent']:[]),...(!guide.personas.length?['declared personas']:[]),...(!guide.guideSteps.length?['usage guide (or scaffold-only)']:[]),...(!guide.uatSteps.length?['planned UAT']:[])];
 if(gaps.length)console.log(`${folder}: documentary gaps: ${gaps.join(', ')}`);
}
// docs:check always checks BOTH projections; no regeneration is performed.
const {stale}=generateModuleGuides({check:true});
if(missing.length||stale.length)process.exitCode=1;
else console.log('Documentary structure and generated guide/UAT freshness passed. Execution qualification is separate.');
