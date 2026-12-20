"""Rebuild the custom XPI without editing the preserved baseline."""
from pathlib import Path
import hashlib
import json
import shutil
import zipfile

PROJECT = Path(__file__).resolve().parent.parent

def replace_once(text, old, new):
    count = text.count(old)
    if count != 1:
        raise RuntimeError(f'Expected one integration point, found {count}: {old[:70]}')
    return text.replace(old, new, 1)

def build():
    out = PROJECT / 'build'
    # Only generated build output is removed, after absolute-target and link checks.
    if out.resolve() != PROJECT / 'build' or out.is_symlink() or getattr(out, 'is_junction', lambda: False)():
        raise RuntimeError('Refusing to clean a redirected build directory')
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(exist_ok=True)
    shutil.copytree(PROJECT / 'baseline', out, dirs_exist_ok=True)
    manifest = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    version = json.loads((PROJECT / 'package.json').read_text(encoding='utf-8'))['version']
    manifest['version'] = version
    manifest['name'] = 'Margin Comments + DeepSeek + ChatGPT + Gemini'
    manifest['description'] = '页边批注、LaTeX、DeepSeek API / ChatGPT 订阅 / Gemini API 文档提问、前文引用与笔记图片'
    # Zotero 10.0.6 requires this field even for manually distributed add-ons.
    # Reserved .invalid avoids accidentally installing an unrelated upstream build.
    manifest['applications']['zotero']['update_url'] = 'https://updates.invalid/margin-comments-deepseek/update.json'
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    script = out / 'content/scripts/margincomments.js'
    text = script.read_text(encoding='utf-8')
    # Native free-text annotations already draw their content on the PDF page.
    # Do not duplicate them as margin cards, including explicitly revealed keys.
    text = replace_once(text, 'function shouldDisplayAnnotation(annotation, forcedKeys = /* @__PURE__ */ new Set()) {', 'function shouldDisplayAnnotation(annotation, forcedKeys = /* @__PURE__ */ new Set(), imageKeys) {')
    text = replace_once(text, 'return forcedKeys.has(annotation.key) || annotation.type === "note" || annotation.comment.trim().length > 0;', 'return annotation.type !== "text" && (forcedKeys.has(annotation.key) || imageKeys?.has(annotation.key) || annotation.type === "note" || annotation.comment.trim().length > 0);')
    text = replace_once(text, 'shouldDisplayAnnotation(annotation, this.forcedKeys)', 'shouldDisplayAnnotation(annotation, this.forcedKeys, this.marginImageKeys)')
    text = replace_once(text, 'function renderMathPreview(root, value) {\n    renderStoredComment(root, value);', 'function renderMathPreview(root, value, plain = false) {\n    if (plain) root.textContent = value; else renderStoredComment(root, value);')
    text = replace_once(text, '    { left: "$$", right: "$$", display: true },', r'''    { left: "$\\[", right: "\\]", display: true, strayDollar: true },
    { left: "$$", right: "$$", display: true },''')
    text = replace_once(text, '          const next = end + delimiter.right.length;', r'''          const close = end + delimiter.right.length;
          const next = delimiter.strayDollar && /^\$(?=$|[\s.,;:!?，。；：！？)）])/.test(text2.slice(close, close + 2)) ? close + 1 : close;''')
    text = replace_once(text, 'const markup = katex.renderToString(expression, {', 'const markup = katex.renderToString(_globalThis.ZMAMath?.normalizeDisplay(expression, delimiter.display) ?? expression, {')
    text = replace_once(text, '                strict: "error",', '                strict: _globalThis.ZMAMath?.strict ?? "error",')
    text = replace_once(text, '              fragment.append(doc.createTextNode(text2.slice(start, cursor)), template.content);', '              const renderedMath = template.content.querySelector("math");\n              if (renderedMath) renderedMath.setAttribute("data-zma-latex", text2.slice(cursor, next));\n              fragment.append(doc.createTextNode(text2.slice(start, cursor)), template.content);')
    text = replace_once(text, 'const allowed = [...SUPPORTED_FORMATS, "br", "div"];', 'const allowed = [...SUPPORTED_FORMATS, "br", "div"];\n        if (_globalThis.ZMAReferences.isAllowedAnchor(element)) allowed.push("a");')
    text = replace_once(text, '''        while (element.attributes.length) {
          element.removeAttribute(element.attributes[0].name);
        }
        cleanEditorDom(element);''', '''        if (element.localName === "a") _globalThis.ZMAReferences.cleanAnchor(element);
        else while (element.attributes.length) {
          element.removeAttribute(element.attributes[0].name);
        }
        cleanEditorDom(element);''')
    text = replace_once(text, '''      const child = original;
      if (child.nodeType === ELEMENT_NODE && SUPPORTED_FORMATS.includes(child.localName)) {''', '''      const child = original;
      if (child.nodeType === ELEMENT_NODE && _globalThis.ZMAReferences.unformatLink(child)) continue;
      if (child.nodeType === ELEMENT_NODE && SUPPORTED_FORMATS.includes(child.localName)) {''')
    text = replace_once(text, '''    root.textContent = value;
    formatTextNodes(root);
  }
  function readStoredComment''', '''    root.textContent = value;
    formatTextNodes(root);
    _globalThis.ZMAReferences.render(root);
  }
  function readStoredComment''')
    text = replace_once(text, '''      return runtime;
    }
    layoutPage(mounted)''', '''      Zotero.MarginComments.assistant?.attachCard(this, runtime);
      return runtime;
    }
    layoutPage(mounted)''')
    text = replace_once(text, '''  _globalThis.addon = instance;''', '''  instance.bridge = { renderStoredComment, readStoredComment, renderMathPreview, installMathResources };
  _globalThis.addon = instance;''')
    text = replace_once(text, '''      this.invalidateRuntimeHeight(runtime);
    }
    renderComment(root, value)''', '''      this.invalidateRuntimeHeight(runtime);
      Zotero.MarginComments.assistant?.syncReferences(this, runtime);
    }
    renderComment(root, value)''')
    script.write_text(text, encoding='utf-8')
    bootstrap = (out / 'bootstrap.js').read_text(encoding='utf-8')
    bootstrap = replace_once(bootstrap, 'var chromeHandle;', 'var chromeHandle;\nvar zmaWebActorRegistered=false;')
    bootstrap = replace_once(bootstrap, '  context._globalThis = context;', '''  context._globalThis = context;
  Services.scriptloader.loadSubScript(rootURI + "content/vendor/marked/marked.umd.js", context);
  for (const name of ["web", "instructions", "chatgpt-web", "notion", "notion-browser", "docks", "reading-summary", "memory-core", "page-image-core", "core", "memory-store", "library-index", "library-store", "library-host", "embedding-profiles", "embedding-client", "vector-core", "vector-store", "vector-runtime", "rag", "rag-host", "memory-host", "transfer", "capture", "document", "references", "attachments", "deepseek", "gemini", "credentials", "chatgpt-auth", "chatgpt", "chatgpt-native", "embedding-ui", "settings", "math", "markdown", "streaming", "clipboard", "transfer-ui", "panel", "image-viewer", "margin-references", "margin-images", "page-images", "page-image-export", "reference-preview", "text-math", "images", "host"]) {
    Services.scriptloader.loadSubScript(rootURI + "content/scripts/" + name + ".js", context);
  }''')
    bootstrap = replace_once(bootstrap, '  await Zotero.MarginComments.hooks.onStartup();', '''  await Zotero.MarginComments.hooks.onStartup();
  const actorName = "ZMAWebPDF";
  const assistant = new context.ZMAHost.Host(Zotero.MarginComments, {
    Zotero, IOUtils, PathUtils, window: Zotero.getMainWindow(),
    notionBrowser: (reader, anchor, onState) => context.ZMANotionBrowser.create(reader, anchor, onState, {
      generateQI: names => ChromeUtils.generateQI(names),
      STATE_STOP: Components.interfaces.nsIWebProgressListener.STATE_STOP,
      NOTIFY_STATE_NETWORK: Components.interfaces.nsIWebProgress.NOTIFY_STATE_NETWORK,
      BINDING_ABORTED: Components.results.NS_BINDING_ABORTED,
      load: (browser, url) => browser.loadURI(Services.io.newURI(url), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})
    }),
    chatGPTWeb: {
      diskFile: (browser, path) => browser.ownerGlobal.File.createFromFileName(path,{type:'application/pdf'}),
      create(reader, anchor, onState) {
        return context.ZMANotionBrowser.create(reader, anchor, onState, {
          label: 'ChatGPT 网页', onLocation: url => onState({url}),
          generateQI: names => ChromeUtils.generateQI(names),
          STATE_STOP: Components.interfaces.nsIWebProgressListener.STATE_STOP,
          NOTIFY_STATE_NETWORK: Components.interfaces.nsIWebProgress.NOTIFY_STATE_NETWORK | Components.interfaces.nsIWebProgress.NOTIFY_LOCATION,
          BINDING_ABORTED: Components.results.NS_BINDING_ABORTED,
          load(browser, url) {
            if(url!==context.ZMAChatGPTWeb.HOME&&!context.ZMAChatGPTWeb.normalizeConversation(url))throw new Error('ChatGPT 网页地址无效');
            const uri=Services.io.newURI(url);
            browser.loadURI(uri,{triggeringPrincipal:Services.scriptSecurityManager.createContentPrincipal(uri,{})});
          }
        });
      },
      query(browser, action, data) {
        const uri=browser?.currentURI?.spec;
        if(uri!==context.ZMAChatGPTWeb.HOME&&!(action==='HasSentFile'&&context.ZMAChatGPTWeb.normalizeConversation(uri)))return {status:'wrong-page'};
        if(!zmaWebActorRegistered){
          ChromeUtils.registerWindowActor(actorName,{child:{esModuleURI:'chrome://margincomments/content/ZMAWebPDFChild.sys.mjs'},allFrames:false,matches:['https://chatgpt.com/*']});
          zmaWebActorRegistered=true;
        }
        return browser.browsingContext.currentWindowGlobal.getActor(actorName).sendQuery(action,{...data,expectedURL:uri});
      }
    },
    chatgptListen: callback => {
      const { HttpServer } = ChromeUtils.importESModule('chrome://remote/content/server/httpd.sys.mjs');
      return context.ZMAChatGPTNative.listen(HttpServer, Zotero.getMainWindow().URL, callback);
    },
    unwrap: value => Components.utils.waiveXrays(value),
    cloneInto: (value, target) => Components.utils.cloneInto(value, Components.utils.getGlobalForObject(target)),
    chooseConversationFile: async (win, options) => {
      const { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
      const picker = new FilePicker();picker.init(win, options.title || (options.save ? '导出对话' : '导入对话 JSON'), options.save ? picker.modeSave : picker.modeOpen);
      const extension = options.extension || 'json';picker.appendFilter(extension === 'md' ? 'Markdown' : extension === 'pdf' ? 'PDF' : 'JSON', '*.' + extension);
      if (options.save) {picker.defaultString = options.name;picker.defaultExtension = extension;}
      const result = await picker.show();return result === picker.returnOK || options.save && result === picker.returnReplace ? picker.file : null;
    },
    chooseChatFiles: async win => {
      const { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
      const picker = new FilePicker();picker.init(win, '添加对话附件', picker.modeOpenMultiple);
      picker.appendFilter('PDF / 图片', '*.pdf; *.png; *.jpg; *.jpeg; *.webp');
      return await picker.show() === picker.returnOK ? picker.files : [];
    },
    readClipboardAssets: ({maxBytes=6*1024*1024}={}) => {
      const read = flavor => {const transfer=Components.classes['@mozilla.org/widget/transferable;1'].createInstance(Components.interfaces.nsITransferable);transfer.init(null);transfer.addDataFlavor(flavor);Services.clipboard.getData(transfer,Services.clipboard.kGlobalClipboard);const value={};transfer.getTransferData(flavor,value);return value.value;};
      try {const file=read('application/x-moz-file').QueryInterface(Components.interfaces.nsIFile);if(file.isFile())return [{path:file.path}];} catch {}
      try {const stream=read('image/png').QueryInterface(Components.interfaces.nsIInputStream);const size=stream.available();if(size>maxBytes)throw new Error('剪贴板图片超过 '+(maxBytes/1024/1024)+' MiB，请缩小图片');const binary=Components.classes['@mozilla.org/binaryinputstream;1'].createInstance(Components.interfaces.nsIBinaryInputStream);binary.setInputStream(stream);try{return [{name:'粘贴图片.png',bytes:new Uint8Array(binary.readByteArray(size))}];}finally{binary.close();}} catch(error) {if(error.message?.startsWith('剪贴板图片超过 '))throw error;}
      return [];
    },
    chooseImage: async win => {
      const { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
      const picker = new FilePicker();picker.init(win, '插入页边批注图片', picker.modeOpen);
      picker.appendFilter('图片 (PNG / JPEG / GIF / WebP)', '*.png; *.jpg; *.jpeg; *.gif; *.webp');
      return await picker.show() === picker.returnOK ? picker.file : null;
    }
  });
  Zotero.MarginComments.assistant = assistant;
  await assistant.start();
  for (const session of Zotero.MarginComments.controller.sessions.values()) await session.refresh(true);''')
    bootstrap = replace_once(bootstrap, '  return Zotero.MarginComments?.hooks.onMainWindowLoad(window);', '''  Zotero.MarginComments?.assistant?.mainWindowLoaded(window);
  return Zotero.MarginComments?.hooks.onMainWindowLoad(window);''')
    bootstrap = replace_once(bootstrap, '  return Zotero.MarginComments?.hooks.onMainWindowUnload(window);', '''  Zotero.MarginComments?.assistant?.mainWindowUnloaded(window);
  return Zotero.MarginComments?.hooks.onMainWindowUnload(window);''')
    bootstrap = replace_once(bootstrap, 'function shutdown({ resourceURI, rootURI }, reason) {\n  if (reason === APP_SHUTDOWN) return;', 'async function shutdown({ resourceURI, rootURI }, reason) {\n  await Zotero.MarginComments?.assistant?.stop();\n  if (zmaWebActorRegistered) { try { ChromeUtils.unregisterWindowActor(\"ZMAWebPDF\"); } finally { zmaWebActorRegistered=false; } }\n  if (reason === APP_SHUTDOWN) return;')
    bootstrap = replace_once(bootstrap, '  Zotero.MarginComments?.hooks.onShutdown();', '  await Zotero.MarginComments?.hooks.onShutdown();')
    (out / 'bootstrap.js').write_text(bootstrap, encoding='utf-8')
    for path in (PROJECT / 'src').glob('*.js'):
        shutil.copy2(path, out / 'content/scripts' / path.name)
    shutil.copy2(PROJECT / 'src/assistant.css', out / 'content/assistant.css')
    shutil.copytree(PROJECT / 'content', out / 'content', dirs_exist_ok=True)
    prefs = (out / 'content/preferences.xhtml').read_text(encoding='utf-8')
    start = prefs.index('      <html:label class="zmc-prefs-type-row" for="zmc-prefs-type-text">')
    end = prefs.index('      </html:label>', start) + len('      </html:label>\n')
    prefs = replace_once(prefs, prefs[start:end], '')
    prefs = replace_once(prefs, 'registerPreferencePaneWindow(window)"', 'registerPreferencePaneWindow(window); Zotero.MarginComments.assistant?.bindPreferencePaneWindow(window)"')
    prefs = replace_once(prefs, '</vbox>', (PROJECT / 'content/deepseek-settings.inc.xhtml').read_text(encoding='utf-8') + '\n</vbox>')
    (out / 'content/preferences.xhtml').write_text(prefs, encoding='utf-8')
    dist = PROJECT / 'dist'
    dist.mkdir(exist_ok=True)
    package = dist / f'margin-comments-deepseek-{version}.xpi'
    with zipfile.ZipFile(package, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(out.rglob('*')):
            if path.is_file():
                info = zipfile.ZipInfo(path.relative_to(out).as_posix(), (2026,10,13,0,0,0))
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, path.read_bytes())
    result = {'package':str(package), 'sha256':hashlib.sha256(package.read_bytes()).hexdigest(), 'size':package.stat().st_size}
    (dist / 'build-report.json').write_text(json.dumps(result, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(result))

if __name__ == '__main__':
    build()
