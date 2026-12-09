import { describe, expect, it, vi } from 'vitest';
import { FsmVsCodeBridge, isFileSystemAccessSupported } from '../src/modules/nextservice-config-json/studio-vscode-bridge';
import { Window as FixtureWindow } from 'happy-dom';

describe('FSM VS Code Bridge', () => {
  it('revokes a completed fallback download once at expiry and never on a different window',async()=>{
    const win=new FixtureWindow(),bridge=new FsmVsCodeBridge({win:win as unknown as Window});
    const create=vi.spyOn(win.URL,'createObjectURL').mockReturnValue('blob:window-owned'),revoke=vi.spyOn(win.URL,'revokeObjectURL').mockImplementation(()=>{}),click=vi.spyOn(win.HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
    try{const linking=bridge.linkFile(),input=win.document.querySelector('input')!,files=new win.FileList();files.push(new win.File(['{}'],'fixture.json'));input.files=files;input.dispatchEvent(new win.Event('change'));await linking;
      expect(await bridge.pullFromNetSuite('{"download":true}')).toMatchObject({ok:true,effect:'download-requested'});expect(create).toHaveBeenCalledOnce();expect(click).toHaveBeenCalledOnce();await new Promise(resolve=>setTimeout(resolve,1050));expect(revoke).toHaveBeenCalledOnce();bridge.dispose();expect(revoke).toHaveBeenCalledOnce();
    }finally{bridge.dispose();vi.restoreAllMocks();}
  });
  it.each(['throw','dispose'] as const)('owns the fallback download URL/link/timer on %s in its real window',async(failure)=>{
    const win=new FixtureWindow();const bridge=new FsmVsCodeBridge({win:win as unknown as Window});
    const create=vi.spyOn(win.URL,'createObjectURL').mockReturnValue('blob:bridge-owned'),revoke=vi.spyOn(win.URL,'revokeObjectURL').mockImplementation(()=>{});
    const click=vi.spyOn(win.HTMLAnchorElement.prototype,'click').mockImplementation(()=>{if(failure==='throw')throw Error('click denied');});
    const timeout=vi.spyOn(win,'setTimeout'),clear=vi.spyOn(win,'clearTimeout');
    try{
      const linking=bridge.linkFile(),input=win.document.querySelector('input')!,file=new win.File(['{"fixture":true}'],'fixture.json');
      const files=new win.FileList();files.push(file);input.files=files;input.dispatchEvent(new win.Event('change'));expect((await linking).ok).toBe(true);
      const result=await bridge.pullFromNetSuite('{"download":true}');expect(result.ok).toBe(failure!=='throw');expect(win.document.querySelector('a[download]')).toBeNull();
      const ownedTimer=timeout.mock.calls.findIndex(call=>call[1]===1000),timer=ownedTimer<0?undefined:timeout.mock.results[ownedTimer].value;
      expect(create).toHaveBeenCalledOnce();if(failure==='throw')expect(revoke).toHaveBeenCalledOnce();bridge.dispose();expect(revoke).toHaveBeenCalledTimes(1);
      if(failure==='dispose')expect(clear).toHaveBeenCalledWith(timer);expect(click).toHaveBeenCalledOnce();
    }finally{bridge.dispose();vi.restoreAllMocks();}
  });
  it('aborts an uncommitted native write when disposal happens while write is pending',async()=>{
    let release!:()=>void;let disk='original';let staged='';
    const writable={write:vi.fn((source:string)=>{staged=source;return new Promise<void>(resolve=>{release=resolve;});}),close:vi.fn(async()=>{disk=staged;}),abort:vi.fn(async()=>{})};
    const handle={getFile:async()=>({name:'owned.json',lastModified:1,text:async()=>disk}),createWritable:async()=>writable} as unknown as FileSystemFileHandle;
    const bridge=new FsmVsCodeBridge();await bridge.linkFile(handle);const work=bridge.pullFromNetSuite('new');
    await Promise.resolve();await Promise.resolve();await Promise.resolve();bridge.dispose();release();
    expect(await work).toMatchObject({ok:false,effect:'none'});expect(writable.abort).toHaveBeenCalledOnce();expect(writable.close).not.toHaveBeenCalled();expect(disk).toBe('original');
  });
  it('reports a close that actually committed even if relinking made its result stale',async()=>{
    let finishClose!:()=>void;let disk='original';let staged='';
    const handle={getFile:async()=>({name:'old.json',lastModified:1,text:async()=>disk}),createWritable:async()=>({write:async(source:string)=>{staged=source;},close:()=>new Promise<void>(resolve=>{finishClose=()=>{disk=staged;resolve();};}),abort:vi.fn()})} as unknown as FileSystemFileHandle;
    const bridge=new FsmVsCodeBridge();await bridge.linkFile(handle);const work=bridge.pullFromNetSuite('committed');
    for(let i=0;i<8;i++)await Promise.resolve();
    await bridge.linkFile({getFile:async()=>({name:'new.json',lastModified:7,text:async()=>'{"new":true}'})} as unknown as FileSystemFileHandle);
    finishClose();expect(await work).toMatchObject({ok:false,effect:'committed',fileName:'old.json'});expect(disk).toBe('committed');expect(bridge.currentFileName).toBe('new.json');expect(bridge.currentLastModified).toBe(7);bridge.dispose();
  });
  it('serializes stream phases per handle and does not open the second stream before first close',async()=>{
    let release!:()=>void;const events:string[]=[];let sequence=0;
    const handle={getFile:async()=>({name:'serial.json',lastModified:1,text:async()=>''}),createWritable:async()=>{const id=++sequence;events.push('open'+id);return{write:async(source:string)=>{events.push(source);},close:async()=>{if(id===1)await new Promise<void>(resolve=>{release=resolve;});events.push('close'+id);},abort:async()=>{events.push('abort'+id);}};}} as unknown as FileSystemFileHandle;
    const a=new FsmVsCodeBridge(),b=new FsmVsCodeBridge();await a.linkFile(handle);await b.linkFile(handle);
    const first=a.pullFromNetSuite('A'),second=b.pullFromNetSuite('B');for(let i=0;i<8;i++)await Promise.resolve();
    expect(events).toEqual(['open1','A']);release();expect((await first).ok).toBe(true);expect((await second).ok).toBe(true);expect(events).toEqual(['open1','A','close1','open2','B','close2']);a.dispose();b.dispose();
  });
  it('owns its fallback input and resolves cancellation or disposal without a link',async()=>{
    const win=new FixtureWindow();const bridge=new FsmVsCodeBridge({win:win as unknown as Window});
    const work=bridge.linkFile();const input=win.document.querySelector('input')!;
    input.dispatchEvent(new win.Event('cancel'));expect((await work).ok).toBe(false);expect(win.document.querySelector('input')).toBeNull();
    const next=bridge.linkFile();expect(win.document.querySelector('input')).not.toBeNull();bridge.dispose();expect((await next).ok).toBe(false);expect(win.document.querySelector('input')).toBeNull();expect(bridge.isLinked).toBe(false);
  });
  it('preserves the complete previous link when a replacement text read fails',async()=>{
    const bridge=new FsmVsCodeBridge();
    await bridge.linkFile({getFile:async()=>({name:'original.json',lastModified:1,text:async()=>'{"original":true}'})} as unknown as FileSystemFileHandle);
    const result=await bridge.linkFile({getFile:async()=>({name:'broken.json',lastModified:2,text:async()=>{throw Error('read failed');}})} as unknown as FileSystemFileHandle);
    expect(result.ok).toBe(false);expect(bridge.currentFileName).toBe('original.json');expect(bridge.currentLastModified).toBe(1);
    bridge.dispose();
  });
  it('does not complete a native link after disposal during its first read',async()=>{
    let release!:(file:any)=>void;const bridge=new FsmVsCodeBridge();
    const work=bridge.linkFile({getFile:()=>new Promise(resolve=>{release=resolve;})} as unknown as FileSystemFileHandle);
    bridge.dispose();release({name:'late.json',lastModified:1,text:async()=>'{"late":true}'});
    expect((await work).ok).toBe(false);expect(bridge.isLinked).toBe(false);
  });
  it('detects File System Access API support', () => {
    const mockWinWithApi = { showOpenFilePicker: vi.fn() } as unknown as Window;
    const mockWinWithout = {} as unknown as Window;

    expect(isFileSystemAccessSupported(mockWinWithApi)).toBe(true);
    expect(isFileSystemAccessSupported(mockWinWithout)).toBe(false);
  });

  it('links file, pulls from NetSuite and writes cleanly', async () => {
    let storedContent = 'initial content';
    let fileTime = 1000;

    const mockWritable = {
      write: vi.fn(async (data: string) => {
        storedContent = data;
        fileTime += 100;
      }),
      close: vi.fn(async () => undefined),
    };

    const mockFileHandle = {
      getFile: vi.fn(async () => ({
        name: 'fsm-config.json',
        lastModified: fileTime,
        text: async () => storedContent,
      })),
      createWritable: vi.fn(async () => mockWritable),
    } as unknown as FileSystemFileHandle;

    const bridge = new FsmVsCodeBridge();
    const linkRes = await bridge.linkFile(mockFileHandle);

    expect(linkRes.ok).toBe(true);
    expect(linkRes.fileName).toBe('fsm-config.json');
    expect(bridge.isLinked).toBe(true);
    expect(bridge.currentFileName).toBe('fsm-config.json');

    const pullRes = await bridge.pullFromNetSuite('{"pulled": true}');
    expect(pullRes.ok).toBe(true);
    expect(mockWritable.write).toHaveBeenCalledWith('{"pulled": true}');
    expect(storedContent).toBe('{"pulled": true}');

    const syncRes = await bridge.syncFromLocal();
    expect(syncRes.ok).toBe(true);
    expect(syncRes.source).toBe('{"pulled": true}');

    bridge.unlink();
    expect(bridge.isLinked).toBe(false);
  });

  it('detects local file modifications on focus', async () => {
    let fileTime = 2000;
    const onModified = vi.fn();

    const mockFileHandle = {
      getFile: vi.fn(async () => ({
        name: 'fsm-config.json',
        lastModified: fileTime,
        text: async () => '{"updated": true}',
      })),
    } as unknown as FileSystemFileHandle;

    let focusHandler: (() => void) | undefined;
    const mockWin = {
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'focus') focusHandler = handler;
      }),
      removeEventListener: vi.fn(),
    } as unknown as Window;

    const bridge = new FsmVsCodeBridge({ win: mockWin, onFileModified: onModified });
    await bridge.linkFile(mockFileHandle);

    // No modification yet
    focusHandler?.();
    await Promise.resolve();
    expect(onModified).not.toHaveBeenCalled();

    // Modify file externally in VS Code
    fileTime = 3000;
    focusHandler?.();
    await new Promise(r => setTimeout(r, 10));
    expect(onModified).toHaveBeenCalledWith(bridge);

    bridge.dispose();
    expect(mockWin.removeEventListener).toHaveBeenCalledWith('focus', expect.any(Function));
  });

  it('supports fallback download and link tracking when native API is absent', async () => {
    const mockDownload = vi.fn();
    const bridge = new FsmVsCodeBridge({ download: mockDownload });
    expect(bridge.isLinked).toBe(false);

    (bridge as any).fileName = 'custom-draft.json';
    (bridge as any).lastModified = 5000;
    expect(bridge.isLinked).toBe(true);
    expect(bridge.isNative).toBe(false);
    expect(bridge.currentFileName).toBe('custom-draft.json');

    const pullRes = await bridge.pullFromNetSuite('{"test":1}');
    expect(pullRes.ok).toBe(true);
    expect(mockDownload).toHaveBeenCalledWith('custom-draft.json', '{"test":1}', 'application/json;charset=utf-8');
  });
});
