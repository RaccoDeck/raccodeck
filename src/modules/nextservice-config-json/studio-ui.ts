import {createRedwoodButton,createRedwoodField} from './studio-primitives';
import type {IconName} from '../../core/icons/icon-registry';
import type {FsmDocument,JsonPath} from './studio-document';
import type {StudioCopyKey} from './studio-copy';
export interface StudioOptions {
 source:string; originalSource?:string; locale?:'en'|'fr'; translate?:(key:string,fallback:string)=>string;
 download?:(filename:string,contents:string,mime:string)=>void;
 documentName?:()=>string|undefined;
 showLanguageSelector?:boolean;
 portableExport?:(source:string,originalSource:string,locale?:'en'|'fr')=>Promise<string>;
 apply?:(request:{source:string,originalSource:string,reviewedRevision:number})=>Promise<{ok:boolean,message:string,source?:string}>;
 runQuery?:(query:string,pageSize?:number)=>Promise<{ok:boolean;data?:unknown;error?:string}>;
 externalActions?:boolean;
 /** Extension hosts own their palette; standalone editors expose appearance choices. */
 appearance?:'standalone'|'inherit';
 isCurrent?:()=>boolean; onDispose?:()=>void;
 onDetach?:()=>void;
 onThemeChange?:(theme:'light'|'dark')=>void; onLocaleChange?:(locale:'en'|'fr')=>void;
 beforeReplaceDocument?:(request:{kind:'file'|'paste';source:string;originalSource:string;dirty:boolean})=>boolean|Promise<boolean>;
}
export interface StudioViewContext {
 dom:Document; editor:FsmDocument; path:JsonPath; sample:unknown; locale?:'en'|'fr';
 tr:(key:StudioCopyKey)=>string; navigate:(path:JsonPath)=>void; mutate:(fn:(draft:FsmDocument)=>void)=>void;
 status:(message:string)=>void; refresh:()=>void;
 runQuery?:(query:string,pageSize?:number)=>Promise<{ok:boolean;data?:unknown;error?:string}>;
 documentName?:()=>string|undefined;
}
export function element<K extends keyof HTMLElementTagNameMap>(dom:Document,tag:K,text?:string,className?:string):HTMLElementTagNameMap[K]{const e=dom.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
export function button(dom:Document,label:string,action:()=>void,options:{id?:string;icon?:IconName;primary?:boolean;danger?:boolean;disabled?:boolean}={}){const b=createRedwoodButton(dom,{label,icon:options.icon,variant:options.danger?'danger':options.primary?'primary':'secondary',disabled:options.disabled});if(options.id)b.dataset.testid=options.id;b.addEventListener('click',action);return b;}
export function at(value:unknown,path:JsonPath):unknown{let current=value;for(const key of path){if(current===null||typeof current!=='object'||!Object.hasOwn(current,key))return undefined;current=(current as Record<string|number,unknown>)[key];}return current;}
export function input(dom:Document,value:string,multiline=false){const field=multiline?dom.createElement('textarea'):dom.createElement('input');field.value=value;if(field instanceof dom.defaultView!.HTMLInputElement)field.type='text';return field;}
export function select(dom:Document,options:readonly (readonly [string,string])[],value:string){const s=dom.createElement('select');for(const [v,label]of options){const o=element(dom,'option',label);o.value=v;s.append(o);}s.value=value;return s;}
export function field(dom:Document,label:string,control:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement){return createRedwoodField(dom,{label,control}).element;}
export const typeOf=(value:unknown)=>value===null?'null':Array.isArray(value)?'array':typeof value;
export function readablePath(path:JsonPath){return '$'+path.map(p=>typeof p==='number'?`[${p}]`:`[${JSON.stringify(p)}]`).join('');}
export function valueText(value:unknown){return typeof value==='string'?value:JSON.stringify(value,null,2)??'';}
export function parseTyped(type:string,text:string):unknown{if(type==='string')return text;if(type==='null')return null;if(type==='boolean'){if(text!=='true'&&text!=='false')throw new Error('Boolean value must be true or false.');return text==='true';}const value:unknown=JSON.parse(text);if(typeOf(value)!==type)throw new Error('Value does not match its selected type.');return value;}
