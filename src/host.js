(function(root){
  'use strict';
  const C=root.ZMACore||(typeof require!=='undefined'?require('./core.js'):null);
  const D=root.ZMADeepSeek||(typeof require!=='undefined'?require('./deepseek.js'):null);
  const R=root.ZMACapture||(typeof require!=='undefined'?require('./capture.js'):null);
  const Doc=root.ZMADocument||(typeof require!=='undefined'?require('./document.js'):null);
  const Credentials=root.ZMACredentials||(typeof require!=='undefined'?require('./credentials.js'):null);
  const Auth=root.ZMAChatGPTAuth||(typeof require!=='undefined'?require('./chatgpt-auth.js'):null);
  const GPT=root.ZMAChatGPT||(typeof require!=='undefined'?require('./chatgpt.js'):null);
  const Gemini=root.ZMAGemini||(typeof require!=='undefined'?require('./gemini.js'):null);
  const Images=root.ZMAImages||(typeof require!=='undefined'?require('./images.js'):null);
  const MarginImages=root.ZMAMarginImages||(typeof require!=='undefined'?require('./margin-images.js'):null);
  const ImageViewer=root.ZMAImageViewer||(typeof require!=='undefined'?require('./image-viewer.js'):null);
  const Attachments=root.ZMAAttachments||(typeof require!=='undefined'?require('./attachments.js'):null);
  const Reading=root.ZMAReadingSummary||(typeof require!=='undefined'?require('./reading-summary.js'):null);
  const Docks=root.ZMADocks||(typeof require!=='undefined'?require('./docks.js'):null);
  const Notion=root.ZMANotion||(typeof require!=='undefined'?require('./notion.js'):null);
  const Instructions=root.ZMAInstructions||(typeof require!=='undefined'?require('./instructions.js'):null);
  const MemoryHost=root.ZMAMemoryHost||(typeof require!=='undefined'?require('./memory-host.js'):null);
  const ID='margin-comments-assistant@local.zotero';
  const referenceStateSignature=state=>JSON.stringify({sources:state?.sources||[],references:state?.references||[],images:state?.images||[]});
  class Host{
    /** @type {string|undefined} */
    styleText;
    constructor(addon,{Zotero:Z,IOUtils:IO,PathUtils:P,window:win,unwrap=value=>value,cloneInto=(value,_target)=>value,chooseImage=null,chatgptListen=null,chooseChatFiles=null,readClipboardAssets=null,chooseConversationFile=null,notionBrowser=null,chatGPTWeb=null}){
      this.addon=addon;this.Z=Z;this.IO=IO;this.P=P;this.win=win;this.key='';this.model='deepseek-flash';this.panels=new Map();this.pending=new Map();this.closedReaders=new WeakSet();this.states=new Map();this.referenceSignatures=new Map();this.activeRequests=new Set();this.cache=new Map();this.cleanups=new Map();this.settingsWindows=new Set();this.running=false;
      this.imageViewers=new Map();this.pageImageLayers=new Map();this.imageExports=new Map();
      this.createRAGWorker=()=>new (this.runtimeWindow().Worker)('chrome://margincomments/content/rag-vector-worker.js');
      this.createImageExportWorker=()=>new (this.runtimeWindow().Worker)('chrome://margincomments/content/pdf-image-worker.js');
      this.customPrompt=Instructions?Instructions.restore(Z.Prefs?.get('margincomments.customPrompt')):'';
      this.writingPreset=Instructions?.restorePreset(Z.Prefs?.get('margincomments.writingPreset'))||'off';
      this.dockLayout=Docks?Docks.normalize(Z.Prefs?.get('margincomments.dockLayout')):{};
      this.notionBrowser=notionBrowser;this.chatGPTWeb=chatGPTWeb;
      this.credentialError='';
      this.credentials=Z.Prefs&&Z.OSKeyStore&&Credentials?new Credentials.CredentialStore({
        get:name=>Z.Prefs.get(name),set:(name,value)=>Z.Prefs.set(name,value),clear:name=>Z.Prefs.clear(name),
        encrypt:key=>Z.OSKeyStore.encrypt(key),decrypt:value=>Z.OSKeyStore.decrypt(value)
      }):null;
      this.directory=P.join(Z.DataDirectory.dir,'margin-comments-assistant');this.historyPanes=new Map();
      this.documents=new Map();this.pdfFiles=new Map();this.toolbarObservers=new Map();this.unwrap=unwrap;
      this.cloneInto=cloneInto;
      this.transferTasks=new Map();
      this.chooseConversationFile=chooseConversationFile;
      this.chooseChatFiles=chooseChatFiles;this.readClipboardAssets=readClipboardAssets;this.attachmentManager=Attachments?new Attachments.AttachmentManager(this):null;this.chooseImage=chooseImage;this.imageManager=Images?new Images.ImageManager(this):null;
      this.store=new C.LocalStore({exists:async p=>{const sidecar=await this.pdfStatePath(p);if(await IO.exists(sidecar))return true;
        if(p.endsWith('.json')){const old=P.join(this.directory,p);if(await IO.exists(old)){const raw=await IO.readUTF8(old);await IO.writeUTF8(sidecar,raw,{tmpPath:sidecar+'.tmp'});return true;}}return false;},
        read:async p=>IO.readUTF8(await this.pdfStatePath(p)),writeAtomic:async(p,value)=>{const path=await this.pdfStatePath(p);await IO.writeUTF8(path,value,{tmpPath:path+'.tmp'});}});
      this.client=new D.DeepSeekClient({fetch:(...args)=>this.runtimeWindow().fetch(...args),getKey:()=>this.key,getModel:()=>this.model,TextDecoder:win?.TextDecoder});
      const provider=Z.Prefs?.get('margincomments.provider');this.provider=['chatgpt','gemini'].includes(provider)?provider:'deepseek';this.providerListeners=new Set();this.authError='';
      this.geminiKey='';this.geminiModel='';this.geminiModels=[];this.geminiError='';
      this.geminiCredentials=this.credentials&&new Credentials.CredentialStore(this.credentials.adapter,{keyPref:'margincomments.geminiKey',modelPref:'margincomments.geminiModel',defaultModel:'',label:'Gemini'});
      this.gemini=Gemini&&new Gemini.GeminiClient({fetch:(...args)=>this.runtimeWindow().fetch(...args),getKey:()=>this.geminiKey,getModel:()=>this.geminiModel,TextDecoder:win?.TextDecoder});
      const fontSize=Z.Prefs?.get('margincomments.fontSize');this.fontSize=Number.isSafeInteger(fontSize)&&fontSize>=12&&fontSize<=24?fontSize:14;this.appearanceListeners=new Set();
      this.webPreferences={mode:Z.Prefs?.get('margincomments.webMode')==='off'?'off':'auto',images:Z.Prefs?.get('margincomments.webImages')!==false};
      if(this.credentials&&Auth&&GPT){
        const platform={crypto:win?.crypto||globalThis.crypto,URL:win?.URL||globalThis.URL,URLSearchParams:win?.URLSearchParams||globalThis.URLSearchParams,TextEncoder:win?.TextEncoder||globalThis.TextEncoder,TextDecoder:win?.TextDecoder||globalThis.TextDecoder,AbortController:win?.AbortController||globalThis.AbortController,atob:win?.atob?.bind(win)||globalThis.atob,btoa:win?.btoa?.bind(win)||globalThis.btoa};
        this.auth=new Auth.AuthManager({adapter:this.credentials.adapter,platform,fetch:(...args)=>this.runtimeWindow().fetch(...args),listen:chatgptListen||(()=>{throw new Error('ChatGPT 登录监听器不可用，请重新安装插件并重启 Zotero。');}),openBrowser:url=>this.Z.launchURL(url),onChange:()=>this.providersChanged()});
        this.chatgpt=new GPT.ChatGPTClient({auth:this.auth,fetch:(...args)=>this.runtimeWindow().fetch(...args),TextDecoder:win?.TextDecoder,getWebOptions:()=>this.webState()});
      }
      this.readingAuto=Z.Prefs?.get('margincomments.readingSummaryAuto')!==false;
      this.readingSummary=Reading?new Reading.Manager({key:r=>C.scopeKey(this.scope(r)),load:r=>this.load(r),save:(r,s)=>this.save(r,s),publish:(r,text,record,force)=>this.publishReadingSummary(r,text,record,force),context:r=>this.readingSummaryContext(r),prepareMessages:messages=>this.prepareMessages(messages,'summary'),client:()=>this.selectedClient(),controller:()=>this.newAbortController(),foreground:()=>this.activeRequests.size>0||this.transferTasks.size>0,enabled:()=>this.running&&this.readingAuto&&(this.provider==='chatgpt'?!!this.auth?.active()?.accessToken:this.provider==='gemini'?!!(this.geminiKey&&this.geminiModel):!!this.key),notify:(r)=>{const key=C.scopeKey(this.scope(r));for(const p of this.panels.values())if(C.scopeKey(this.scope(p.reader))===key)p.refreshReadingSummary?.();}}):null;
      this.memory=MemoryHost?.create(this);
    }
    dockLayoutAPI(){
      return {
        state:()=>({...this.dockLayout}),
        save:value=>{
          const layout=Docks.normalize(value);
          this.Z.Prefs?.set('margincomments.dockLayout',JSON.stringify(layout));
          this.dockLayout=layout;
          for(const panel of this.panels.values())if(!panel.destroyed)panel.docks?.setState(layout);
        }
      };
    }
    notionLinks(reader){return Notion?Notion.linksForReader(this.Z,reader):Promise.resolve([]);}
    createChatGPTWebBrowser(reader,anchor,onState){return this.chatGPTWeb.create(reader,anchor,onState);}
    chatGPTWebQuery(browser,action,data){return this.chatGPTWeb.query(browser,action,data);}
    createNotionBrowser(reader,anchor,onState){if(!this.notionBrowser)throw new Error('Notion 网页模块不可用，请更新插件并完全重启 Zotero');return this.notionBrowser(reader,anchor,onState);}
    prepareMessages(messages,task='chat'){return Instructions?Instructions.apply(messages,this.customPrompt,this.writingPreset,task):messages;}
    promptLength(){return Instructions?.extraLength(this.customPrompt,this.writingPreset)||0;}
    promptAPI(){return {
      state:()=>({text:this.customPrompt,defaultText:Instructions?.DEFAULT||'',preset:this.writingPreset}),
      save:async text=>{const value=Instructions.clean(text);this.Z.Prefs?.set('margincomments.customPrompt',value);this.customPrompt=value;},
      setPreset:async value=>{if(!Instructions?.isPreset(value))throw new Error('写作预设无效');this.Z.Prefs?.set('margincomments.writingPreset',value);this.writingPreset=value;},
      reset:async()=>{await this.promptAPI().save(Instructions.DEFAULT);}
    };}
    readingSummaryAPI(){return {state:()=>({enabled:this.readingAuto}),set:async value=>{this.readingAuto=!!value;this.Z.Prefs?.set('margincomments.readingSummaryAuto',this.readingAuto);if(!this.readingAuto)this.readingSummary?.cancelAutomatic();else for(const p of this.panels.values())this.readingSummary?.schedule(p.reader);}};}
    readingSummaryContext(reader){
      const attachment=this.Z.Items.get(Number(reader.itemID)),parent=attachment?.parentID?this.Z.Items.get(attachment.parentID):attachment;
      const field=(item,name)=>{try{return String(item?.getField?.(name)||'').slice(0,500);}catch{return '';}};
      const attachmentTitle=String(attachment?.getDisplayTitle?.()||field(attachment,'title')||this.scope(reader).attachmentKey).slice(0,500);
      return {title:field(parent,'title')||attachmentTitle,year:/\d{4}/.exec(field(parent,'date'))?.[0]||'',doi:field(parent,'DOI'),attachmentTitle};
    }
    async publishReadingSummary(reader,text,record,forceNew=false){
      const attachment=this.Z.Items.get(Number(reader.itemID)),scope=this.scope(reader);if(attachment?.isEditable?.()===false)throw new Error('文献库为只读，摘要候选已保留');
      const marker=`zma-summary://${scope.libraryID}/${scope.attachmentKey}`,title='阅读摘要 · '+(attachment.getDisplayTitle?.()||attachment.getField?.('title')||scope.attachmentKey);
      const probe=new this.Z.Item('note');probe.setNote(Reading.noteHTML(text,title,marker));const expected=probe.getNote();
      const valid=note=>note?.isNote?.()&&!note.deleted&&note.libraryID===scope.libraryID&&(note.parentID||null)===(attachment.parentID||null);
      let note=!forceNew&&record.noteKey?this.Z.Items.getByLibraryAndKey(scope.libraryID,record.noteKey):null;
      if(note&&valid(note)&&note.getNote()===expected)return {noteKey:note.key,noteHTML:note.getNote()};
      let candidates=[];
      if(!record.noteKey||forceNew){let ids=[];if(attachment.parentID)ids=this.Z.Items.get(attachment.parentID)?.getNotes?.()||[];else if(this.Z.Search){const search=new this.Z.Search();search.libraryID=scope.libraryID;search.addCondition('itemType','is','note');search.addCondition('note','contains',marker);ids=await search.search();}
        candidates=ids.map(id=>this.Z.Items.get(id)).filter(n=>valid(n)&&n.getNote().includes(marker));const recovered=candidates.find(n=>n.getNote()===expected);if(recovered)return {noteKey:recovered.key,noteHTML:recovered.getNote()};
      }
      if(!forceNew&&record.noteKey&&(!valid(note)))return {conflict:'deleted'};
      if(!forceNew&&!record.noteKey&&candidates.length)return {conflict:'manual-edit'};
      if(note&&(!note.getNote().includes(marker)||note.getNote()!==record.noteHTML))return {conflict:'manual-edit'};
      if(!note){note=probe;note.libraryID=scope.libraryID;if(attachment.parentID)note.parentID=attachment.parentID;}
      const old=note.getNote?.();try{note.setNote(expected);await note.saveTx();}catch(e){if(old!==undefined)note.setNote(old);throw e;}
      return {noteKey:note.key,noteHTML:note.getNote()};
    }
    openReadingSummary(reader){return this.load(reader).then(state=>{const key=state.readingSummary?.noteKey,note=key&&this.Z.Items.getByLibraryAndKey(this.scope(reader).libraryID,key);if(!note?.isNote?.()||note.deleted)throw new Error('尚无可打开的阅读摘要笔记');return this.runtimeWindow().ZoteroPane.openNote(note.id,{openInWindow:true});});}
    providerLabel(){return this.provider==='chatgpt'?'ChatGPT':this.provider==='gemini'?'Gemini':'DeepSeek';}
    webState(){return {...this.webPreferences};}
    webAPI(){return {state:()=>this.webState(),setMode:value=>this.setWebMode(value),setImages:value=>this.setWebImages(value),watch:listener=>{this.providerListeners.add(listener);return ()=>this.providerListeners.delete(listener);}};}
    async setWebMode(value){this.providerIdle();if(!['auto','off'].includes(value))throw new Error('联网搜索选项无效');this.Z.Prefs?.set('margincomments.webMode',value);this.webPreferences.mode=value;this.providersChanged();}
    async setWebImages(value){this.providerIdle();if(typeof value!=='boolean')throw new Error('配图选项无效');this.Z.Prefs?.set('margincomments.webImages',value);this.webPreferences.images=value;this.providersChanged();}
    appearanceState(){return {fontSize:this.fontSize};}
    appearanceAPI(){return {state:()=>this.appearanceState(),setFontSize:value=>this.setFontSize(value),watch:listener=>{this.appearanceListeners.add(listener);return ()=>this.appearanceListeners.delete(listener);}};}
    async setFontSize(value){const size=Number(value);if(!Number.isSafeInteger(size)||size<12||size>24)throw new Error('字体大小须为 12 至 24 px 的整数');this.Z.Prefs?.set('margincomments.fontSize',size);this.fontSize=size;for(const panel of this.panels.values())panel.applyAppearance?.();for(const listener of this.appearanceListeners)listener();}
    providerState(){const account=this.auth?.active(),selected=account?.models?.find(m=>m.slug===account.model);return {provider:this.provider,label:this.providerLabel(),signedIn:!!account?.accessToken,accountLabel:this.auth?.accounts().find(a=>a.id===account?.id)?.label||'',model:this.provider==='chatgpt'?account?.model||'':this.provider==='gemini'?this.geminiModel:this.model,models:this.provider==='chatgpt'?account?.models||[]:this.provider==='gemini'?this.geminiModels:[],configured:this.provider==='gemini'?!!(this.geminiKey&&this.geminiModel):true,reasoningEffort:account?.reasoningEffort||'default',reasoningEfforts:selected&&GPT?GPT.reasoningEfforts(selected):[],speed:account?.speed||'default',speedTiers:selected&&GPT?GPT.speedTiers(selected):['default'],error:this.authError};}
    providersChanged(){for(const panel of this.panels.values())panel.refreshProvider?.();for(const listener of this.providerListeners)listener();}
    providerIdle(){if(this.activeRequests.size)throw new Error('请先停止或等待正在生成的回答，再更改服务或账户。');}
    async setProvider(value){this.providerIdle();if(!['deepseek','chatgpt','gemini'].includes(value))throw new Error('服务名称无效');this.Z.Prefs?.set('margincomments.provider',value);this.provider=value;this.providersChanged();}
    selectedClient(){if(this.provider==='gemini'){if(!this.geminiKey||!this.geminiModel)throw new Error('请先在设置中保存 Gemini API Key 并选择模型。');return this.gemini;}if(this.provider!=='chatgpt')return this.client;if(!this.auth?.active()?.accessToken)throw new Error('请先在设置中登录 ChatGPT，再发送问题。');return this.chatgpt.forAccount(this.auth.state.activeID);}
    async setChatGPTModel(model){this.providerIdle();await this.auth?.setModel(model);}
    async prepareChatGPTControls(){this.providerIdle();const account=this.auth?.active();if(account?.models?.some(m=>m.capabilitiesVersion!==2))await this.auth.setModels(account.id,account.models.map(m=>({...m,reasoningEfforts:GPT.reasoningEfforts(m),speedTiers:GPT.speedTiers(m),capabilitiesVersion:2})));}
    async setChatGPTReasoning(value){await this.prepareChatGPTControls();await this.auth?.setReasoning(value);}
    async setChatGPTSpeed(value){await this.prepareChatGPTControls();await this.auth?.setSpeed(value);} 
    chatGPTAPI(){return {state:()=>({...this.providerState(),accounts:this.auth?.accounts()||[],activeID:this.auth?.state.activeID,pending:!!this.auth?.pending}),watch:listener=>{this.providerListeners.add(listener);return ()=>this.providerListeners.delete(listener);},provider:value=>this.setProvider(value),select:async id=>{this.providerIdle();await this.auth?.select(id);},model:value=>this.setChatGPTModel(value),reasoning:value=>this.setChatGPTReasoning(value),speed:value=>this.setChatGPTSpeed(value),refresh:async()=>{this.providerIdle();if(!this.chatgpt)throw new Error('ChatGPT 授权模块不可用');/** @type {{report?:{count:number,sol:string}}} */ const result={};try{await this.chatgpt.models(value=>{result.report=value;});}catch(e){if(!result.report)throw e;}const catalog=result.report;if(!catalog)throw new Error('ChatGPT 模型刷新结果不可用。');
      const sol=catalog.sol==='available'?'GPT-6.2 Sol 可选。':catalog.sol==='not-listed'?'服务返回了 GPT-6.2 Sol，但没有将它列为可选模型。':'当前账户 / 工作区的授权目录未返回 GPT-6.2 Sol。';
      return '已刷新 ChatGPT 模型：'+catalog.count+' 个可选。'+sol;
    },login:async id=>{
      this.providerIdle();if(!this.auth)throw new Error('ChatGPT 安全登录不可用，请重启 Zotero。');this.authError='';await this.auth.signIn(id||undefined);await this.setProvider('chatgpt');
      if(!this.auth.state.welcomed){this.notify('正在使用你的 Codex / ChatGPT Work 共享订阅额度。发送问题会使用当前 PDF 内容与本地对话；可在“管理用量”中调整应用额度。');await this.auth.update(s=>({...s,welcomed:true}));}
      await this.chatgpt.models();
    },cancel:()=>this.auth?.cancelSignIn(),logout:async()=>{for(const panel of this.panels.values())panel.controller?.abort();this.authError=await this.auth?.signOut()||'';this.providersChanged();return this.authError;},usage:()=>this.Z.launchURL('https://chatgpt.com/settings/usage')};}
    scope(reader){const a=this.Z.Items.get(Number(reader.itemID));if(!a)throw new Error('PDF 附件不存在');return {libraryID:a.libraryID,attachmentKey:a.key};}
    async pdfStatePath(name){const match=/^([1-9]\d*)-([A-Z0-9]{8})\.json(?:\.v[1-9]\d?(?:\.\d{1,16}-[a-z0-9]{1,12})?\.bak)?$/.exec(name);
      if(!match)throw new Error('对话文件名无效');const attachment=this.Z.Items.getByLibraryAndKey(Number(match[1]),match[2]);
      if(!attachment?.isPDFAttachment?.())throw new Error('PDF 附件不存在');const pdf=await attachment.getFilePathAsync();if(!pdf)throw new Error('PDF 文件缺失，无法保存对话');
      return this.P.join(this.P.parent(pdf),'margin-comments-assistant-'+name);
    }
    conversationTarget(reader){const item=this.Z.Items.get(Number(reader.itemID));return item?.getDisplayTitle?.()||item?.getField?.('title')||this.scope(reader).attachmentKey;}
    async readConversationFile(){
      if(!this.chooseConversationFile)throw new Error('对话文件选择器不可用，请安装新版并重启 Zotero');
      const path=await this.chooseConversationFile(this.runtimeWindow(),{save:false});if(!path)return null;
      if(!/\.json$/i.test(path))throw new Error('请选择解压后的 JSON 文件；ZIP 和 HTML 暂不支持');
      if((await this.IO.stat(path)).size>16*1024*1024)throw new Error('JSON 文件超过 16 MiB，请仅导出需要的对话后再导入');
      return this.IO.readUTF8(path);
    }
    async writeConversationFile(text,extension,title,options={}){
      if(!this.chooseConversationFile)throw new Error('对话文件选择器不可用，请安装新版并重启 Zotero');if(!['json','md'].includes(extension))throw new Error('导出扩展名无效');
      const name=(title||'对话').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,80)||'对话';
      const path=await this.chooseConversationFile(this.runtimeWindow(),{save:true,extension,title:options.research?'导出研究笔记':undefined,name:(options.research?'研究笔记-':'对话-')+name+'.'+extension});if(!path)return false;
      const normalized=(this.P.normalize?.(path)||path).replace(/\\/g,'/'),file=normalized.split('/').at(-1).toLowerCase();
      if(!file.endsWith('.'+extension))throw new Error('导出文件扩展名必须为 .'+extension);
      if(file.startsWith('margin-comments-')||/\/margin-comments-assistant\//i.test(normalized)||/\/margin-comments-(?:images|attachments)\//i.test(normalized))throw new Error('不能覆盖插件的本地历史或材料，请使用其他文件名/目录');
      await this.IO.writeUTF8(path,text,{tmpPath:path+'.zma-export.tmp'});return true;
    }
    historyMarker(scope){return `zma-history://${scope.libraryID}/${scope.attachmentKey}`;}
    historyTarget(note){if(!note?.isNote?.()||note.deleted)return null;const match=/zma-history:\/\/([1-9]\d*)\/([A-Z0-9]{8})/.exec(note.getNote?.()||'');
      if(!match||Number(match[1])!==note.libraryID)return null;const attachment=this.Z.Items.getByLibraryAndKey(note.libraryID,match[2]);
      return attachment?.isPDFAttachment?.()&&Number(attachment.parentID||0)===Number(note.parentID||0)?attachment:null;
    }
    async ensureHistoryNote(reader){const attachment=this.Z.Items.get(Number(reader.itemID));
      if(!attachment?.parentID||attachment.isEditable?.()===false||!this.Z.Item)return;
      const parent=this.Z.Items.get(attachment.parentID);if(!parent?.isRegularItem?.()||!parent.getNotes)return;
      for(const id of parent.getNotes()){const note=this.Z.Items.get(id);if(this.historyTarget(note)?.id===attachment.id)return;}
      const note=new this.Z.Item('note');note.libraryID=attachment.libraryID;note.parentID=parent.id;
      note.setNote(`<div data-schema-version="9"><p>DeepSeek 对话历史</p><p>双击此条目打开该 PDF 的对话列表；记录保存在 PDF 同目录。</p><p>${this.historyMarker(this.scope(reader))}</p></div>`);
      await note.saveTx();
    }
    bindHistoryPane(win){const pane=win?.ZoteroPane;if(!pane?.viewItems||this.historyPanes.has(win))return;
      const original=pane.viewItems,host=this;
      const wrapped=async function(items,event,options){const normal=[];
        for(const item of items){const target=host.historyTarget(item);if(target)await host.openHistory(target);else normal.push(item);}
        if(normal.length)return original.call(this,normal,event,options);
      };
      pane.viewItems=wrapped;this.historyPanes.set(win,{pane,original,wrapped});
    }
    async openPDF(attachment,location){let reader=await this.Z.Reader.open(attachment.id,location);
      if(!reader){for(let i=0;i<100&&!reader;i++){await new Promise(resolve=>setTimeout(resolve,50));reader=(this.Z.Reader._readers||[]).find(r=>r.itemID===attachment.id&&!r._isTabClosed);}}
      if(!reader)throw new Error('PDF 阅读器未能打开');await reader._initPromise;return reader;
    }
    async openHistory(attachment){const reader=await this.openPDF(attachment);const panel=await this.panel(reader);panel.showConversations();
    }
    groupID(source){const lib=this.Z.Libraries.get(source.libraryID);return lib?.libraryType==='group'?Number(lib.groupID||this.Z.Groups?.getGroupIDFromLibraryID?.(source.libraryID)):undefined;}
    isReadOnly(reader){const a=this.Z.Items.get(Number(reader.itemID));return a?.isEditable?.()===false;}
    sourceLink(source){return C.sourceLink(source,this.groupID(source));}
    async fingerprint(reader){const a=this.Z.Items.get(Number(reader.itemID));const path=await a.getFilePathAsync();if(!path)throw new Error('PDF 附件文件缺失');const stat=await this.IO.stat(path);return `${stat.size}:${stat.lastModified}`;}
    async pageImageInfo(reader){const session=await this.addon.controller.ensureSession(reader);if(!session)throw new Error('PDF 阅读器尚未就绪');return {pageCount:session.adapter.pageCount(),fingerprint:await this.fingerprint(reader)};}
    nativeAnnotation(reader,key){const scope=this.scope(reader),item=this.Z.Items.getByLibraryAndKey(scope.libraryID,key);if(!item?.isAnnotation?.()||item.parentID!==Number(reader.itemID))return null;return item;}
    async resolveSource(reader,query){
      const scope=this.scope(reader);let source;
      if(typeof query==='object'&&C.scopeKey(query)!==C.scopeKey(scope))throw new Error('来源不属于当前 PDF');
      if(query?.fullPage||query?.selection&&query.kind==='text'){source={...C.pickSource(query),fingerprint:await this.fingerprint(reader)};}
      else{
        const key=typeof query==='string'?query:query.annotationKey;const item=this.nativeAnnotation(reader,key);
        if(!item||item.deleted||!['image','highlight','underline'].includes(item.annotationType))throw Object.assign(new Error('来源已失效：请重新选择文字或区域并关联'),{code:'SOURCE_MISSING'});
        let pos;try{pos=typeof item.annotationPosition==='string'?JSON.parse(item.annotationPosition):item.annotationPosition;}catch{throw new Error('来源坐标无效');}
        source={...scope,annotationKey:key,pageIndex:pos.pageIndex,pageLabel:String(item.annotationPageLabel||pos.pageIndex+1),rects:pos.rects,fingerprint:await this.fingerprint(reader),...(['highlight','underline'].includes(item.annotationType)?{kind:'text',text:String(item.annotationText||''),nextPageRects:pos.nextPageRects}:{} )};C.validateSource(source);
      }
      if(typeof query==='object'&&(query.fingerprint&&query.fingerprint!==source.fingerprint||query.pageIndex!==source.pageIndex||JSON.stringify(query.rects)!==JSON.stringify(source.rects)||query.kind==='text'&&(query.text!==source.text||JSON.stringify(query.nextPageRects)!==JSON.stringify(source.nextPageRects))))throw Object.assign(new Error('来源需要重新定位：PDF 文件、文字或区域已经改变'),{code:'SOURCE_STALE'});
      return {...(typeof query==='object'?query:{}),...source};
    }
    /** @param {any} reader @param {number|null} [requestedPage] */
    async currentPage(reader,requestedPage=null){
      const session=await this.addon.controller.ensureSession(reader);if(!session)throw new Error('PDF 阅读器尚未就绪');
      const adapter=session.adapter;const pdf=this.unwrap(adapter.pdfWindow.PDFViewerApplication.pdfDocument);const pageIndex=requestedPage??adapter.currentPageIndex();if(!Number.isSafeInteger(pageIndex)||pageIndex<0||pageIndex>=pdf.numPages)throw new Error('PDF 页码无效');const page=this.unwrap(await pdf.getPage(pageIndex+1));
      return {...this.scope(reader),annotationKey:'PAGE'+String(pageIndex).padStart(4,'0'),pageIndex,pageLabel:String(adapter.pdfViewer._pageLabels?.[pageIndex]||pageIndex+1),rects:[page.view.slice()],fingerprint:await this.fingerprint(reader),fullPage:true};
    }
    async capture(reader,query){
      const source=await this.resolveSource(reader,query);const key=JSON.stringify(source);
      if(source.kind==='text')return {source,text:source.text,width:0,height:0};
      if(this.cache.has(key))return this.cache.get(key);
      const session=await this.addon.controller.ensureSession(reader);if(!session)throw new Error('PDF 阅读器尚未就绪');
      const adapter=session.adapter;const renderer=adapter.primaryView?._pdfRenderer;
      let result;
      if(typeof renderer?.renderRegionCrops==='function')result=await R.captureNativeRegion(renderer,source,adapter.document(),{cloneInto:this.cloneInto});
      else{const pdf=adapter.pdfWindow?.PDFViewerApplication?.pdfDocument;if(!pdf)throw new Error('PDF 页面尚未加载');result=await R.captureRegion(pdf,source,adapter.document(),{unwrap:this.unwrap});}
      if(this.cache.size>=16)this.cache.delete(this.cache.keys().next().value);this.cache.set(key,result);return result;
    }
    /** @param {any} reader @param {string} question @param {{budget?:number,imageLimit?:number,imageBudget?:number,preferPDFFile?:boolean,signal?:AbortSignal,onProgress?:(n:number,total:number)=>void}} options */
    async documentContext(reader,question,{budget=48000,imageLimit=3,imageBudget=4*1024*1024,preferPDFFile=false,signal,onProgress}={}){
      const fingerprint=await this.fingerprint(reader),scope=this.scope(reader),key=C.scopeKey(scope)+':'+fingerprint;
      const session=await this.addon.controller.ensureSession(reader);if(!session)throw new Error('当前 PDF 阅读器尚未就绪');
      const adapter=session.adapter,pdf=adapter.pdfWindow?.PDFViewerApplication?.pdfDocument;
      if(!pdf)throw new Error('当前 PDF 还未加载完成，请稍后发送');
      if(!this.documents.has(key)){if(this.documents.size>=3)this.documents.delete(this.documents.keys().next().value);const pending=Doc.extract(pdf,{unwrap:this.unwrap,signal,onProgress});this.documents.set(key,pending);pending.catch(()=>{if(this.documents.get(key)===pending)this.documents.delete(key);});}
      const index=await this.documents.get(key);if(signal?.aborted)throw new Error('文档读取已停止');
      const context=Doc.choose(index,question,adapter.currentPageIndex(),budget),attachment=this.Z.Items.get(Number(reader.itemID));
      context.title=String(attachment.getField?.('title')||'当前 PDF');
      context.materials=[];context.imageWarning='';context.fileWarning='';let bytes=0;const warnings=new Set(),limit=Math.max(0,Math.min(3,Math.floor(imageLimit)));
      if(preferPDFFile){
        if(index.totalPages>20)context.fileWarning='完整 PDF 超过自动附件的 20 页范围，本轮提供文字及选定页面图片。';
        else if(limit<1)context.fileWarning='材料数量已达上限，完整 PDF 未附；本轮文字覆盖以页码说明为准。';
        else try{
          let file=this.pdfFiles.get(key);if(!file){file=await this.attachmentManager.currentPDF(reader,{maxDataBytes:imageBudget});if(signal?.aborted)throw new Error('文档读取已停止');if(await this.fingerprint(reader)!==fingerprint)throw new Error('PDF 文件在读取时改变，请重试');if(this.pdfFiles.size>=3)this.pdfFiles.delete(this.pdfFiles.keys().next().value);this.pdfFiles.set(key,file);}
          if(signal?.aborted)throw new Error('文档读取已停止');
          if(String(file.dataURL).length+1000<=imageBudget)return {...context,mode:'full-pdf',file,text:'',pages:Array.from({length:index.totalPages},(_,i)=>i+1)};
          context.fileWarning='本轮空间不足，完整 PDF 未附；本轮提供文字及选定页面图片。';
        }catch(e){if(signal?.aborted)throw new Error('文档读取已停止');context.fileWarning='完整 PDF 文件超出附件空间或读取受限，本轮提供文字及选定页面图片。';}
      }
      for(const page of context.imagePages){
        if(signal?.aborted)throw new Error('文档读取已停止');
        if(context.materials.length>=limit){warnings.add('材料数量已达上限，部分页面图片未加入');break;}
        try{
          const source=await this.currentPage(reader,page-1);let material={...await this.capture(reader,{...source,automaticPage:true}),text:''};if(material.dataURL?.length>=256000)material=await R.compactAutomaticPage(material,adapter.document());
          if(signal?.aborted)throw new Error('文档读取已停止');
          const size=JSON.stringify(material).length;
          if(bytes+size>imageBudget){warnings.add('请求大小受限，部分页面图片未加入');continue;}
          context.materials.push(material);bytes+=size;
        }catch(e){if(signal?.aborted)throw new Error('文档读取已停止');warnings.add(`PDF 第 ${page} 页图片读取失败`);}
      }
      if(!context.text&&!context.materials.length&&limit>0)throw new Error('PDF 页面图片读取失败或超过材料上限，请减少附件或重新打开目标页');
      context.imageWarning=[...warnings].join('；');
      return context;
    }
    referenceStateSignature(state){return referenceStateSignature(state);}
    load(reader){this.referenceSignatures??=new Map();const scope=this.scope(reader),key=C.scopeKey(scope);if(!this.states.has(key))this.states.set(key,(async()=>{const state=await this.store.load(scope);this.referenceSignatures.set(key,referenceStateSignature(state));try{await this.ensureHistoryNote(reader);}catch(e){this.Z.logError?.(e);}return state;})());return this.states.get(key);}
    async save(reader,state,{imageCommit=false}={}){this.referenceSignatures??=new Map();const scope=this.scope(reader),key=C.scopeKey(scope);if(!imageCommit){await this.imageManager?.waitFor?.(reader);while(this.transferTasks?.has(key))await this.transferTasks.get(key).catch(()=>{});}const previous=this.referenceSignatures.get(key),signature=referenceStateSignature(state);await this.store.save(scope,state);this.referenceSignatures.set(key,signature);this.memory?.schedule(scope);if(previous===undefined||previous!==signature)this.refreshReferenceCards(reader);}
    importConversation(reader,prepared){
      const scope=this.scope(reader),key=C.scopeKey(scope);this.transferTasks??=new Map();
      const publish=async()=>{
        if(this.activeRequests?.has(key))throw new Error('请先等待当前操作完成');
        const state=await this.load(reader),next=root.ZMATransfer.importState(state,prepared),conversation=C.activeConversation(next);
        await this.store.save(scope,next);
        // Publish only the addition. Other windows may have edited existing
        // drafts during the write; replacing their objects would lose edits.
        state.conversations.push(conversation);state.activeConversationId=conversation.id;this.readingSummary?.schedule(reader);this.memory?.schedule(scope);return conversation;
      };
      const task=(this.transferTasks.get(key)||Promise.resolve()).catch(()=>{}).then(()=>this.imageManager?.transaction?this.imageManager.transaction(reader,publish):publish());
      this.transferTasks.set(key,task);const clear=()=>{if(this.transferTasks.get(key)===task)this.transferTasks.delete(key);if(!this.transferTasks.size&&!this.activeRequests.size){this.readingSummary?.resume();void this.memory?.resume().catch(error=>this.Z.logError?.(error));}};task.then(clear,clear);return task;
    }
    claimRequest(reader){const key=C.scopeKey(this.scope(reader));if(this.activeRequests.has(key)||this.transferTasks?.has(key))throw new Error('此 PDF 已在另一窗口正在生成，请先停止或等待完成');this.readingSummary?.pause();this.memory?.pause();this.activeRequests.add(key);}
    releaseRequest(reader){this.activeRequests.delete(C.scopeKey(this.scope(reader)));if(!this.activeRequests.size){this.readingSummary?.resume();void this.memory?.resume().catch(e=>this.Z.logError?.(e));}}
    isGenerating(reader){const key=C.scopeKey(this.scope(reader));return this.activeRequests.has(key)||!!this.transferTasks?.has(key);}
    runtimeWindow(){const win=this.Z.getMainWindow?.()||this.win;if(!win||win.closed)throw new Error('Zotero 主窗口尚未就绪，请稍后重试');return win;}
    newAbortController(){return new (this.runtimeWindow().AbortController)();}
    mainWindowLoaded(win){this.win=win;this.bindHistoryPane(win);this.restoreReaders();}
    mainWindowUnloaded(win){this.unbindHistoryPane(win);if(this.win===win)this.win=null;}
    unbindHistoryPane(win){const entry=this.historyPanes.get(win);if(!entry)return;if(entry.pane.viewItems===entry.wrapped)entry.pane.viewItems=entry.original;this.historyPanes.delete(win);}
    async panel(reader){
      if(!this.running||this.closedReaders.has(reader))throw new Error('阅读助手或窗口已关闭');
      this.memory?.forReader(reader);
      const cached=this.panels.get(reader),docNow=reader._iframeWindow?.document;
      if(cached&&!cached.destroyed&&cached.doc===docNow){if(!cached.node.isConnected){this.installStyles(docNow);docNow.body.append(cached.node);}if(cached.notion&&!cached.notion.destroyed&&!cached.notion.node.isConnected)docNow.body.append(cached.notion.node);cached.refreshDocks?.();return cached;}
      if(cached){this.panels.delete(reader);await cached.destroy();}
      if(this.pending.has(reader))return this.pending.get(reader);
      const task=(async()=>{
        const session=await this.addon.controller.ensureSession(reader);if(this.closedReaders.has(reader)||!this.running)throw new Error('窗口已关闭');if(!session)throw new Error('PDF 阅读器尚未就绪');
        this.decorateSession(session);const doc=reader._iframeWindow?.document;if(!doc)throw new Error('阅读器窗口不存在');
        this.installStyles(doc);const panel=await new root.ZMAPanel.Panel(this,reader,doc).init();
        if(!this.running||this.closedReaders.has(reader)){await panel.destroy();throw new Error('阅读助手或窗口已关闭');}
        this.installStyles(doc);panel.disposeMath=this.addon.bridge.installMathResources(doc,()=>{});await panel.quotes?.attachPDF(session.adapter);
        this.panels.set(reader,panel);this.bindReferences(reader,session.adapter.document());return panel;
      })();this.pending.set(reader,task);try{return await task;}finally{this.pending.delete(reader);}
    }
    installStyles(doc){
      if(!doc.getElementById('zma-styles')){
        if(this.Z?.File?.getContentsFromURL){this.styleText??=this.Z.File.getContentsFromURL('chrome://margincomments/content/assistant.css');const style=doc.createElementNS('http://www.w3.org/1999/xhtml','style');style.id='zma-styles';style.textContent=this.styleText;doc.head.append(style);}
        else{const link=doc.createElement('link');link.id='zma-styles';link.rel='stylesheet';link.href='chrome://margincomments/content/assistant.css';doc.head.append(link);}
      }
      if(!doc.getElementById('zma-math-styles')){const link=doc.createElement('link');link.id='zma-math-styles';link.rel='stylesheet';link.href='chrome://margincomments/content/vendor/katex/katex.min.css';doc.head.append(link);}
    }
    bindReferences(reader,doc){
      if(this.cleanups.has(doc)||this.closedReaders.has(reader))return;
      this.installStyles(doc);
      const preview=root.ZMAReferencePreview?new root.ZMAReferencePreview.ReferencePreview(this,reader,doc):null;
      const textMath=root.ZMATextMath?new root.ZMATextMath.TextMath(this,doc):null;
      const listener=event=>{
        const link=event.target?.closest?.('a[href]');if(!link||!C.parseSourceLink(link.getAttribute('href')))return;
        event.preventDefault();event.stopPropagation();
        if(preview&&!link.closest('.zmc-card')){void preview.open(link);return;}
        this.guard(async()=>{
          const state=await this.load(reader);const href=link.getAttribute('href');const location=C.parseSourceLink(href);const scope=this.scope(reader);
          if(location.attachmentKey!==scope.attachmentKey||location.groupID!==this.groupID(scope))throw new Error('该链接不属于当前 PDF');
          const targetKey=link.closest('.zmc-card')?.dataset.annotationKey;const relation=state.references.find(r=>r.link===href&&r.annotationKey===targetKey);let source;
          if(relation){source=state.sources.find(s=>s.id===relation.sourceID);if(!source)throw new Error('来源索引已删除，请重新插入引用');}
          else source=state.sources.find(s=>s.annotationKey===location.annotationKey&&s.pageIndex===location.pageIndex);
          if(!source)throw new Error('此设备没有该来源的索引，请在原文手动重新标记');
          await this.previewReference(reader,source,{annotationKey:targetKey});
        });
      };const unload=()=>{void this.closeReader(reader);},owner=reader._iframeWindow||doc.defaultView;doc.addEventListener('click',listener,true);owner?.addEventListener('unload',unload,{once:true});
      this.cleanups.set(doc,{reader,preview,textMath,dispose:()=>{textMath?.destroy();preview?.destroy();doc.removeEventListener('click',listener,true);owner?.removeEventListener('unload',unload);doc.querySelectorAll?.('#zma-styles,#zma-math-styles').forEach(n=>n.remove());}});
      const outer=reader._iframeWindow?.document;if(outer&&outer!==doc)this.bindReferences(reader,outer);
    }
    attachCard(session,runtime){
      if(runtime.referenceRoot)return;
      const doc=runtime.card.ownerDocument;this.bindReferences(session.reader,doc);
      const b=root.ZMAPanel.button(doc,'插入引用',async()=>{
        await session.persist(runtime);const panel=await this.panel(session.reader);await panel.showDirectory({annotationKey:runtime.annotation.key,session,runtime});
      });b.className='zma-insert-reference';b.disabled=runtime.annotation.readOnly;
      b.addEventListener('pointerdown',e=>e.stopPropagation());b.addEventListener('mousedown',e=>e.preventDefault());runtime.card.querySelector('footer')?.append(b);
      const imageButton=root.ZMAPanel.button(doc,'插入图片',()=>this.guard(async()=>{
        if(!this.chooseImage||!this.imageManager)throw new Error('图片导入尚未就绪');
        imageButton.disabled=true;
        try{const path=await this.chooseImage(this.runtimeWindow());if(!path)return;if(runtime.imageInput)await runtime.imageInput.insert([path]);else{const result=await this.insertMarginImages(session,runtime,[path]);if(result.errors.length)throw new Error(result.errors.join('。'));}}
        finally{imageButton.disabled=!!runtime.annotation.readOnly;}
      }));imageButton.className='zma-insert-image';imageButton.disabled=runtime.annotation.readOnly;
      imageButton.addEventListener('pointerdown',e=>e.stopPropagation());imageButton.addEventListener('mousedown',e=>e.preventDefault());runtime.card.querySelector('footer')?.append(imageButton);
      imageButton.title='选择图片，也可在批注中按 Ctrl+V 粘贴截图或拖入图片';
      runtime.referenceRoot=root.ZMAPanel.el(doc,'div',undefined,'zma-reference-stack');runtime.card.insertBefore(runtime.referenceRoot,runtime.card.querySelector('footer'));
      MarginImages?.install(this,session,runtime,inputs=>this.insertMarginImages(session,runtime,inputs));
      this.syncReferences(session,runtime);
    }
    async insertMarginImages(session,runtime,inputs){
      if(this.running===false)throw new Error('插件已停用，图片插入已停止');
      if(!this.imageManager)throw new Error('图片导入尚未就绪');
      await session.persist(runtime);
      const state=await this.load(session.reader),errors=[];let inserted=0;
      for(const input of inputs){
        try{await this.imageManager.importImage(session.reader,runtime.annotation.key,input,state,()=>this.save(session.reader,state,{imageCommit:true}));inserted++;}
        catch(error){errors.push(error.message);}
      }
      if(inserted){session.marginImageKeys??=new Set();session.marginImageKeys.add(runtime.annotation.key);}
      await root.ZMAMarginReferences.sync(this,session,runtime,true);
      return {inserted,errors};
    }
    async restoreMarginImages(session){
      if(session.marginImageRestore)return session.marginImageRestore;
      session.marginImageRestore=(async()=>{
        const state=await this.load(session.reader);
        if(!this.running||this.closedReaders.has(session.reader))return;
        const keys=new Set();
        for(const record of state.images||[]){if(!record.annotationKey)continue;const annotation=this.nativeAnnotation(session.reader,record.annotationKey);if(annotation&&!annotation.deleted&&annotation.annotationType!=='text')keys.add(record.annotationKey);}
        session.marginImageKeys=keys;
        if(keys.size)await session.refresh(true);
      })().catch(error=>this.Z.logError?.(error));
      return session.marginImageRestore;
    }
    syncReferences(session,runtime){void root.ZMAMarginReferences.sync(this,session,runtime).catch(e=>{if(runtime.referenceRoot)runtime.referenceRoot.textContent=e.message;});}
    decorateSession(session){this.ensurePageImages(session);for(const runtime of session.cardRuntimes())if(!runtime.referenceRoot)this.attachCard(session,runtime);}
    ensurePageImages(session){
      if(!this.running||this.closedReaders.has(session.reader)||typeof session.adapter?.page!=='function')return null;
      const doc=session.adapter.document();if(!doc?.body)return null;
      const module=root.ZMAPageImages||(typeof require!=='undefined'?require('./page-images.js'):null);if(!module)return null;
      this.pageImageLayers??=new Map();let layer=this.pageImageLayers.get(session.reader);
      if(!layer||layer.destroyed||layer.doc!==doc){layer?.destroy();this.installStyles(doc);layer=new module.PageImages(this,session.reader,session);this.pageImageLayers.set(session.reader,layer);}
      return layer;
    }
    refreshPageImages(reader,except){for(const layer of this.pageImageLayers?.values()||[])if(layer!==except&&Number(layer.reader.itemID)===Number(reader.itemID))layer.handle(()=>layer.refresh());}
    async placeImageOnPage(reader,record){const session=await this.addon.controller.ensureSession(reader),layer=session&&this.ensurePageImages(session);if(!layer)throw new Error('页面图片功能尚未就绪');if(!layer.ready)await layer.refresh();return layer.place(record);}
    async exportPageImages(reader){
      if(this.imageExports.has(reader))throw new Error('当前 PDF 正在导出');
      if(!this.chooseConversationFile)throw new Error('PDF 文件选择器尚未就绪');
      const target=await this.chooseConversationFile(this.runtimeWindow(),{save:true,extension:'pdf',title:'导出带图片的 PDF',name:'文献-含图片.pdf'});
      if(!target||!this.running||this.closedReaders.has(reader))return;
      const module=root.ZMAPageImageExport||(typeof require!=='undefined'?require('./page-image-export.js'):null);
      const doc=reader._iframeWindow?.document||this.runtimeWindow().document;this.installStyles(doc);
      const controller=this.newAbortController(),node=root.ZMAPanel.el(doc,'section',undefined,'zma-image-export-progress');
      node.setAttribute('role','status');node.setAttribute('aria-live','polite');
      const label=root.ZMAPanel.el(doc,'span','正在准备 PDF…');
      node.append(label,root.ZMAPanel.button(doc,'取消导出',()=>controller.abort()));doc.body.append(node);
      const job={controller,promise:null};this.imageExports.set(reader,job);this.syncImageOverlay(reader);
      try{
        job.promise=(async()=>{const value=await module.snapshot(this,reader);return module.exportPDF(this,reader,value,target,{signal:controller.signal,onProgress:text=>{if(node.isConnected)label.textContent=text;}});})();
        const result=await job.promise;this.pageImageLayers.get(reader)?.report('PDF 已导出至 '+result);return result;
      }finally{node.remove();this.imageExports.delete(reader);this.syncImageOverlay(reader);}
    }
    syncImageOverlay(reader){if(this.running&&!this.closedReaders.has(reader))this.panels.get(reader)?.notion?.suspend(this.imageExports.has(reader)||!!this.imageViewers.get(reader)&&!this.imageViewers.get(reader).node.hidden);}
    refreshReferenceCards(reader,force=false){if(force)for(const layer of this.pageImageLayers?.values()||[])if(!reader||layer.reader===reader)layer.handle(()=>layer.refresh());for(const entry of this.cleanups.values())if(!reader||Number(entry.reader.itemID)===Number(reader.itemID))entry.preview?.hide();for(const session of this.addon.controller.sessions?.values()||[]){if(reader&&Number(session.reader.itemID)!==Number(reader.itemID))continue;for(const runtime of session.cardRuntimes())if(runtime.referenceRoot)void root.ZMAMarginReferences.sync(this,session,runtime,force).catch(()=>{});}}
    async previewReference(reader,source,target){
      const session=await this.addon.controller.ensureSession(reader);if(!session)throw new Error('阅读器尚未就绪');
      const runtime=session.cardRuntimes().find(r=>r.annotation.key===(target?.annotationKey||session.activeKey));
      if(!runtime)throw new Error('请先选择当前页批注，再查看前文引用');
      await root.ZMAMarginReferences.show(this,session,runtime,source);
    }
    openImageNote(reader,record){const note=this.Z.Items.getByLibraryAndKey(this.scope(reader).libraryID,record.noteKey);if(!note?.isNote?.()||note.deleted)throw new Error('图片笔记已删除');return this.runtimeWindow().ZoteroPane.openNote(note.id,{openInWindow:true});}
    async viewImage(reader,record,trigger){
      const src=await this.imageManager.readImage(reader,record);
      if(!this.running||this.closedReaders.has(reader))return;
      const doc=reader._iframeWindow?.document||trigger?.ownerDocument||this.runtimeWindow().document;
      this.imageViewers??=new Map();let viewer=this.imageViewers.get(reader);
      if(viewer?.doc!==doc){viewer?.destroy();this.installStyles(doc);viewer=new ImageViewer.ImageViewer(doc,{onClose:()=>this.syncImageOverlay(reader)});this.imageViewers.set(reader,viewer);}
      viewer.show(src,trigger);this.syncImageOverlay(reader);
    }
    async insertReference(reader,target,source,state){
      await this.resolveSource(reader,source);
      const annotation=this.nativeAnnotation(reader,target.annotationKey);if(!annotation||annotation.isEditable?.()===false)throw new Error('此批注为只读或已删除');
      if(target.runtime?.card.isConnected)await target.session.persist(target.runtime);
      const link=this.sourceLink(source);const stored=C.storedLink(source,this.groupID(source));
      if(!state.references.some(r=>r.annotationKey===target.annotationKey&&r.link===link))state.references.push({annotationKey:target.annotationKey,sourceID:source.id,link});
      await this.save(reader,state);
      const value=String(annotation.annotationComment||'');
      if(!value.includes(stored)){annotation.annotationComment=value+(value?'\n':'')+stored;await annotation.saveTx();}
      const session=target.session||await this.addon.controller.ensureSession(reader);session?.forcedKeys.add(target.annotationKey);await session?.refresh(true);
    }
    async saveComment(reader,source,text,sources=[]){
      await this.resolveSource(reader,source);const item=this.nativeAnnotation(reader,source.annotationKey);
      if(!item||item.isEditable?.()===false||this.isReadOnly(reader))throw new Error('此批注为只读，无法保存');
      const links=sources.map(s=>C.storedLink(s,this.groupID(s))).join('\n');
      item.annotationComment=String(item.annotationComment||'')+'\n\n'+String(text)+(links?'\n'+links:'');await item.saveTx();
    }
    async saveNote(reader,text,sources){
      if(this.isReadOnly(reader))throw new Error('此文献库为只读，无法保存笔记');
      for(const s of sources)await this.resolveSource(reader,s);
      const attachment=this.Z.Items.get(Number(reader.itemID));const note=new this.Z.Item('note');note.libraryID=attachment.libraryID;if(attachment.parentID)note.parentID=attachment.parentID;
      const links=sources.map(s=>`<p><a href="${C.escapeHTML(this.sourceLink(s))}">${C.escapeHTML(`${s.type||'来源'} ${s.number||''} · 第 ${s.pageLabel} 页`)}</a></p>`).join('');
      note.setNote(`<div data-schema-version="9"><p>${C.escapeHTML(text).replace(/\n/g,'<br/>')}</p>${links}</div>`);await note.saveTx();
    }
    jump(reader,source){const location={pageIndex:source.pageIndex,annotationID:source.fullPage||source.selection?undefined:source.annotationKey};reader._internalReader?.navigate?.(location);}
    copy(text){this.Z.Utilities.Internal.copyTextToClipboard(text);}
    openExternal(url){this.Z.launchURL(url);}
    importAttachment(reader,input){if(!this.attachmentManager)throw new Error('附件模块不可用，请重启 Zotero');return this.attachmentManager.import(reader,input);}
    loadAttachment(reader,record){return this.attachmentManager.load(reader,record);}
    readAttachmentClipboard(options){return this.readClipboardAssets?.(options)||[];}
    async chooseAttachments(){return (await this.chooseChatFiles?.(this.runtimeWindow())||[]).map(path=>({path}));}
    readClipboard(){return this.Z.Utilities.Internal.getClipboard('text/plain');}
    notify(message){const win=this.Z.getMainWindow?.()||this.win;if(win&&!win.closed)win.alert?.(message);else this.Z.logError?.(new Error(message));}
    guard(action){Promise.resolve().then(action).catch(e=>this.notify(e.message));}
    geminiAPI(){return {
      state:()=>({hasKey:!!this.geminiKey,model:this.geminiModel,models:this.geminiModels,error:this.geminiError}),
      save:async key=>{
        this.providerIdle();if(!this.geminiCredentials)throw new Error('当前 Zotero 不支持安全保存密钥。');
        const value=String(key||'').trim();if(!value&&!this.geminiKey)throw new Error('请输入 Gemini API Key。');
        if(!value||value===this.geminiKey)return;
        if(!/^[A-Za-z0-9_-]{20,200}$/.test(value))throw new Error('Gemini API Key 格式无效。');
        await this.geminiCredentials.save(value,'');this.geminiKey=value;this.geminiModel='';this.geminiModels=[];this.geminiError='';this.providersChanged();
      },
      refresh:async()=>{
        this.providerIdle();if(!this.gemini)throw new Error('Gemini 模块未加载，请重启 Zotero。');const key=this.geminiKey,signal=this.newAbortController(),timer=setTimeout(()=>signal.abort(),30000);
        let models;try{models=await this.gemini.models(signal.signal);}finally{clearTimeout(timer);}
        this.providerIdle();if(key!==this.geminiKey)throw new Error('Gemini 密钥已变更，请再次刷新。');
        if(this.geminiModel&&!models.some(m=>m.slug===this.geminiModel)){await this.geminiCredentials.save('','');this.geminiModel='';}
        this.geminiModels=models;this.geminiError='';this.providersChanged();return models.length;
      },
      model:async value=>{
        this.providerIdle();if(!this.geminiKey||!Gemini.VALID.test(value)||!this.geminiModels.some(m=>m.slug===value))throw new Error('请先刷新 Gemini 模型列表，再选择模型。');
        await this.geminiCredentials.save('',value);this.geminiModel=value;this.providersChanged();
      },
      clear:async()=>{this.providerIdle();await this.geminiCredentials?.clear();this.geminiKey='';this.geminiModel='';this.geminiModels=[];this.geminiError='';this.providersChanged();}
    };}
    settingsAPI(){return {model:this.model,hasKey:!!this.key,error:this.credentialError,apply:async(key,model)=>{
      if(!this.credentials)throw new Error('当前 Zotero 不支持安全保存密钥');
      await this.credentials.save(key,model);
      if(key.trim())this.key=key.trim();this.model=model.trim();this.credentialError='';this.providersChanged();
    },clear:async()=>{await this.credentials?.clear();this.key='';this.credentialError='';},test:()=>this.client.testConnection(),appearance:this.appearanceAPI(),web:this.webAPI(),readingSummary:this.readingSummaryAPI(),memory:this.memory?.settingsAPI(),embedding:this.memory?.embedding?.settingsAPI(),prompt:this.promptAPI(),chatgpt:this.chatGPTAPI(),gemini:this.geminiAPI(),bind:container=>root.ZMASettings.bind(container,this.settingsAPI())};}
    async restoreCredentials(){
      if(!this.credentials){this.credentialError='当前 Zotero 不支持安全保存密钥';return;}
      try{const saved=await this.credentials.load();this.key=saved.key;this.model=saved.model;this.credentialError='';}
      catch(e){this.key='';this.credentialError=`已保存的 DeepSeek 密钥无法读取：${e.message}`;}
    }
    bindPreferencePaneWindow(win){const container=win.document.querySelector('#zma-api-settings');root.ZMASettings?.bind(container,this.settingsAPI());}
    settings(){
      this.Z.Utilities.Internal.openPreferences('margin-comments-preferences');
    }
    selectionSnapshot(reader,params){
      const internal=this.unwrap(reader._internalReader),raw=params?.annotation||internal?._lastView?._selectionPopup?.annotation||internal?._primaryView?._selectionPopup?.annotation;
      if(!raw?.text?.trim()||!raw.position?.rects?.length)return null;
      try{const position=JSON.parse(JSON.stringify(raw.position));C.validateSource({...this.scope(reader),annotationKey:'SELECT23',pageIndex:position.pageIndex,rects:position.rects});return {type:'highlight',text:String(raw.text),position,pageLabel:String(raw.pageLabel||position.pageIndex+1),sortIndex:String(raw.sortIndex||`${String(position.pageIndex).padStart(5,'0')}|000000|00000`),color:'#ffd400',comment:''};}catch{return null;}
    }
    async saveSelection(reader,snapshot){
      if(this.isReadOnly(reader))throw new Error('此文献库为只读，不能建立文字引用');
      const item=await this.Z.Annotations.saveFromJSON(this.Z.Items.get(Number(reader.itemID)),{...snapshot,key:this.Z.DataObjectUtilities.generateKey()});return this.resolveSource(reader,item.key);
    }
    async selectionQuoteSource(reader,snapshot){return {...this.scope(reader),annotationKey:'SELECT23',pageIndex:snapshot.position.pageIndex,pageLabel:snapshot.pageLabel,rects:snapshot.position.rects.map(r=>r.slice()),nextPageRects:snapshot.position.nextPageRects?.map(r=>r.slice()),kind:'text',text:snapshot.text,selection:true,fingerprint:await this.fingerprint(reader)};}
    referenceTargets(reader,exclude){
      return (this.Z.Items.get(Number(reader.itemID)).getAnnotations()||[]).filter(a=>a.key!==exclude&&!a.deleted&&a.isEditable?.()!==false).map(a=>({annotationKey:a.key,label:`第 ${a.annotationPageLabel||'?'} 页 · ${String(a.annotationComment||a.annotationText||'空批注').replace(/<[^>]*>/g,'').slice(0,65)}`}));
    }
    onViewMenu=({reader,params,append})=>{
      if(!this.isPDF(reader))return;this.pageImageLayers?.get(reader)?.menu(append);const snapshot=this.selectionSnapshot(reader,params);if(!snapshot)return;
      const disabled=this.isReadOnly(reader);
      append({label:'批注并提问（选中文字）',disabled:false,onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);try{await panel.addPDFQuote(await this.selectionQuoteSource(reader,snapshot));}catch(e){panel.error?.(e);}})});
      append({label:'引用选中文字到页边批注',disabled,onCommand:()=>this.guard(async()=>{const source=await this.saveSelection(reader,snapshot),panel=await this.panel(reader);await panel.markSource(source,true);})});
      append({label:'标记选中文字为引用来源',disabled,onCommand:()=>this.guard(async()=>{const source=await this.saveSelection(reader,snapshot),panel=await this.panel(reader);await panel.markSource(source);})});
      append({label:'向 '+this.providerLabel()+' 提问（选中文字）',disabled,onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);panel.showChat();try{await panel.addMaterial(()=>this.saveSelection(reader,snapshot));}catch(e){panel.error(e);}})});
    };
    onToolbar=event=>{
      if(!this.isPDF(event.reader))return;
      const reader=event.reader;
      for(const kind of ['assistant','notion'])event.append(this.toolbarButton(reader,event.doc,kind));
      this.watchToolbar(reader,event.doc);
      this.guard(async()=>{const session=await this.addon.controller.ensureSession(reader);if(session&&!this.closedReaders.has(reader)){await this.restoreMarginImages(session);if(!this.running||this.closedReaders.has(reader))return;this.bindReferences(reader,session.adapter.document());this.decorateSession(session);}});
    };
    toolbarButton(reader,doc,kind){
      const assistant=kind==='assistant';
      const button=root.ZMAPanel.iconButton(doc,assistant?'打开文档助手':'打开 Notion 笔记栏',assistant?'comment':'notion',async()=>{
        const panel=await this.panel(reader);
        if(assistant){if(panel.activeView==='web')await panel.showWebChat();else panel.showChat();}
        else if(panel.notion?.visible)panel.notion.hide();
        else await panel.showNotion();
      });
      button.classList.add(assistant?'zma-toolbar':'zma-notion-toolbar','zma-reader-dock-button');
      button.title=assistant?'打开文档助手栏':'打开或关闭 Notion 笔记栏';
      if(!assistant)button.setAttribute('aria-label','打开 Notion 笔记栏');
      return button;
    }
    ensureToolbar(reader,doc){
      if(!this.running||this.closedReaders.has(reader))return;
      const container=doc.querySelector('.toolbar .end .custom-sections');
      if(!container)return;
      for(const [kind,selector]of [['assistant','.zma-toolbar'],['notion','.zma-notion-toolbar']]){
        const buttons=[...doc.querySelectorAll(selector)];
        buttons.slice(1).forEach(button=>button.remove());
        if(!buttons.length)container.append(this.toolbarButton(reader,doc,kind));
      }
    }
    watchToolbar(reader,doc){
      if(!doc.body||!doc.defaultView?.MutationObserver)return;
      const existing=this.toolbarObservers.get(doc),toolbar=doc.querySelector('.toolbar');
      if(toolbar&&existing?.toolbar===toolbar)return;
      if(!toolbar&&existing?.discoveryObserver)return;
      if(existing){existing.observer?.disconnect();existing.parentObserver?.disconnect();existing.discoveryObserver?.disconnect();this.toolbarObservers.delete(doc);}
      let queued=false;
      const relevant=(node,selector)=>!!node&&(node.matches?.(selector)||node.querySelector?.(selector));
      const recover=()=>{if(queued||this.closedReaders.has(reader))return;queued=true;Promise.resolve().then(()=>{queued=false;if(this.running&&!this.closedReaders.has(reader)){this.ensureToolbar(reader,doc);this.watchToolbar(reader,doc);}});};
      const observerOptions=options=>this.cloneInto?this.cloneInto(options,doc.defaultView):options;
      if(!toolbar){
        const discoveryObserver=new doc.defaultView.MutationObserver(records=>{
          if(records.some(record=>record.target?.matches?.('.toolbar')||record.target?.closest?.('.toolbar')||[...record.addedNodes,...record.removedNodes].some(node=>relevant(node,'.toolbar'))))recover();
        });discoveryObserver.observe(doc.body,observerOptions({childList:true,subtree:true,attributes:true,attributeFilter:['class']}));
        this.toolbarObservers.set(doc,{reader,toolbar:null,discoveryObserver});return;
      }
      const observer=new doc.defaultView.MutationObserver(records=>{
        if(records.some(record=>record.target?.closest?.('.custom-sections')||record.target?.matches?.('.custom-sections')||[...record.addedNodes,...record.removedNodes].some(node=>relevant(node,'.zma-toolbar,.zma-notion-toolbar,.custom-sections'))))recover();
      });observer.observe(toolbar,observerOptions({childList:true,subtree:true}));
      const parent=toolbar.parentElement;let parentObserver=null;
      if(parent){parentObserver=new doc.defaultView.MutationObserver(records=>{if(doc.querySelector('.toolbar')!==toolbar&&records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>relevant(node,'.toolbar'))))recover();});parentObserver.observe(parent,observerOptions({childList:true}));}
      this.toolbarObservers.set(doc,{reader,toolbar,observer,parentObserver});
    }
    onItemChange(event,ids){
      this.memory?.onItemsChanged();
      const readers=this.Z.Reader._readers||[];if(event==='delete'){this.refreshReferenceCards(undefined,true);return;}
      const affected=new Set(),values=Array.isArray(ids)?ids:[ids];
      for(const value of values){const id=Number(value);if(!Number.isSafeInteger(id))continue;
        const direct=readers.find(reader=>Number(reader.itemID)===id);if(direct){affected.add(direct);continue;}
        const item=this.Z.Items.get(id),parent=Number(item?.parentID||0);if(!parent)continue;
        const reader=readers.find(candidate=>Number(candidate.itemID)===parent);if(reader)affected.add(reader);
      }
      for(const reader of affected)this.refreshReferenceCards(reader,true);
    }
    restoreReaders(){
      if(!this.running)return;for(const reader of this.Z.Reader._readers||[])if(this.isPDF(reader)&&!this.closedReaders.has(reader))this.guard(async()=>{
        await reader._initPromise;if(!this.running||this.closedReaders.has(reader))return;const doc=reader._iframeWindow?.document;if(!doc)return;
        this.memory?.forReader(reader);
        this.watchToolbar(reader,doc);this.ensureToolbar(reader,doc);
        const session=await this.addon.controller.ensureSession(reader);if(session&&!this.closedReaders.has(reader)){await this.restoreMarginImages(session);if(!this.running||this.closedReaders.has(reader))return;this.decorateSession(session);this.bindReferences(reader,session.adapter.document());}
      });
    }
    onMenu=({reader,params,append})=>{
      if(!this.isPDF(reader))return;const keys=Array.isArray(params?.ids)?params.ids.map(String):[];const key=keys.length===1?keys[0]:null;const item=key&&this.nativeAnnotation(reader,key);const region=item?.annotationType==='image'||['highlight','underline'].includes(item?.annotationType)&&!!item.annotationText?.trim();
      append({label:'批注并提问',disabled:!region,onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);try{await panel.addPDFQuote(await this.resolveSource(reader,key));}catch(e){panel.error(e);}})});
      append({label:'向 '+this.providerLabel()+' 提问',disabled:!region,onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);panel.showChat();try{await panel.addMaterial(()=>this.resolveSource(reader,key));}catch(e){panel.error(e);}})});
      append({label:'标记为引用来源',disabled:!region||item.isEditable?.()===false||this.isReadOnly(reader),onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);await panel.markSource(await this.resolveSource(reader,key));})});
      append({label:'插入前文引用',disabled:!item||item.isEditable?.()===false||this.isReadOnly(reader),onCommand:()=>this.guard(async()=>{const panel=await this.panel(reader);await panel.showDirectory({annotationKey:key});})});
    };
    isPDF(reader){return reader?.type==='pdf'||reader?._type==='pdf';}
    async start(){
      if(this.running)return;
      await this.restoreCredentials();
      try{const saved=await this.geminiCredentials?.load();if(saved?.key){this.geminiKey=saved.key;this.geminiModel=Gemini.VALID.test(saved.model)?saved.model:'';}}catch{this.geminiError='无法读取保存的 Gemini 密钥，请清除后重新设置。';}
      try{await this.auth?.load();}catch{this.authError='ChatGPT 登录信息无法读取，请在设置中重新登录。';}
      this.running=true;for(const win of this.Z.getMainWindows?.()||[this.win])this.bindHistoryPane(win);
      void this.memory?.start().catch(error=>this.Z.logError?.(error));
      this.Z.Reader.registerEventListener('renderToolbar',this.onToolbar,ID);this.Z.Reader.registerEventListener('createAnnotationContextMenu',this.onMenu,ID);
      this.Z.Reader.registerEventListener('createViewContextMenu',this.onViewMenu,ID);
      for(const doc of this.addon.controller.preferenceDocuments||[])this.bindPreferencePaneWindow(doc.defaultView);
      this.observer=this.Z.Notifier.registerObserver({notify:(event,type,ids)=>{this.prune();if(type==='item')this.onItemChange(event,ids);if(type==='tab')this.restoreReaders();}},['tab','item'],ID);
      this.restoreReaders();
    }
    async closeReader(reader){const exportJob=this.imageExports?.get(reader);exportJob?.controller.abort();this.pageImageLayers?.get(reader)?.destroy();this.pageImageLayers?.delete(reader);this.imageViewers?.get(reader)?.destroy();this.imageViewers?.delete(reader);this.readingSummary?.forget(reader);this.closedReaders.add(reader);for(const [doc,entry]of this.toolbarObservers)if(entry.reader===reader){entry.observer?.disconnect();entry.parentObserver?.disconnect();entry.discoveryObserver?.disconnect();this.toolbarObservers.delete(doc);}const panel=this.panels.get(reader);this.panels.delete(reader);for(const [doc,entry]of this.cleanups)if(entry.reader===reader){entry.dispose();this.cleanups.delete(doc);}if(panel)await panel.destroy();if(exportJob)await exportJob.promise.catch(()=>{});}
    prune(){const live=new Set(this.Z.Reader._readers||[]);const readers=new Set([...this.panels.keys(),...[...this.cleanups.values()].map(x=>x.reader),...[...this.toolbarObservers.values()].map(x=>x.reader)]);for(const reader of readers)if(!live.has(reader))void this.closeReader(reader);}
    async stop(){
      this.running=false;for(const job of this.imageExports?.values()||[])job.controller.abort();for(const layer of this.pageImageLayers?.values()||[])layer.destroy();this.pageImageLayers?.clear();for(const viewer of this.imageViewers?.values()||[])viewer.destroy();this.imageViewers?.clear();await this.imageManager?.flush?.();await Promise.allSettled([...(this.imageExports?.values()||[])].map(job=>job.promise));await this.memory?.stop();await this.readingSummary?.stop();this.key='';this.geminiKey='';for(const panel of this.panels.values())panel.controller?.abort();await this.auth?.stop();this.providerListeners.clear();this.appearanceListeners.clear();this.Z.Reader._unregisterEventListenerByPluginID?.(ID);if(this.observer)this.Z.Notifier.unregisterObserver(this.observer);
      for(const win of [...this.historyPanes.keys()])this.unbindHistoryPane(win);
      for(const {observer,parentObserver,discoveryObserver}of this.toolbarObservers.values()){observer?.disconnect();parentObserver?.disconnect();discoveryObserver?.disconnect();}this.toolbarObservers.clear();
      await Promise.allSettled(this.pending.values());await Promise.allSettled([...this.panels.values()].map(p=>p.destroy()));this.panels.clear();
      for(const entry of this.cleanups.values())entry.dispose();this.cleanups.clear();this.cache.clear();this.documents.clear();this.pdfFiles.clear();
      this.states.clear();this.referenceSignatures.clear();this.activeRequests.clear();
      for(const win of this.settingsWindows)win.close();this.settingsWindows.clear();
      for(const reader of this.Z.Reader._readers||[])reader._iframeWindow?.document.querySelectorAll('.zma-toolbar,.zma-notion-toolbar,#zma-styles,#zma-math-styles').forEach(n=>n.remove());
      await this.store.flush();
    }
  }
  root.ZMAHost={Host};if(typeof module!=='undefined')module.exports=root.ZMAHost;
})(typeof _globalThis!=='undefined'?_globalThis:globalThis);
