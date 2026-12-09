import {describe,it,expect} from 'vitest';
import {FsmDocument} from '../src/modules/nextservice-config-json/studio-document';
import {parseFilterExpression,formulaField,rawFilterValue,updateFilterCriterion,addFilterCriterion,removeFilterTerm,duplicateFilterTerm,negateFilterTerm,moveFilterTerm,updateFilterJoin} from '../src/modules/nextservice-config-json/studio-filters-model';
const tuple=['isinactive','is','F'],other=['name','contains','needle'];
const document=(filters:unknown)=>new FsmDocument(JSON.stringify({filters}));
const value=(d:FsmDocument)=>(d.value as {filters:unknown}).filters;
const root=['filters'];
function command(d:FsmDocument,fn:(draft:FsmDocument)=>void){const draft=new FsmDocument(d.source);fn(draft);d.setSource(draft.source);}
describe('FSM search expression syntax and lossless edits',()=>{
 it.each([[],tuple,[tuple],[tuple,'and',other],['not',tuple,'OR',[other,'and',tuple]],['internalid','anyof',{record:'item',filters:['name','is','x'],map:'id'}],['name','anyof',['and','not']],['name','isempty']].map(input=>[input]))('recognizes an inert expression %j',input=>{expect(parseFilterExpression(input)).not.toBeNull();});
 it.each([null,[tuple,other],[tuple,'and'],['not'],['not',[]],[tuple,'xor',other],[tuple,'and','or',other],['field','is'],['field','unsupported','x'],{filters:tuple}].map(input=>[input]))('leaves ambiguous or unsupported structure as source %j',input=>{expect(parseFilterExpression(input)).toBeNull();});
 it('keeps mixed precedence and every original group',()=>{const d=document([tuple,'or',[other,'and',tuple]]),before=d.source;const tree=parseFilterExpression(value(d),root);expect(tree?.kind).toBe('group');expect(d.source).toBe(before);});
 it('splits only a recognized first formula colon',()=>{expect(formulaField("FORMULATEXT:{name}||':'||'a:b'")).toEqual({type:'FORMULATEXT',formula:"{name}||':'||'a:b'"});expect(formulaField('opaque:x')).toBeNull();});
 it('edits only the operator while preserving all value lexemes and outer formatting',()=>{
  const source='{\r\n "unknown" : 9007199254740993, "filters" : ["formulatext:{name}\\u0020", "anyof", [9007199254740993, 1e400, "\\u0041"], {"map":"id"}], "//keep":"yes"\r\n}';
  const d=new FsmDocument(source);command(d,draft=>updateFilterCriterion(draft,root,'formulatext:{name} ','noneof',[rawFilterValue(draft,[...root,2]),rawFilterValue(draft,[...root,3])]));
  expect(d.source).toBe(source.replace('"anyof"','"noneof"'));d.undo();expect(d.source).toBe(source);d.redo();expect(d.source).toContain('"noneof"');
 });
 it('adds to a direct tuple without rewriting its content',()=>{const d=new FsmDocument('{"filters":["name","is","\\u0041"],"large":9007199254740993}');addFilterCriterion(d,root,root,'internalid','anyof',['9007199254740993']);expect(d.source).toContain('["name","is","\\u0041"]');expect(d.source).toContain('"anyof", 9007199254740993');expect(parseFilterExpression(value(d))).not.toBeNull();});
 it('adds a group to an empty expression and removes its final child cleanly',()=>{const d=document([]);addFilterCriterion(d,root,root,'name','is',['"x"'],true);expect(value(d)).toEqual([[['name','is','x']]]);removeFilterTerm(d,root,[...root,0,0]);expect(value(d)).toEqual([]);});
 it.each([0,2,4])('deletes the criterion and exactly one adjacent connector at %s',index=>{const d=document([tuple,'or',other,'and',tuple]);removeFilterTerm(d,root,[...root,index]);expect(parseFilterExpression(value(d))).not.toBeNull();expect((value(d) as unknown[]).length).toBe(3);});
 it('duplicates a negated operand with its NOT prefix and exact token values',()=>{const d=new FsmDocument('{"filters":["NOT",["name","is","\\u0041"],"OR",["name","isempty"]]}');duplicateFilterTerm(d,root,[...root,1]);expect(value(d)).toEqual(['NOT',['name','is','A'],'and','NOT',['name','is','A'],'OR',['name','isempty']]);expect(d.source.match(/\\u0041/g)).toHaveLength(2);});
 it('moves negated groups intact and retains connector positions and spelling',()=>{const group=[other,'or',tuple],d=document(['not',group,'AND',tuple,'Or',other]);moveFilterTerm(d,root,[...root,1],2);expect(value(d)).toEqual([tuple,'AND',other,'Or','not',group]);});
 it('toggles NOT without discarding wrappers or changing source values',()=>{const d=document(tuple);negateFilterTerm(d,root,root);expect(value(d)).toEqual(['not',tuple]);negateFilterTerm(d,root,[...root,1]);expect(value(d)).toEqual([tuple]);});
 it('changes only a connector and rejects injection, duplicates and invalid values',()=>{const d=document([tuple,'AND',other]);const before=d.source;updateFilterJoin(d,[...root,1],'and');expect(d.source).toBe(before);updateFilterJoin(d,[...root,1],'or');expect(value(d)).toEqual([tuple,'or',other]);for(const raw of ['{"a":1,"a":2}','1,"injected":2','undefined'])expect(()=>addFilterCriterion(d,root,root,'name','is',[raw])).toThrow();});
 it('bounds nested expressions and preserves unsupported input',()=>{let nested:unknown=tuple;for(let i=0;i<30;i++)nested=[nested];expect(parseFilterExpression(nested)).toBeNull();const d=document(nested),before=d.source;expect(()=>removeFilterTerm(d,root,root)).toThrow();expect(d.source).toBe(before);});
});
