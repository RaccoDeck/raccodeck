export interface FsmVsCodeBridgeOptions {
  onFileModified?: (bridge: FsmVsCodeBridge) => void;
  win?: Window;
  download?: (filename: string, content: string, mime: string) => void;
}

export function findOpenFilePicker(win?: Window): ((opts: unknown) => Promise<FileSystemFileHandle[]>) | undefined {
  const candidates: unknown[] = [
    win,
    typeof window !== 'undefined' ? window : undefined,
    typeof globalThis !== 'undefined' ? globalThis : undefined,
  ];
  try {
    if (win?.top) candidates.push(win.top);
  } catch { /* ignore cross-origin */ }
  try {
    if (typeof window !== 'undefined' && window.top) candidates.push(window.top);
  } catch { /* ignore cross-origin */ }
  try {
    if (win?.parent) candidates.push(win.parent);
  } catch { /* ignore cross-origin */ }

  for (const candidate of candidates) {
    if (candidate && typeof (candidate as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function') {
      const fn = (candidate as { showOpenFilePicker: (opts: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
      return fn.bind(candidate);
    }
  }
  return undefined;
}

export function isFileSystemAccessSupported(win?: Window): boolean {
  return typeof findOpenFilePicker(win) === 'function';
}

function promptFallbackFilePicker(doc: Document, signal: AbortSignal): Promise<{ file: File; text: string } | null> {
  return new Promise((resolve) => {
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = '.json,.txt,application/json,text/plain';
    input.style.display = 'none';
    doc.body.append(input);
    let settled=false;
    const finish=(value:{file:File;text:string}|null)=>{if(settled)return;settled=true;input.onchange=null;input.oncancel=null;signal.removeEventListener('abort',cancel);input.remove();resolve(value);};
    const cancel=()=>finish(null);signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted){cancel();return;}
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      try {
        const text = await file.text();
        finish({ file, text });
      } catch {
        finish(null);
      }
    };
    input.oncancel = cancel;
    try{input.click();}catch{finish(null);}
  });
}

const writeTails=new WeakMap<FileSystemFileHandle,Promise<unknown>>();
export interface FsmLocalFileResult {ok:boolean;error?:string;fileName?:string;source?:string;effect?:'none'|'committed'|'unknown'|'download-requested';}

/**
 * Manages native File System Access connection to a local file (e.g. workspace/fsm-config.json)
 * and bidirectional synchronization between NetSuite and VS Code, with universal fallback for non-Chromium browsers.
 */
export class FsmVsCodeBridge {
  private fileHandle: FileSystemFileHandle | null = null;
  private fileName: string | null = null;
  private lastModified: number | null = null;
  private fallbackText: string | null = null;
  private focusListener: (() => void) | null = null;
  private win: Window;
  private disposed=false;
  private generation=0;
  private pickers=new Set<AbortController>();
  private downloads=new Map<string,{win:Window&typeof globalThis;link:HTMLAnchorElement;timer?:number}>();

  constructor(private readonly options: FsmVsCodeBridgeOptions = {}) {
    this.win = options.win ?? (typeof window !== 'undefined' ? window : ({} as Window));
    this.setupFocusWatcher();
  }

  get isLinked(): boolean {
    return this.fileHandle !== null || this.fileName !== null;
  }

  get isNative(): boolean {
    return this.fileHandle !== null;
  }

  get currentFileName(): string | null {
    return this.fileName;
  }

  get currentLastModified(): number | null {
    return this.lastModified;
  }

  private setupFocusWatcher() {
    if (typeof this.win.addEventListener !== 'function') return;
    this.focusListener = () => {
      if (this.fileHandle) {
        void this.checkModified().then(res => {
          if (res.changed&&!this.disposed) {
            this.options.onFileModified?.(this);
          }
        });
      }
    };
    this.win.addEventListener('focus', this.focusListener);
  }

  private current(generation:number,guard:()=>boolean){return !this.disposed&&generation===this.generation&&guard();}
  private cancelPickers(){for(const picker of this.pickers)picker.abort();this.pickers.clear();}
  private async pickFallback(doc:Document){const controller=new AbortController();this.pickers.add(controller);try{return await promptFallbackFilePicker(doc,controller.signal);}finally{this.pickers.delete(controller);}}
  private releaseDownload(url:string){const owned=this.downloads.get(url);if(!owned)return;this.downloads.delete(url);if(owned.timer!==undefined)owned.win.clearTimeout(owned.timer);owned.link.remove();owned.win.URL.revokeObjectURL(url);}

  async linkFile(customHandle?: FileSystemFileHandle,guard:()=>boolean=()=>true): Promise<FsmLocalFileResult> {
    const generation=++this.generation;this.cancelPickers();
    const current=()=>this.current(generation,guard);
    if(!current())return {ok:false,error:'stale',effect:'none'};
    try {
      const picker = findOpenFilePicker(this.win);
      if (customHandle||picker) {
        const handle=customHandle??(await picker!({
          types: [{
            description: 'JSON Configuration',
            accept: { 'application/json': ['.json'] },
          }],
          multiple: false,
        }))[0];
        if(!current())return {ok:false,error:'stale',effect:'none'};
        if (!handle) return { ok: false, error: 'No file selected.' };
        const file = await handle.getFile();
        if(!current())return {ok:false,error:'stale',effect:'none'};
        const text = await file.text();
        if(!current())return {ok:false,error:'stale',effect:'none'};
        this.fileHandle=handle;this.fileName=file.name;this.lastModified=file.lastModified;this.fallbackText=null;
        return { ok: true, fileName: file.name, source: text };
      }

      // Universal fallback for browsers/contexts without native showOpenFilePicker (e.g. Firefox)
      const doc = this.win.document || (typeof document !== 'undefined' ? document : null);
      if (!doc) {
        return { ok: false, error: 'Document unavailable for file selection.' };
      }
      const chosen = await this.pickFallback(doc);
      if(!current())return {ok:false,error:'stale',effect:'none'};
      if (!chosen) {
        return { ok: false, error: 'cancelled' };
      }
      this.fileHandle = null;
      this.fileName = chosen.file.name;
      this.lastModified = chosen.file.lastModified;
      this.fallbackText = chosen.text;
      return { ok: true, fileName: chosen.file.name, source: chosen.text };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, error: 'cancelled' };
      }
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async pullFromNetSuite(source: string,guard:()=>boolean=()=>true): Promise<FsmLocalFileResult> {
    if (!this.isLinked) {
      return { ok: false, error: 'No local file linked.' };
    }
    const generation=this.generation,handle=this.fileHandle,fileName=this.fileName;
    const current=()=>this.current(generation,guard)&&this.fileHandle===handle&&this.fileName===fileName;
    if(!current())return {ok:false,error:'stale',effect:'none'};
    if(handle){
      const previous=writeTails.get(handle)??Promise.resolve();
      const work=previous.catch(()=>undefined).then(async():Promise<FsmLocalFileResult>=>{
        let writable:FileSystemWritableFileStream|undefined,closing=false,committed=false;
        const stale=async()=>{try{await writable?.abort();}catch{}return {ok:false,error:'stale',fileName:fileName??undefined,effect:'none' as const};};
        try{
          if(!current())return stale();
          writable=await handle.createWritable();if(!current())return stale();
          await writable.write(source);if(!current())return stale();
          closing=true;await writable.close();committed=true;
          if(!current())return {ok:false,error:'stale',fileName:fileName??undefined,effect:'committed'};
          const updated=await handle.getFile();
          if(!current())return {ok:false,error:'stale',fileName:fileName??undefined,effect:'committed'};
          this.lastModified=updated.lastModified;return {ok:true,fileName:fileName??undefined,effect:'committed'};
        }catch(err){if(!closing)try{await writable?.abort();}catch{}return {ok:false,error:err instanceof Error?err.message:String(err),fileName:fileName??undefined,effect:committed?'committed':closing?'unknown':'none'};}
      });
      writeTails.set(handle,work);try{return await work;}finally{if(writeTails.get(handle)===work)writeTails.delete(handle);}
    }
    try {

      // Fallback mode: save/download the file with the linked file's name
      const targetName = fileName || 'fsm-configuration.json';
      if (this.options.download) {
        this.options.download(targetName, source, 'application/json;charset=utf-8');
      } else {
        const doc=this.win.document,win=doc.defaultView;if(!win)throw Error('Download document unavailable.');
        const url=win.URL.createObjectURL(new win.Blob([source],{type:'application/json;charset=utf-8'})),link=doc.createElement('a');
        const owned:{win:Window&typeof globalThis;link:HTMLAnchorElement;timer?:number}={win,link};this.downloads.set(url,owned);
        try{link.href=url;link.download=targetName;doc.body.append(link);link.click();if(this.downloads.has(url)){if(current())owned.timer=win.setTimeout(()=>this.releaseDownload(url),1000);else this.releaseDownload(url);}}
        catch(error){this.releaseDownload(url);throw error;}finally{link.remove();}
      }
      if(!current())return {ok:false,error:'stale',effect:'download-requested',fileName:targetName};
      this.lastModified = Date.now();
      this.fallbackText = source;
      return { ok: true,effect:'download-requested',fileName:targetName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async checkModified(): Promise<{ changed: boolean; lastModified?: number }> {
    if (!this.fileHandle || this.lastModified === null) return { changed: false };
    try {
      const handle=this.fileHandle,generation=this.generation,lastModified=this.lastModified;
      const file = await handle.getFile();
      if(!this.current(generation,()=>true)||this.fileHandle!==handle||this.lastModified!==lastModified)return {changed:false};
      const changed = file.lastModified > this.lastModified;
      return { changed, lastModified: file.lastModified };
    } catch {
      return { changed: false };
    }
  }

  async syncFromLocal(guard:()=>boolean=()=>true): Promise<FsmLocalFileResult> {
    if (!this.isLinked) {
      return { ok: false, error: 'No local file linked.' };
    }
    const generation=this.generation,handle=this.fileHandle;
    const current=()=>this.current(generation,guard)&&this.fileHandle===handle;
    if(!current())return {ok:false,error:'stale'};
    try {
      if (handle) {
        const file = await handle.getFile();if(!current())return {ok:false,error:'stale'};
        const text = await file.text();
        if(!current())return {ok:false,error:'stale'};
        this.lastModified = file.lastModified;
        return { ok: true, source: text };
      }

      // Fallback mode: prompt to select the updated local file
      const doc = this.win.document || (typeof document !== 'undefined' ? document : null);
      if (!doc) {
        return { ok: false, error: 'Document unavailable for file selection.' };
      }
      const chosen = await this.pickFallback(doc);if(!current())return {ok:false,error:'stale'};
      if (!chosen) {
        return { ok: false, error: 'cancelled' };
      }
      this.fileName = chosen.file.name;
      this.lastModified = chosen.file.lastModified;
      this.fallbackText = chosen.text;
      return { ok: true, source: chosen.text };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  unlink() {
    this.generation++;this.cancelPickers();
    this.fileHandle = null;
    this.fileName = null;
    this.lastModified = null;
    this.fallbackText = null;
  }

  dispose() {
    this.disposed=true;
    for(const url of Array.from(this.downloads.keys()))this.releaseDownload(url);
    if (this.focusListener && typeof this.win.removeEventListener === 'function') {
      this.win.removeEventListener('focus', this.focusListener);
    }
    this.unlink();
  }
}
