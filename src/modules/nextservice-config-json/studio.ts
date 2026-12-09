import {FsmDocument,parseFsmDocument,semanticChanges,textDiff,type JsonPath} from './studio-document';
import {studioTranslator,type StudioCopyKey} from './studio-copy';
import {studioCss} from './studio-css';
import {element,button,field,input,select,at,readablePath,type StudioOptions,type StudioViewContext} from './studio-ui';
import {sectionGroups} from './studio-model';
import {renderOverview,renderChildren,renderRouting,renderDependencies} from './studio-graphs';
import {renderInspector} from './studio-inspector';
import {useFilterWorkspace} from './studio-filters';
import {mountSourceWorkspace} from './studio-source';
import {renderValidationView} from './studio-validation-view';
import {FsmVsCodeBridge,isFileSystemAccessSupported} from './studio-vscode-bridge';
import {sanitizeConfigurationFileName} from './studio-file-name';
import {createSvgIcon} from '../../core/icons/svg-icon';

export type {StudioOptions} from './studio-ui';
type View='map'|'builder'|'routing'|'conditions'|'validation'|'source'|'changes';
export interface FsmStudioState {readonly source:string;readonly originalSource:string;readonly revision:number;readonly valid:boolean;readonly dirty:boolean;}
export interface FsmStudioController {dispose():void;load(source:string,originalSource?:string):void;getSource():string;getState():FsmStudioState;subscribe(listener:(state:FsmStudioState)=>void):()=>void;markSaved(source:string):void;refreshLocale(locale:'en'|'fr'):void;getVsCodeBridge?:()=>FsmVsCodeBridge;}

/** Same editor in both hosts. Imported text is only parsed; no configuration code runs. */
export function mountFsmStudio(container:HTMLElement,options:StudioOptions):FsmStudioController {
 const dom=container.ownerDocument,win=dom.defaultView!;
 let editor=new FsmDocument(options.source,options.originalSource),locale=options.locale??'en',tr=studioTranslator(locale,options.translate);
 const vsCodeBridge=new FsmVsCodeBridge({win,download:options.download,onFileModified:()=>{announce(tr('vsCodeModified'));}});
 let path:JsonPath=[],view:View='map',sample:unknown={},disposed=false,busy=false,associated=!!options.apply;
 let targetOriginal=editor.originalSource,reviewedRevision:number|undefined,notice='',error=false,theme='auto';
 let stateRevision=0,lastSource=editor.source,lastOriginal=editor.originalSource,importGeneration=0;
 const listeners=new Set<(state:FsmStudioState)=>void>();
 const getState=():FsmStudioState=>Object.freeze({source:editor.source,originalSource:editor.originalSource,revision:stateRevision,valid:editor.valid,dirty:editor.source!==editor.originalSource});
 function publish(){if(disposed||lastSource===editor.source&&lastOriginal===editor.originalSource)return;lastSource=editor.source;lastOriginal=editor.originalSource;stateRevision++;const snapshot=getState();for(const listener of listeners){try{listener(snapshot);}catch{console.error('FSM Studio state listener failed.');}}}
 const inheritedAppearance=options.appearance==='inherit';
 const urls=new Set<string>();const root=element(dom,'section',undefined,'nsp-fsm-studio nsp-rds-scope');
 const style=element(dom,'style');style.textContent=studioCss;root.setAttribute('aria-label',tr('title'));
 const header=element(dom,'header',undefined,'nsp-fsm-header'),toolbar=element(dom,'div',undefined,'nsp-fsm-toolbar');
 const tabs=element(dom,'nav',undefined,'nsp-fsm-tabs'),status=element(dom,'div',undefined,'nsp-fsm-status'),modal=element(dom,'div');
 const layout=element(dom,'div',undefined,'nsp-fsm-layout'),sidebar=element(dom,'nav',undefined,'nsp-fsm-sidebar'),main=element(dom,'main',undefined,'nsp-fsm-main'),inspector=element(dom,'aside',undefined,'nsp-fsm-inspector');
 const wide=element(dom,'div',undefined,'nsp-fsm-wide'),sourcePanel=element(dom,'div'),source=input(dom,editor.source,true) as HTMLTextAreaElement;
 source.className='nsp-fsm-source';source.dataset.testid='nextservice-draft';source.spellcheck=false;source.setAttribute('aria-label',tr('source'));
 sourcePanel.append(source);status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');layout.append(sidebar,main,inspector);root.append(style,header,toolbar,tabs,status,modal,layout,wide);container.append(root);
 const sourceWorkspace=mountSourceWorkspace(sourcePanel,source,{getDocument:()=>editor,locale,tr,onChange(next){if(disposed||busy)return;editor.setSource(next);afterEdit();},onUndo:()=>undo(),onRedo:()=>undo(true),onError:message=>announce(message,true)});
 let undoButton:HTMLButtonElement,redoButton:HTMLButtonElement,applyButton:HTMLButtonElement|undefined,reviewButton:HTMLButtonElement|undefined;
 const current=()=>!disposed&&(options.isCurrent?.()??true);
 const changed=()=>editor.source!==editor.originalSource;
 function announce(message:string,isError=false){notice=message;error=isError;updateStatus();}
 function updateStatus(){
  if(disposed)return;
  const state=!editor.valid?tr('invalid'):changed()?tr('dirty'):tr('clean');
  status.textContent=[state,options.apply?(associated?tr('bound'):tr('detached')):tr(options.externalActions?'accountActions':'noWrite'),busy?tr('busy'):notice].filter(Boolean).join(' · ');status.dataset.error=String(error||!editor.valid);
  if(undoButton)undoButton.disabled=busy||!editor.canUndo;if(redoButton)redoButton.disabled=busy||!editor.canRedo;
  if(applyButton)applyButton.disabled=busy||!current()||!associated||!editor.valid||!changed()||reviewedRevision!==editor.revision;
  if(reviewButton){reviewButton.disabled=busy||!editor.valid||!changed();reviewButton.textContent=tr(reviewedRevision===editor.revision?'reviewed':'review');}
  source.disabled=busy;sourceWorkspace.setBusy(busy);root.setAttribute('aria-busy',String(busy));
 }
 function afterEdit(){reviewedRevision=undefined;notice='';error=false;if(at(editor.value,path)===undefined)path=[];publish();updateStatus();}
 function mutate(fn:(draft:FsmDocument)=>void){
  if(disposed||busy||!editor.valid)return;
  const focusInspector=inspector.contains(dom.activeElement),focusMain=main.contains(dom.activeElement);
  try{const draft=new FsmDocument(editor.source);fn(draft);editor.setSource(draft.source);afterEdit();renderContent();if(focusInspector)inspector.focus();else if(focusMain)main.focus();}catch(e){announce(e instanceof Error?e.message:String(e),true);}
 }
 function navigate(next:JsonPath){path=next;view='builder';renderTabs();renderContent();main.focus();}
 function context():StudioViewContext{return {dom,editor,path,sample,locale,tr,navigate,mutate,status:announce,refresh:renderContent,runQuery:options.runQuery,documentName:options.documentName};}
 source.addEventListener('input',()=>{if(disposed||busy)return;editor.setSource(source.value);afterEdit();renderDiagnostics();});
 function renderDiagnostics(){sourceWorkspace.sync();}
 function saveFile(filename:string,contents:string,mime:string){
  if(options.download){options.download(filename,contents,mime);return;}
  const url=win.URL.createObjectURL(new Blob([contents],{type:mime}));urls.add(url);const link=element(dom,'a');link.href=url;link.download=filename;root.append(link);link.click();link.remove();
  // URLs remain owned by this editor and are revoked on disposal.
 }
 function download(original=false){
  try{
   const docName=options.documentName?.();
   const filename=sanitizeConfigurationFileName(docName,original);
   saveFile(filename,original?editor.originalSource:editor.source,'application/json;charset=utf-8');
   announce(tr('downloaded'));
  }catch(e){announce(String(e),true);}
 }
 async function portable(){if(!options.portableExport||busy)return;busy=true;renderToolbar();updateStatus();try{const html=await options.portableExport(editor.source,editor.originalSource,locale);if(disposed)return;saveFile('fsm-configuration-studio.html',html,'text/html;charset=utf-8');announce(tr('downloaded'));}catch(e){if(!disposed)announce(String(e),true);}finally{busy=false;if(!disposed){renderToolbar();updateStatus();}}}
 function load(next:string,original?:string){if(disposed||busy)return;importGeneration++;editor=new FsmDocument(next,original);associated=false;reviewedRevision=undefined;path=[];view=editor.valid?'map':'source';notice='';error=false;modal.replaceChildren();publish();renderTabs();renderToolbar();renderContent();}
 function markSaved(saved:string){if(disposed)return;targetOriginal=saved;editor.reset(editor.source,saved);reviewedRevision=undefined;publish();renderContent();}
 async function importLocal(next:string,kind:'file'|'paste'){if(disposed||busy)return;const generation=++importGeneration,sourceBefore=editor.source;try{const allowed=options.beforeReplaceDocument?await options.beforeReplaceDocument({kind,source:editor.source,originalSource:editor.originalSource,dirty:changed()}):true;if(!allowed||disposed||busy||generation!==importGeneration||sourceBefore!==editor.source)return;load(next);options.onDetach?.();}catch(e){if(!disposed)announce(e instanceof Error?e.message:tr('failed'),true);}}
 function paste(){if(busy)return;modal.replaceChildren();const panel=element(dom,'div',undefined,'nsp-fsm-modal'),draft=input(dom,'',true);draft.dataset.testid='fsm-paste-input';panel.append(element(dom,'p',tr('reloadWarning')),field(dom,tr('paste'),draft),button(dom,tr('load'),()=>void importLocal(draft.value,'paste'),{id:'fsm-load-paste',primary:true}),button(dom,tr('cancel'),()=>{importGeneration++;modal.replaceChildren();}));modal.append(panel);draft.focus();}
 function open(){if(busy)return;modal.replaceChildren();const panel=element(dom,'div',undefined,'nsp-fsm-modal'),file=dom.createElement('input');file.type='file';file.accept='.json,.txt,application/json,text/plain';file.dataset.testid='fsm-file-input';panel.append(element(dom,'p',tr('reloadWarning')),field(dom,tr('open'),file),button(dom,tr('cancel'),()=>{importGeneration++;modal.replaceChildren();}));
  file.onchange=async()=>{const selected=file.files?.[0];if(!selected)return;const generation=++importGeneration;if(selected.size>5_000_000){announce(tr('tooLarge'),true);return;}try{const text=await selected.text();if(!disposed&&!busy&&generation===importGeneration)await importLocal(text,'file');}catch{announce(tr('readFailure'),true);}};modal.append(panel);file.focus();
 }
 function undo(redo=false){if(busy)return;try{if(redo)editor.redo();else editor.undo();afterEdit();renderContent();}catch(e){announce(String(e),true);}}
 async function apply(){
  if(!options.apply||busy||!associated||!current()||!editor.valid||!changed()||reviewedRevision!==editor.revision)return;
  const request={source:editor.source,originalSource:editor.originalSource,reviewedRevision};busy=true;renderToolbar();renderContent();
  try{const result=await options.apply(request);if(disposed)return;
   if(result.ok){const saved=result.source??request.source;targetOriginal=saved;if(editor.source===request.source)editor.reset(saved);else editor=new FsmDocument(editor.source,saved);reviewedRevision=undefined;publish();announce(result.message||tr('saved'));}
   else announce(result.message||tr('failed'),true);
  }catch(e){if(!disposed)announce(e instanceof Error?e.message:tr('failed'),true);}finally{busy=false;if(!disposed){renderToolbar();renderContent();}}
 }
 function renderHeader(){
  header.replaceChildren();const title=element(dom,'div');title.append(element(dom,'h1',tr('title')),element(dom,'div',tr('subtitle'),'nsp-fsm-muted'));
  const choices=element(dom,'div',undefined,'nsp-fsm-inline');
  if(options.showLanguageSelector){
   const language=select(dom,[['en','English'],['fr','Français']],locale);
   language.dataset.testid='fsm-locale';language.onchange=()=>refreshLocale(language.value as 'en'|'fr');choices.append(field(dom,tr('locale'),language));
  }
  if(!inheritedAppearance){const appearance=select(dom,[['auto',tr('auto')],['light',tr('light')],['dark',tr('dark')]],theme);appearance.dataset.testid='fsm-theme';appearance.onchange=()=>{theme=appearance.value;setTheme();};choices.append(field(dom,tr('theme'),appearance));}
  if(choices.children.length>0)header.append(title,choices);
  else header.append(title);
 }
 function renderToolbar(){
  toolbar.replaceChildren();undoButton=button(dom,tr('undo'),()=>undo(),{id:'fsm-undo',icon:'history'});redoButton=button(dom,tr('redo'),()=>undo(true),{id:'fsm-redo',icon:'refresh'});
  toolbar.append(button(dom,tr('open'),open,{id:'fsm-open',icon:'upload',disabled:busy}),button(dom,tr('paste'),paste,{id:'fsm-paste',icon:'clipboard',disabled:busy}),undoButton,redoButton,
   button(dom,tr('download'),()=>download(),{id:'fsm-download',icon:'download',disabled:busy}),button(dom,tr('original'),()=>download(true),{id:'fsm-download-original',disabled:busy}));
  if(!vsCodeBridge.isLinked){
   toolbar.append(button(dom,tr('linkVsCode'),async()=>{
    const res=await vsCodeBridge.linkFile();
    if(res.ok){announce(tr('vsCodeLinked')+': '+res.fileName);renderToolbar();}
    else if(res.error!=='cancelled')announce(res.error||tr('failed'),true);
   },{id:'fsm-vscode-link',icon:'link',disabled:busy}));
  }else{
   const fileBadge=element(dom,'span',undefined,'nsp-fsm-muted');
   fileBadge.style.display='inline-flex';fileBadge.style.alignItems='center';fileBadge.style.fontSize='12px';fileBadge.style.padding='0 6px';fileBadge.style.gap='4px';
   fileBadge.append(createSvgIcon(dom,'file-code'),dom.createTextNode(` ${vsCodeBridge.currentFileName}`));
   toolbar.append(fileBadge,
    button(dom,tr('pullVsCode'),async()=>{
     const res=await vsCodeBridge.pullFromNetSuite(editor.source);
     if(res.ok)announce(tr('saved'));else announce(res.error||tr('failed'),true);
    },{id:'fsm-vscode-pull',icon:'download',disabled:busy}),
    button(dom,tr('syncVsCode'),async()=>{
     const res=await vsCodeBridge.syncFromLocal();
     if(res.ok&&typeof res.source==='string'){
      editor.setSource(res.source);afterEdit();renderContent();announce(tr('saved'));
     }else if(res.error!=='cancelled')announce(res.error||tr('failed'),true);
    },{id:'fsm-vscode-sync',icon:'refresh',disabled:busy})
   );
  }
  if(options.portableExport)toolbar.append(button(dom,tr('portable'),()=>void portable(),{id:'fsm-portable',icon:'package',disabled:busy}));
  applyButton=undefined;if(options.apply){applyButton=button(dom,tr('apply'),()=>void apply(),{id:'nextservice-apply',icon:'save',primary:true});toolbar.append(applyButton);}
  updateStatus();
 }
 function renderTabs(){tabs.replaceChildren();tabs.setAttribute('aria-label',tr('title'));for(const name of ['map','builder','routing','conditions','validation','source','changes'] as View[]){const b=button(dom,tr(name),()=>{view=name;renderTabs();renderContent();tabs.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();},{id:`fsm-${name}-view`});b.setAttribute('aria-pressed',String(view===name));tabs.append(b);}}
 function renderSidebar(){sidebar.replaceChildren();sidebar.setAttribute('aria-label',tr('all'));sidebar.append(button(dom,tr('root'),()=>navigate([])));
  for(const group of sectionGroups(editor.value)){if(group.id==='routing'||group.id==='conditions'){sidebar.append(button(dom,tr(group.id as StudioCopyKey),()=>{view=group.id as View;renderTabs();renderContent();}));continue;}sidebar.append(element(dom,'div',tr(group.id as StudioCopyKey),'nsp-fsm-muted'));for(const p of group.paths){const b=button(dom,String(p[0]),()=>navigate(p));b.setAttribute('aria-current',String(path[0]===p[0]));sidebar.append(b);}}
 }
 function renderChanges(){
  wide.replaceChildren();wide.append(element(dom,'h2',tr('changes')));reviewButton=button(dom,tr('review'),()=>{if(!busy&&editor.valid&&changed()){reviewedRevision=editor.revision;announce(tr('reviewed'));updateStatus();}},{id:'fsm-review',icon:'check'});wide.append(reviewButton);
  if(options.apply&&!associated)wide.append(button(dom,tr('bind'),()=>{if(busy||!current())return;editor=new FsmDocument(editor.source,targetOriginal);associated=true;reviewedRevision=undefined;publish();renderContent();},{id:'fsm-bind-target',disabled:busy||!current()}));
  const readable=element(dom,'details');readable.open=true;readable.append(element(dom,'summary',tr('semanticDiff')));
  if(!editor.valid)readable.append(element(dom,'p',tr('invalid')));
  else if(!parseFsmDocument(editor.originalSource).valid)readable.append(element(dom,'p',tr('semanticUnavailable')));
  else for(const change of semanticChanges(editor.originalSource,editor.source)){const line=element(dom,'div',undefined,'nsp-fsm-edge');line.append(element(dom,'strong',`${change.kind} · ${readablePath(change.path)}`));if(change.before!==undefined)line.append(element(dom,'pre',JSON.stringify(change.before,null,2),'nsp-fsm-diff'));if(change.after!==undefined)line.append(element(dom,'pre',JSON.stringify(change.after,null,2),'nsp-fsm-diff'));readable.append(line);}
  const exact=element(dom,'details');exact.open=true;exact.append(element(dom,'summary',tr('exactDiff')));const diff=element(dom,'div',undefined,'nsp-fsm-diff');diff.dataset.testid='fsm-exact-diff';
  for(const part of textDiff(editor.originalSource,editor.source)){const line=element(dom,'div',part.text,'nsp-fsm-diff-line');line.dataset.kind=part.kind;line.setAttribute('aria-label',part.kind);diff.append(line);}exact.append(diff);wide.append(readable,exact);updateStatus();
 }
 function sampleEditor(){const details=element(dom,'details');details.append(element(dom,'summary',tr('sample')));const raw=input(dom,JSON.stringify(sample,null,2),true);raw.dataset.testid='fsm-sample';details.append(element(dom,'p',tr('sampleHelp'),'nsp-fsm-muted'),field(dom,tr('sample'),raw),button(dom,tr('pasteContext'),()=>{const parsed=new FsmDocument(raw.value);if(!parsed.valid){announce(tr('invalid'),true);return;}sample=parsed.value;renderContent();},{id:'fsm-use-sample'}));return details;}
 function renderContent(){
  if(disposed)return;reviewButton=undefined;layout.hidden=view==='source'||view==='changes'||view==='validation'||!editor.valid;wide.hidden=!layout.hidden;
  if(view==='source'||!editor.valid&&view!=='changes'&&view!=='validation'){if(!wide.contains(sourcePanel)){wide.replaceChildren(sourcePanel);}renderDiagnostics();void sourceWorkspace.ensure();updateStatus();return;}
  if(view==='changes'){renderChanges();return;}
  if(view==='validation'){
   wide.replaceChildren();
   renderValidationView(wide,context(),navPath=>navigate(navPath));
   updateStatus();
   return;
  }
  renderSidebar();main.replaceChildren();inspector.replaceChildren();const ctx=context(),filterWorkspace=view==='builder'&&useFilterWorkspace(ctx);layout.dataset.overview=String(view==='map'||filterWorkspace);inspector.hidden=view==='map'||filterWorkspace;
  if(view==='map')renderOverview(main,ctx);else if(view==='routing')renderRouting(main,ctx);else if(view==='conditions')renderDependencies(main,ctx);else renderChildren(main,ctx);
  if(!filterWorkspace){renderInspector(inspector,ctx);inspector.prepend(sampleEditor());}
  if(busy){for(const node of layout.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement|HTMLTextAreaElement>('input,button,select,textarea'))node.disabled=true;}
  updateStatus();
 }

 function refreshLocale(next:'en'|'fr'){
  if(disposed)return;
  const localeChanged=next!==locale;
  type Control=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
  const selector='input,select,textarea';
  const regions=[header,toolbar,tabs,modal,main,inspector,wide];
  const region=(node:Element)=>regions.find(area=>area.contains(node))??root;
  const anchor=(node:Element)=>node.closest<HTMLElement>('[data-fsm-detail-key]')??region(node);
  const anchorKey=(node:Element)=>{const owner=anchor(node);return owner.getAttribute('data-fsm-detail-key')??'region:'+regions.indexOf(owner);};
  const controlKey=(control:Control)=>{
   const owner=anchor(control),local=Array.from(owner.querySelectorAll<Control>(selector)).filter(item=>anchor(item)===owner);
   return anchorKey(control)+'/'+(control.dataset.testid??String(local.indexOf(control)));
  };
  const controls=()=>Array.from(root.querySelectorAll<Control>(selector));
  const controlMap=()=>new Map(controls().map(control=>[controlKey(control),control]));
  let active:Element|null=dom.activeElement;const tree=root.getRootNode();
  if(tree instanceof win.ShadowRoot)active=tree.activeElement;
  while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;
  const focused=active&&root.contains(active)&&active.matches(selector)?controlKey(active as Control):undefined;
  const retainedActive=active&&root.contains(active)?active as HTMLElement:undefined;
  const snapshots=controls().map(control=>({key:controlKey(control),value:control.value,
   checked:control instanceof win.HTMLInputElement?control.checked:undefined,
   selection:control instanceof win.HTMLInputElement||control instanceof win.HTMLTextAreaElement?[control.selectionStart,control.selectionEnd,control.selectionDirection] as const:undefined,
   scrollTop:control.scrollTop,scrollLeft:control.scrollLeft,
   expression:control.dataset.testid==='fsm-expression-source',logic:!!control.closest('.nsp-fsm-logic'),
  }));
  const detailKey=(detail:HTMLDetailsElement)=>detail.dataset.fsmDetailKey??'region:'+regions.indexOf(region(detail))+':details:'+Array.from(region(detail).querySelectorAll('details')).filter(item=>!item.dataset.fsmDetailKey).indexOf(detail);
  const opened=Array.from(root.querySelectorAll('details')).map(detail=>({key:detailKey(detail),open:detail.open,materialized:!!detail.querySelector(selector)}));
  const addPanels=Array.from(layout.querySelectorAll('[data-fsm-add-panel]')).map(panel=>inspector.contains(panel)?inspector:main);
  const propertyPage=Number(inspector.querySelector<HTMLElement>('[data-fsm-property-page]')?.dataset.fsmPropertyPage??0);
  locale=next;tr=studioTranslator(locale,locale===(options.locale??'en')?options.translate:undefined);root.lang=locale;root.setAttribute('aria-label',tr('title'));sourceWorkspace.setLocale(locale,tr);renderHeader();renderToolbar();renderTabs();renderContent();
  // Restore structural UI first. Native toggle delivery is asynchronous, so mount
  // lazy editors synchronously before restoring their local controls and models.
  for(let index=0;index<propertyPage;index++){
   const pager=inspector.querySelector('[data-fsm-property-page]')?.nextElementSibling;
   const nextButton=pager?.querySelectorAll('button').item(1);if(!nextButton||nextButton.disabled)break;nextButton.click();
  }
  for(const area of addPanels){
   const trigger=area.querySelector<HTMLButtonElement>('[data-testid="fsm-add-property"],[data-testid="fsm-add-child"]')
    ??Array.from(area.querySelectorAll('button')).find(button=>button.textContent===tr('addSection'));
   trigger?.click();
  }
  for(const saved of opened){
   const detail=Array.from(root.querySelectorAll('details')).find(item=>detailKey(item)===saved.key);
   if(detail){detail.open=saved.open||saved.materialized;if(detail.open)detail.dispatchEvent(new win.Event('toggle'));detail.open=saved.open;}
  }
  for(const saved of snapshots){
   const control=controlMap().get(saved.key);
   if(control instanceof win.HTMLSelectElement&&control.dataset.testid!=='fsm-locale'&&!saved.logic){
    control.value=saved.value;control.dispatchEvent(new win.Event('change'));
   }
  }
  // The expression source is the local logic model, including added operands.
  // Reconstruct it before restoring unfinished or invalid individual inputs.
  for(const saved of snapshots.filter(item=>item.expression)){
   const control=controlMap().get(saved.key);if(control){control.value=saved.value;control.dispatchEvent(new win.Event('input'));}
  }
  for(const saved of snapshots){
   const control=controlMap().get(saved.key);if(!control||control.dataset.testid==='fsm-locale')continue;
   const inputChanged=control.value!==saved.value;
   if(!(control instanceof win.HTMLInputElement&&control.type==='file'))control.value=saved.value;
   if(control instanceof win.HTMLInputElement&&saved.checked!==undefined)control.checked=saved.checked;
   if(saved.logic&&inputChanged&&!(control instanceof win.HTMLSelectElement))control.dispatchEvent(new win.Event('change'));
   control.scrollTop=saved.scrollTop;control.scrollLeft=saved.scrollLeft;
  }
  const target=focused?controlMap().get(focused):retainedActive?.isConnected?retainedActive:undefined;
  if(target){
   target.focus({preventScroll:true});const saved=snapshots.find(item=>item.key===focused);
   if(saved?.selection&&(target instanceof win.HTMLInputElement||target instanceof win.HTMLTextAreaElement)&&saved.selection[0]!==null){target.setSelectionRange(saved.selection[0],saved.selection[1],saved.selection[2]??undefined);}
  }
  if(localeChanged)options.onLocaleChange?.(locale);
 }
 const media=inheritedAppearance?undefined:win.matchMedia?.('(prefers-color-scheme: dark)');function setTheme(){if(inheritedAppearance){root.dataset.theme='inherit';sourceWorkspace.setTheme('inherit');return;}const resolved=(theme==='auto'?(media?.matches?'dark':'light'):theme) as 'light'|'dark',changed=root.dataset.theme!==resolved;root.dataset.theme=resolved;sourceWorkspace.setTheme(resolved);if(changed)options.onThemeChange?.(resolved);}media?.addEventListener('change',setTheme);
 root.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!['INPUT','TEXTAREA'].includes((e.target as HTMLElement).tagName)&&!(e.target as HTMLElement).closest('.cm-content')){e.preventDefault();undo(e.shiftKey);}});
 root.lang=locale;main.tabIndex=-1;inspector.tabIndex=-1;setTheme();renderHeader();renderToolbar();renderTabs();renderContent();
 return {getSource:()=>editor.source,getState,load,markSaved,subscribe(listener){if(disposed)return()=>{};listeners.add(listener);listener(getState());return()=>listeners.delete(listener);},refreshLocale,getVsCodeBridge:()=>vsCodeBridge,dispose(){if(disposed)return;disposed=true;importGeneration++;listeners.clear();sourceWorkspace.dispose();vsCodeBridge.dispose();media?.removeEventListener('change',setTheme);for(const url of urls)win.URL.revokeObjectURL(url);urls.clear();root.remove();options.onDispose?.();}};
}
