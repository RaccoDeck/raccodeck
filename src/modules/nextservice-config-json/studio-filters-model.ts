import {FsmDocument,parseFsmDocument,pathKey,type JsonPath,type FsmParsedDocument} from './studio-document';
function at(value:unknown,path:JsonPath):unknown{let current=value;for(const key of path){if(!current||typeof current!=='object'||!Object.hasOwn(current,key))return undefined;current=(current as Record<string|number,unknown>)[key];}return current;}

// Technical validation errors follow the document engine's English diagnostic
// exception; both hosts localize controls and common input errors.
const sourceIndexes=new WeakMap<FsmDocument,{source:string;parsed:FsmParsedDocument}>();
function indexed(document:FsmDocument){let entry=sourceIndexes.get(document);if(!entry||entry.source!==document.source){entry={source:document.source,parsed:parseFsmDocument(document.source)};sourceIndexes.set(document,entry);}return entry.parsed;}

// This recognizer describes syntax, never NetSuite field availability or runtime
// validity. Ambiguous lists of adjacent tuples deliberately remain source-only.
export const filterOperators=['is','isnot','anyof','noneof','contains','doesnotcontain','startswith','doesnotstartwith','haskeywords','isempty','isnotempty','equalto','notequalto','greaterthan','greaterthanorequalto','lessthan','lessthanorequalto','between','notbetween','within','notwithin','on','noton','onorafter','onorbefore','after','before','allof','notallof','any','notafter','notbefore'] as const;
export interface FilterCriterion {kind:'criterion';path:JsonPath;field:string;operator:string;values:unknown[];}
export interface FilterTerm {node:FilterNode;notPath?:JsonPath;}
export interface FilterGroup {kind:'group';path:JsonPath;terms:FilterTerm[];joins:{path:JsonPath;value:'and'|'or'}[];}
export type FilterNode=FilterCriterion|FilterGroup;
export function parseFilterExpression(value:unknown,path:JsonPath=[]):FilterNode|null{
 let count=0;
 function visit(value:unknown,path:JsonPath,depth:number):FilterNode|null{
  if(++count>250||depth>24||!Array.isArray(value))return null;
  if(typeof value[0]==='string'&&value[0].trim()&&typeof value[1]==='string'&&(filterOperators as readonly string[]).includes(value[1].toLowerCase())){
   if(value.length===2&&!['isempty','isnotempty','any'].includes(value[1].toLowerCase()))return null;
   return {kind:'criterion',path,field:value[0],operator:value[1],values:value.slice(2)};
  }
  const group:FilterGroup={kind:'group',path,terms:[],joins:[]};let i=0;
  while(i<value.length){
   let notPath:JsonPath|undefined;
   if(typeof value[i]==='string'&&value[i].toLowerCase()==='not'){notPath=[...path,i++];}
   const child=visit(value[i],[...path,i],depth+1);if(!child||child.kind==='group'&&!child.terms.length)return null;
   group.terms.push({node:child,notPath});i++;
   if(i===value.length)break;
   const join=typeof value[i]==='string'?value[i].toLowerCase():'';
   if(join!=='and'&&join!=='or')return null;
   group.joins.push({path:[...path,i++],value:join});if(i===value.length)return null;
  }
  return group;
 }
 return visit(value,path,0);
}
export function formulaField(field:string):{type:string;formula:string}|null{
 const match=/^(formula(?:text|numeric|date|datetime|currency|percent)):/i.exec(field);
 return match?{type:match[1],formula:field.slice(match[0].length)}:null;
}
export function rawFilterValue(document:FsmDocument,path:JsonPath):string{
 const parsed=indexed(document),node=parsed.nodes.get(pathKey(path));
 if(!parsed.valid||!node)throw Error('Select a valid filter source.');
 return document.source.slice(node.start,node.end);
}
function rawJson(source:string):unknown{
 const parsed=parseFsmDocument('{"value":'+source+'}');
 if(!parsed.valid||Object.keys(parsed.value as object).length!==1)throw Error('Enter one valid JSON value without duplicate keys.');
 return (parsed.value as {value:unknown}).value;
}
function replaceRaw(document:FsmDocument,path:JsonPath,raw:string){
 rawJson(raw);const parsed=indexed(document),node=parsed.nodes.get(pathKey(path));
 if(!parsed.valid||!node)throw Error('Select a valid filter source.');
 const next=document.source.slice(0,node.start)+raw+document.source.slice(node.end);
 const check=parseFsmDocument(next);if(!check.valid)throw Error(check.diagnostics[0]?.message??'Invalid filter edit.');document.setSource(next);
}
/** Reuse exact member tokens, whitespace and outside source. */
function spliceRaw(document:FsmDocument,path:JsonPath,index:number,remove:number,insert:string[]){
 const parsed=indexed(document),node=parsed.nodes.get(pathKey(path)),value=at(parsed.value,path);
 if(!parsed.valid||!node||!Array.isArray(value)||index<0||index+remove>value.length)throw Error('Filter array changed.');
 const children=value.map((_,i)=>parsed.nodes.get(pathKey([...path,i]))!);
 const members=children.map(child=>document.source.slice(child.start,child.end));
 const prefix=document.source.slice(node.start+1,children[0]?.start??node.end-1);
 const suffix=children.length?document.source.slice(children.at(-1)!.end,node.end-1):'';
 const separators=children.slice(1).map((child,i)=>document.source.slice(children[i].end,child.start));
 members.splice(index,remove,...insert);
 const separator=separators[0]??(/\r|\n/.test(prefix)?','+prefix:', ');
 replaceRaw(document,path,'['+prefix+members.map((member,i)=>(i?separators[i-1]??separator:'')+member).join('')+suffix+']');
}
export function updateFilterCriterion(document:FsmDocument,path:JsonPath,field:string,operator:string,values:string[]){
 const value=at(document.value,path),node=parseFilterExpression(value,path);
 if(node?.kind!=='criterion'||!field.trim()||!(filterOperators as readonly string[]).includes(operator.toLowerCase()))throw Error('Enter a filter field and supported operator.');
 values.forEach(rawJson);if(!values.length&&!['isempty','isnotempty','any'].includes(operator.toLowerCase()))throw Error('This operator requires at least one value.');
 // Change individual scalar spans; untouched formula escapes and value tokens
 // survive an operator-only edit. The caller commits these as one history step.
 if(values.length!==node.values.length)spliceRaw(document,path,2,node.values.length,values);
 else for(let i=values.length-1;i>=0;i--)if(values[i]!==rawFilterValue(document,[...path,i+2]))replaceRaw(document,[...path,i+2],values[i]);
 if(operator!==node.operator)document.replace([...path,1],operator);
 if(field!==node.field)document.replace([...path,0],field);
}
function locate(root:FilterNode,path:JsonPath):{node:FilterNode;parent?:FilterGroup;index:number}|null{
 if(pathKey(root.path)===pathKey(path))return {node:root,index:0};
 if(root.kind==='group')for(const [index,term]of root.terms.entries()){
  if(pathKey(term.node.path)===pathKey(path))return {node:term.node,parent:root,index};
  const child=locate(term.node,path);if(child)return child;
 }
 return null;
}
function selection(document:FsmDocument,rootPath:JsonPath,path:JsonPath){
 const root=parseFilterExpression(at(document.value,rootPath),rootPath),selected=root&&locate(root,path);
 if(!root||!selected)throw Error('The filter expression changed.');return {root,...selected};
}
const start=(term:FilterTerm)=>Number((term.notPath??term.node.path).at(-1));
function termTokens(document:FsmDocument,term:FilterTerm):string[]{return [...(term.notPath?[rawFilterValue(document,term.notPath)]:[]),rawFilterValue(document,term.node.path)];}
export function addFilterCriterion(document:FsmDocument,rootPath:JsonPath,parentPath:JsonPath,field:string,operator:string,values:string[],group=false){
 if(!field.trim()||!(filterOperators as readonly string[]).includes(operator.toLowerCase()))throw Error('Enter a filter field and supported operator.');values.forEach(rawJson);if(!values.length&&!['isempty','isnotempty','any'].includes(operator.toLowerCase()))throw Error('This operator requires at least one value.');
 let raw='['+[JSON.stringify(field),JSON.stringify(operator),...values].join(', ')+']';if(group)raw='['+raw+']';
 const selected=selection(document,rootPath,parentPath);
 if(selected.node.kind==='criterion'){replaceRaw(document,parentPath,'['+rawFilterValue(document,parentPath)+', "and", '+raw+']');return;}
 const length=(at(document.value,parentPath) as unknown[]).length;spliceRaw(document,parentPath,length,0,[...(length?['"and"']:[]),raw]);
}
export function removeFilterTerm(document:FsmDocument,rootPath:JsonPath,path:JsonPath){
 const selected=selection(document,rootPath,path),parent=selected.parent;
 if(!parent){replaceRaw(document,rootPath,'[]');return;}
 if(parent.terms.length===1){removeFilterTerm(document,rootPath,parent.path);return;}
 const term=parent.terms[selected.index],from=start(term),end=Number(term.node.path.at(-1));
 if(selected.index<parent.terms.length-1)spliceRaw(document,parent.path,from,end-from+2,[]);
 else spliceRaw(document,parent.path,from-1,end-from+2,[]);
}
export function duplicateFilterTerm(document:FsmDocument,rootPath:JsonPath,path:JsonPath){
 const selected=selection(document,rootPath,path),parent=selected.parent;
 if(!parent){const raw=rawFilterValue(document,path);replaceRaw(document,path,'['+raw+', "and", '+raw+']');return;}
 const term=parent.terms[selected.index];spliceRaw(document,parent.path,Number(term.node.path.at(-1))+1,0,['"and"',...termTokens(document,term)]);
}
export function negateFilterTerm(document:FsmDocument,rootPath:JsonPath,path:JsonPath){
 const selected=selection(document,rootPath,path),parent=selected.parent;
 if(!parent){replaceRaw(document,path,'["not", '+rawFilterValue(document,path)+']');return;}
 const term=parent.terms[selected.index];spliceRaw(document,parent.path,start(term),term.notPath?1:0,term.notPath?[]:['"not"']);
}
export function moveFilterTerm(document:FsmDocument,rootPath:JsonPath,path:JsonPath,toIndex:number){
 const {parent,index}=selection(document,rootPath,path);if(!parent||toIndex<0||toIndex>=parent.terms.length)throw Error('Choose a sibling filter.');
 const terms=parent.terms.map(term=>termTokens(document,term)),[moving]=terms.splice(index,1);terms.splice(toIndex,0,moving);
 const members=terms.flatMap((term,i)=>[...(i?[rawFilterValue(document,parent.joins[i-1].path)]:[]),...term]);
 spliceRaw(document,parent.path,0,(at(document.value,parent.path) as unknown[]).length,members);
}
export function updateFilterJoin(document:FsmDocument,path:JsonPath,join:'and'|'or'){
 const current=at(document.value,path);if(typeof current!=='string'||!['and','or'].includes(current.toLowerCase()))throw Error('Select a filter connector.');
 if(current.toLowerCase()!==join)document.replace(path,join);
}
