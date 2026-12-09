import {browser} from 'wxt/browser';
import {createSvgIcon} from '../../core/icons/svg-icon';
import type {FeatureContext,FeaturePanelHelpers} from '../../core/feature-contract';
import {LifecycleScope} from '../../core/lifecycle-scope';
import {listFsmConfigurations,readFsmConfiguration,runReadOnlySuiteQl} from '../../core/page-bridge/page-bridge';
import {runFsmMutationOperation} from '../../core/page-bridge/page-write-runner';
import {acknowledgeFsmMutationRecovery} from '../../core/page-bridge/fsm-mutation-recovery';
import {buildFsmVersionExternalId,fsmConfigurationFamilyId,sameFsmConfigurationContext,type FsmConfigurationSummary} from '../../core/page-bridge/fsm-configuration-contract';
import {expectedFromSnapshot,validateFsmMutationOperation,type FsmMutationProposal} from '../../core/page-bridge/fsm-mutation-contract';
import {beginHighRiskAction,completeHighRiskAction,getHighRiskAuditLog} from '../../core/storage/write-power-mode';
import {isHighRiskAuditEntryV2} from '../../core/storage/high-risk-audit';
import {buildFeatureExclusionContext} from '../../core/storage/feature-exclusions';
import {createRedwoodButton,createRedwoodField,createRedwoodStatus,redwoodPrimitiveCss,setRedwoodButtonLabel} from '../../core/ui-kit/redwood-primitives';
import {getLocaleSnapshot,subscribeToLocale,t} from '../../ui/i18n';
import type {FsmStudioController} from './studio';
import {FsmAccountSession,proposeFsmVersion} from './studio-account-session';
import {FsmAccountMutations,type FsmRecovery,type FsmActionResult,type FsmMutationProgress} from './studio-account-mutations';
import {accountCopy,accountMessageKey,type FsmAccountCopyKey} from './studio-account-copy';
import {semanticChanges,textDiff} from './studio-document';
import {studioInheritedThemeCss} from './studio-css';
import {extractFsmDependencies} from './studio-dependencies';
import {validateFsmDependencies,type FsmDependencyValidationReport} from './studio-account-validator';
import {
  evaluatePublishValidation,
  formatFsmVersionName,
  inferFsmVersionFromRecord,
  loadFsmPublishPreferences,
  saveFsmPublishPreferences,
  sanitizeConfigurationFileName,
  fetchInstalledFsmBundleVersion,
  type FsmPublishFormValues,
} from './studio-publish-dialog';
import {input,field} from './studio-ui';

export interface FsmAccountHostOptions {
 listConfigurations?:typeof listFsmConfigurations;readConfiguration?:typeof readFsmConfiguration;
 runFsmOperation?:typeof runFsmMutationOperation;beginHighRiskAction?:typeof beginHighRiskAction;completeHighRiskAction?:typeof completeHighRiskAction;
 readAudit?:typeof getHighRiskAuditLog;
 acknowledgeRecovery?:typeof acknowledgeFsmMutationRecovery;
 runQuery?:typeof runReadOnlySuiteQl;
 download?:(name:string,source:string,mime:string)=>void;
 recoveryStorage?:{get:(key:string|null)=>Promise<Record<string,unknown>>;set:(items:Record<string,unknown>)=>Promise<unknown>;remove:(key:string)=>Promise<unknown>;getKeys?:()=>Promise<string[]>};
 fetchBundleVersion?:()=>Promise<string|null>;
}
const disposers=new WeakMap<HTMLElement,()=>void>();
export async function renderFsmAccountHost(container:HTMLElement,context:FeatureContext,helpers?:FeaturePanelHelpers,options:FsmAccountHostOptions={}):Promise<void>{
 disposers.get(container)?.();
 const scope=new LifecycleScope(),dom=container.ownerDocument,win=dom.defaultView!;
 const pageDocument=context.uiAdapter?.contentDocument??dom,pageUrl=context.url||pageDocument.location.href;
 const pageLocation=pageDocument.location.href,hostLocation=dom.location.href,adapterHost=context.uiAdapter?.hostDocument;
 const observedRole=buildFeatureExclusionContext(pageUrl,pageDocument).role;
 const frameOwners:{frame:HTMLIFrameElement;document:Document}[]=[];let framesValid=true;
 try{for(const start of new Set([pageDocument,dom])){let current=start;const visited=new Set<Document>();while(current.defaultView?.frameElement){if(visited.has(current)){framesValid=false;break;}visited.add(current);const frame=current.defaultView.frameElement as HTMLIFrameElement;frameOwners.push({frame,document:current});current=frame.ownerDocument;}}}catch{framesValid=false;}
 const documentRoots=Array.from(new Set([pageDocument,dom,...(adapterHost?[adapterHost]:[]),...frameOwners.flatMap(({frame,document})=>[frame.ownerDocument,document])]),document=>({document,root:document.documentElement}));
 const connected=container.isConnected,adapterLocation=adapterHost?.location.href;
 const containerParent=container.parentNode,containerTree=container.getRootNode();
 const nativeHost=containerTree instanceof ShadowRoot&&containerTree.host.id==='nsp-command-center'?containerTree.host:undefined;
 const nativeShadow=nativeHost?containerTree as ShadowRoot:undefined,nativeHostParent=nativeHost?.parentNode;
 const root=dom.createElement('section');root.className='nsp-fsm-account nsp-rds-scope';container.replaceChildren(root);
 const current=()=>{try{return !scope.signal.aborted&&!context.scope?.signal.aborted&&container.contains(root)&&(!connected||container.isConnected)&&framesValid
  &&container.parentNode===containerParent&&container.getRootNode()===containerTree
  &&(!nativeHost||(dom.getElementById('nsp-command-center')===nativeHost&&dom.querySelectorAll('#nsp-command-center').length===1
   &&nativeHost.shadowRoot===nativeShadow&&nativeHost.parentNode===nativeHostParent&&!!nativeHostParent?.isConnected))
  &&pageDocument.location.href===pageLocation&&dom.location.href===hostLocation&&frameOwners.every(({frame,document})=>frame.isConnected&&frame.contentDocument===document)
  &&documentRoots.every(({document,root})=>!!root&&document.documentElement===root)
  &&buildFeatureExclusionContext(pageUrl,pageDocument).role===observedRole
  &&(!context.uiAdapter||(context.uiAdapter.contentDocument===pageDocument&&adapterHost?.location.href===adapterLocation));}catch{return false;}};
 // Parent disposal must revoke native ownership synchronously, before async
 // lifecycle cleanups or a pending SuiteScript continuation can proceed.
 if(context.scope){const abort=()=>dispose();context.scope.signal.addEventListener('abort',abort,{once:true});scope.add(()=>context.scope?.signal.removeEventListener('abort',abort));}
 let locale=getLocaleSnapshot().language,studio:FsmStudioController|undefined,session:FsmAccountSession|undefined,mutations:FsmAccountMutations|undefined;
 let selectedId='',preparing=false,noticeKey:FsmAccountCopyKey|undefined,dialogCancel:(()=>void)|undefined,reviewRevision:number|undefined,dirtyPending:Promise<boolean>|undefined;
 let progressPhase:FsmMutationProgress|null=null;
 let actionOwner:symbol|undefined;
 let nativeIssuedAt:number|undefined;
 let partialDetails:{id?:string;phase:FsmAccountCopyKey;committed?:boolean}|undefined;
 let publication:{owner:symbol;revision:number;source:string;snapshot:NonNullable<FsmAccountSession['state']['snapshot']>}|undefined;
 const publicationCurrent=()=>!publication||(current()&&actionOwner===publication.owner&&studio?.getState().revision===publication.revision
  &&studio.getSource()===publication.source&&session?.state.snapshot===publication.snapshot&&!!session.state.context&&sameFsmConfigurationContext(session.state.context,publication.snapshot.context));
 const recoveries:FsmRecovery[]=[];
 const contextRecoveries=()=>session?.state.context?recoveries.filter(item=>sameFsmConfigurationContext(item.operation.context,session!.state.context!)):[];
 const pendingRecovery=()=>mutations?.recovery&&session?.state.context&&sameFsmConfigurationContext(mutations.recovery.operation.context,session.state.context)?mutations.recovery:null;
 const urls=new Map<string,{link:HTMLAnchorElement;timer?:number}>(),localized:{element:HTMLElement;key:FsmAccountCopyKey;button?:boolean}[]=[];
 const tr=(key:FsmAccountCopyKey)=>locale===getLocaleSnapshot().language?t(accountMessageKey(key),accountCopy[key][locale==='fr'?1:0]):accountCopy[key][locale==='fr'?1:0];
 function refreshLabels(){if(!current())return;for(const item of localized){if(item.button)setRedwoodButtonLabel(item.element as HTMLButtonElement,tr(item.key));else item.element.textContent=tr(item.key);}select.setAttribute('aria-label',tr('choose'));if(noticeKey){notice.element.textContent=tr(noticeKey);if(noticeKey==='publishPartial')appendPartialDetails();}render();}
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{const node=dom.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 function label(key:FsmAccountCopyKey,tag:'p'|'h3'|'h4'='p'){const node=el(tag,tr(key));localized.push({element:node,key});return node;}
 function btn(key:FsmAccountCopyKey,action:()=>void,id:string,primary=false){const b=createRedwoodButton(dom,{label:tr(key),variant:primary?'primary':'secondary'});b.dataset.testid=id;b.addEventListener('click',action);localized.push({element:b,key,button:true});return b;}
 const style=el('style');style.textContent=redwoodPrimitiveCss+studioInheritedThemeCss('.nsp-fsm-account.nsp-rds-scope')+`
 .nsp-fsm-account{color:var(--nsp-rds-text-primary);font:var(--nsp-rds-type-body);min-width:0}
 .nsp-fsm-account .nsp-fsm-catalogue{border:1px solid var(--nsp-rds-border-divider);border-radius:12px;padding:14px;margin:0 0 12px;display:grid;gap:10px;background:var(--nsp-rds-surface-base)}
 .nsp-fsm-account .nsp-fsm-account-actions{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
 .nsp-fsm-account .nsp-fsm-account-select{width:100%;min-height:38px;max-height:190px;color:inherit;background:var(--nsp-rds-surface-base);border:1px solid var(--nsp-rds-border-divider);border-radius:6px;padding:6px}
 .nsp-fsm-account .nsp-fsm-account-dialog{border:2px solid var(--nsp-rds-border-selected);border-radius:12px;background:var(--nsp-rds-surface-base);padding:16px;margin:12px 0;max-height:70vh;overflow:auto}
 .nsp-fsm-account .nsp-fsm-account-diff{white-space:pre-wrap;overflow-wrap:anywhere;max-height:35vh;overflow:auto;background:var(--nsp-rds-surface-subtle);padding:12px;border-radius:8px}
 .nsp-fsm-account .nsp-fsm-account-note{overflow-wrap:anywhere}
 .nsp-fsm-account .nsp-fsm-operation-progress{display:flex;align-items:center;gap:12px;border:1px solid var(--nsp-rds-border-selected);padding:16px;margin:12px 0;background:var(--nsp-rds-surface-subtle);border-radius:8px}
 .nsp-fsm-account .nsp-fsm-operation-progress svg{width:24px;height:24px;flex:none;animation:nsp-fsm-working 1s linear infinite}
 .nsp-fsm-account .nsp-fsm-operation-progress p{margin:4px 0 0}
 @keyframes nsp-fsm-working{to{transform:rotate(360deg)}}
 @media(prefers-reduced-motion:reduce){.nsp-fsm-account .nsp-fsm-operation-progress svg{animation:none}}
 .nsp-fsm-account [hidden]{display:none!important}
 `;root.append(style);
 const catalogue=el('fieldset');catalogue.className='nsp-fsm-catalogue';const legend=el('legend',tr('catalogue'));localized.push({element:legend,key:'catalogue'});catalogue.append(legend);
 const search=el('input');search.type='search';search.dataset.testid='fsm-account-search';
 const searchField=createRedwoodField(dom,{label:tr('search'),control:search});localized.push({element:searchField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!,key:'search'});catalogue.append(searchField.element);
 const select=el('select');select.className='nsp-fsm-account-select';select.size=4;select.dataset.testid='fsm-account-select';select.setAttribute('aria-label',tr('choose'));catalogue.append(select);
 const catalogueActions=el('div');catalogueActions.className='nsp-fsm-account-actions';
 const refresh=btn('refresh',()=>{void session?.refresh();},'fsm-account-refresh');
 const more=btn('more',()=>{void session?.refresh(false,true);},'fsm-account-more');
 const open=btn('open',()=>{if(selectedId)void session?.open(selectedId);},'fsm-account-open',true);
 const attach=btn('attach',()=>{if(selectedId&&studio)void session?.attach(selectedId,studio.getSource());},'fsm-account-attach');
 const compare=btn('compare',()=>{void compareSelection();},'fsm-account-compare');
 const restore=btn('restore',()=>{const target=session?.state.snapshot;if(target&&selectedId)void session?.restore(selectedId,target.id);},'fsm-account-restore');
 catalogueActions.append(open,refresh,more,attach,compare,restore);catalogue.append(catalogueActions);
 const status=createRedwoodStatus(dom,tr('loading'),'neutral');status.element.dataset.testid='fsm-account-status';catalogue.append(status.element);
 const targetLabel=el('p');targetLabel.className='nsp-fsm-account-note';targetLabel.dataset.testid='fsm-account-target';catalogue.append(targetLabel,label('customOnly'));
 root.append(catalogue);
 const actions=el('div');actions.className='nsp-fsm-account-actions';
 const publish=btn('publish',()=>{void publishAction();},'fsm-account-publish',true);
 const save=btn('save',()=>{void reviewAction('fsmConfigurationUpdateWithBackup');},'fsm-account-save');
 const create=btn('create',()=>{void reviewAction('fsmConfigurationCreateVersion');},'fsm-account-create');
 const activate=btn('activate',()=>{void reviewAction('fsmConfigurationActivate');},'fsm-account-activate');
 const vsCodeLink=btn('linkVsCode',async()=>{
  const bridge=studio?.getVsCodeBridge?.();
  if(!bridge||!studio||preparing||mutations?.busy)return;
  const owner=actionOwner=Symbol(),revision=studio.getState().revision;const owned=()=>current()&&actionOwner===owner&&studio!.getState().revision===revision;
  preparing=true;render();try{const res=await bridge.linkFile(undefined,owned);if(!owned())return;
  if(res.ok){announce('vsCodeLinked');render();}else if(res.error!=='cancelled')announce('unknown');
  }finally{if(actionOwner===owner){actionOwner=undefined;preparing=false;render();}}
 },'fsm-account-vscode-link');
 const vsCodeBadge=el('span');vsCodeBadge.dataset.testid='fsm-account-vscode-badge';
 vsCodeBadge.style.display='inline-flex';vsCodeBadge.style.alignItems='center';vsCodeBadge.style.fontSize='12px';vsCodeBadge.style.padding='0 6px';
 const vsCodePull=btn('pullVsCode',async()=>{
  const bridge=studio?.getVsCodeBridge?.();
  if(!bridge||!studio||preparing||mutations?.busy)return;
  const owner=actionOwner=Symbol(),draft=studio.getState();const owned=()=>current()&&actionOwner===owner&&studio!.getState().revision===draft.revision;
  preparing=true;render();try{const res=await bridge.pullFromNetSuite(draft.source,owned);if(!owned())return;
  if(res.ok)announce(res.effect==='download-requested'?'localDownload':'saved');else announce(res.effect==='committed'?'localCommittedPartial':'unknown');
  }finally{if(actionOwner===owner){actionOwner=undefined;preparing=false;render();}}
 },'fsm-account-vscode-pull');
 const vsCodeSync=btn('syncVsCode',async()=>{
  const bridge=studio?.getVsCodeBridge?.();
  if(!bridge||!studio||preparing||mutations?.busy)return;
  const owner=actionOwner=Symbol(),revision=studio.getState().revision;const owned=()=>current()&&actionOwner===owner&&studio!.getState().revision===revision;
  preparing=true;render();try{const res=await bridge.syncFromLocal(owned);if(!owned())return;
  if(res.ok&&typeof res.source==='string'){
   studio.load(res.source,session?.state.snapshot?.source);
   announce('saved');render();
  }else announce('unknown');
  }finally{if(actionOwner===owner){actionOwner=undefined;preparing=false;render();}}
 },'fsm-account-vscode-sync');
 const recover=btn('recover',()=>{void recoverAction();},'fsm-account-recover');
 const recoverDraft=btn('recoverDraft',()=>{const pending=pendingRecovery();if(pending&&studio)void requestLeave().then(allowed=>{if(allowed&&current()&&pendingRecovery()===pending){session?.detach();studio!.load(pending.draft,pending.originalSource);}});},'fsm-account-recover-draft');
 const recoverySelect=el('select');recoverySelect.dataset.testid='fsm-account-recovery-select';recoverySelect.setAttribute('aria-label',tr('recover'));
 recoverySelect.addEventListener('change',()=>{const pending=contextRecoveries().find(item=>item.operation.operationId===recoverySelect.value);if(pending&&mutations&&!mutations.busy){mutations.recovery=pending;render();}});
 actions.append(publish,save,create,activate,vsCodeLink,vsCodeBadge,vsCodePull,vsCodeSync,recoverySelect,recover,recoverDraft);root.append(actions);
 const progress=createRedwoodStatus(dom,'','neutral','','div');progress.element.classList.add('nsp-fsm-operation-progress');progress.element.dataset.testid='fsm-account-progress';progress.element.hidden=true;
 const progressText=el('strong'),progressHelp=el('p',tr('progressHelp')),progressBody=el('div');localized.push({element:progressHelp,key:'progressHelp'});progressBody.append(progressText,progressHelp);progress.element.append(createSvgIcon(dom,'spinner'),progressBody);root.append(progress.element);
 const notice=createRedwoodStatus(dom,'','neutral');notice.element.hidden=true;notice.element.dataset.testid='fsm-account-notice';root.append(notice.element);
 const dialogRoot=el('div'),editorRoot=el('div');root.append(dialogRoot,editorRoot);
 function announce(key:FsmAccountCopyKey){noticeKey=key;notice.element.textContent=tr(key);notice.element.hidden=false;notice.setTone(key==='saved'?'success':'warning');}
 function appendPartialDetails(){if(!partialDetails)return;notice.element.append(el('p',tr('verificationStep')+': '+tr(partialDetails.phase)));if(partialDetails.id)notice.element.append(el('p',tr('returnedCopy')+': #'+partialDetails.id));if(partialDetails.committed)notice.element.append(el('p',tr('localCommittedPartial')));}
 function displayItem(item:FsmConfigurationSummary){return `${item.name} · #${item.id} · ${tr(item.isInactive?'inactive':'active')} · ${tr(item.version?.kind??'configuration')}`;}
 let catalogueSignature='',loadedTarget='';
 function render(){
  if(!current()||!session)return;
  const availableRecoveries=contextRecoveries();
  if(mutations&&!mutations.busy&&!pendingRecovery())mutations.recovery=availableRecoveries[0]??null;
  const state=session.state,draft=studio?.getState(),pending=!!pendingRecovery(),busy=preparing||state.busy||!!mutations?.busy;
  const targetKey=state.snapshot?`${state.snapshot.context.accountId}/${state.snapshot.context.roleId}/${state.snapshot.id}`:'';
  if(targetKey!==loadedTarget){loadedTarget=targetKey;selectedId=state.snapshot?.id??'';select.value=selectedId;}
  root.setAttribute('aria-busy',String(busy));actions.setAttribute('aria-busy',String(!!mutations?.busy));
  progress.element.hidden=!preparing&&!mutations?.busy;
  const phaseKey:FsmAccountCopyKey=preparing?'progressPrepare':progressPhase==='audit'?'progressAudit':progressPhase==='draft'?'progressDraft':progressPhase==='recover'?'progressRecover':progressPhase==='reread'?'progressReread':progressPhase==='finalize'?'progressFinalize':mutations?.recovery?.operation.kind==='fsmConfigurationCreateVersion'?'progressCreate':mutations?.recovery?.operation.kind==='fsmConfigurationActivate'?'progressActivate':'progressSave';
  progressText.textContent=tr(phaseKey);
  editorRoot.inert=busy||!!dialogCancel;catalogue.disabled=busy||!!dialogCancel;
  const query=search.value.trim().toLocaleLowerCase(locale),shown=state.items.filter(item=>`${displayItem(item)} ${item.externalId}`.toLocaleLowerCase(locale).includes(query));
  const signature=JSON.stringify([locale,query,shown]);
  if(signature!==catalogueSignature){catalogueSignature=signature;select.replaceChildren(...shown.map(item=>{const option=el('option',displayItem(item));option.value=item.id;return option;}));select.value=selectedId;}
  const item=state.items.find(item=>item.id===selectedId);
  more.hidden=!state.nextCursor;more.disabled=busy||state.status==='loading';refresh.disabled=busy||state.status==='loading';
  open.disabled=!item||busy;attach.disabled=!item||busy||pending;compare.disabled=!item||busy;
  restore.disabled=!item||item.version?.kind!=='backup'||!state.snapshot||item.id===state.snapshot.id||busy||pending;
  publish.disabled=busy||pending||!state.snapshot||!draft?.valid||state.status!=='complete';
  save.disabled=busy||pending||!state.snapshot||!draft?.valid||!draft.dirty;
  create.disabled=busy||pending||!state.snapshot||!draft?.valid||state.status!=='complete';
  activate.disabled=busy||pending||!state.snapshot?.isInactive||!!draft?.dirty||state.status!=='complete';
  const bridge=studio?.getVsCodeBridge?.();
  if(!bridge||!bridge.isLinked){
   vsCodeLink.hidden=false;vsCodeLink.disabled=busy;
   vsCodeBadge.hidden=true;vsCodePull.hidden=true;vsCodeSync.hidden=true;
  }else{
   vsCodeLink.hidden=true;
   vsCodeBadge.hidden=false;
   vsCodeBadge.style.gap='4px';
   vsCodeBadge.replaceChildren(createSvgIcon(dom,'file-code'),dom.createTextNode(` ${bridge.currentFileName}`));
   vsCodePull.hidden=false;vsCodePull.disabled=busy;
   vsCodeSync.hidden=false;vsCodeSync.disabled=busy;
  }
  recover.hidden=!pending;recover.disabled=busy;recoverDraft.hidden=!pending;recoverDraft.disabled=busy;
  const recoveryId=pendingRecovery()?.operation.operationId??'';
  if(Array.from(recoverySelect.options).map(option=>option.value).join(',')!==availableRecoveries.map(item=>item.operation.operationId).join(','))recoverySelect.replaceChildren(...availableRecoveries.map(item=>{const option=el('option',`${item.operation.expected.name} · #${item.operation.expected.id} · ${item.intent.timestamp}`);option.value=item.operation.operationId;return option;}));
  recoverySelect.value=recoveryId;recoverySelect.hidden=availableRecoveries.length<2;recoverySelect.disabled=busy;recoverySelect.setAttribute('aria-label',tr('recover'));
  const activeCount=state.items.filter(item=>!item.isInactive).length;
  const statusKey:FsmAccountCopyKey=state.status==='loading'?'loading':state.status==='complete'?(activeCount===1||state.snapshot?'ready':'chooseActive'):state.status;
  status.element.textContent=tr(statusKey);status.setTone(state.status==='complete'?'neutral':'warning');status.element.setAttribute('aria-busy',String(state.status==='loading'));
  targetLabel.textContent=state.snapshot?`${tr('target')}: ${displayItem(state.snapshot)} · ${state.snapshot.context.accountId} / ${state.snapshot.context.roleId}`:tr('detached');
  if(state.error&&noticeKey!=='publishPartial')announce(state.error);
  if(reviewRevision!==undefined&&draft?.revision!==reviewRevision){dialogCancel?.();announce('reviewChanged');}
  helpers?.setBusy(busy);
 }
 function downloadDraft(){
  const source=studio?.getSource()??'{}';
  const fileName=sanitizeConfigurationFileName(session?.state.snapshot?.name,false,'fsm-configuration-draft');
  downloadLocal(fileName,source,'application/json;charset=utf-8');
 }
 function releaseDownload(url:string){const owned=urls.get(url);if(!owned)return;urls.delete(url);if(owned.timer!==undefined)win.clearTimeout(owned.timer);owned.link.remove();win.URL.revokeObjectURL(url);}
 function downloadLocal(name:string,source:string,mime:string){
  if(!current())return;
  if(options.download){options.download(name,source,mime);return;}
  const url=win.URL.createObjectURL(new win.Blob([source],{type:mime})),link=el('a'),owned:{link:HTMLAnchorElement;timer?:number}={link};urls.set(url,owned);
  try{link.href=url;link.download=name;root.append(link);link.click();if(urls.has(url)){if(current())owned.timer=win.setTimeout(()=>releaseDownload(url),1000);else releaseDownload(url);}}
  catch(error){releaseDownload(url);throw error;}finally{link.remove();}
 }
 function ask(title:FsmAccountCopyKey,body:(card:HTMLElement)=>void,choices:{key:FsmAccountCopyKey;value:string;primary?:boolean}[]):Promise<string>{
  dialogCancel?.();const prior=(dom.activeElement?.shadowRoot?.activeElement??dom.activeElement) as HTMLElement|null;
  return new Promise(resolve=>{
   const card=el('section');card.className='nsp-fsm-account-dialog';card.setAttribute('role','dialog');card.setAttribute('aria-label',tr(title));card.dataset.testid='fsm-account-dialog';
   card.append(label(title,'h3'));body(card);const row=el('div');row.className='nsp-fsm-account-actions';
   const finish=(value:string)=>{if(!card.isConnected&&current())return;dialogCancel=undefined;reviewRevision=undefined;card.remove();editorRoot.inert=preparing||!!mutations?.busy;catalogue.disabled=preparing||!!mutations?.busy;for(let index=localized.length-1;index>=0;index--)if(!root.contains(localized[index].element))localized.splice(index,1);if(prior?.isConnected)prior.focus();resolve(value);};
   dialogCancel=()=>finish('cancel');
   const cancel=btn('cancel',()=>finish('cancel'),'fsm-account-dialog-cancel');row.append(cancel);
   for(const choice of choices)row.append(btn(choice.key,()=>finish(choice.value),`fsm-account-dialog-${choice.value}`,choice.primary));
   card.append(row);dialogRoot.append(card);editorRoot.inert=true;catalogue.disabled=true;
   card.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish('cancel');}if(event.key==='Tab'){const buttons=Array.from(card.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));const focused=card.getRootNode() instanceof ShadowRoot?(card.getRootNode() as ShadowRoot).activeElement:dom.activeElement;const first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&focused===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&focused===last){event.preventDefault();first?.focus();}}});
   card.scrollIntoView?.({block:'nearest'});cancel.focus();
  });
 }
 function requestLeave():Promise<boolean>{
  if(dirtyPending)return dirtyPending;
  if(preparing||mutations?.busy)return Promise.resolve(false);
  if(!studio?.getState().dirty)return Promise.resolve(true);
  const pending=(async()=>{
   const choice=await ask('dirtyTitle',card=>card.append(label('dirtyHelp')),[...(session?.state.snapshot&&!pendingRecovery()?[{key:'save' as const,value:'save',primary:true}]:[]),{key:'exportLeave',value:'export'},{key:'discard',value:'discard'}]);
   if(!current())return false;
   if(choice==='export'){try{downloadDraft();return true;}catch{announce('recoveryStorage');return false;}}
   if(choice==='discard')return true;
   if(choice==='save')return await reviewAction('fsmConfigurationUpdateWithBackup')&&!studio!.getState().dirty;
   return false;
  })();dirtyPending=pending;void pending.finally(()=>{if(dirtyPending===pending)dirtyPending=undefined;});return pending;
 }
 function diffs(card:HTMLElement,before:string,after:string){
  card.append(label('properties','h4'));const list=el('ul');for(const change of semanticChanges(before,after)){const li=el('li',`${change.kind}: ${change.path.map(String).join('.')||'$'}`);list.append(li);}card.append(list,label('differences','h4'));
  const pre=el('pre',textDiff(before,after).map(change=>(change.kind==='added'?'+ ':change.kind==='removed'?'- ':'  ')+change.text).join(''));pre.className='nsp-fsm-account-diff';pre.dataset.testid='fsm-account-exact-diff';card.append(pre);
 }
 async function compareSelection(){if(!session||!studio||!selectedId)return;const revision=studio.getState().revision,id=selectedId;preparing=true;render();try{const other=await session.read(id);if(other&&current()&&studio.getState().revision===revision)await ask('compared',card=>{card.append(el('p',displayItem(other)));diffs(card,other.source,studio!.getSource());},[]);}finally{preparing=false;render();}}
 async function publishAction():Promise<boolean>{
  if(!session||!studio||!mutations||preparing||mutations.busy||pendingRecovery())return false;
  const draft=studio.getState(),captured=session.state.snapshot;if(!captured){announce('detached');return false;}if(!draft.valid){announce('invalid');return false;}
  const owner=actionOwner=Symbol();publication={owner,revision:draft.revision,source:draft.source,snapshot:captured};
  const owned=()=>current()&&actionOwner===owner&&publicationCurrent();
  let createdId:string|undefined;
  let phase:FsmAccountCopyKey='progressCreate';
  const partial=(committed=false)=>{if(current()&&actionOwner===owner){partialDetails={id:createdId,phase,committed};announce('publishPartial');appendPartialDetails();}return false;};
  preparing=true;render();
  try{
  let preflightReport:FsmDependencyValidationReport|null=null;
  try{
   const scan=extractFsmDependencies(JSON.parse(draft.source));
   const runner=options.runQuery??((query,pageSize)=>runReadOnlySuiteQl(query,pageSize));
   preflightReport=await validateFsmDependencies(scan.dependencies,{runQuery:runner,signal:scope.signal,isCurrent:owned});
  }catch{/* A failed report remains unknown and strict mode blocks it. */}
  if(!owned()){if(current())announce('reviewChanged');return false;}

  const prefs=loadFsmPublishPreferences();
  let detectedBundleVersion:string|null=null;
  try{
   detectedBundleVersion=await(options.fetchBundleVersion?options.fetchBundleVersion():fetchInstalledFsmBundleVersion(undefined,new URL('/app/bundler/bundlelist.nl?type=I',pageUrl).href,{signal:scope.signal,isCurrent:owned}));
  }catch{/* ignore */}
  if(!owned()){if(current())announce('reviewChanged');return false;}
  const inferred=inferFsmVersionFromRecord(captured.name);
  const initialFsmVersion=detectedBundleVersion||prefs.lastFsmVersion||inferred.fsmVersion||'';
  const initialDate=new Date().toISOString().slice(0,10);
  const formValues:FsmPublishFormValues={
   fsmVersion:initialFsmVersion,date:initialDate,initials:prefs.initials||'',note:'',baseName:captured.name,
   retirePrevious:true,makeActive:true,updateLocalFile:true,
  };
  reviewRevision=draft.revision;
  const choice=await ask('publishTitle',card=>{
   const versionStatus=el('p',tr(detectedBundleVersion?'installedVersion':'installedVersionUnknown')+(detectedBundleVersion?': '+detectedBundleVersion:''));versionStatus.dataset.testid='fsm-publish-version-provenance';card.append(versionStatus);
   if(!detectedBundleVersion&&initialFsmVersion)card.append(label(prefs.lastFsmVersion?'savedVersionHint':'inferredVersionHint'));
   const warnBox=el('div');warnBox.setAttribute('role','status');warnBox.setAttribute('aria-live','polite');
   warnBox.style.padding='8px 12px';warnBox.style.border='1px solid var(--nsp-rds-border-divider)';
   const summary=el('p');summary.dataset.testid='fsm-publish-dependencies';
   const counts=preflightReport?.summary;
   summary.textContent=counts?`${tr('dependencySummary')}: ${counts.total} · ${tr('active')}: ${counts.activeCount} · ${tr('inactive')}: ${counts.inactiveCount} · ${tr('missingDependencies')}: ${counts.missingCount} · ${tr('unverifiableDependencies')}: ${counts.unverifiableCount} · ${tr('undeployedDependencies')}: ${counts.undeployedCount}`:tr('validationUnavailable');
   warnBox.append(createSvgIcon(dom,'warning'),summary);card.append(warnBox);
   if(preflightReport?.items.some(item=>item.status!=='active')){const list=el('ul');for(const item of preflightReport.items.filter(item=>item.status!=='active'))list.append(el('li',`${item.category} · ${item.identifier} · ${item.status}${item.details?': '+item.details:''}`));card.append(list);}
   const fsmIn=input(dom,formValues.fsmVersion);
   const dateIn=input(dom,formValues.date);
   const initialsIn=input(dom,formValues.initials);
   const noteIn=input(dom,formValues.note);
   const preview=el('p');preview.style.padding='8px 12px';preview.style.margin='8px 0';preview.style.background='var(--nsp-rds-surface-subtle)';preview.style.borderRadius='6px';preview.style.fontFamily='monospace';preview.style.fontSize='12px';
   function updatePreview(){
    formValues.fsmVersion=fsmIn.value;formValues.date=dateIn.value;formValues.initials=initialsIn.value;formValues.note=noteIn.value;
    preview.textContent=`${tr('previewName')}: ${formatFsmVersionName(prefs.namingTemplate,formValues)}`;
   }
   fsmIn.addEventListener('input',updatePreview);dateIn.addEventListener('input',updatePreview);initialsIn.addEventListener('input',updatePreview);noteIn.addEventListener('input',updatePreview);
   updatePreview();
   card.append(field(dom,tr('fsmVersion'),fsmIn),field(dom,tr('date'),dateIn),field(dom,tr('initials'),initialsIn),field(dom,tr('note'),noteIn),preview);
   const strict=dom.createElement('input');strict.type='checkbox';strict.checked=prefs.strictValidation;strict.dataset.testid='fsm-publish-strict';
   const updateGate=()=>{prefs.strictValidation=strict.checked;saveFsmPublishPreferences(prefs);const confirm=card.querySelector<HTMLButtonElement>('[data-testid="fsm-account-dialog-confirm"]');if(confirm)confirm.disabled=!evaluatePublishValidation(preflightReport,prefs.strictValidation).canPublish;};
   strict.addEventListener('change',updateGate);card.append(field(dom,tr('strictValidation'),strict));
   queueMicrotask(()=>{if(card.isConnected)updateGate();});
  },[{key:'confirm' as const,value:'confirm',primary:true}]);

  if(choice!=='confirm'||!owned())return false;
  if(!formValues.note.trim()||!formValues.fsmVersion.trim()||!evaluatePublishValidation(preflightReport,prefs.strictValidation).canPublish){announce('invalid');return false;}

  saveFsmPublishPreferences({
   initials:formValues.initials,lastFsmVersion:formValues.fsmVersion,namingTemplate:prefs.namingTemplate,strictValidation:prefs.strictValidation,
  });

  const formattedName=formatFsmVersionName(prefs.namingTemplate,formValues);
  let proposal:FsmMutationProposal;
  try{
   await session.refresh();
   if(!owned()||session.state.status!=='complete'){announce('reviewChanged');return false;}
   const common={operationId:win.crypto.randomUUID(),context:captured.context,url:pageUrl,expected:expectedFromSnapshot(captured)};
   const standardVersion=proposeFsmVersion(captured,session.state.items);
   proposal={...common,kind:'fsmConfigurationCreateVersion',source:draft.source,version:{name:formattedName,externalId:standardVersion.externalId}};
  }catch{announce('unavailable');return false;}

  const work=mutations.execute(proposal,draft.revision);render();
  const createResult=await work;createdId=createResult.result?.versionId;
  if(!owned())return partial();
  if(!createResult.ok){if(createdId)return partial();showResult(createResult);return false;}
  if(!createdId||session.state.snapshot?.id!==createdId||session.state.snapshot.source!==draft.source)return partial();
  phase='progressReread';await session.refresh();if(!owned()||session.state.status!=='complete')return partial();render();

  const newVersionId=createdId;
  if(formValues.retirePrevious&&formValues.makeActive&&newVersionId){
   const newSnapshot=await session.read(newVersionId,owned);
   if(!owned()||!newSnapshot||newSnapshot.source!==draft.source||!sameFsmConfigurationContext(newSnapshot.context,captured.context)||newSnapshot.externalId!==proposal.version.externalId||newSnapshot.name!==proposal.version.name)return partial();
    const active=session.state.items.filter(item=>!item.isInactive&&item.id!==newVersionId);
    const expectedActive=[];
    for(const item of active){const snap=await session.read(item.id,owned);if(!owned()||!snap||snap.isInactive)return partial();expectedActive.push(expectedFromSnapshot(snap));}
    const activateProposal:FsmMutationProposal={
     operationId:win.crypto.randomUUID(),context:newSnapshot.context,url:pageUrl,kind:'fsmConfigurationActivate',expected:expectedFromSnapshot(newSnapshot),expectedActive,
    };
    phase='progressActivate';const actWork=mutations.execute(activateProposal,publication!.revision);render();
    const actRes=await actWork;if(!owned()||!actRes.ok){partial();if(current()&&actRes.result?.diagnostic)notice.element.append(el('p',tr('verificationStep')+': '+actRes.result.diagnostic.stage));return false;}
    await session.refresh();if(!owned()||session.state.status!=='complete')return partial();render();
  }

  if(formValues.updateLocalFile&&studio.getVsCodeBridge?.()?.isLinked){
   phase='pullVsCode';
   const result=await studio.getVsCodeBridge().pullFromNetSuite(draft.source,owned);
   if(!owned()||!result.ok)return partial(result.effect==='committed');
   if(result.effect==='download-requested'){announce('localDownload');return true;}
  }
  announce('saved');if(createdId)notice.element.append(el('p',tr('returnedCopy')+': #'+createdId));
  return true;
  }catch{return partial();}finally{if(actionOwner===owner){publication=undefined;actionOwner=undefined;preparing=false;render();}}
 }
 async function reviewAction(kind:FsmMutationProposal['kind']):Promise<boolean>{
  if(!session||!studio||!mutations||preparing||mutations.busy||pendingRecovery())return false;
  const draft=studio.getState(),captured=session.state.snapshot;if(!captured){announce('detached');return false;}if(!draft.valid){announce('invalid');return false;}if(kind==='fsmConfigurationActivate'&&draft.dirty){announce('activationClean');return false;}
  const reviewed=()=>current()&&studio!.getState().revision===draft.revision&&studio!.getSource()===draft.source&&session!.state.snapshot===captured;
  preparing=true;render();let proposal:FsmMutationProposal;
  try{
   if(kind!=='fsmConfigurationUpdateWithBackup')await session.refresh();
   if(!current()||studio.getState().revision!==draft.revision||session.state.snapshot!==captured){announce('reviewChanged');return false;}
   if(kind!=='fsmConfigurationUpdateWithBackup'&&session.state.status!=='complete'){announce('incomplete');return false;}
   const common={operationId:win.crypto.randomUUID(),context:captured.context,url:pageUrl,expected:expectedFromSnapshot(captured)};
   if(kind==='fsmConfigurationUpdateWithBackup'){
    const suffix=` — sauvegarde — ${new Date().toISOString()}`;
    proposal={...common,kind,beforeSource:captured.source,source:draft.source,backup:{name:captured.name.slice(0,300-suffix.length)+suffix,externalId:buildFsmVersionExternalId({kind:'backup',familyId:fsmConfigurationFamilyId(captured),sourceId:captured.id,nonce:win.crypto.randomUUID()})}};
   }else if(kind==='fsmConfigurationCreateVersion')proposal={...common,kind,source:draft.source,version:proposeFsmVersion(captured,session.state.items)};
   else{
    const active=session.state.items.filter(item=>!item.isInactive);if(active.length>1){announce('multipleActive');return false;}
    const expectedActive=[];for(const item of active){if(!reviewed())return false;const snapshot=await session.read(item.id,reviewed);if(!reviewed()||!snapshot){if(current())announce('blocked');return false;}expectedActive.push(expectedFromSnapshot(snapshot));}
    proposal={...common,kind,expectedActive};
   }
  }catch{announce('unavailable');return false;}finally{preparing=false;render();}
  if(!current()||studio.getState().revision!==draft.revision)return false;
  reviewRevision=draft.revision;
  const selected=await ask('review',card=>{
   card.append(el('p',displayItem(captured)),label(kind==='fsmConfigurationUpdateWithBackup'?'backupFirst':kind==='fsmConfigurationCreateVersion'?'inactiveCopy':'activationHelp'));
   if(proposal.kind==='fsmConfigurationUpdateWithBackup')card.append(el('p',proposal.backup.name));
   if(proposal.kind==='fsmConfigurationCreateVersion')card.append(el('p',proposal.version.name));
   if(proposal.kind==='fsmConfigurationActivate'){for(const old of proposal.expectedActive)card.append(el('p',`${tr('active')}: ${old.name} · #${old.id}`));if(!proposal.expectedActive.length)card.append(label('noActive'));card.append(el('p',`${tr('activate')}: ${captured.name} · #${captured.id}`));}
   else diffs(card,captured.source,draft.source);
  },[{key:'confirm',value:'confirm',primary:true}]);
  if(selected!=='confirm'||!reviewed())return false;
  const work=mutations.execute(proposal,draft.revision);render();const result=await work;if(!current())return false;showResult(result);await session.refresh();render();return result.ok;
 }
 function showResult(result:FsmActionResult){announce(result.code);
  const data=result.result,diagnostic=data?.diagnostic,copyId=data?.versionId??data?.backupId;
  if(copyId&&!result.ok)notice.element.append(el('p',tr('returnedCopy')+': #'+copyId));
  if(diagnostic){
   const stages={prepare:'stagePrepare','check-original':'stageOriginal',copy:'stageCopy','verify-copy':'stageVerifyCopy','verify-original':'stageOriginal','check-version':'stageVersion',update:'stageUpdate','verify-update':'stageVerifyUpdate',activation:'stageActivation',recovery:'stageRecovery'} as const;
   const reasons={'source-mismatch':'sourceMismatch','metadata-mismatch':'metadataMismatch','active-set-changed':'activeSetChanged',timeout:'operationTimeout','context-changed':'context','read-unavailable':'exactReadUnavailable','version-not-indexed':'versionNotIndexed','operation-failed':'operationFailed'} as const;
   notice.element.append(el('p',tr('verificationStep')+': '+tr(stages[diagnostic.stage])+(diagnostic.recordId?' · #'+diagnostic.recordId:'')),el('p',tr(reasons[diagnostic.reason])));
  }else if(data?.message)notice.element.append(el('p',data.message));
  if(result.result?.observed.length){const states=el('p',`${tr('observed')}: `+result.result.observed.map(item=>`${item.name} · #${item.id} · ${tr(item.isInactive?'inactive':'active')}`).join('; '));states.className='nsp-fsm-account-note';notice.element.append(states);}}
 async function recoverAction(){if(!mutations||mutations.busy||!pendingRecovery())return;const work=mutations.recover();render();const result=await work;if(current()){showResult(result);await session?.refresh();render();}}
 function dispose(){if(scope.signal.aborted)return;dialogCancel?.();void scope.dispose();session?.dispose();studio?.dispose();for(const url of Array.from(urls.keys()))releaseDownload(url);root.remove();if(disposers.get(container)===dispose)disposers.delete(container);}
 disposers.set(container,dispose);context.scope?.add(dispose);helpers?.setExpanded?.(true);helpers?.setBeforeLeave?.(()=>requestLeave());
 if(context.scope?.signal.aborted){dispose();return;}
 try{
  const {mountFsmStudio}=await import('./studio');if(!current())return;
  studio=mountFsmStudio(editorRoot,{source:'{}',locale,externalActions:true,appearance:'inherit',translate:(key,fallback)=>fallback,isCurrent:current,download:downloadLocal,
   documentName:()=>session?.state.snapshot?.name,
   runQuery:options.runQuery??((query,pageSize)=>runReadOnlySuiteQl(query,pageSize)),
   onLocaleChange:language=>{locale=language;refreshLabels();},
   onDetach:()=>{session?.detach();render();},beforeReplaceDocument:()=>requestLeave(),portableExport:async(source,original,language=locale)=>(await import('./studio-portable')).createPortableFsmHtml(source,original,language)});
  session=new FsmAccountSession({list:options.listConfigurations??listFsmConfigurations,read:options.readConfiguration??readFsmConfiguration,isCurrent:current,beforeReplace:()=>requestLeave(),onLoad:(source,original)=>{studio!.load(source,original);noticeKey=undefined;notice.element.hidden=true;render();}});
  // Content scripts cannot rely on storage.session's default trusted-context
  // access. Each operation has an independent local key, so tabs cannot overwrite
  // another pending draft while the background serializes their mutations.
  const storage=options.recoveryStorage??browser.storage.local;
  const recoveryPrefix=(identity:{accountId:string;roleId:string})=>`nsp.fsm.recovery.v1.${identity.accountId}.${identity.roleId}.`;
  const recoveryKey=(recovery:FsmRecovery)=>recoveryPrefix(recovery.operation.context)+recovery.operation.operationId;
  // The audit phase is synchronous and precedes begin; rendering must consume the same absolute deadline.
  mutations=new FsmAccountMutations({onProgress:phase=>{if(phase==='audit')nativeIssuedAt=Date.now();progressPhase=phase;render();if(current()&&(phase==='audit'||phase==='recover'))progress.element.scrollIntoView?.({block:'nearest'});},begin:options.beginHighRiskAction??beginHighRiskAction,complete:options.completeHighRiskAction??completeHighRiskAction,readAudit:options.readAudit??getHighRiskAuditLog,run:options.runFsmOperation??(operation=>runFsmMutationOperation(operation,30_000,{root,signal:scope.signal,issuedAt:operation.recoverOnly?Date.now():nativeIssuedAt,isCurrent:()=>current()&&publicationCurrent()})),read:id=>session!.read(id,publicationCurrent),isCurrent:()=>current()&&publicationCurrent(),getState:()=>studio!.getState(),
   persist:async recovery=>{await storage.set({[recoveryKey(recovery)]:recovery});const index=recoveries.findIndex(item=>item.operation.operationId===recovery.operation.operationId);if(index<0)recoveries.push(recovery);else recoveries[index]=recovery;},
   clear:async recovery=>{await storage.remove(recoveryKey(recovery));const index=recoveries.findIndex(item=>item.operation.operationId===recovery.operation.operationId);if(index>=0)recoveries.splice(index,1);await (options.acknowledgeRecovery??acknowledgeFsmMutationRecovery)(recovery.operation).catch(()=>undefined);},
   onSaved:(snapshot,recovery)=>{
    if(publication&&!publicationCurrent())return;
    const target=session!.state.snapshot,draft=studio!.getState(),operation=recovery.operation;
    // Recovery verifies an operation independently from whichever document is now open.
    if(!target||!sameFsmConfigurationContext(target.context,operation.context)
     ||(target.id!==operation.expected.id&&(operation.kind!=='fsmConfigurationCreateVersion'||target.id!==snapshot.id))
     ||(draft.originalSource!==recovery.originalSource&&draft.originalSource!==snapshot.source))return;
    if(publication)publication.snapshot=snapshot;
    session!.acceptSnapshot(snapshot);
    if(draft.originalSource!==snapshot.source)studio!.markSaved(snapshot.source);
    if(publication)publication.revision=studio!.getState().revision;
   }});
  let recoveryReady=false,recoveryContext='',recoveryGeneration=0;
  const contextKey=()=>session!.state.context?recoveryPrefix(session!.state.context):'';
  async function reloadRecoveries(restoreInitialDraft=false){
   const identity=session!.state.context,generation=++recoveryGeneration,recoveryRevision=studio!.getState().revision;
   recoveryContext=contextKey();render();if(!identity)return;
   const stillCurrent=()=>current()&&generation===recoveryGeneration&&!!session!.state.context&&sameFsmConfigurationContext(identity,session!.state.context!);
   try{
    const prefix=recoveryPrefix(identity);let records:Record<string,unknown>={};
    if(storage.getKeys){const keys=(await storage.getKeys()).filter(key=>key.startsWith(prefix));for(const key of keys){if(!stillCurrent())return;Object.assign(records,await storage.get(key));}}
    else records=await storage.get(null);
    if(!stillCurrent())return;
    for(const [key,value]of Object.entries(records)){
     const stored=value as FsmRecovery|undefined;
     if(key.startsWith(prefix)&&stored&&validateFsmMutationOperation(stored.operation)&&isHighRiskAuditEntryV2(stored.intent)&&stored.intent.id===stored.operation.audit.intentId
      &&key===recoveryKey(stored)&&typeof stored.draft==='string'&&stored.draft.length<=5_000_000&&typeof stored.originalSource==='string'&&stored.originalSource.length<=5_000_000
      &&sameFsmConfigurationContext(stored.operation.context,identity)&&!recoveries.some(item=>recoveryKey(item)===key))recoveries.push(stored);
    }
    render();const stored=pendingRecovery();
    if(stored){
     // Only untouched initial startup can restore a draft automatically. Context
     // changes expose the recovery controls without replacing local editor state.
     if(restoreInitialDraft&&studio!.getState().revision===recoveryRevision){session!.detach();studio!.load(stored.draft,stored.originalSource);}
     announce('unknown');
    }
   }catch{/* An unavailable recovery store is explicitly reported before any attempted write. */}
   if(stillCurrent())render();
  }
  scope.add(session.subscribe(()=>{if(recoveryReady&&contextKey()!==recoveryContext)void reloadRecoveries();render();}));scope.add(studio.subscribe(()=>{render();}));
  select.addEventListener('change',()=>{selectedId=select.value;render();});search.addEventListener('input',render);
  scope.add(subscribeToLocale(()=>{if(!current())return;locale=getLocaleSnapshot().language;studio?.refreshLocale(locale);refreshLabels();}));
  const beforeUnload=(event:BeforeUnloadEvent)=>{if(studio?.getState().dirty){event.preventDefault();event.returnValue='';}};win.addEventListener('beforeunload',beforeUnload);scope.add(()=>win.removeEventListener('beforeunload',beforeUnload));
  await session.refresh(true);if(!current())return;
  recoveryReady=true;await reloadRecoveries(true);
  render();
 }catch{if(current())announce('unavailable');}finally{if(current())helpers?.setBusy(false);}
}
