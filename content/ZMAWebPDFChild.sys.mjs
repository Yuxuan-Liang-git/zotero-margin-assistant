const CHATGPT='https://chatgpt.com';
const MAX_BYTES=512*1024*1024;

function isGuest(doc){
  const login=/^(?:log\s*in|sign\s*(?:in|up)|登录|注册)$/i;
  const controls=doc.querySelectorAll('button,a,[role="button"]');
  return Array.from(controls).some(node=>node.getClientRects().length>0&&!node.closest('[hidden],[inert],[aria-hidden="true"]')
    &&(/^(?:login|signup|sign-in|log-in)-button$/i.test(node.getAttribute('data-testid')||'')
      ||login.test((node.getAttribute('aria-label')||node.textContent||'').trim())));
}

function acceptsPDF(input){
  const spec=(input.getAttribute('accept')||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
  return !spec.length||spec.some(s=>['.pdf','application/pdf','application/*','*/*'].includes(s));
}

function findControls(doc){
  const roots=[doc];
  for(let i=0;i<roots.length&&i<24;i++)for(const node of roots[i].querySelectorAll('*')){
    if(roots.length>=24)break;
    if(node.shadowRoot)roots.push(node.shadowRoot);
  }
  const all=selector=>roots.flatMap(r=>Array.from(r.querySelectorAll(selector)));
  const usable=node=>!node.closest('[hidden],[inert],[aria-hidden="true"]')&&!node.disabled&&!node.readOnly&&node.getClientRects().length>0;
  const named=all('#prompt-textarea,textarea[name="prompt-textarea"],[data-testid="composer-input"]').filter(usable);
  const editable=all('main textarea,main [role="textbox"],main [contenteditable="true"],main [contenteditable="plaintext-only"]').filter(usable);
  const fallback=editable.length?editable:all('textarea,[role="textbox"],[contenteditable="true"],[contenteditable="plaintext-only"]').filter(usable);
  const composer=named.length===1?named[0]:!named.length&&fallback.length===1?fallback[0]:null;
  const inputs=all('input[type="file"]').filter(n=>!n.disabled&&acceptsPDF(n));
  const preferred=inputs.filter(n=>['file-upload','composer-file-input'].includes(n.id)||n.getAttribute('data-testid')==='file-upload');
  const form=composer?.closest('form'),nearby=form?inputs.filter(n=>form.contains(n)):[];
  const field=preferred.length===1?preferred[0]:nearby.length===1?nearby[0]:inputs.length===1?inputs[0]:null;
  return {composer,inputs,field,form};
}

function uploadAction(doc){
  const label=/^(?:Add photos and files|Add photos & files|Upload from computer|添加照片和文件|添加照片与文件|从计算机上传)/i;
  const nodes=Array.from(doc.querySelectorAll('[role="menuitem"],button')).filter(n=>!n.disabled&&n.getClientRects().length>0&&label.test((n.getAttribute('aria-label')||n.innerText||n.textContent||'').trim()));
  const top=nodes.filter(n=>!nodes.some(other=>other!==n&&other.contains(n)));
  return top.length===1?top[0]:null;
}
function fileMenu(doc,form){
  const buttons=Array.from((form||doc).querySelectorAll('button')).filter(b=>!b.disabled&&b.getClientRects().length>0&&(b.id==='composer-plus-btn'||b.dataset.testid==='composer-plus-btn'||/^(?:add files and more|add attachments|添加文件及更多|添加文件和更多|添加文件等|附件)$/i.test(b.getAttribute('aria-label')||'')));
  return buttons.length===1?buttons[0]:null;
}

// A webpage may create its file input only when the upload menu command runs.
// Through that single command, supply the application-provided File to the page's own input.
function selectCreatedInput(win, action){
  const proto=win.wrappedJSObject.HTMLInputElement.prototype;
  const saved=Object.getOwnPropertyDescriptor(proto,'click');
  if(saved&&!saved.configurable)return null;
  let input=null, multiple=false;
  const apply=proto.click;
  if(typeof apply!=='function')return null;
  const select=Cu.exportFunction(function(){
    if(this?.type!=='file')return Reflect.apply(apply,this,[]);
    const field=Cu.unwaiveXrays(this);
    if(input&&input!==field)multiple=true;
    input=field;
  },win);
  try{Object.defineProperty(proto,'click',{configurable:true,writable:true,...saved,value:select});action.click();}
  finally{if(saved)Object.defineProperty(proto,'click',saved);else delete proto.click;}
  return !multiple&&input&&input.ownerDocument===win.document?input:null;
}

export class ZMAWebPDFChild extends JSWindowActorChild{
  async receiveMessage(message){
    const doc=this.document, win=this.contentWindow;
    if(!doc||this.browsingContext.parent||doc.location.origin!==CHATGPT||doc.location.href!==message.data.expectedURL)return {status:'wrong-page'};
    if(message.name==='HasSentFile'){
      const name=message.data.name;
      if(!/^\/(?:g\/g-[a-z0-9-]+\/)?c\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i.test(doc.location.pathname)||typeof name!=='string'||!name.toLowerCase().endsWith('.pdf'))return {found:false};
      const turns=Array.from(doc.querySelectorAll('[data-message-author-role="user"],[data-turn="user"]')).slice(-10);
      const hasName=n=>[n.getAttribute('title'),n.getAttribute('aria-label'),n.textContent].some(v=>v?.trim()===name);
      return {found:turns.some(turn=>Array.from(turn.querySelectorAll('[title],[aria-label],span,button,div')).some(hasName))};
    }
    if(doc.location.pathname!=='/'||doc.location.search)return {status:'wrong-page'};
    if(message.name!=='AttachPDF'&&message.name!=='Inspect')return {status:'unsupported'};
    if(isGuest(doc))return {status:'login-required',guest:true};
    let {composer,inputs,field,form}=findControls(doc);
    if(!field&&!uploadAction(doc)&&message.name==='AttachPDF'){
      const menu=fileMenu(doc,form);
      if(menu){
        if(menu.getAttribute('aria-expanded')!=='true')menu.click();
        for(let attempts=0;attempts<10&&!field;attempts++){
          await new Promise(resolve=>win.setTimeout(resolve,90));
          if(win.document!==doc||doc.location.href!==message.data.expectedURL)return {status:'wrong-page'};
          ({composer,inputs,field,form}=findControls(doc));
        }
      }
    }
    const action=uploadAction(doc),info={composer:!!composer,pdfControls:inputs.length,unambiguous:!!field,uploadAction:!!action};
    if(message.name==='Inspect')return {...info,hasFileMenu:!!fileMenu(doc,form)};
    if(inputs.some(input=>input.files.length))return {status:'existing-file',...info};
    const {file}=message.data,name=file?.name;
    if(typeof name!=='string'||!name.toLowerCase().endsWith('.pdf')||/[\\/\u0000-\u001f]/.test(name)||file.type!=='application/pdf'||!Number.isSafeInteger(file.size)||file.size<5||file.size>MAX_BYTES)return {status:'invalid-file'};
    const method=field?'file-input':'upload-action';
    if(!field&&action){try{field=selectCreatedInput(win,action);}catch{return {status:'upload-action-failed',...info};}}
    if(!field||field.disabled||!acceptsPDF(field))return {status:action?'upload-action-no-input':inputs.length?'ambiguous':'file-control-unavailable',...info};
    if(doc.location.href!==message.data.expectedURL)return {status:'wrong-page'};
    if(isGuest(doc))return {status:'login-required',guest:true};
    if(field.files.length)return {status:'existing-file',...info};
    const transfer=new win.DataTransfer();
    // Expose a page-owned File backed by the native Blob, without reading its bytes.
    transfer.items.add(new win.File([file],name,{type:'application/pdf',lastModified:file.lastModified}));
    field.files=transfer.files;
    if(field.files.length!==1)return {status:'file-not-selected',...info};
    field.dispatchEvent(new win.Event('input',{bubbles:true,composed:true}));
    field.dispatchEvent(new win.Event('change',{bubbles:true,composed:true}));
    {
      const panel=form||composer?.parentElement?.parentElement||doc.querySelector('main')||doc.body;
      const started=Date.now();
      while(panel?.isConnected&&Date.now()-started<4500){
        if((panel.textContent||'').includes(name)||Array.from(panel.querySelectorAll('[title],[aria-label]')).some(n=>[n.getAttribute('title'),n.getAttribute('aria-label')].some(s=>s?.includes(name))))return {status:'attachment-visible',method,...info};
        await new Promise(resolve=>win.setTimeout(resolve,180));
      }
    }
    return {status:'handed-to-page',method,...info};
  }
}
