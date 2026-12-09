import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,statSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,describe,it,expect} from 'vitest';

const parent=resolve('.local/stabilization/guide-fixtures'),roots=[];
const generator=resolve('tools/generate-module-guides.mjs'),linter=resolve('tools/lint-module-docs.mjs');
function fixture(readme,id='fixture'){
 mkdirSync(parent,{recursive:true});const root=mkdtempSync(join(parent,'case-'));roots.push(root);
 mkdirSync(join(root,'src/modules',id),{recursive:true});mkdirSync(join(root,'docs'),{recursive:true});
 writeFileSync(join(root,'src/modules',id,'module.definition.ts'),"export const definition={status:'experimental'};\n");
 writeFileSync(join(root,'src/modules',id,'module.manifest.ts'),"export const manifest={surface:'content',cleanupRequired:true};\n");
 writeFileSync(join(root,'src/modules',id,'README.md'),readme);return root;
}
function run(tool,root,args=[]){return spawnSync(process.execPath,[tool,...args],{cwd:root,encoding:'utf8'});}
function generated(root){const result=run(generator,root);expect(result.status,result.stderr).toBe(0);const text=readFileSync(join(root,'src/core/generated/module-guides.ts'),'utf8');return JSON.parse(text.match(/export const enrichedModuleGuides[^=]*= ([\s\S]*?);\n/)[1]);}
afterEach(()=>{for(const root of roots.splice(0)){if(!root.startsWith(parent+'/')&&!root.startsWith(parent+'\\'))throw Error('Unsafe fixture path');rmSync(root,{recursive:true,force:true});}});
const prose='# Fixture\n## 8. Purpose\nThis purpose describes a specific read-only workflow in a synthetic fixture.\n## 12. Personas\n- Consultant: review the fixture.\n';
describe('real documentary generator contracts',()=>{
 it.each(["Guide d’utilisation","Guide d'Utilisation",'How to Use','Workflow'])('accepts arbitrary numbered %s headings',heading=>{
  const root=fixture(prose+`## 17. ${heading}\n1. Open the fixture panel.\n## 21. Protocole UAT\n1. Disable and verify cleanup.\n`);const guide=generated(root).fixture;
  expect(guide.guideSteps).toEqual(['Open the fixture panel.']);expect(guide.uatSteps).toEqual(['Disable and verify cleanup.']);expect(guide.personas).toEqual(['consultant']);
 });
 it.each(['UAT','Acceptance','Cahier de Recette','Protocole de recette'])('accepts arbitrary numbered %s checklist',heading=>{
  const guide=generated(fixture(prose+`## 9. Workflow\n- Open fixture.\n## 18. ${heading}\n- Close fixture and verify cleanup.\n`)).fixture;expect(guide.uatSteps).toEqual(['Close fixture and verify cleanup.']);expect(guide.commonUatSteps).toEqual(guide.uatSteps);
 });
 it('preserves real dropdown provenance and separates HUD cleanup from inspiration',()=>{
  const dropdown=generated(fixture(readFileSync('src/modules/bundle-dropdown-enhancer/README.md','utf8'),'bundle-dropdown-enhancer'))['bundle-dropdown-enhancer'];expect(dropdown.inspirations).toContain('NetSuite Bundle Dropdown Enhancer userscript architecture');
  const hud=generated(fixture(readFileSync('src/modules/active-scripts-hud/README.md','utf8'),'active-scripts-hud'))['active-scripts-hud'];expect(hud.inspirations).toContain('Inspirations déclarées');expect(hud.inspirations).not.toContain('Propriété et nettoyage');expect(hud.inspirations).not.toContain('Chaque tiroir');
 });
 it('rejects scaffold-only maturity and does not infer personas outside their section',()=>{
  const guide=generated(fixture(prose+'## 9. Workflow\n- Declare the business page family.\n## 20. UAT\n- Experimental; implementation and compatibility evidence pending. cleanup\n## 30. Evidence\nNetSuite Administrator and SuiteScript Developer were not tested.\n')).fixture;expect(guide.maturity).toBe('bronze');expect(guide.personas).toEqual(['consultant']);
 });
 it('checks all outputs without writing or creating directories',()=>{
  const root=fixture(prose+'## 9. Workflow\n- Open fixture.\n');const result=run(generator,root,['--check']);expect(result.status).toBe(1);expect(result.stderr).toContain('stale');expect(existsSync(join(root,'src/core/generated'))).toBe(false);expect(existsSync(join(root,'docs/UAT_MATRIX.md'))).toBe(false);
 });
 it('reports each stale output and linter enforces freshness without regeneration',()=>{
  const root=fixture(prose+'## 9. Workflow\n- Open fixture.\n');generated(root);const paths=['src/core/generated/module-guides.ts','docs/UAT_MATRIX.md'];for(const p of paths)writeFileSync(join(root,p),'stale sentinel\n');const before=paths.map(p=>({text:readFileSync(join(root,p),'utf8'),mtime:statSync(join(root,p)).mtimeMs}));
  for(const tool of [generator,linter]){const result=run(tool,root,['--check']);expect(result.status).toBe(1);for(const p of paths)expect(result.stderr).toContain(p);}
  expect(paths.map(p=>({text:readFileSync(join(root,p),'utf8'),mtime:statSync(join(root,p)).mtimeMs}))).toEqual(before);
 });
 it('checks fresh outputs without changing their bytes or timestamps',()=>{
  const root=fixture(prose+'## 9. Workflow\n- Open fixture.\n');generated(root);const paths=['src/core/generated/module-guides.ts','docs/UAT_MATRIX.md'];const before=paths.map(p=>({text:readFileSync(join(root,p),'utf8'),mtime:statSync(join(root,p)).mtimeMs}));
  for(const tool of [generator,linter]){const result=run(tool,root,['--check']);expect(result.status,result.stderr).toBe(0);}
  expect(paths.map(p=>({text:readFileSync(join(root,p),'utf8'),mtime:statSync(join(root,p)).mtimeMs}))).toEqual(before);
 });
 it('ignores fenced headings and ends sections at the next real sibling',()=>{
  const guide=generated(fixture(prose+'```markdown\n## 13. Workflow\n- Not a real guide.\n```\n## 17. Workflow\n- Open fixture.\n## 18. Notes\n- Not a guide step.\n## 21. UAT\n- Close fixture.\n')).fixture;
  expect(guide.guideSteps).toEqual(['Open fixture.']);expect(guide.uatSteps).toEqual(['Close fixture.']);
 });
 it('classifies bold UI labels from the real contribution template without turning Next into a common step',()=>{
  const guide=generated(fixture(prose+'## 17. Workflow\n- Open fixture.\n## 21. UAT\n- **[Classic]** : Check classic control.\n- **[Redwood]** : Check Redwood control.\n- **[Next]** : Check iframe.\n- Close fixture.\n')).fixture;
  expect(guide.classicUatSteps).toEqual(['**[Classic]** : Check classic control.']);expect(guide.redwoodUatSteps).toEqual(['**[Redwood]** : Check Redwood control.']);expect(guide.nextUatSteps).toEqual(['**[Next]** : Check iframe.']);expect(guide.commonUatSteps).toEqual(['Close fixture.']);
 });
 it.each(['desktop-draft-guardian','suite-runner-gated','excel-export-styler'])('uses actual lot3 %s README without inventing checklist evidence',id=>{
  const guide=generated(fixture(readFileSync(`src/modules/${id}/README.md`,'utf8'),id))[id];expect(guide.maturity).toBe('bronze');expect(guide.uatSteps).toEqual([]);expect(guide.personas).toEqual([]);
 });
});
