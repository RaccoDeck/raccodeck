import {element,button,field,input,select,at,readablePath,type StudioViewContext} from './studio-ui';
import {parseFsmDocument,pathKey,type FsmDocument,type JsonPath} from './studio-document';
import {filterCopy,type FilterCopyKey} from './studio-filters-copy';
import {parseFilterExpression,formulaField,filterOperators,rawFilterValue,updateFilterCriterion,addFilterCriterion,removeFilterTerm,duplicateFilterTerm,negateFilterTerm,moveFilterTerm,updateFilterJoin,type FilterNode,type FilterGroup} from './studio-filters-model';

interface EditState {path:JsonPath;add?:boolean;group?:boolean;kind:string;field:string;formula:string;operator:string;mode:string;text:string;values:string;revision:number;}
interface FilterState {raw?:boolean;expressions?:boolean;edit?:EditState;remove?:JsonPath;removeRevision?:number;}
const states=new WeakMap<FsmDocument,Map<string,FilterState>>();
function getState(ctx:StudioViewContext){let map=states.get(ctx.editor);if(!map){map=new Map();states.set(ctx.editor,map);}let state=map.get(pathKey(ctx.path));if(!state){state={expressions:true};map.set(pathKey(ctx.path),state);}return state;}
export const isFiltersPath=(path:JsonPath)=>path.at(-1)==='filters';
export function useFilterWorkspace(ctx:StudioViewContext){return isFiltersPath(ctx.path)&&!!parseFilterExpression(at(ctx.editor.value,ctx.path),ctx.path)&&!getState(ctx).raw;}
const labelFor=(field:string,tr:(key:FilterCopyKey)=>string)=>field==='isinactive'?tr('inactive'):field==='internalid'?tr('internalid'):field==='name'?tr('name'):field;
function hasExpressions(node:FilterNode):boolean{return node.kind==='group'&&node.terms.some(term=>!!term.notPath||term.node.kind==='group')||node.kind==='group'&&node.joins.some(join=>join.value==='or');}

/** Returns false only when the existing generic structure should be rendered. */
export function renderFilters(container:HTMLElement,ctx:StudioViewContext):boolean{
 if(!isFiltersPath(ctx.path))return false;
 const {dom}=ctx,state=getState(ctx),tree=parseFilterExpression(at(ctx.editor.value,ctx.path),ctx.path);
 const tr=(key:FilterCopyKey)=>filterCopy[key][ctx.locale==='fr'?1:0];
 if(!tree){container.append(element(dom,'p',tr('unsupported'),'nsp-fsm-filter-note'));return false;}
 if(state.raw){container.append(button(dom,tr('visual'),()=>{state.raw=false;ctx.refresh();},{id:'fsm-filters-visual'}));return false;}
 if(state.edit&&state.edit.revision!==ctx.editor.revision)state.edit=undefined;
 if(state.remove&&state.removeRevision!==ctx.editor.revision)state.remove=undefined;
 const shell=element(dom,'section',undefined,'nsp-fsm-filters');shell.dataset.testid='fsm-filters';container.append(shell);
 const root=container.closest('.nsp-fsm-studio')!;
 const toolbar=element(dom,'div',undefined,'nsp-fsm-toolbar');shell.append(toolbar);
 const expressions=dom.createElement('input');expressions.type='checkbox';expressions.checked=hasExpressions(tree)||!!state.expressions;expressions.disabled=hasExpressions(tree);expressions.dataset.testid='fsm-filters-expressions';
 expressions.onchange=()=>{state.expressions=expressions.checked;ctx.refresh();};const expressionLabel=element(dom,'label',undefined,'nsp-fsm-filter-toggle');expressionLabel.append(expressions,element(dom,'span',tr('expressions')));toolbar.append(expressionLabel,button(dom,tr('raw'),()=>{state.raw=true;state.edit=undefined;ctx.refresh();},{id:'fsm-filters-raw'}));
 shell.append(element(dom,'p',tr('expressionHelp'),'nsp-fsm-muted'));
 function focus(id:string){root.querySelector<HTMLElement>('[data-testid="'+id+'"]')?.focus();}
 function change(action:(draft:FsmDocument)=>void){ctx.mutate(draft=>{action(draft);state.edit=undefined;state.remove=undefined;});focus('fsm-filters-add');}
 function edit(node:FilterNode,add=false,group=false){
  const criterion=node.kind==='criterion'&&!add?node:null,f=criterion&&formulaField(criterion.field),values=criterion?criterion.values.map((_,i)=>rawFilterValue(ctx.editor,[...node.path,i+2])):['""'];
  const value=criterion?criterion.values[0]:'',mode=criterion?.values.length===1&&typeof value==='string'?(criterion.field==='isinactive'&&['T','F'].includes(value)?'checkbox':value.includes('${')?'dynamic':'literal'):criterion?'json':'literal';
  state.edit={path:node.path,add,group,kind:f?.type.toLowerCase()??'field',field:criterion?.field??'',formula:f?.formula??'',operator:criterion?.operator??'is',mode,text:typeof value==='string'?value:'',values:'['+values.join(', ')+']',revision:ctx.editor.revision};
  state.remove=undefined;ctx.refresh();focus(state.edit.kind==='field'?'fsm-filter-field':'fsm-filter-formula');root.querySelector('[data-testid="fsm-filter-editor"]')?.scrollIntoView?.({block:'nearest'});
 }
 toolbar.append(button(dom,tr('add'),()=>edit(tree,true),{id:'fsm-filters-add'}),button(dom,tr('addGroup'),()=>edit(tree,true,true),{id:'fsm-filters-add-group'}));
 const scroll=element(dom,'div',undefined,'nsp-fsm-filter-scroll');scroll.tabIndex=0;scroll.setAttribute('aria-label',tr('criteria'));shell.append(scroll);
 const table=element(dom,'table',undefined,'nsp-fsm-filter-table'),caption=element(dom,'caption',tr('criteria'));table.append(caption);scroll.append(table);
 const head=element(dom,'thead'),header=element(dom,'tr');head.append(header);table.append(head);
 const columns:FilterCopyKey[]=expressions.checked?['not','filter','operator','value','join','actions']:['filter','operator','value','actions'];
 for(const key of columns){const th=element(dom,'th',tr(key));th.scope='col';header.append(th);}const body=element(dom,'tbody');table.append(body);
 let ordinal=0;
 function render(node:FilterNode,parent?:FilterGroup,index=0,depth=0){
  const row=element(dom,'tr');row.dataset.filterPath=pathKey(node.path);row.dataset.testid='fsm-filter-row-'+ordinal++;body.append(row);
  const term=parent?.terms[index];
  if(expressions.checked){const cell=element(dom,'td');const control=dom.createElement('input');control.type='checkbox';control.checked=!!term?.notPath;control.setAttribute('aria-label',tr('not')+' '+readablePath(node.path));control.onchange=()=>change(d=>negateFilterTerm(d,ctx.path,node.path));cell.append(control);row.append(cell);}
  const name=element(dom,'td');name.style.paddingInlineStart=`${12+Math.min(depth,8)*16}px`;row.append(name);
  if(node.kind==='criterion'){
   const f=formulaField(node.field),title=f?tr('formula')+' ('+tr((f.type.slice(7).toLowerCase()) as FilterCopyKey)+')':labelFor(node.field,tr);
   const open=button(dom,title,()=>edit(node));open.dataset.filterEdit=pathKey(node.path);name.append(open,element(dom,'code',(f?f.formula:node.field).slice(0,400)+((f?f.formula:node.field).length>400?'…':''),'nsp-fsm-filter-code'));
   const key=('op'+node.operator[0].toUpperCase()+node.operator.slice(1).toLowerCase()) as FilterCopyKey;
   row.append(element(dom,'td',key in filterCopy?tr(key):node.operator));
   const cell=element(dom,'td'),dynamic=node.values.some(value=>typeof value==='string'&&value.includes('${'));
   let text:string;
   if(node.field==='isinactive'&&node.values.length===1&&['T','F'].includes(String(node.values[0]))&&typeof node.values[0]==='string')text=tr(node.values[0]==='T'?'yes':'no')+' ('+node.values[0]+')';
   else text=node.values.length?node.values.map((value,i)=>typeof value==='string'?value:rawFilterValue(ctx.editor,[...node.path,i+2])).join(', '):tr('noValues');
   if(dynamic)cell.append(element(dom,'span',tr('dynamic'),'nsp-fsm-filter-badge'));
   cell.append(element(dom,'code',text.slice(0,400)+(text.length>400?'…':''),'nsp-fsm-filter-code'));row.append(cell);
  }else{name.append(element(dom,'strong','( '+tr('group')));const cell=element(dom,'td');cell.colSpan=2;cell.append(button(dom,tr('add'),()=>edit(node,true)),button(dom,tr('addGroup'),()=>edit(node,true,true)));row.append(cell);row.className='nsp-fsm-filter-group';}
  if(expressions.checked){const cell=element(dom,'td'),join=node.kind==='criterion'?parent?.joins[index]:undefined;if(join){const picker=select(dom,[['and',tr('and')],['or',tr('or')]],join.value);picker.setAttribute('aria-label',tr('join')+' '+readablePath(node.path));picker.onchange=()=>{if(picker.value!==join.value)change(d=>updateFilterJoin(d,join.path,picker.value as 'and'|'or'));};cell.append(picker);}row.append(cell);}
  const actions=element(dom,'td'),buttons=element(dom,'div',undefined,'nsp-fsm-filter-actions');actions.append(buttons);row.append(actions);
  buttons.append(button(dom,ctx.tr('duplicate'),()=>change(d=>duplicateFilterTerm(d,ctx.path,node.path)),{icon:'copy'}),button(dom,ctx.tr('remove'),()=>{state.remove=node.path;state.removeRevision=ctx.editor.revision;state.edit=undefined;ctx.refresh();focus('fsm-filter-delete-cancel');},{icon:'trash'}));
  if(parent){buttons.append(button(dom,ctx.tr('up'),()=>change(d=>moveFilterTerm(d,ctx.path,node.path,index-1)),{disabled:index===0}),button(dom,ctx.tr('down'),()=>change(d=>moveFilterTerm(d,ctx.path,node.path,index+1)),{disabled:index===parent.terms.length-1}));
   row.draggable=true;row.addEventListener('dragstart',event=>event.dataTransfer?.setData('application/x-raccodeck-filter',JSON.stringify({root:ctx.path,parent:parent.path,path:node.path,revision:ctx.editor.revision})));
   row.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('application/x-raccodeck-filter'))event.preventDefault();});
   row.addEventListener('drop',event=>{event.preventDefault();try{const source=JSON.parse(event.dataTransfer?.getData('application/x-raccodeck-filter')??'');if(source.revision===ctx.editor.revision&&pathKey(source.root)===pathKey(ctx.path)&&pathKey(source.parent)===pathKey(parent.path))change(d=>moveFilterTerm(d,ctx.path,source.path,index));}catch{/* Foreign drags do not edit source. */}});
  }
  if(node.kind==='group'){node.terms.forEach((term,i)=>render(term.node,node,i,depth+1));const end=element(dom,'tr'),cell=element(dom,'td',')','nsp-fsm-filter-close');cell.style.paddingInlineStart=`${12+Math.min(depth,8)*16}px`;cell.colSpan=expressions.checked?columns.length-2:columns.length;end.append(cell);if(expressions.checked){const joinCell=element(dom,'td'),join=parent?.joins[index];if(join){const picker=select(dom,[['and',tr('and')],['or',tr('or')]],join.value);picker.setAttribute('aria-label',tr('join')+' '+readablePath(node.path));picker.onchange=()=>{if(picker.value!==join.value)change(d=>updateFilterJoin(d,join.path,picker.value as 'and'|'or'));};joinCell.append(picker);}end.append(joinCell,element(dom,'td'));}body.append(end);}
 }
 if(tree.kind==='criterion')render(tree);else tree.terms.forEach((term,i)=>render(term.node,tree,i));
 if(tree.kind==='group'&&!tree.terms.length){const row=element(dom,'tr'),cell=element(dom,'td',tr('empty'));cell.colSpan=columns.length;row.append(cell);body.append(row);}
 shell.append(element(dom,'p',tr('moveHelp'),'nsp-fsm-muted'));
 if(state.remove){const removing=state.remove,confirm=element(dom,'div',undefined,'nsp-fsm-filter-editor');confirm.setAttribute('role','group');confirm.setAttribute('aria-label',tr('deleteTitle'));confirm.append(element(dom,'p',tr('deleteTitle')),button(dom,ctx.tr('cancel'),()=>{state.remove=undefined;ctx.refresh();focus('fsm-filters-add');},{id:'fsm-filter-delete-cancel'}),button(dom,ctx.tr('confirmDelete'),()=>change(d=>removeFilterTerm(d,ctx.path,removing)),{id:'fsm-filter-delete-confirm',danger:true}));shell.append(confirm);}
 if(state.edit)renderEdit(state.edit);
 function renderEdit(editing:EditState){
  const panel=element(dom,'div',undefined,'nsp-fsm-filter-editor');panel.dataset.testid='fsm-filter-editor';panel.dataset.fsmDetailKey='filter-editor:'+pathKey(editing.path);shell.append(panel);
  panel.append(element(dom,'h3',editing.add?tr(editing.group?'addGroup':'add'):tr('edit')));
  const kinds=['text','numeric','date','datetime','currency','percent'] as const;
  const kind=select(dom,[['field',tr('fieldKind')],...kinds.map(type=>['formula'+type,tr('formula')+' ('+tr(type)+')'] as const)],editing.kind);
  const name=input(dom,editing.field),formula=input(dom,editing.formula,true);name.dataset.testid='fsm-filter-field';formula.dataset.testid='fsm-filter-formula';formula.spellcheck=false;
  const fieldWrap=field(dom,tr('field'),name),formulaWrap=field(dom,tr('sql'),formula);const kindWrap=field(dom,tr('kind'),kind);panel.append(kindWrap,fieldWrap,formulaWrap);
  const visibility=()=>{fieldWrap.hidden=editing.kind!=='field';formulaWrap.hidden=editing.kind==='field';};visibility();kind.onchange=()=>{editing.kind=kind.value;visibility();};name.oninput=()=>{editing.field=name.value;};formula.oninput=()=>{editing.formula=formula.value;};
  const ops=filterOperators.map(op=>{const key=('op'+op[0].toUpperCase()+op.slice(1)) as FilterCopyKey;return [op,key in filterCopy?tr(key)+' · '+op:op] as const;});
  const operator=select(dom,ops,editing.operator.toLowerCase());operator.dataset.testid='fsm-filter-operator';operator.onchange=()=>{editing.operator=operator.value;};panel.append(field(dom,tr('operator'),operator));
  const mode=select(dom,['literal','dynamic','checkbox','json'].map(key=>[key,tr(key as FilterCopyKey)] as const),editing.mode);mode.dataset.testid='fsm-filter-value-kind';panel.append(field(dom,tr('valueKind'),mode));
  const text=input(dom,editing.text,true),values=input(dom,editing.values,true),checkbox=select(dom,[['F',tr('no')],['T',tr('yes')]],editing.text==='T'?'T':'F');text.dataset.testid='fsm-filter-value';values.dataset.testid='fsm-filter-values-json';checkbox.dataset.testid='fsm-filter-checkbox';
  const textWrap=field(dom,tr('value'),text),jsonWrap=field(dom,tr('value'),values),checkWrap=field(dom,tr('value'),checkbox),help=element(dom,'p',undefined,'nsp-fsm-muted');panel.append(textWrap,jsonWrap,checkWrap,help);
  const valueVisibility=()=>{textWrap.hidden=!['literal','dynamic'].includes(editing.mode);jsonWrap.hidden=editing.mode!=='json';checkWrap.hidden=editing.mode!=='checkbox';help.textContent=tr(editing.mode==='json'?'jsonHelp':'sqlHelp');};valueVisibility();mode.onchange=()=>{editing.mode=mode.value;valueVisibility();};text.oninput=()=>{editing.text=text.value;};values.oninput=()=>{editing.values=values.value;};checkbox.onchange=()=>{editing.text=checkbox.value;};
  panel.append(button(dom,tr('apply'),()=>{
   let fieldId=editing.field;
   if(editing.kind!=='field'){const old=formulaField(editing.field);fieldId=(old?.type.toLowerCase()===editing.kind?old.type:editing.kind)+':'+editing.formula;}
   if(!(editing.kind==='field'?fieldId:editing.formula).trim()){ctx.status(tr('invalidField'));return;}
   let rawValues:string[];
   if(editing.mode==='json'){
    const wrapper='{"values":'+editing.values+'}',parsed=parseFsmDocument(wrapper),value=(parsed.value as {values?:unknown}|undefined)?.values;
    if(!parsed.valid||!Array.isArray(value)||Object.keys(parsed.value as object).length!==1){ctx.status(tr('invalidValues'));return;}
    rawValues=value.map((_,i)=>{const node=parsed.nodes.get(pathKey(['values',i]))!;return wrapper.slice(node.start,node.end);});
   }else{
    const value=editing.mode==='checkbox'?checkbox.value:text.value,old=editing.add?null:parseFilterExpression(at(ctx.editor.value,editing.path),editing.path);
    rawValues=old?.kind==='criterion'&&old.values.length===1&&old.values[0]===value?[rawFilterValue(ctx.editor,[...editing.path,2])]:[JSON.stringify(value)];
   }
   change(d=>editing.add?addFilterCriterion(d,ctx.path,editing.path,fieldId,editing.operator,rawValues,editing.group):updateFilterCriterion(d,editing.path,fieldId,editing.operator,rawValues));
  },{id:'fsm-filter-apply',primary:true}),button(dom,ctx.tr('cancel'),()=>{state.edit=undefined;ctx.refresh();focus('fsm-filters-add');},{id:'fsm-filter-cancel'}));
 }
 return true;
}
