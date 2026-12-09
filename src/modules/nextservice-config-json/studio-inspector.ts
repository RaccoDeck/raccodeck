import {element,button,field,input,select,at,typeOf,valueText,readablePath,type StudioViewContext} from './studio-ui';
import {describeNode,referencesTo,dynamicReferencesTo} from './studio-model';
import {parseLogic,evaluateLogic} from './studio-expressions';
import {renderLogicEditor} from './studio-logic-view';
import type {StudioCopyKey} from './studio-copy';
import {parseFsmDocument,pathKey,type JsonPath,type FsmDocument} from './studio-document';
import {createSvgIcon} from './studio-primitives';

function readJsonValue(source:string):unknown{
 const parsed=parseFsmDocument('{"value":'+source+'}');
 if(!parsed.valid)throw new Error(parsed.diagnostics[0]?.message??'Invalid JSON value.');
 if(Object.keys(parsed.value as object).length!==1)throw new Error('Enter exactly one JSON value.');
 return (parsed.value as Record<string,unknown>).value;
}
function replaceJsonSource(draft:FsmDocument,path:JsonPath,source:string){
 readJsonValue(source);
 const node=parseFsmDocument(draft.source).nodes.get(pathKey(path));
 if(!node)throw new Error('The selected JSON path no longer exists.');
 const updated=draft.source.slice(0,node.start)+source+draft.source.slice(node.end);
 const parsed=parseFsmDocument(updated);if(!parsed.valid)throw new Error(parsed.diagnostics[0]?.message??'Invalid JSON value.');
 draft.setSource(updated);
}

const templateValues:Record<string,()=>unknown>={object:()=>({}),array:()=>[],string:()=>'',number:()=>0,boolean:()=>false,null:()=>null,tabTemplate:()=>({label:'',element:{}}),fieldTemplate:()=>({type:'text',label:'',required:false}),routeTemplate:()=>({project:[true,false],case:[true,false],task:true,resources:[]}),recurrenceTemplate:()=>({project:[],case:{type:0},interval:1,unit:'month',create:false}),billingTemplate:()=>({project:[],case:true,task:true,billing:0}),recordTemplate:()=>({record:'',filters:[],map:{}})};
function renderTyped(container:HTMLElement,ctx:StudioViewContext,path:JsonPath,value:unknown,label:string){
 const {dom,tr}=ctx;const wrap=element(dom,'div');const kind=select(dom,['string','number','boolean','null','object','array'].map(k=>[k,tr(k as StudioCopyKey)] as const),typeOf(value));kind.setAttribute('aria-label',tr('type'));const sourceNode=parseFsmDocument(ctx.editor.source).nodes.get(pathKey(path));const initial=typeof value==='number'&&sourceNode?ctx.editor.source.slice(sourceNode.start,sourceNode.end):valueText(value);let edit=input(dom,initial,typeof value==='string'&&value.length>80||value!==null&&typeof value==='object');
 const row=element(dom,'div',undefined,'nsp-fsm-inline');row.append(kind);wrap.append(element(dom,'div',label,'nsp-fsm-node-title'),row,field(dom,tr('value'),edit));
 kind.onchange=()=>{edit.value=kind.value==='string'?'':kind.value==='object'?'{}':kind.value==='array'?'[]':kind.value==='number'?'0':kind.value==='null'?'null':'false';};
 const apply=button(dom,tr('save'),()=>ctx.mutate(d=>{if(kind.value==='string'){d.replace(path,edit.value);return;}const next=readJsonValue(edit.value);if(typeOf(next)!==kind.value)throw new Error('Value does not match its selected type.');replaceJsonSource(d,path,edit.value);}),{id:'fsm-save-property'});wrap.append(apply);
 if(typeof value==='string'&&(value.includes('${')||['hidden','required','readonly','enable','value'].includes(String(path.at(-1))))){const logic=element(dom,'details');logic.dataset.fsmDetailKey='logic:'+pathKey(path);logic.append(element(dom,'summary',tr('logic')));const body=element(dom,'div');logic.append(body);logic.addEventListener('toggle',()=>{if(logic.open&&!body.childElementCount)renderLogicEditor(body,{...ctx,path});});wrap.append(logic);}
 container.append(wrap);
}
export function renderAdd(container:HTMLElement,ctx:StudioViewContext){
 const {dom,tr,path}=ctx,value=at(ctx.editor.value,path);if(value===null||typeof value!=='object')return;
 const studioRoot=container.closest('.nsp-fsm-studio');
 const panel=element(dom,'div',undefined,'nsp-fsm-modal'),key=input(dom,Array.isArray(value)?String(value.length):'');const template=select(dom,Object.keys(templateValues).map(k=>[k,tr(k as StudioCopyKey)] as const),path.at(-1)==='element'?'fieldTemplate':path[0]==='routes/mobile'&&path.length===1?'tabTemplate':'object');
 panel.dataset.fsmAddPanel='true';panel.dataset.fsmDetailKey='add:'+pathKey(path)+':'+container.querySelectorAll('[data-fsm-add-panel]').length;
 panel.append(field(dom,tr('identifier'),key),field(dom,tr('type'),template));const initial=input(dom,JSON.stringify(templateValues[template.value](),null,2),true);template.onchange=()=>{initial.value=JSON.stringify(templateValues[template.value](),null,2);};panel.append(field(dom,tr('value'),initial));
 panel.append(button(dom,tr('add'),()=>{
  if(!Array.isArray(value)&&!key.value.trim()){ctx.status(tr('identifierRequired'));key.focus();return;}
  const childKey=Array.isArray(value)?Number(key.value):key.value;let applied=false;
  ctx.mutate(d=>{readJsonValue(initial.value);d.insert(path,childKey,null);replaceJsonSource(d,[...path,childKey],initial.value);applied=true;});
  if(applied){ctx.navigate([...path,childKey]);studioRoot?.querySelector<HTMLInputElement>('[data-testid="fsm-identifier"]')?.focus();}
 },{primary:true,id:'fsm-confirm-add'}),button(dom,tr('cancel'),()=>panel.remove()));container.append(panel);key.focus();
}
export function renderInspector(container:HTMLElement,ctx:StudioViewContext){
 const {dom,tr,path,editor}=ctx,value=at(editor.value,path);const parsedSource=parseFsmDocument(editor.source);container.replaceChildren();container.append(element(dom,'h2',tr('selection')),element(dom,'div',readablePath(path),'nsp-fsm-path'));
 if(!editor.valid)return;
 if(path.length){
  const actions=element(dom,'div',undefined,'nsp-fsm-toolbar');actions.append(button(dom,tr('duplicate'),()=>ctx.mutate(d=>d.duplicate(path))),button(dom,tr('up'),()=>move(-1)),button(dom,tr('down'),()=>move(1)));
  const parent=at(editor.value,path.slice(0,-1));const last=path.at(-1)!;
  if(!Array.isArray(parent)){
   const name=input(dom,String(last));name.dataset.testid='fsm-identifier';
   const rename=element(dom,'div');rename.dataset.fsmDetailKey='rename:'+pathKey(path);
   rename.append(field(dom,tr('identifier'),name),element(dom,'p',tr('identifierHelp'),'nsp-fsm-muted'));
   rename.append(button(dom,tr('rename'),()=>{
    if(!name.value.trim()){ctx.status(tr('identifierRequired'));name.focus();return;}
    const refs=path.length===2&&path[0]==='routes/mobile'?referencesTo(editor.value,String(last)):[];
    const dynamic=Array.from(new Map([...refs.filter(r=>r.kind==='dynamic'),...dynamicReferencesTo(editor.value,String(last))].map(ref=>[pathKey(ref.path),ref])).values());
    let applied=false;ctx.mutate(d=>{d.rename(path,name.value);for(const ref of refs.filter(r=>r.kind==='literal')){const nextPath=ref.path[0]==='routes/mobile'&&ref.path[1]===last?[ref.path[0],name.value,...ref.path.slice(2)]:ref.path;d.replace(nextPath,name.value);}applied=true;});
    if(applied){ctx.navigate([...path.slice(0,-1),name.value]);if(dynamic.length)ctx.status(tr('dynamicRefs')+' '+dynamic.map(r=>readablePath(r.path)).join(', '));}
   },{id:'fsm-rename-identifier'}));container.append(rename);
  }
  const deletion=element(dom,'details');deletion.dataset.fsmDetailKey='delete:'+pathKey(path);deletion.append(element(dom,'summary',tr('remove')),element(dom,'p',tr('deleteRefs'),'nsp-fsm-muted'),button(dom,tr('confirmDelete'),()=>{let applied=false;ctx.mutate(d=>{d.remove(path);applied=true;});if(applied)ctx.navigate(path.slice(0,-1));},{danger:true,id:'fsm-confirm-delete'}));container.append(actions,deletion);
 }
 function move(delta:number){const parentPath=path.slice(0,-1),parent=at(editor.value,parentPath);if(!parent||typeof parent!=='object')return;const keys=[...parsedSource.nodes.values()].filter(node=>node.path.length===path.length&&parentPath.every((part,index)=>node.path[index]===part)).sort((a,b)=>a.start-b.start).map(node=>String(node.path.at(-1))),i=keys.indexOf(String(path.at(-1))),to=i+delta;if(i<0||to<0||to>=keys.length)return;let applied=false;ctx.mutate(d=>{d.move(path,to);applied=true;});if(applied&&Array.isArray(parent))ctx.navigate([...path.slice(0,-1),to]);}
 if(value===null||typeof value!=='object'){renderTyped(container,ctx,path,value,String(path.at(-1)??tr('value')));return;}
 container.append(element(dom,'h3',tr('properties')),element(dom,'p',tr('fieldHelp'),'nsp-fsm-muted'));
 const propertyOffset=(key:string)=>parsedSource.nodes.get(pathKey(path.concat(Array.isArray(value)?Number(key):key)))?.start??0;
 const properties=Object.entries(value).filter(([k])=>!k.startsWith('//')).sort(([a],[b])=>propertyOffset(a)-propertyOffset(b));
 const propertyList=element(dom,'div'),pager=element(dom,'div',undefined,'nsp-fsm-toolbar');let page=0;const pageSize=40;
 const drawProperties=()=>{propertyList.dataset.fsmPropertyPage=String(page);propertyList.replaceChildren();pager.replaceChildren();
 for(const [key,val] of properties.slice(page*pageSize,(page+1)*pageSize)){
  const propPath=path.concat(Array.isArray(value)?Number(key):key);
  if(val!==null&&typeof val==='object'){const row=element(dom,'div',undefined,'nsp-fsm-toolbar');row.append(button(dom,key,()=>ctx.navigate(propPath)),element(dom,'span',`${Object.keys(val).length} ${tr('entries')}`,'nsp-fsm-muted'));propertyList.append(row);}
  else {const details=element(dom,'details');details.dataset.fsmDetailKey='property:'+pathKey(propPath);details.append(element(dom,'summary',key+' · '+valueText(val).slice(0,65)));const content=element(dom,'div');details.append(content);details.addEventListener('toggle',()=>{if(details.open&&!content.childElementCount)renderTyped(content,ctx,propPath,val,key);});propertyList.append(details);}
 }
 if(properties.length>pageSize)pager.append(button(dom,tr('previous'),()=>{page--;drawProperties();},{disabled:page===0}),element(dom,'span',`${tr('page')} ${page+1} / ${Math.ceil(properties.length/pageSize)}`),button(dom,tr('next'),()=>{page++;drawProperties();},{disabled:(page+1)*pageSize>=properties.length}));};
 container.append(propertyList,pager);drawProperties();
 container.append(button(dom,tr('add'),()=>renderAdd(container,ctx),{id:'fsm-add-property'}));
 const raw=element(dom,'details');raw.dataset.fsmDetailKey='raw:'+pathKey(path);raw.append(element(dom,'summary',tr('editSource')));const sourceNode=parsedSource.nodes.get(pathKey(path));const rawArea=input(dom,sourceNode?editor.source.slice(sourceNode.start,sourceNode.end):JSON.stringify(value,null,2),true);raw.append(field(dom,tr('value'),rawArea),button(dom,tr('save'),()=>ctx.mutate(d=>replaceJsonSource(d,path,rawArea.value))));container.append(raw);
 if(path[0]==='routes/mobile'&&path.length===2)renderPhone(container,ctx,value as Record<string,unknown>);
}
export function renderPhone(container:HTMLElement,ctx:StudioViewContext,tab:Record<string,unknown>){
 const {dom,tr}=ctx;container.append(element(dom,'h3',tr('preview')));const phone=element(dom,'div',undefined,'nsp-fsm-phone');phone.append(element(dom,'div',describeNode(ctx.path,tab),'nsp-fsm-phone-title'));
 const elements=tab.element&&typeof tab.element==='object'?Object.entries(tab.element):[];
 const cond=(x:unknown):{resolved:boolean,value?:unknown}=>typeof x==='boolean'?{resolved:true,value:x}:typeof x==='string'?(()=>{const parsed=parseLogic(x);return parsed.node?evaluateLogic(parsed.node,ctx.sample):{resolved:false};})():{resolved:false};
 for(const [key,value] of elements.filter(([k])=>!k.startsWith('//')).slice(0,25)){if(!value||typeof value!=='object')continue;const f=value as Record<string,unknown>;const hidden=cond(f.hidden),required=cond(f.required);const row=element(dom,'div',undefined,'nsp-fsm-phone-field');if(hidden.resolved&&hidden.value)row.classList.add('nsp-fsm-hidden-field');row.append(element(dom,'div',describeNode([...ctx.path,'element',key],f)));const states:string[]=[];if(f.required!==undefined)states.push(required.resolved?required.value?tr('required'):tr('optional'):tr('unresolved'));if(f.hidden!==undefined)states.push(hidden.resolved?hidden.value?tr('hidden'):tr('visible'):tr('unresolved'));if(f.readonly!==undefined){const readonly=cond(f.readonly);if(!readonly.resolved)states.push(tr('unresolved'));else if(readonly.value)states.push(tr('readonly'));}row.append(element(dom,'div',states.join(' · '),'nsp-fsm-muted'));const type=String(f.type||'unknown');const control=element(dom,'div',type,'nsp-fsm-phone-control');control.dataset.type=type;if(type==='image')control.prepend(createSvgIcon(dom,'eye'));if(type==='signature')control.prepend(createSvgIcon(dom,'edit'));row.append(control);phone.append(row);}
 if(elements.length>25)phone.append(element(dom,'p',`${elements.length-25} ${tr('entries')}`,'nsp-fsm-muted'));
 if(tab.form){const form=tab.form as Record<string,unknown>;phone.append(element(dom,'p',tr('form')+': '+valueText(form.customform),'nsp-fsm-muted'),element(dom,'p',tr('missingForm'),'nsp-fsm-muted'));}
 if(!elements.length&&!tab.form)phone.append(element(dom,'p',tr('inherited'),'nsp-fsm-muted'));container.append(phone,element(dom,'p',tr('previewHelp'),'nsp-fsm-muted'));
}
