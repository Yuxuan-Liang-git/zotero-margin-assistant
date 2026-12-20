(function(root){
  'use strict';
  const HOME='https://chatgpt.com/';
  const LIMIT=32*1024*1024;
  function normalizeConversation(value){
    if(typeof value!=='string'||value.length>2048)return '';
    try{
      const u=new URL(value.trim());
      if(u.origin!=='https://chatgpt.com'||u.username||u.password||u.searchParams.has('temporary-chat')||!/^\/(?:g\/g-[a-z0-9-]{8,170}\/)?c\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i.test(u.pathname))return '';
      return u.origin+u.pathname.replace(/\/$/,'');
    }catch{return '';}
  }
  function sessionTarget(saved){return normalizeConversation(saved)||HOME;}
  function automaticLink(saved,attached,location){return !normalizeConversation(saved)&&attached?normalizeConversation(location):'';}
  const errors={'wrong-page':'请先在侧栏打开 ChatGPT 的普通新对话。','file-control-unavailable':'未找到 ChatGPT 的 PDF 上传入口，可以重试。','upload-action-no-input':'网页没有打开可接收 PDF 的控件。','upload-action-failed':'网页的上传命令不可用。','existing-file':'输入框已有附件，请核对后发送。','invalid-file':'PDF 无效或超过 32 MiB。'};
  class WebView{
    constructor(panel){
      this.panel=panel;this.host=panel.host;this.visible=false;this.loaded=false;this.attaching=false;this.attached='';this.dead=false;this.notice='';
      const {el,button}=root.ZMAPanel,d=panel.doc;
      this.node=el(d,'section',undefined,'zma-chatgpt-web');this.node.hidden=true;
      const bar=el(d,'div',undefined,'zma-actions');
      const run=action=>async()=>{try{await action();}catch(e){this.showStatus(e.message||'ChatGPT 网页操作失败。');}};
      this.reopen=button(d,'打开已保存对话',run(()=>this.openSaved()));
      bar.append(button(d,'返回文档助手',()=>panel.showChat()),this.reopen,button(d,'关联当前网页对话',run(()=>this.remember(this.current()))),button(d,'粘贴对话地址',()=>{this.manual.hidden=!this.manual.hidden;if(!this.manual.hidden)this.link.focus();}));
      this.retry=button(d,'附加当前 PDF',run(()=>this.attach()));bar.append(this.retry);
      this.manual=el(d,'div',undefined,'zma-actions');this.manual.hidden=true;
      this.link=el(d,'input');this.link.type='url';this.link.placeholder='https://chatgpt.com/c/…';this.link.setAttribute('aria-label','已有 ChatGPT 对话地址');
      this.manual.append(this.link,button(d,'保存并打开',run(async()=>{await this.remember(this.link.value);this.link.value='';this.manual.hidden=true;await this.openSaved();})));
      this.status=el(d,'p',undefined,'zma-web-status');this.status.setAttribute('role','status');
      this.origin=el(d,'p',undefined,'zma-web-status');this.origin.textContent='ChatGPT 网页';
      this.viewport=el(d,'div',undefined,'zma-chatgpt-viewport');this.node.append(bar,this.manual,this.status,this.origin,this.viewport);
    }
    saved(){return normalizeConversation(this.panel.state.chatGPTWebURL);}
    current(){return this.browser?.browser?.currentURI?.spec||'';}
    showStatus(text){this.notice=text;this.status.textContent=text;this.browser?.align();}
    sync(){this.browser?.setVisible(this.visible&&!this.panel.node.hidden&&!this.dead);this.reopen.disabled=!this.saved();this.retry.disabled=!!this.saved()||this.attaching||!!this.attached;}
    async show(){
      this.visible=true;this.node.hidden=false;
      if(!this.browser)this.browser=this.host.createChatGPTWebBrowser(this.panel.reader,this.viewport,info=>{
        if(this.dead)return;
        if(info.url){try{const u=new URL(info.url);this.origin.textContent='网页：'+(u.protocol==='https:'?u.origin:'非 HTTPS 页面');}catch{this.origin.textContent='网页地址不可用';}void this.onLocation(info.url);return;}
        if(info.error)this.showStatus('网页未能加载，请检查连接，或关闭后重新打开。');
      });
      this.sync();if(this.loaded)return;
      const saved=this.saved();await this.browser.load(sessionTarget(saved));this.loaded=true;
      if(saved)this.showStatus('正在打开这篇 PDF 已保存的 ChatGPT 对话…');
      else {this.showStatus('首次打开会附加当前 PDF。登录后即可输入问题。');this.waitForComposer();}
    }
    hide(){this.visible=false;this.node.hidden=true;this.sync();}
    waitForComposer(){
      clearTimeout(this.readyTimer);
      const until=Date.now()+90000;
      const check=async()=>{
        if(this.dead||this.saved()||this.attached||this.attaching)return;
        if(Date.now()>=until)return;
        if(this.visible&&!this.panel.node.hidden&&this.current()===HOME){
          try{const info=await this.host.chatGPTWebQuery(this.browser.browser,'Inspect',{});if(info.composer||info.pdfControls||info.uploadAction||info.hasFileMenu){await this.attach();return;}}
          catch{/* The page can reload during sign-in. */}
        }
        if(!this.dead)this.readyTimer=setTimeout(()=>void check(),450);
      };this.readyTimer=setTimeout(()=>void check(),450);
    }
    async attach(){
      if(this.dead||this.attaching||this.attached||this.saved()||!this.visible||this.panel.node.hidden)return;
      if(this.current()!==HOME)throw new Error(errors['wrong-page']);
      clearTimeout(this.readyTimer);this.attaching=true;this.sync();this.showStatus('正在附加当前 PDF…');
      try{
        const browser=this.browser.browser,global=browser.browsingContext?.currentWindowGlobal;
        const item=this.host.Z.Items.get(Number(this.panel.reader.itemID));
        const path=item?.isPDFAttachment?.()&&await item.getFilePathAsync();
        if(!path)throw new Error('当前 PDF 文件在本机不可用。');
        const max=(await this.host.IO.stat(path)).size;
        if(max<5||max>LIMIT)throw new Error(errors['invalid-file']);
        const bytes=await this.host.IO.read(path,{maxBytes:LIMIT+1});
        if(bytes.byteLength!==max||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw new Error(errors['invalid-file']);
        if(this.dead||!this.visible||this.panel.node.hidden||this.browser.browser!==browser||browser.browsingContext?.currentWindowGlobal!==global||this.current()!==HOME)return;
        const name=this.host.P.filename(path);
        const result=await this.host.chatGPTWebQuery(browser,'AttachPDF',{name,bytes:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
        if(this.dead)return;
        if(['attachment-visible','handed-to-page'].includes(result.status)){
          this.attached=name;
          this.showStatus(result.status==='attachment-visible'?'已附加当前 PDF。发送首条消息后会保存这篇论文的对话。':'PDF 已交给网页，请确认附件卡片出现后再发送。');
          void this.onLocation(this.current());
        }else this.showStatus(errors[result.status]||'网页没有接收 PDF，可以重试。');
      }catch(e){this.showStatus(e.message||'无法附加当前 PDF。');}
      finally{this.attaching=false;this.sync();}
    }
    async onLocation(value){
      const url=normalizeConversation(value);
      if(url&&url===this.saved()){if(this.notice.startsWith('正在打开'))this.showStatus('已打开这篇论文的 ChatGPT 对话。');return;}
      const candidate=automaticLink(this.saved(),this.attached,value);if(!candidate||this.dead||this.binding)return;
      this.binding=true;
      try{
        // The default link must follow a conversation containing our first submitted attachment.
        // A jump to a different history entry must not replace the association.
        const file=this.attached, b=this.browser.browser;
        const confirmed=await this.host.chatGPTWebQuery(b,'HasSentFile',{name:file});
        if(this.dead||this.saved()||normalizeConversation(this.current())!==candidate)return;
        if(confirmed?.found)await this.remember(candidate);
        else if(!this.linkTimer){const until=this.linkDeadline??(this.linkDeadline=Date.now()+12000);if(Date.now()<until)this.linkTimer=setTimeout(()=>{this.linkTimer=null;void this.onLocation(this.current());},650);else this.showStatus('若这是该论文的对话，请点「关联当前网页对话」。');}
      }catch{if(!this.dead)this.showStatus('如需保留此会话，可点「关联当前网页对话」。');}
      finally{this.binding=false;}
    }
    async remember(value){
      const url=normalizeConversation(value);if(!url)throw new Error('请使用 ChatGPT 普通对话的网页地址，先发送一条消息才能生成地址。');
      const state=this.panel.state,old=state.chatGPTWebURL;
      state.chatGPTWebURL=url;
      try{await this.host.save(this.panel.reader,state);}catch(e){if(state.chatGPTWebURL===url)state.chatGPTWebURL=old;throw e;}
      this.attached='';clearTimeout(this.readyTimer);clearTimeout(this.linkTimer);this.sync();this.showStatus('已保存这篇 PDF 的 ChatGPT 对话地址。');
    }
    async openSaved(){
      const saved=this.saved();if(!saved)return;
      this.showStatus('正在打开这篇 PDF 已保存的 ChatGPT 对话…');await this.browser.load(saved);
    }
    destroy(){this.dead=true;clearTimeout(this.readyTimer);clearTimeout(this.linkTimer);this.browser?.destroy();this.node.remove();}
  }
  const api={HOME,normalizeConversation,sessionTarget,automaticLink,WebView};root.ZMAChatGPTWeb=api;if(typeof module!=='undefined')module.exports=api;
})(typeof _globalThis!=='undefined'?_globalThis:globalThis);
