
const test=require('node:test'), assert=require('node:assert/strict');
const C=require('../src/core.js'), W=require('../src/chatgpt-web.js');
const a='https://chatgpt.com/c/04b690c4-7bdf-42c4-b9c4-951300dfb186';
const b='https://chatgpt.com/g/g-733cc9ff4bcd-project/c/2e7ddd73-f625-4258-8c0c-f8df7665efa1';

test('canonical web chat addresses exclude temporary, public share, and external routes',()=>{
  assert.equal(W.normalizeConversation(a+'/?utm_source=test#fragment'),a);
  assert.equal(W.normalizeConversation(b),b);
  for(const rejected of [a+'?temporary-chat=true',a.replace('https:','http:'),a.replace('chatgpt.com','chatgpt.com.example.net'),a.replace('/c/','/share/'),a.replace('chatgpt.com','test@chatgpt.com')])assert.equal(W.normalizeConversation(rejected),'');
});

test('each PDF retains its own URL through a store reload and existing associations stay put',async()=>{
  const disk=new Map(), adapter={exists:async key=>disk.has(key),read:async key=>disk.get(key),writeAtomic:async(k,v)=>disk.set(k,v)};
  const x={libraryID:1,attachmentKey:'ATTACH01'},y={libraryID:1,attachmentKey:'ATTACH02'},st=new C.LocalStore(adapter);
  const first=await st.load(x),second=await st.load(y);
  assert.equal(W.sessionTarget(first.chatGPTWebURL),W.HOME);assert.equal(W.automaticLink('',false,a),'');
  first.chatGPTWebURL=W.automaticLink('',true,a+'#x');second.chatGPTWebURL=b;
  await st.save(x,first);await st.save(y,second);await st.flush();
  const fresh=new C.LocalStore(adapter),fx=await fresh.load(x),fy=await fresh.load(y);
  assert.equal(W.sessionTarget(fx.chatGPTWebURL),a);assert.equal(W.sessionTarget(fy.chatGPTWebURL),b);
  assert.equal(W.automaticLink(fx.chatGPTWebURL,true,b),'');
});

test('web view saves the confirmed first attachment conversation and reopens it without attaching',async()=>{
  const view=Object.create(W.WebView.prototype), loads=[];let saved=0,started=0;
  const fakeBrowser={browser:{currentURI:{spec:a}},load:async url=>loads.push(url),setVisible(){},align(){}};
  const state=C.emptyState();
  Object.assign(view,{node:{hidden:true},status:{},reopen:{},retry:{},browser:fakeBrowser,panel:{reader:{},state,node:{hidden:false}},
    host:{chatGPTWebQuery:async(_browser,action,args)=>{assert.equal(action,'HasSentFile');assert.equal(args.name,'Example.pdf');return {found:true};},save:async(_reader,record)=>{assert.equal(record.chatGPTWebURL,a);saved++;}},
    waitForComposer:()=>{started++;}});
  await view.show();assert.deepEqual(loads,[W.HOME]);assert.equal(started,1);
  view.attached='Example.pdf';await view.onLocation(a);assert.equal(saved,1);assert.equal(view.saved(),a);
  view.hide();await view.show();assert.deepEqual(loads,[W.HOME]);
  const rebuilt=Object.assign(Object.create(W.WebView.prototype),view,{loaded:false,visible:false});
  await rebuilt.show();assert.deepEqual(loads,[W.HOME,a]);assert.equal(started,1);
  await rebuilt.onLocation(b);assert.equal(rebuilt.saved(),a);assert.equal(saved,1);
});
