import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const bundle = await readFile(new URL('../dist/client.js',import.meta.url),'utf8');
const typographySource=await readFile(new URL('../src/typography.js',import.meta.url),'utf8');
const fixture = `<div class="abc_root abc_quietBars"><div class="abc_logoRow"></div><button class="abc_newSession">新会话</button><div class="abc_scrollRegion"><div class="abc_scrollArea" data-sidebar-scrollport><nav class="abc_panelList"><button class="abc_panelRow" aria-label="插件"><span class="abc_panelGlyph"><svg></svg></span><span class="abc_panelTitle abc_wide">插件</span></button></nav><div class="abc_regionArea"><div class="workspace_root"><div class="workspace_sectionHeader"><span class="workspace_sectionLabel workspace_wide">工作区</span><button aria-label="添加工作区">+</button></div><div class="workspace_listArea"><div data-row-key="workspace:project">项目</div></div></div></div></div></div></div>
<section data-phase="hero"><div data-composer-seat><div class="Dc7zOa_composerStack Dc7zOa_composerHero"><div class="Hqq-bq_root"><div class="Hqq-bq_stack"><div class="Hqq-bq_headline"><span class="Hqq-bq_fishHitbox"><svg data-native-whale></svg></span><span class="Hqq-bq_titleGroup"><span>探索未至之境</span><span>预览版</span></span></div></div></div><div class="Dc7zOa_heroWorkspaceRow"><button><span class="Hqq-bq_workspaceLabel">Codsh</span></button></div><div class="input_card"><div contenteditable="true">草稿</div><button>发送</button></div></div></div></section>`;
function setup(initialize) {
  const dom = new JSDOM(fixture,{runScripts:'outside-only',url:'http://localhost'});
  let plugin,dispose,tokenDispose = 0,tokens;
  initialize?.(dom.window);
  dom.window.__ModuleLoader__ = {load(entry){assert.equal(entry.id,'dsh-codsh-theme');plugin=entry.factory(() => {});}};
  dom.window.eval(bundle);
  assert.deepEqual(Array.from(plugin.inject ?? []),['theme','sessions','workspaces','uiWorkspace','remote','remote.session']);
  const sessionListeners=new Set(),workspaceListeners=new Set(),opened=[];
  const sessions={phase:'ready',ids:[],byId:{}};
  const workspaces={phase:'ready',items:[],archivedSessionIds:[]};
  const store=(state,listeners)=>({getSnapshot:()=>state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}});
  const calls=[];
  const remote={$mount:async()=>()=>{},codshActions:{deleteSession:async request=>{calls.push(['delete',request]);return{ok:true};}},session:{rename:async request=>{calls.push(['rename',request]);return{ok:true};},openWorkspacePath:async request=>{opened.push(request);return {ok:true};}}};
  const context={inject(keys,fn){fn({remote});},remote,effect(fn){dispose=fn();},theme:{overrideTokens(source,values){assert.equal(source,'dsh-codsh-theme');tokens=values;return()=>tokenDispose++;}},
    sessions:{list:store(sessions,sessionListeners)},workspaces:{list:store(workspaces,workspaceListeners)},uiWorkspace:{openSession:id=>opened.push(id)}};
  // Harness gates service property reads on the plugin's exported inject.
  plugin.apply(new Proxy(context,{get(target,key){
    if(key!=='effect' && key!=='inject' && !plugin.inject?.includes(key)) throw Error(`service "${key}" is not declared by your plugin`);
    return target[key];
  }}));
  return {dom,document:dom.window.document,dispose,calls,context,get tokenDispose(){return tokenDispose;},tokens,sessions,workspaces,opened,sessionListeners,workspaceListeners};
}
const settle = () => new Promise(resolve=>setTimeout(resolve,0));

test('Codsh alone owns backgrounds while Wallpaper Engine supplies glass',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');
  await settle();
  d.querySelector('[data-background="sakura"]').click();
  assert.ok(d.documentElement.hasAttribute('data-codsh-background'));
  d.body.insertAdjacentHTML('beforeend','<main class="desktop_centerCol"><div class="chat_composerStack"><div class="input_card"></div></div></main>');
  for(const marker of ['data-we-wallpaper','data-we-glass-page']){
    d.body.setAttribute(marker,'on');await settle();
    assert.equal(d.documentElement.hasAttribute('data-codsh-background'),false);
    assert.equal(d.querySelector('[data-codsh-background-engine]'),null);
    assert.equal(d.documentElement.getAttribute('data-codsh-background-source'),'codsh');
    assert.match(d.querySelector('style[data-codsh-background]').textContent,/--codsh-background-image:url/);
    assert.ok(d.querySelector('[data-codsh-sidebar]'),'Codsh navigation stays mounted');
    assert.equal(w.localStorage.getItem('codsh.background'),'sakura');
    const palettes=new Set();
    for(const button of d.querySelectorAll('[data-background]:not([data-background="none"])')){
      button.click();
      assert.equal(d.documentElement.getAttribute('data-codsh-background-source'),'codsh');
      assert.ok(d.documentElement.hasAttribute('data-codsh-palette'));
      const css=d.querySelector('style[data-codsh-background]').textContent;
      assert.match(css,/--codsh-background-image:url/);
      assert.doesNotMatch(css,/--dsw-specific-sidebar-fill/,'external glass tokens stay owned by Wallpaper Engine');
      palettes.add(w.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar'));
    }
    assert.equal(palettes.size,8);
    d.querySelector('[data-background="sakura"]').click();
    if(marker==='data-we-wallpaper'){
      d.body.setAttribute('data-we-glass-chat','on');
      assert.equal(w.getComputedStyle(d.querySelector('.desktop_centerCol')).backgroundColor,'rgba(0, 0, 0, 0)');
      d.body.removeAttribute('data-we-glass-chat');
    }
    d.body.removeAttribute(marker);await settle();
    assert.ok(d.documentElement.hasAttribute('data-codsh-background'));
  }
  d.body.setAttribute('data-we-wallpaper','on');await settle();
  env.dispose();assert.ok(d.body.hasAttribute('data-we-wallpaper'),'unloading does not alter the other plugin');
  assert.equal(d.querySelector('.codsh-wallpaper-layer'),null);
  const source=await readFile(new URL('../src/backgrounds.js',import.meta.url),'utf8');
  w.localStorage.setItem('codsh.background.source','wallpaper');
  w.eval('const BACKGROUND_PRESETS=[{id:"sakura",url:"data:image/webp;base64,AAAA"}];'+typographySource+source+';window.backgroundTest=createBackgrounds({theme:{}},()=>{});');
  assert.equal(d.documentElement.getAttribute('data-codsh-background-source'),'codsh','legacy wallpaper-source preferences cannot reactivate the conflicting source');
  assert.ok(d.documentElement.hasAttribute('data-codsh-palette'));
  assert.match(d.querySelector('style[data-codsh-background]').textContent,/--codsh-background-image:url/);
  w.backgroundTest.dispose();w.close();
});

test('permission menu keeps native actions and adds themed two-line labels without an entry arrow',async()=>{
  const env=setup(),d=env.document;let selected=0;
  d.body.insertAdjacentHTML('beforeend','<div data-composer-seat><button class="input_add" aria-haspopup="listbox">+</button><button id="permissions"><span class="permission_triggerIcon"></span><span class="permission_triggerLabel">完全权限</span><span class="permission_chevron"></span></button></div><div role="menu" id="permission-options"><button role="menuitem"><span class="menu_itemLabel">仅可查看</span></button><button role="menuitem"><span class="menu_itemLabel">工作区内修改</span></button><button role="menuitem"><span class="menu_itemLabel">完全权限</span></button></div>');
  d.querySelector('#permission-options button').onclick=()=>selected++;
  await settle();
  assert.ok(d.querySelector('#permission-options').hasAttribute('data-codsh-permission-menu'));
  assert.deepEqual(Array.from(d.querySelectorAll('#permission-options [data-codsh-permission-description]'),node=>node.getAttribute('data-codsh-permission-description')),['允许查看文件，不修改内容','允许读取文件并修改当前工作区','允许修改本机文件、访问网络和执行命令']);
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.permission_chevron')).display,'none');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.input_add')).backgroundColor,'rgba(0, 0, 0, 0)');
  d.querySelector('#permission-options button').click();assert.equal(selected,1);
  env.dispose();assert.equal(d.querySelector('[data-codsh-permission-menu]'),null);env.dom.window.close();
});

for(const wrapped of [false,true])test(`combined picker opens effort and model catalog with ${wrapped?'scrollable':'legacy'} native rows`,async()=>{
  const env=setup(),d=env.document;
  d.body.insertAdjacentHTML('beforeend','<div><button id="unified-native" aria-haspopup="menu" aria-expanded="false"><svg class="model_triggerIcon"></svg><span class="model_triggerLabel">DeepSeek</span><span class="model_triggerEffort">Low</span></button></div>');
  const trigger=d.getElementById('unified-native');let selected=0;
  trigger.onclick=()=>{
    const previous=d.getElementById('unified-menu');if(previous){previous.remove();trigger.setAttribute('aria-expanded','false');return;}
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','unified-menu');
    const menu=d.createElement('div');menu.id='unified-menu';menu.setAttribute('role','menu');
    const catalog=d.createElement('button');catalog.className='model_cell';catalog.textContent='模型';
    catalog.onclick=()=>{if(wrapped)menu.setAttribute('role','group');menu.innerHTML=`<div class="model_groups" ${wrapped?'role="menu"':''}><button role="menuitemradio" aria-checked="true">DeepSeek</button></div>`;};
    const effort=d.createElement('button');effort.className='model_cell';effort.textContent='推理';
    effort.onclick=()=>{const rows=['Low','High'].map((label,index)=>{
      const option=d.createElement('button');option.setAttribute('role','menuitemradio');option.setAttribute('aria-checked',String(selected===index));option.textContent=label;
      option.onclick=()=>{selected=index;trigger.querySelector('.model_triggerEffort').textContent=label;};return option;
    });if(wrapped){const group=d.createElement('div');group.className='model_groups scrollable';group.append(...rows);menu.replaceChildren(group);}else menu.replaceChildren(...rows);};menu.append(catalog,effort);d.body.append(menu);
  };
  await settle();
  const pill=d.querySelector('.codsh-reasoning-trigger');assert.equal(pill.querySelector('.codsh-combined-model').textContent,'DeepSeek');
  const nativeOutside=event=>{if(event.target.closest?.('.codsh-reasoning-trigger'))d.getElementById('unified-menu')?.remove();};
  d.addEventListener('click',nativeOutside);
  assert.equal(env.dom.window.getComputedStyle(trigger).opacity,'0');assert.equal(env.dom.window.getComputedStyle(trigger).display,'flex');pill.click();await settle();
  const panel=d.querySelector('.codsh-effort-control');assert.equal(panel.querySelector('.codsh-effort-model').textContent,'DeepSeek ›');
  assert.ok(panel.style.left&&panel.style.top,'first opening positions the panel before any resize or later refresh');
  const w=env.dom.window;
  panel.getBoundingClientRect=()=>({width:260,height:120});
  Object.defineProperties(panel,{offsetWidth:{value:260},offsetHeight:{value:120}});
  let anchor={left:800,right:1000,top:700,bottom:728};
  pill.getBoundingClientRect=()=>anchor;
  for(const [width,height,rect] of [[1024,768,anchor],[320,240,{left:180,right:310,top:210,bottom:238}],[320,240,{left:8,right:140,top:10,bottom:38}]]){
    w.innerWidth=width;w.innerHeight=height;anchor=rect;w.dispatchEvent(new w.Event('resize'));
    const x=parseFloat(panel.style.left),y=parseFloat(panel.style.top);
    assert.ok(x>=8&&x+260<=width-8,'reasoning popup stays within horizontal viewport');
    assert.ok(y>=8&&y+120<=height-8,'reasoning popup flips/clamps within vertical viewport');
  }
  const stablePosition=[panel.style.left,panel.style.top];
  anchor={left:anchor.left+4,right:anchor.right+4,top:anchor.top+2,bottom:anchor.bottom+2};
  panel.getBoundingClientRect=()=>({width:254,height:116});
  trigger.querySelector('.model_triggerEffort').textContent='Low';await settle();
  assert.deepEqual([panel.style.left,panel.style.top],stablePosition,'label/pending refresh and paint animation do not move an open popup');
  d.removeEventListener('click',nativeOutside);
  const trackStyle=env.dom.window.getComputedStyle(panel.querySelector('.codsh-effort-track'));
  const thumbStyle=env.dom.window.getComputedStyle(panel.querySelector('.codsh-effort-thumb'));
  assert.ok(parseFloat(trackStyle.height)<parseFloat(thumbStyle.height),'thumb covers the thinner track end caps');
  assert.equal(thumbStyle.width,thumbStyle.height);
  assert.equal(parseFloat(thumbStyle.top),(parseFloat(trackStyle.height)-parseFloat(thumbStyle.height))/2,'thumb and track remain vertically centered');
  assert.equal(trackStyle.borderTopWidth,'0px');
  assert.equal(thumbStyle.boxShadow,'none');
  assert.equal(panel.querySelector('.codsh-effort-track').hasAttribute('data-at-minimum'),true);
  const range=panel.querySelector('input');range.value='1';range.dispatchEvent(new env.dom.window.Event('change'));await settle();assert.equal(selected,1);
  assert.equal(panel.querySelector('.codsh-effort-track').style.getPropertyValue('--ratio'),'1');
  assert.equal(panel.querySelector('.codsh-effort-track').hasAttribute('data-at-minimum'),false);
  range.getBoundingClientRect=()=>({left:0,width:232});
  range.dispatchEvent(new env.dom.window.MouseEvent('pointerdown',{button:0,clientX:210,cancelable:true}));
  range.dispatchEvent(new env.dom.window.MouseEvent('pointermove',{clientX:110}));
  assert.equal(selected,1,'drag previews without committing native mode');
  assert.equal(range.value,'0.47');
  assert.ok(panel.querySelector('.codsh-effort-track').hasAttribute('data-dragging'));
  range.dispatchEvent(new env.dom.window.MouseEvent('pointerup',{clientX:110}));await settle();
  assert.equal(selected,0);assert.equal(panel.querySelector('.codsh-effort-track').hasAttribute('data-dragging'),false);
  assert.equal(panel.querySelector('.codsh-effort-reset'),null);assert.equal(d.querySelector('.codsh-combined-bolt,.codsh-effort-bolt'),null);
  panel.querySelector('.codsh-effort-title').click();for(let i=0;i<4;i++)await settle();
  assert.equal(d.querySelector('.codsh-effort-control'),null);assert.ok(d.querySelector('#unified-menu .model_groups'));
  assert.equal(d.querySelector('#unified-menu').hasAttribute('data-codsh-effort-bridge'),false);
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('#unified-menu')).opacity,'');
  env.dispose();assert.notEqual(env.dom.window.getComputedStyle(trigger).display,'none');env.dom.window.close();
});

test('a retained effort label without native effort choices opens the model catalog visibly',async()=>{
  for(const direct of [false,true]){
    const env=setup(),d=env.document;
    d.body.insertAdjacentHTML('beforeend','<div><button id="retained-native" aria-haspopup="menu" aria-expanded="false"><svg class="model_triggerIcon"></svg><span class="model_triggerLabel">Model</span><span class="model_triggerEffort">High</span></button></div>');
    const trigger=d.getElementById('retained-native');
    trigger.onclick=()=>{
      trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','retained-menu');
      const menu=d.createElement('div');menu.id='retained-menu';menu.setAttribute('role','menu');
      const catalog=()=>{menu.setAttribute('role','group');menu.innerHTML='<div class="model_groups" role="menu"><button role="menuitemradio">Model</button></div>';};
      if(direct)catalog();else{const cell=d.createElement('button');cell.className='model_cell';cell.textContent='模型';cell.onclick=catalog;menu.append(cell);}
      d.body.append(menu);
    };
    await settle();d.querySelector('.codsh-reasoning-trigger').click();await settle();
    assert.ok(d.querySelector('#retained-menu [role="menuitemradio"]'));
    assert.equal(d.querySelector('[data-codsh-effort-bridge],[data-codsh-model-root],.codsh-effort-control'),null);
    trigger.querySelector('.model_triggerEffort').remove();await settle();
    assert.equal(d.querySelector('.codsh-reasoning-trigger'),null);
    assert.equal(trigger.hasAttribute('data-codsh-split-model'),false);
    assert.notEqual(env.dom.window.getComputedStyle(trigger).opacity,'0');
    env.dispose();env.dom.window.close();
  }
});

test('wallpaper styles clear the plugin sticky header paint layer only with a background',async()=>{
  const env=setup(),d=env.document;
  // This is the native manager's paint layer, including multiple module classes.
  d.body.insertAdjacentHTML('beforeend','<div class="plugins_pageBar extra" data-natural><header class="plugins_pageHead"><h1>插件</h1></header></div>');
  const rules=Array.from(d.querySelector('[data-codsh-style]').sheet.cssRules).filter(rule=>rule.selectorText?.includes('_pageBar')&&rule.selectorText.includes('::before'));
  assert.equal(rules.length,1);
  const rule=rules[0];assert.equal(rule.style.getPropertyValue('background'),'transparent');
  assert.equal(rule.style.getPropertyPriority('background'),'important');
  const target=rule.selectorText.replaceAll('::before','');
  assert.equal(d.querySelector(target),null,'plain mode retains the native opaque heading');
  for(const attribute of ['data-codsh-background','data-codsh-palette']){
    d.documentElement.setAttribute(attribute,'forest');assert.ok(d.querySelector(target));d.documentElement.removeAttribute(attribute);
  }
  for(const attribute of ['data-we-wallpaper','data-we-glass-page']){
    d.body.setAttribute(attribute,'');assert.ok(d.querySelector(target));d.body.removeAttribute(attribute);
  }
  env.dispose();env.dom.window.close();
});

test('settings typography covers account, plugin and preset cards while preserving code fonts',async()=>{
  const env=setup(),d=env.document;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="_wrap_fixture_1"><input class="_input_fixture_25" placeholder="默认"></div><section class="settings_options"><span class="models_modelCatalogTitle">模型目录</span><span class="models_providerName">提供方</span><button id="settings-action"><span>应用</span><span class="card_cardDesc">说明文字</span></button><input id="standalone-field" type="text"></section><span class="account_amount">¥100</span><span class="general_title">网页链接默认打开方式</span><div class="shortcuts_settingTitle extra">快捷键</div><p class="shortcuts_settingDescription">查看和编辑当前可用的快捷键和输入操作</p><span class="plugin_cardTitle extra">工具</span><span class="preset_cardName">标准模式</span><p class="preset_cardDesc">说明</p><code><span id="code-font">const x=1</span></code></div>');
  await settle();
  for(const node of d.querySelectorAll('.account_amount,.general_title,.shortcuts_settingTitle,.plugin_cardTitle,.preset_cardName,.models_modelCatalogTitle,.models_providerName,#settings-action>span:first-child')){
    const style=env.dom.window.getComputedStyle(node);assert.equal(style.fontWeight,'600');assert.equal(style.fontFamily,'var(--codsh-ui-font)');if(!node.matches('.models_modelCatalogTitle,.models_providerName,#settings-action>span'))assert.equal(style.color,'var(--codsh-title)');
  }
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.preset_cardDesc')).fontWeight,'400');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.shortcuts_settingDescription')).fontWeight,'400');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('#settings-action .card_cardDesc')).fontWeight,'400');
  d.querySelector('#standalone-field').focus();
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('#standalone-field')).outline,'none');
  const fieldStyle=env.dom.window.getComputedStyle(d.querySelector('._input_fixture_25'));
  assert.equal(fieldStyle.backgroundColor,'rgba(0, 0, 0, 0)');
  assert.equal(fieldStyle.borderRadius,'0');
  assert.equal(fieldStyle.outline,'none');
  const fontRule=Array.from(d.querySelector('[data-codsh-style]').sheet.cssRules).find(rule=>rule.style?.getPropertyPriority('font-family')==='important');
  assert.ok(fontRule);assert.equal(d.querySelector('#code-font').matches(fontRule.selectorText),false);
  env.dispose();env.dom.window.close();
});

test('appearance presets persist, native mode delegates, remounts recover and disable restores the native controls',async()=>{
  const env=setup(),d=env.document;let preference='dark';const modes=[];
  env.context.theme.getTheme=()=>({preference});env.context.theme.setTheme=id=>{preference=id;modes.push(id);};
  const mount=()=>d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow extra"><button aria-pressed="false">浅色</button><button aria-pressed="true">深色</button><button aria-pressed="false">跟随系统</button></div></div>');
  mount();
  d.body.insertAdjacentHTML('beforeend','<section class="schedule_page extra"><header class="schedule_pageHeading"><h1>自动化任务</h1></header><button class="schedule_filterTab">全部</button><aside class="schedule_detail"></aside></section>');
  await settle();assert.ok(d.querySelector('.schedule_page').hasAttribute('data-codsh-automation'));
  assert.equal(d.querySelectorAll('.codsh-background-grid button').length,9);
  assert.equal(d.querySelector('[data-background="none"]').textContent,'默认');
  assert.equal(d.querySelector('[data-background="custom"]'),null);
  assert.ok(d.querySelector('.codsh-background-upload'));
  const mode=d.querySelector('.codsh-appearance-trigger');assert.equal(mode.value,'dark');
  mode.click();d.querySelector('.codsh-appearance-menu [value="light"]').click();assert.deepEqual(modes,['light']);
  d.querySelector('[data-background="ocean"]').click();await settle();
  assert.equal(env.dom.window.localStorage.getItem('codsh.background'),'ocean');assert.ok(d.documentElement.hasAttribute('data-codsh-background'));
  const oceanSidebar=env.dom.window.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar');assert.match(oceanSidebar,/207/);
  d.querySelector('[data-background="latte"]').click();await settle();
  assert.notEqual(env.dom.window.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar'),oceanSidebar);
  d.body.insertAdjacentHTML('beforeend','<div class="conversation_composerSeat"><div data-composer-card></div></div>');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.conversation_composerSeat')).backgroundColor,'rgba(0, 0, 0, 0)');
  d.querySelector('[data-background="ocean"]').click();await settle();
  d.body.insertAdjacentHTML('beforeend','<div class="layout_frame"><main class="layout_centerCol"><div class="conversation_root" data-phase="hero"></div></main></div>');
  const wallpaperRules=Array.from(d.querySelector('[data-codsh-style]').sheet.cssRules).filter(rule=>rule.style?.getPropertyValue('background-image').includes('var(--codsh-background-image)'));
  for(const surface of d.querySelectorAll('.layout_centerCol,[data-shortcut-modal="settings"]')){
    assert.ok(wallpaperRules.some(rule=>surface.matches(rule.selectorText)),'wallpaper reaches each opaque native surface');
  }
  assert.equal(wallpaperRules.some(rule=>d.querySelector('.conversation_root').matches(rule.selectorText)),false,'animated conversation never paints another wallpaper');
  d.querySelector('.conversation_root').insertAdjacentHTML('beforeend','<div class="trajectory_root"><div data-trajectory-scroll></div></div>');await settle();
  assert.ok(d.querySelector('.trajectory_root').hasAttribute('data-codsh-trajectory'));
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.trajectory_root')).backgroundColor,'rgba(0, 0, 0, 0)');
  assert.equal(d.querySelector('[data-background="ocean"]').getAttribute('aria-pressed'),'true');
  assert.match(d.querySelector('[data-codsh-background=""]').textContent,/data:image\/webp;base64/);
  d.querySelector('[data-shortcut-modal="settings"]').remove();mount();await settle();
  assert.equal(d.querySelectorAll('.codsh-appearance').length,1);assert.equal(d.querySelector('[data-background="ocean"]').getAttribute('aria-pressed'),'true');
  d.querySelector('[data-background="none"]').click();assert.equal(d.documentElement.hasAttribute('data-codsh-background'),false);
  env.dispose();assert.equal(d.querySelector('.codsh-appearance'),null);assert.equal(d.querySelector('[data-codsh-native-appearance]'),null);assert.equal(d.querySelector('style[data-codsh-background]'),null);
  env.dom.window.close();
});

test('appearance dropdown shares menu styling, supports keyboard navigation and closes cleanly',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  let preference='system';const changes=[];
  env.context.theme.getTheme=()=>({preference});
  env.context.theme.setTheme=value=>{preference=value;changes.push(value);};
  const mount=()=>d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"><button aria-pressed="true">跟随系统</button></div></div>');
  mount();await settle();
  const trigger=d.querySelector('.codsh-appearance-trigger');
  assert.equal(d.querySelector('.codsh-appearance select'),null);
  assert.equal(trigger.textContent,'跟随系统');
  Object.defineProperty(w,'innerWidth',{value:640,writable:true});Object.defineProperty(w,'innerHeight',{value:520,writable:true});
  trigger.getBoundingClientRect=()=>({left:560,right:688,top:450,bottom:482,width:128,height:32});
  trigger.click();
  let menu=d.querySelector('.codsh-appearance-menu');
  assert.equal(menu.parentElement,d.body,'popup is outside the scrolling settings container');
  assert.equal(menu.dataset.codshSurface,'menu');
  assert.equal(w.getComputedStyle(menu).borderRadius,'14px','same shared surface rule as other dropdowns');
  assert.equal(trigger.getAttribute('aria-controls'),menu.id);
  assert.equal(trigger.getAttribute('aria-expanded'),'true');
  assert.equal(d.activeElement.value,'system');
  assert.equal(menu.querySelector('[aria-checked="true"]').value,'system');
  assert.ok(parseFloat(menu.style.left)+parseFloat(menu.style.width)<=632,'popup stays inside the right viewport edge');
  assert.ok(parseFloat(menu.style.top)<450,'popup opens above when there is no space below');
  const key=value=>d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
  key('ArrowDown');assert.equal(d.activeElement.value,'light');assert.deepEqual(changes,[]);
  key('End');assert.equal(d.activeElement.value,'system');key('Home');assert.equal(d.activeElement.value,'light');
  d.activeElement.click();await settle();
  assert.deepEqual(changes,['light']);assert.equal(trigger.textContent,'浅色');assert.equal(d.activeElement,trigger);
  assert.equal(d.querySelector('.codsh-appearance-menu'),null);
  trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));
  assert.equal(d.activeElement.value,'system');key('Escape');
  assert.equal(d.querySelector('.codsh-appearance-menu'),null);assert.equal(d.activeElement,trigger);
  assert.equal(trigger.getAttribute('aria-expanded'),'false');assert.equal(trigger.hasAttribute('aria-controls'),false);
  trigger.click();preference='dark';d.body.setAttribute('data-ds-dark-theme','');await settle();
  assert.equal(trigger.textContent,'深色');
  assert.equal(d.querySelector('.codsh-appearance-menu [aria-checked="true"]').value,'dark');
  d.body.dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));assert.equal(d.querySelector('.codsh-appearance-menu'),null);
  trigger.click();key('Tab');assert.equal(d.querySelector('.codsh-appearance-menu'),null);
  trigger.click();d.querySelector('[data-shortcut-modal="settings"]').dispatchEvent(new w.Event('scroll'));assert.equal(d.querySelector('.codsh-appearance-menu'),null);
  trigger.click();env.context.theme.setTheme=()=>{throw Error('主题保存失败');};
  d.querySelector('.codsh-appearance-menu [value="light"]').click();
  assert.equal(d.querySelector('.codsh-background-status').textContent,'主题保存失败');assert.equal(trigger.value,'dark');
  d.querySelector('[data-shortcut-modal="settings"]').remove();await settle();assert.equal(d.querySelector('.codsh-appearance-menu'),null);
  mount();await settle();d.querySelector('.codsh-appearance-trigger').click();
  env.dispose();assert.equal(d.querySelector('.codsh-appearance-menu'),null);assert.equal(d.querySelector('.codsh-appearance-trigger'),null);
  w.close();
});

test('font choices and custom families persist, survive settings remounts and restore on disable',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  const mount=()=>d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');
  mount();await settle();
  const choose=id=>{d.querySelector('.codsh-font-trigger').click();d.querySelector(`.codsh-appearance-menu [value="${id}"]`).click();};
  choose('KaiTi');await settle();
  assert.equal(d.querySelector('.codsh-font-trigger').textContent,'楷体');
  assert.equal(d.documentElement.hasAttribute('data-codsh-font'),true);
  assert.match(d.querySelector('[data-codsh-typography]').textContent,/--codsh-ui-font:"KaiTi",var\(--codsh-default-ui-font\)!important/);
  assert.equal(JSON.parse(w.localStorage.getItem('codsh.typography')).font,'KaiTi');
  choose('custom');
  const custom=d.querySelector('.codsh-font-custom'),input=custom.querySelector('input');
  assert.equal(custom.hidden,false);
  input.value='任意字体; color:red';custom.querySelector('button').click();await settle();
  assert.equal(input.getAttribute('aria-invalid'),'true');assert.doesNotMatch(d.querySelector('[data-codsh-typography]').textContent,/color:red/);
  input.focus();input.value='霞鹜文楷';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await settle();
  assert.match(d.querySelector('[data-codsh-typography]').textContent,/"霞鹜文楷"/);
  const stored=w.localStorage.getItem('codsh.typography');
  d.querySelector('[data-shortcut-modal="settings"]').remove();await settle();
  mount();await settle();
  assert.equal(d.querySelectorAll('.codsh-typography').length,1);
  assert.equal(d.querySelector('.codsh-font-custom input').value,'霞鹜文楷');
  assert.equal(d.querySelector('.codsh-font-trigger').textContent,'自定义字体');
  env.dispose();assert.equal(d.querySelector('[data-codsh-typography]'),null);assert.equal(d.documentElement.hasAttribute('data-codsh-font'),false);w.close();
  const restored=setup(window=>window.localStorage.setItem('codsh.typography',stored));
  restored.document.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');await settle();
  assert.match(restored.document.querySelector('[data-codsh-typography]').textContent,/"霞鹜文楷"/);
  restored.document.querySelector('.codsh-typography-reset').click();await settle();
  assert.equal(restored.dom.window.localStorage.getItem('codsh.typography'),null);
  assert.equal(restored.document.querySelector('[data-codsh-typography]').textContent,'');
  assert.equal(restored.document.querySelector('.codsh-font-trigger').textContent,'默认字体');
  restored.dispose();restored.dom.window.close();
});

test('expanded font choices support name search, empty results and keyboard selection in the shared popup',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');await settle();
  const trigger=d.querySelector('.codsh-font-trigger');trigger.click();
  const menu=d.querySelector('.codsh-font-menu'),search=menu.querySelector('input');
  const options=()=>Array.from(menu.querySelectorAll('[role="menuitemradio"]')).filter(option=>!option.hidden);
  const filter=value=>{search.value=value;search.dispatchEvent(new w.Event('input',{bubbles:true}));};
  const key=value=>d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
  assert.equal(menu.querySelectorAll('[role="menuitemradio"]').length,54);
  assert.equal(d.activeElement,search);assert.equal(menu.dataset.codshSurface,'menu');assert.equal(menu.style.maxHeight,'360px');
  assert.equal(w.getComputedStyle(menu).borderRadius,'14px');
  menu.querySelector('.codsh-font-options').scrollTop=180;
  filter('  wenkai  ');assert.deepEqual(options().map(option=>option.value),['LXGW WenKai','LXGW WenKai Screen']);
  assert.equal(menu.querySelector('.codsh-font-options').scrollTop,0,'a new search starts at the top of its results');
  assert.equal(key('Home'),true,'Home edits the search field instead of navigating options');assert.equal(d.activeElement,search);
  key('ArrowUp');assert.equal(d.activeElement.value,'LXGW WenKai Screen');key('ArrowDown');assert.equal(d.activeElement.value,'LXGW WenKai');
  search.focus();filter('不存在的字体 123');assert.equal(options().length,0);assert.equal(menu.querySelector('.codsh-font-empty').hidden,false);
  assert.equal(w.getComputedStyle(menu.querySelector('[value="SimSun"]')).display,'none');
  key('ArrowDown');assert.equal(d.activeElement,search);key('Escape');assert.equal(menu.isConnected,false);assert.equal(d.activeElement,trigger);
  trigger.click();const nextSearch=d.querySelector('.codsh-font-search');nextSearch.value='思源宋体';nextSearch.dispatchEvent(new w.Event('input',{bubbles:true}));key('Enter');await settle();
  assert.equal(JSON.parse(w.localStorage.getItem('codsh.typography')).font,'Source Han Serif SC');
  assert.equal(d.querySelector('.codsh-font-menu'),null);assert.equal(d.activeElement,trigger);
  env.dispose();w.close();
});

test('installed fonts load lazily, merge safely without losing search, and persist even while the host is offline',async()=>{
  let resolveFonts;const calls=[];
  const env=setup(window=>{window.fetch=(url,options)=>{calls.push({url,options});return new Promise(resolve=>{resolveFonts=resolve;});};});
  const d=env.document,w=env.dom.window;
  const mount=()=>d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');
  mount();await settle();assert.equal(calls.length,0,'scanning does not run at startup or settings mount');
  d.querySelector('.codsh-font-trigger').click();assert.equal(calls.length,1);assert.equal(calls[0].url,'/wallpaper-engine/system-fonts');assert.equal(calls[0].options.cache,'no-store');
  assert.equal(d.querySelector('.codsh-font-scan button').disabled,true);
  const search=d.querySelector('.codsh-font-search');search.value='Acme';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  resolveFonts({ok:true,json:async()=>({ok:true,fonts:['Acme 中文','SimSun','Acme 中文','.private','x";}body{color:red}','坏\ufffd字体','',null,'default','custom']})});await settle();await settle();
  const menu=d.querySelector('.codsh-font-menu');assert.equal(d.activeElement,search);assert.equal(search.value,'Acme');
  assert.equal(menu.querySelectorAll('[value="SimSun"]').length,1);assert.equal(menu.querySelectorAll('[value^="sys:"]').length,1);
  assert.match(d.querySelector('.codsh-font-scan-status').textContent,/已读取 2 种/);
  const installed=menu.querySelector('[value="sys:Acme 中文"]');assert.equal(installed.hidden,false);installed.click();await settle();
  assert.match(d.querySelector('[data-codsh-typography]').textContent,/--codsh-ui-font:"Acme 中文"/);
  const saved=w.localStorage.getItem('codsh.typography');assert.equal(JSON.parse(saved).font,'sys:Acme 中文');
  d.querySelector('.codsh-font-trigger').click();assert.equal(calls.length,1,'reopening uses the loaded list');
  d.body.dispatchEvent(new w.Event('pointerdown',{bubbles:true}));
  w.fetch=async()=>({ok:true,json:async()=>({ok:true,fonts:[]})});
  d.querySelector('.codsh-font-scan button').click();await settle();await settle();
  assert.match(d.querySelector('.codsh-font-scan-status').textContent,/暂时无法读取/);
  d.querySelector('[data-shortcut-modal="settings"]').remove();await settle();mount();await settle();
  d.querySelector('.codsh-font-trigger').click();assert.ok(d.querySelector('.codsh-font-menu [value="sys:Acme 中文"]'),'a failed refresh retains the last successful list');
  env.dispose();w.close();
  const restored=setup(window=>{window.localStorage.setItem('codsh.typography',saved);window.fetch=async()=>{throw Error('offline');};});
  const rd=restored.document;
  assert.match(rd.querySelector('[data-codsh-typography]').textContent,/--codsh-ui-font:"Acme 中文"/,'the selected font applies before any scan');
  rd.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');await settle();
  assert.equal(rd.querySelector('.codsh-font-trigger').textContent,'Acme 中文');rd.querySelector('.codsh-font-trigger').click();await settle();
  assert.equal(rd.querySelector('.codsh-font-menu [value="sys:Acme 中文"]').getAttribute('aria-checked'),'true');
  assert.match(rd.querySelector('.codsh-font-scan-status').textContent,/暂时无法读取/);
  rd.querySelector('.codsh-typography-reset').click();await settle();assert.equal(rd.querySelector('[data-codsh-typography]').textContent,'');
  restored.dispose();restored.dom.window.close();
});

test('a pending font scan is shared and aborted when the plugin is disabled',async()=>{
  let signal,finish;let requests=0;
  const env=setup(window=>{window.fetch=(_url,options)=>{requests++;signal=options.signal;return new Promise(resolve=>{finish=resolve;});};});
  const d=env.document,w=env.dom.window;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');await settle();
  const trigger=d.querySelector('.codsh-font-trigger');trigger.click();trigger.click();trigger.click();
  assert.equal(requests,1);assert.equal(signal.aborted,false);
  env.dispose();assert.equal(signal.aborted,true);
  finish({ok:true,json:async()=>({ok:true,fonts:['Acme Late']})});await settle();
  assert.equal(d.querySelector('[data-codsh-typography]'),null);assert.equal(d.querySelector('.codsh-font-menu'),null);assert.equal(d.querySelector('.codsh-typography'),null);
  w.close();
});

test('independent light and dark text colors preserve semantic colors and code fonts',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div><pre style="font-family:monospace"><code><span id="syntax-token" style="color:rgb(140, 60, 160)">const</span></code></pre><span id="state-text" style="color:rgb(210, 20, 20)">错误</span>');
  await settle();
  const light=d.querySelector('[aria-label="浅色模式字体颜色"]'),dark=d.querySelector('[aria-label="深色模式字体颜色 HEX"]');
  light.value='#225588';light.dispatchEvent(new w.Event('input',{bubbles:true}));await settle();
  assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-text'),'#225588');
  assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-description'),'#225588cc');
  assert.equal(d.documentElement.hasAttribute('data-codsh-text-color'),true);
  dark.focus();dark.value='invalid';dark.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
  assert.equal(dark.getAttribute('aria-invalid'),'true');
  dark.value='#cde';dark.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
  assert.equal(JSON.parse(w.localStorage.getItem('codsh.typography')).dark,'#ccddee');
  d.body.setAttribute('data-ds-dark-theme','');await settle();
  assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-text'),'#ccddee');
  const sheet=d.querySelector('[data-codsh-typography]');
  assert.ok(Array.from(sheet.sheet.cssRules).filter(rule=>d.body.matches(rule.selectorText)).every(rule=>rule.style.getPropertyPriority('--dsw-alias-label-primary')==='important'));
  assert.equal(w.getComputedStyle(d.querySelector('#syntax-token')).color,'rgb(140, 60, 160)');
  assert.equal(w.getComputedStyle(d.querySelector('#state-text')).color,'rgb(210, 20, 20)');
  assert.equal(w.getComputedStyle(d.querySelector('pre')).fontFamily,'monospace');
  d.querySelector('[aria-label="深色模式字体颜色跟随主题"]').click();await settle();
  assert.equal(d.documentElement.hasAttribute('data-codsh-text-color'),false,'reset affects only the active color mode');
  assert.equal(JSON.parse(w.localStorage.getItem('codsh.typography')).light,'#225588');
  d.body.removeAttribute('data-ds-dark-theme');await settle();
  assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-text'),'#225588');
  env.dispose();assert.equal(d.documentElement.hasAttribute('data-codsh-text-color'),false);w.close();
});

test('invalid stored typography and storage failures leave the default appearance usable',async()=>{
  const env=setup(window=>window.localStorage.setItem('codsh.typography',JSON.stringify({font:'custom',customFamily:'x";}body{color:red}',light:'#bad-data',dark:'url(fake)'})));
  const d=env.document,w=env.dom.window;
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"></div></div>');await settle();
  assert.equal(d.querySelector('[data-codsh-typography]').textContent,'');
  assert.equal(d.documentElement.hasAttribute('data-codsh-font'),false);
  w.Storage.prototype.setItem=()=>{throw Error('本机存储不可用');};
  d.querySelector('.codsh-font-trigger').click();d.querySelector('.codsh-appearance-menu [value="SimSun"]').click();await settle();
  assert.equal(d.querySelector('.codsh-typography-status').textContent,'本机存储不可用');
  assert.equal(d.querySelector('[data-codsh-typography]').textContent,'');
  env.dispose();w.close();
});

test('custom background is validated, stored locally and restored on a fresh activation',async()=>{
  const env=setup(),w=env.dom.window,d=env.document;let stored;
  const revoked=[];let blobCount=0;
  w.URL.createObjectURL=blob=>{assert.ok(blob.size>0);return 'blob:http://localhost/custom-'+(++blobCount);};
  w.URL.revokeObjectURL=url=>revoked.push(url);
  w.indexedDB={open(){const request={};setTimeout(()=>{request.result={close(){},transaction(){const tx={objectStore(){return {get(){const result={result:stored};setTimeout(()=>tx.oncomplete(),0);return result;},put(value){stored=value;const result={};setTimeout(()=>tx.oncomplete(),0);return result;}};}};return tx;}};request.onsuccess();},0);return request;}};
  w.Image=class {set src(value){queueMicrotask(()=>this.onload());}};
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="theme_cubeRow"><button aria-pressed="true">浅色</button></div></div>');await settle();
  const input=d.querySelector('.codsh-appearance input[type="file"]');
  d.querySelector('[data-background="sakura"]').click();
  const themeBeforeUpload=w.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar');
  Object.defineProperty(input,'files',{configurable:true,value:[new w.File(['text'],'bad.txt',{type:'text/plain'})]});
  input.dispatchEvent(new w.Event('change'));await settle();assert.match(d.querySelector('.codsh-background-status').textContent,/请选择 PNG/);assert.equal(stored,undefined);
  Object.defineProperty(input,'files',{configurable:true,value:[new w.File(['x'.repeat(2200000)],'test.png',{type:''})]});
  input.dispatchEvent(new w.Event('change'));for(let i=0;i<12;i++)await settle();
  assert.match(stored,/^data:image\/png;base64,/);assert.equal(w.localStorage.getItem('codsh.background'),'custom');assert.ok(d.documentElement.hasAttribute('data-codsh-background'));
  assert.equal(w.localStorage.getItem('codsh.background.palette'),'sakura');
  assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar'),themeBeforeUpload);
  assert.equal(d.querySelector('[data-background="sakura"]').getAttribute('aria-pressed'),'true');
  const backgroundSheet=d.querySelector('style[data-codsh-background]');assert.match(backgroundSheet.textContent,/blob:http:\/\/localhost\/custom-/);assert.ok(backgroundSheet.textContent.length<10000,'large uploads never become oversized CSS variables');
  env.dispose();
  assert.equal(revoked.length,1);
  // Re-run the real background controller against the same device store.
  d.documentElement.setAttribute('data-codsh-theme','');
  const source=await readFile(new URL('../src/backgrounds.js',import.meta.url),'utf8');
  w.eval('const BACKGROUND_PRESETS=[];'+typographySource+source+';window.backgroundTest=createBackgrounds({theme:{}},()=>{});');
  for(let i=0;i<6;i++)await settle();
  assert.ok(d.documentElement.hasAttribute('data-codsh-background'));assert.equal(w.getComputedStyle(d.body).getPropertyValue('--codsh-sidebar'),themeBeforeUpload);w.backgroundTest.dispose();assert.equal(d.documentElement.hasAttribute('data-codsh-background'),false);w.close();
});

test('conversation toolbar keeps the native nested tablist separate from more actions',async()=>{
  const env=setup(),d=env.document;
  const root=d.createElement('div');root.className='conversation_root';
  root.innerHTML='<div class="conversation_tabs"><div class="conversation_viewTabs" role="tablist" data-conversation-tabs><button aria-selected="true">对话</button><button aria-selected="false">轨迹</button></div><div class="conversation_viewsMoreAnchor"><button class="conversation_viewsMore">...</button></div></div>';
  d.body.append(root);await settle();
  assert.equal(root.querySelectorAll('[data-conversation-tabs]').length,1);
  assert.equal(root.querySelector('.conversation_tabs').hasAttribute('data-conversation-tabs'),false);
  assert.equal(root.querySelector('[data-conversation-tabs]').getAttribute('role'),'tablist');
  const legacy=d.createElement('div');legacy.className='legacy_tabs';legacy.innerHTML='<button>对话</button><button>轨迹</button>';
  root.append(legacy);await settle();assert.ok(legacy.hasAttribute('data-conversation-tabs'));
  env.dispose();assert.ok(root.querySelector('[role="tablist"]').hasAttribute('data-conversation-tabs'));
  assert.equal(legacy.hasAttribute('data-conversation-tabs'),false);env.dom.window.close();
});

test('conversation tab content animates in both directions and cancels on disposal',async()=>{
  const env=setup(),d=env.document,animations=[];
  const root=d.createElement('div');root.className='conversation_root';root.innerHTML='<div data-conversation-tabs><button class="conversation_tab conversation_tabActive" aria-selected="true">对话</button><button class="conversation_tab" aria-selected="false">轨迹</button></div><div class="conversation_viewArea"></div>';
  root.lastElementChild.animate=(frames,options)=>{const state={frames,options,cancelled:false,cancel(){this.cancelled=true;}};animations.push(state);return state;};d.body.append(root);await settle();
  const tabs=root.querySelector('[data-conversation-tabs]');
  assert.equal(d.querySelector('.codsh-view-toggle'),null);assert.equal(tabs.hasAttribute('data-codsh-tabs-collapsed'),false);
  const select=async index=>{Array.from(tabs.children).forEach((button,i)=>button.setAttribute('aria-selected',String(i===index)));await settle();};
  assert.equal(tabs.style.getPropertyValue('--codsh-tab-count'),'2');
  await select(1);assert.equal(animations.length,1);assert.equal(animations[0].frames[0].transform,'translateX(6px)');
  assert.equal(tabs.style.getPropertyValue('--codsh-tab-index'),'1');
  await select(0);assert.equal(animations.length,2);assert.equal(animations[0].cancelled,true);assert.equal(animations[1].frames[0].transform,'translateX(-6px)');
  tabs.insertAdjacentHTML('beforeend','<button aria-selected="false">检查</button>');await settle();
  assert.equal(tabs.style.getPropertyValue('--codsh-tab-count'),'3');assert.equal(animations.length,2);
  await select(2);assert.equal(tabs.style.getPropertyValue('--codsh-tab-index'),'2');
  env.dispose();assert.equal(animations[2].cancelled,true);assert.equal(tabs.hasAttribute('style'),false);env.dom.window.close();
});

test('collapsed navigation previews close after leaving and remain open on pointer return',async()=>{
  const env=setup(),d=env.document,root=d.querySelector('[data-codsh-sidebar]');
  const frame=d.createElement('div');frame.className='layout_frame';frame.setAttribute('data-sidebar-collapsed','true');root.before(frame);frame.append(root);
  root.querySelector('[data-codsh-navigation="projects"]').click();
  assert.ok(root.hasAttribute('data-codsh-temporary-sidebar'));assert.ok(frame.hasAttribute('data-sidebar-collapsed'));
  d.body.dispatchEvent(new env.dom.window.Event('pointermove',{bubbles:true}));
  root.dispatchEvent(new env.dom.window.Event('pointermove',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,180));assert.ok(root.hasAttribute('data-codsh-temporary-sidebar'));
  d.body.dispatchEvent(new env.dom.window.Event('pointermove',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,180));assert.equal(root.hasAttribute('data-codsh-temporary-sidebar'),false);
  root.querySelector('[data-codsh-navigation="recent"]').click();assert.ok(root.hasAttribute('data-codsh-temporary-sidebar'));
  d.dispatchEvent(new env.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(root.hasAttribute('data-codsh-temporary-sidebar'),false);
  env.dispose();env.dom.window.close();
});

test('archive display toggles the native filter and recent rows without opening view options',async()=>{
  const env=setup(),d=env.document,filters=[];
  env.context.uiWorkspace.view={setArchivedFilter:filter=>filters.push(filter)};
  const header=d.querySelector('.workspace_sectionHeader');
  const native=d.createElement('button');native.setAttribute('aria-label','视图选项');header.append(native);
  env.sessions.ids.push('active','archived');env.sessions.byId.active={id:'active',title:'当前',updatedAt:2};env.sessions.byId.archived={id:'archived',title:'归档',updatedAt:1};
  env.workspaces.archivedSessionIds=['archived'];for(const listener of env.workspaceListeners)listener();await settle();
  const toggle=d.querySelector('.codsh-archive-toggle');assert.equal(toggle.getAttribute('aria-pressed'),'false');
  assert.equal(env.dom.window.getComputedStyle(native).display,'none');assert.equal(d.querySelector('.codsh-session[data-session-id="archived"]'),null);
  toggle.click();await settle();assert.equal(filters.at(-1),'show');assert.equal(toggle.getAttribute('aria-pressed'),'true');assert.ok(d.querySelector('.codsh-session[data-session-id="archived"]'));
  toggle.click();await settle();assert.equal(filters.at(-1),'default');assert.equal(d.querySelector('.codsh-session[data-session-id="archived"]'),null);
  env.dispose();assert.equal(d.querySelector('.codsh-archive-toggle'),null);assert.equal(native.hasAttribute('data-codsh-native-view-options'),false);env.dom.window.close();
});

test('native composer statistics wrap without losing figures, interactions or remounted nodes',async()=>{
  const env=setup(),d=env.document;
  const dock=d.createElement('div');dock.className='input_dock extra';
  dock.innerHTML='<div data-composer-stats><span class="stats_anchor extra"><button class="stats_pill"><span class="stats_label extra">7.7K tok · 缓存命中 97%</span></button></span><span>1 轮 1 步 · 200 tok/s</span></div><button data-context-meter>1%</button>';
  d.querySelector('[data-composer-seat]').append(dock);let clicks=0;dock.querySelector('.stats_pill').onclick=()=>clicks++;
  await settle();
  const computed=node=>env.dom.window.getComputedStyle(node);
  assert.equal(computed(dock).flexWrap,'wrap');
  assert.equal(computed(dock.querySelector('[data-composer-stats]')).flexWrap,'wrap');
  assert.equal(computed(dock.querySelector('.stats_label')).overflow,'visible');
  assert.equal(computed(dock.querySelector('.stats_pill')).whiteSpace,'normal');
  dock.querySelector('.stats_pill').click();assert.equal(clicks,1);
  const replacement=dock.firstElementChild.cloneNode(true);dock.firstElementChild.replaceWith(replacement);await settle();
  assert.equal(computed(replacement).flexWrap,'wrap');assert.match(replacement.textContent,/缓存命中 97%/);
  assert.equal(dock.querySelector('[data-context-meter]').textContent,'1%');
  env.dispose();assert.equal(computed(replacement).flexWrap,'');assert.match(replacement.textContent,/7.7K tok/);env.dom.window.close();
});
test('header search filters projects and sessions, opens results and restores focus on Escape',async()=>{
  const env=setup(),d=env.document;let projectOpened;
  env.context.uiWorkspace.openWorkspace=async id=>{projectOpened=id;};
  env.workspaces.items=[{workspaceId:'project',title:'测试项目',sessionIds:['s']}];env.sessions.ids=['s'];env.sessions.byId.s={id:'s',title:'修复输入框',updatedAt:1};
  const trigger=d.querySelector('.codsh-search-button');trigger.click();
  const input=d.querySelector('.codsh-search-card input');assert.equal(d.activeElement,input);
  input.value='输入框';input.dispatchEvent(new env.dom.window.Event('input'));assert.equal(d.querySelectorAll('.codsh-search-results button').length,1);
  input.dispatchEvent(new env.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await settle();assert.equal(env.opened[0],'s');assert.equal(d.querySelector('.codsh-search-mask'),null);
  trigger.click();d.querySelector('.codsh-search-results button').click();await settle();assert.equal(projectOpened,'project');
  trigger.click();d.querySelector('.codsh-search-card input').dispatchEvent(new env.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(d.activeElement,trigger);
  env.dispose();assert.equal(d.querySelector('.codsh-search-button'),null);env.dom.window.close();
});
test('project deletion waits for the second confirmation and cancellation sends no request',async()=>{
  const env=setup(),d=env.document;let deleted=0;
  env.context.remote.codshActions.deleteProject=async request=>{assert.equal(request.workspaceId,'project');assert.equal(request.confirm,true);deleted++;return {ok:true};};env.context.uiWorkspace.startSession=()=>{};
  env.workspaces.items=[{workspaceId:'project',title:'项目',path:'C:/project'}];for(const fn of env.workspaceListeners)fn();
  const open=()=>{d.querySelector('[data-row-key="workspace:project"] .codsh-row-menu').click();Array.from(d.querySelectorAll('.codsh-actions-menu button')).find(button=>button.textContent==='永久删除项目').click();};
  open();assert.equal(deleted,0);assert.match(d.querySelector('.codsh-action-dialog').textContent,/全部会话/);d.querySelector('.codsh-action-dialog button[type="button"]').click();assert.equal(deleted,0);
  open();d.querySelector('.codsh-action-dialog').dispatchEvent(new env.dom.window.Event('submit',{cancelable:true}));await settle();assert.equal(deleted,1);env.dispose();env.dom.window.close();
});
test('appearance changes preserve skin priority and restore controls removed by host rerenders',async()=>{
  const env=setup(),d=env.document;
  const title=d.querySelector('.codsh-hero-title'),rail=d.querySelector('.codsh-rail-tools'),recent=d.querySelector('.codsh-recent');
  for(const dark of [true,false,true,false]){
    d.body.toggleAttribute('data-ds-dark-theme',dark);
    d.documentElement.style.colorScheme=dark?'dark':'light';
    const native=d.createElement('style');native.textContent='body {background:white}';d.head.append(native);
    title.remove();rail.remove();recent.remove();d.documentElement.removeAttribute('data-codsh-theme');
    await settle();
    const bodyStyle=env.dom.window.getComputedStyle(d.body);
    if(!dark){
      assert.equal(bodyStyle.getPropertyValue('--codsh-base').trim(),'#ffffff');
      assert.equal(bodyStyle.getPropertyValue('--codsh-text').trim(),'#202124');
      assert.equal(bodyStyle.getPropertyValue('--codsh-tone-252525').trim(),'#ffffff');
    }else{
      assert.equal(bodyStyle.getPropertyValue('--codsh-base').trim(),'');
    }
    assert.equal(d.documentElement.style.colorScheme,dark?'dark':'light');
    assert.ok(d.documentElement.hasAttribute('data-codsh-theme'));
    assert.equal(d.head.querySelectorAll('style')[d.head.querySelectorAll('style').length-1].hasAttribute('data-codsh-style'),true);
    assert.ok(title.isConnected&&rail.isConnected&&recent.isConnected);
    assert.equal(d.body.hasAttribute('data-ds-dark-theme'),dark);
    native.remove();
  }
  env.dispose();assert.equal(d.querySelector('[data-codsh-style]'),null);env.dom.window.close();
});
test('whale clicks restart the gentle shake and respect reduced motion and disposal',()=>{
  const env=setup(),whale=env.document.querySelector('.Hqq-bq_fishHitbox');
  const animations=[];let cancelled=0;
  whale.animate=(frames,options)=>{assert.equal(frames[0].transform,frames.at(-1).transform);assert.equal(options.duration,520);const animation={cancel(){cancelled++;}};animations.push(animation);return animation;};
  whale.querySelector('svg').dispatchEvent(new env.dom.window.MouseEvent('click',{bubbles:true}));
  whale.click();assert.equal(animations.length,2);assert.equal(cancelled,1);
  env.dom.window.matchMedia=()=>({matches:true});whale.click();assert.equal(animations.length,2);
  env.dispose();assert.equal(cancelled,2);
  env.dom.window.matchMedia=()=>({matches:false});whale.click();assert.equal(animations.length,2);
  env.dom.window.close();
});
test('session menus rename and pin without a folder action, and require confirmation before permanent deletion',async()=>{
  const env=setup(),d=env.document;
  let started=0;env.context.uiWorkspace.startSession=()=>started++;
  env.sessions.ids=['s'];env.sessions.byId.s={id:'s',title:'会话',cwd:'C:\\project',updatedAt:1,retainedBy:{mainView:1}};
  env.context.workspaces.pinSession=async id=>{env.workspaces.pinnedSessionIds=[id];for(const fn of env.workspaceListeners)fn();};
  env.context.workspaces.unpinSession=async()=>{};
  for(const fn of env.sessionListeners)fn();await settle();
  const open=()=>{d.querySelector('.codsh-session-container .codsh-row-menu').click();};
  const choose=label=>Array.from(d.querySelectorAll('.codsh-actions-menu button')).find(button=>button.textContent===label).click();
  open();choose('重命名');d.querySelector('.codsh-action-dialog input').value='新名称';d.querySelector('.codsh-action-dialog').dispatchEvent(new env.dom.window.Event('submit',{cancelable:true}));await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(env.calls[0])),['rename',{sessionId:'s',title:'新名称'}]);
  open();choose('置顶');await settle();assert.equal(d.querySelector('.codsh-session').dataset.codshPinned,'true');
  open();assert.equal(Array.from(d.querySelectorAll('.codsh-actions-menu button')).some(button=>button.textContent==='在资源管理器中打开'),false);
  open();choose('永久删除会话');assert.equal(env.calls.length,1);assert.match(d.querySelector('.codsh-action-dialog').textContent,/无法恢复/);
  d.querySelector('.codsh-action-dialog').dispatchEvent(new env.dom.window.Event('submit',{cancelable:true}));await settle();assert.deepEqual(JSON.parse(JSON.stringify(env.calls[1])),['delete',{sessionId:'s',confirm:true}]);
  assert.equal(started,1);assert.equal(d.querySelector('.codsh-action-dialog'),null);
  env.dispose();assert.equal(d.querySelector('.codsh-row-menu'),null);env.dom.window.close();
});
test('project menus rename through Harness and persist project pins',async()=>{
  const env=setup(),d=env.document;let renamed;
  env.workspaces.items=[{workspaceId:'project',title:'项目',path:'C:\\project'}];
  env.context.workspaces.rename=async(id,title)=>{renamed=[id,title];};
  for(const fn of env.workspaceListeners)fn();
  const row=d.querySelector('[data-row-key="workspace:project"]');
  row.querySelector('.codsh-row-menu').click();Array.from(d.querySelectorAll('.codsh-actions-menu button')).find(button=>button.textContent==='在资源管理器中打开').click();await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(env.opened[0])),{path:'C:\\project'});
  row.querySelector('.codsh-row-menu').click();d.querySelector('.codsh-actions-menu button').click();
  d.querySelector('.codsh-action-dialog input').value='新项目';d.querySelector('.codsh-action-dialog').dispatchEvent(new env.dom.window.Event('submit',{cancelable:true}));await settle();assert.deepEqual(renamed,['project','新项目']);
  row.querySelector('.codsh-row-menu').click();Array.from(d.querySelectorAll('.codsh-actions-menu button')).find(button=>button.textContent==='置顶').click();await settle();
  assert.equal(row.dataset.codshProjectPinned,'true');assert.deepEqual(JSON.parse(env.dom.window.localStorage.getItem('codsh.project-pins')),['project']);
  env.dispose();assert.equal(row.getAttribute('data-codsh-project-pinned'),null);env.dom.window.close();
});
test('hero project opens its directory and refreshes the target after switching projects',async()=>{
  const env=setup(),d=env.document;
  env.workspaces.items=[{workspaceId:'a',title:'Codsh',path:'C:\\projects\\Codsh'},{workspaceId:'b',title:'Downloads',path:'C:\\Users\\Downloads'}];
  for(const listener of env.workspaceListeners)listener();
  d.querySelector('.codsh-project-folder').click();await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(env.opened)),[{path:'C:\\projects\\Codsh'}]);
  d.querySelector('.Hqq-bq_workspaceLabel').textContent='Downloads';await settle();
  d.querySelector('.codsh-project-folder').click();await settle();
  assert.equal(env.opened[1].path,'C:\\Users\\Downloads');
  env.workspaces.items.push({workspaceId:'c',title:'Downloads',path:'D:\\Downloads'});
  for(const listener of env.workspaceListeners)listener();
  assert.equal(d.querySelector('.codsh-project-folder').disabled,true);
  env.dispose();assert.equal(d.querySelector('.codsh-hero-title'),null);env.dom.window.close();
});
test('model and effort menus are styled across portal remounts without changing selections',async()=>{
  const env=setup(),d=env.document;
  d.body.insertAdjacentHTML('beforeend','<button aria-haspopup="menu" aria-expanded="false"><svg class="m_triggerIcon"></svg><span class="m_triggerLabel">DeepSeek</span><span class="m_triggerEffort">High</span></button>');
  await settle();
  const trigger=d.querySelector('[data-codsh-model-trigger]');
  assert.ok(trigger);
  trigger.setAttribute('aria-controls','model-menu');trigger.setAttribute('aria-expanded','true');
  d.body.insertAdjacentHTML('beforeend','<div id="model-menu" role="menu"><button class="m_cell">模型</button><button class="m_cell">推理模式</button></div>');
  await settle();assert.ok(d.querySelector('#model-menu[data-codsh-model-menu]'));
  d.getElementById('model-menu').remove();
  d.body.insertAdjacentHTML('beforeend','<div id="model-menu" role="menu"><button class="m_option m_selected" role="menuitemradio" aria-checked="true">High</button></div>');
  await settle();
  assert.ok(d.querySelector('#model-menu[data-codsh-model-menu]'));
  const selected=d.querySelector('[aria-checked="true"]');
  let clicks=0;selected.addEventListener('click',()=>clicks++);selected.click();assert.equal(clicks,1);
  env.dispose();assert.equal(d.querySelector('[data-codsh-model-menu]'),null);
  assert.equal(selected.getAttribute('aria-checked'),'true');env.dom.window.close();
});
test('loader activation keeps native composer and whale, and delegates home to the real button',()=>{
  const env=setup(),d=env.document;
  assert.ok(d.querySelector('[data-codsh-sidebar]'));
  assert.equal(d.querySelector('[data-codsh-title]').dataset.codshTitle,'我们应该在 Codsh 中做些什么？');
  assert.equal(d.querySelector('[contenteditable]').textContent,'草稿');
  assert.ok(d.querySelector('[data-native-whale]'));
  let clicks=0;
  d.querySelector('.abc_newSession').addEventListener('click',()=>clicks++);
  d.querySelector('.codsh-home').click();
  assert.equal(clicks,1);
  for(const pair of Object.values(env.tokens)) {assert.equal(typeof pair.light,'string');assert.equal(typeof pair.dark,'string');}
  assert.equal(env.tokens['--dsw-alias-bg-base'].light,'#ffffff');
  assert.equal(env.tokens['--dsw-alias-bg-base'].dark,'#181818');
  env.dispose();env.dom.window.close();
});
test('workspace changes and React remounts update without retaining the old title',async()=>{
  const env=setup(),d=env.document;
  d.querySelector('.Hqq-bq_workspaceLabel').textContent='另一个项目';
  await settle();
  assert.equal(d.querySelector('[data-codsh-title]').dataset.codshTitle,'我们应该在 另一个项目 中做些什么？');
  d.querySelector('.Hqq-bq_workspaceLabel').textContent='选择工作区';await settle();
  assert.equal(d.querySelector('[data-codsh-title]').dataset.codshTitle,'我们应该做些什么？');
  const sidebar=d.querySelector('[data-codsh-sidebar]');
  sidebar.remove();
  d.body.insertAdjacentHTML('beforeend','<div class="new_root"><div class="new_logoRow"></div><button class="new_newSession"></button></div>');
  await settle();
  assert.ok(d.querySelector('.new_root[data-codsh-sidebar] .codsh-home'));
  env.dispose();env.dom.window.close();
});
test('disable removes observers, tokens, style and injected UI; original content survives',async()=>{
  const env=setup(),d=env.document;
  env.dispose();
  assert.equal(env.tokenDispose,1);
  assert.equal(d.querySelector('[data-codsh-style]'),null);
  assert.equal(d.querySelector('[data-codsh-theme]'),null);
  assert.equal(d.querySelector('[data-codsh-title]'),null);
  assert.equal(d.querySelector('.codsh-home'),null);
  assert.equal(d.querySelector('.codsh-recent'),null);
  assert.equal(env.sessionListeners.size,0);
  assert.equal(env.workspaceListeners.size,0);
  assert.equal(d.querySelector('.Hqq-bq_titleGroup').textContent,'探索未至之境预览版');
  assert.equal(d.querySelector('[contenteditable]').textContent,'草稿');
  d.querySelector('.Hqq-bq_workspaceLabel').textContent='关闭后';await settle();
  assert.equal(d.querySelector('[data-codsh-title]'),null);
  env.dom.window.close();
});
test('new sidebar viewport keeps recent sessions beside the capped workspace browser',()=>{
  const env=setup(),d=env.document;
  const ws=d.querySelector('[data-codsh-workspaces]'),region=d.querySelector('.abc_regionArea'),recent=d.querySelector('.codsh-recent');
  assert.equal(recent.parentElement,region,'recent list joins the sidebar viewport instead of the workspace section root');
  assert.equal(ws.contains(recent),false);
  const css=d.querySelector('style[data-codsh-style]').textContent;
  assert.match(css,/\[data-codsh-workspaces\]\s*\{[^}]*overflow:visible/,'the native section scroller keeps its own height');
  assert.doesNotMatch(css,/\[data-codsh-workspaces\]\s*\{[^}]*overflow-y:auto/,'the section root is not turned into a second scroll container');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.abc_panelList')).display,'flex','panel icons stay in the navigation flow');
  assert.notEqual(env.dom.window.getComputedStyle(d.querySelector('.abc_panelList')).position,'absolute');
  env.dispose();env.dom.window.close();
});
test('linked messages follow recent sessions without moving the peer portal',async()=>{
  const env=setup(),d=env.document;
  const workspaces=d.querySelector('[data-codsh-workspaces]');
  const recent=d.querySelector('.codsh-recent');
  const linked=d.createElement('section');linked.className='dsh-peer-linked-history';
  workspaces.append(linked);await settle();
  assert.equal(linked.parentElement,workspaces);
  assert.equal(recent.nextElementSibling,linked);
  linked.remove();await settle();
  assert.equal(recent.parentElement,d.querySelector('.abc_regionArea'));
  env.dispose();env.dom.window.close();
});
test('rail hides multi-class labels; project heading and recent list preserve native actions',()=>{
  const env=setup(),d=env.document;
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.abc_panelTitle')).display,'none');
  assert.ok(d.querySelector('[data-codsh-projects]'));
  assert.ok(d.querySelector('[aria-label="添加工作区"]'));
  assert.equal(d.querySelector('.codsh-recent h2').textContent,'最近会话');
  assert.equal(d.querySelector('.codsh-empty').textContent,'暂无会话');
  for(const row of [{id:'old',title:'旧会话',updatedAt:1},{id:'new',title:'新会话',updatedAt:10},{id:'blank',blank:true,updatedAt:20},{id:'archived',updatedAt:30},{id:'sub',parentId:'new',updatedAt:40}]) {
    env.sessions.ids.push(row.id);env.sessions.byId[row.id]=row;
  }
  env.workspaces.archivedSessionIds=['archived'];
  for(const fn of env.sessionListeners) fn();
  assert.deepEqual(Array.from(d.querySelectorAll('.codsh-session'),el=>el.dataset.sessionId),['new','old']);
  d.querySelector('.codsh-session').click();
  assert.deepEqual(env.opened,['new']);
  env.sessions.byId.old.updatedAt=50;
  for(const fn of env.sessionListeners) fn();
  assert.equal(d.querySelector('.codsh-session').dataset.sessionId,'old');
  env.dispose();env.dom.window.close();
});
test('section folding blocks hidden focus and restores native project interaction on disable',()=>{
  const env=setup(),d=env.document;
  const projects=d.querySelector('.codsh-projects-toggle'),list=d.querySelector('.workspace_listArea');
  projects.click();assert.equal(projects.getAttribute('aria-expanded'),'false');assert.equal(list.inert,true);
  assert.equal(d.querySelector('[data-codsh-workspaces]').getAttribute('data-codsh-projects-collapsed'),'true');
  const recent=d.querySelector('.codsh-recent .codsh-section-toggle');recent.click();
  assert.ok(d.querySelector('.codsh-section-collapsed'));assert.equal(d.querySelector('.codsh-recent-inner').inert,true);
  d.querySelector('button[aria-label="项目"]').click();assert.equal(projects.getAttribute('aria-expanded'),'true');
  let added=0;d.querySelector('[aria-label="添加工作区"]').addEventListener('click',()=>added++);
  assert.equal(d.querySelector('button[aria-label="添加项目"]'),null);
  d.querySelector('[aria-label="添加工作区"]').click();assert.equal(added,1);
  projects.click();env.dispose();assert.equal(list.inert,false);
  assert.equal(d.querySelector('.codsh-projects-toggle'),null);assert.equal(d.querySelector('.codsh-rail-tools'),null);
  env.dom.window.close();
});
test('rail switches filtered views with selection and restores the combined view',()=>{
  const env=setup(),d=env.document,root=d.querySelector('[data-codsh-sidebar]');
  const recent=d.querySelector('.codsh-rail-button[aria-label="最近会话"]'),projects=d.querySelector('.codsh-rail-button[aria-label="项目"]');
  recent.click();assert.equal(root.dataset.codshView,'recent');assert.equal(recent.getAttribute('aria-pressed'),'true');assert.equal(projects.getAttribute('aria-pressed'),'false');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.workspace_listArea')).display,'none');
  projects.click();assert.equal(root.dataset.codshView,'projects');assert.equal(projects.getAttribute('aria-pressed'),'true');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.codsh-recent')).display,'none');
  d.querySelector('.codsh-home').click();assert.equal(root.dataset.codshView,'all');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.codsh-recent')).display,'block');
  assert.match(recent.querySelector('path').getAttribute('d'),/a1\.5 1\.5/);
  env.dispose();assert.equal(root.getAttribute('data-codsh-view'),null);env.dom.window.close();
});
test('account stays in the icon rail; project sessions share recent metrics and animate both directions',async()=>{
  const env=setup(),d=env.document,root=d.querySelector('[data-codsh-sidebar]');
  root.insertAdjacentHTML('beforeend','<div class="side_footArea"><button class="account_trigger"><span class="account_avatar"></span><span class="account_label">已登录 DeepSeek</span></button></div>');
  const group=d.createElement('div');group.className='workspace_groupSection';group.innerHTML='<div data-row-key="workspace:test"></div>';
  let height=32;const animations=[];
  group.getBoundingClientRect=()=>({height});group.animate=(frames,options)=>{animations.push({frames,options});return{cancel(){}};};
  d.querySelector('.workspace_listArea').append(group);await settle();
  for(const selector of ['.codsh-rail-tools','.side_footArea']){
    const style=env.dom.window.getComputedStyle(root.querySelector(selector));
    assert.equal(parseFloat(style.left)+parseFloat(style.width)/2,26,`${selector} centers on the 52px rail`);
  }
  assert.equal(d.querySelector('.account_trigger').title,'已登录 DeepSeek');
  assert.equal(env.dom.window.getComputedStyle(d.querySelector('.account_label')).display,'none');
  height=62;group.insertAdjacentHTML('beforeend','<div class="row_sessionRow" data-row-key="session:test">新会话</div>');await settle();
  assert.equal(animations.length,1);assert.equal(animations[0].frames[0].height,'32px');assert.equal(animations[0].frames[1].height,'62px');
  assert.equal(env.dom.window.getComputedStyle(group.lastElementChild).height,'26px');
  height=32;group.lastElementChild.remove();await settle();assert.equal(animations.length,2);assert.equal(animations[1].frames[1].height,'32px');
  env.dispose();assert.equal(d.querySelector('.account_trigger').getAttribute('title'),null);env.dom.window.close();
});
test('sidebar close keeps a clipped snapshot until the grid transition finishes; settings sections share a centered width limit',async()=>{
  const env=setup(),d=env.document,root=d.querySelector('[data-codsh-sidebar]');
  const frame=d.createElement('div');frame.className='layout_frame';root.before(frame);frame.append(root);
  const toggle=d.createElement('button');toggle.className='side_toggle';root.append(toggle);
  root.getBoundingClientRect=()=>({left:0,top:40,width:312,height:700});
  const animations=[];env.dom.window.HTMLElement.prototype.animate=function(frames,options){const animation={cancel(){}};animations.push({frames,options,animation});return animation;};
  toggle.addEventListener('click',()=>frame.setAttribute('data-sidebar-collapsed','true'));
  toggle.click();await settle();
  const exit=d.querySelector('.codsh-sidebar-exit');assert.ok(exit);assert.equal(exit.inert,true);assert.equal(exit.getAttribute('aria-hidden'),'true');
  assert.equal(exit.querySelectorAll('.codsh-rail-tools,.side_toggle,.abc_panelList,.side_footArea').length,0);assert.equal(animations[0].options.duration,240);
  assert.ok(root.querySelector('.codsh-rail-tools'));assert.ok(root.querySelector('.side_toggle'));
  assert.equal(animations[0].frames[0].clipPath,'inset(0 0 0 52px)');
  assert.equal(animations[0].frames[1].clipPath,'inset(0 calc(100% - 52px) 0 52px)');
  animations[0].animation.onfinish();assert.equal(d.querySelector('.codsh-sidebar-exit'),null);
  d.body.insertAdjacentHTML('beforeend','<div data-shortcut-modal="settings"><div class="settings_options"><div data-slot="settings.section"><section class="models_section extra"></section></div><div><section class="inventory_section"></section></div><section class="presets_section"></section><section class="general_section"><div data-slot="settings.general.item"></div></section></div></div>');
  await settle();for(const section of d.querySelectorAll('.settings_options section')){const computed=env.dom.window.getComputedStyle(section);assert.equal(computed.width,'100%');assert.equal(computed.maxWidth,'800px');assert.equal(computed.marginInline,'auto');}
  env.dispose();env.dom.window.close();
});
test('reasoning panel survives native close and bridges the next selection; flowing dots stay inside the fill',async()=>{
  const env=setup(),d=env.document;let selected=1,commits=0;
  d.body.insertAdjacentHTML('beforeend','<div><button id="persistent-model" aria-haspopup="menu" aria-expanded="false"><svg class="model_triggerIcon"></svg><span class="model_triggerLabel">DeepSeek</span><span class="model_triggerEffort">Medium</span></button></div>');
  const trigger=d.getElementById('persistent-model'),labels=['Low','Medium','High','Ultra'];
  trigger.addEventListener('click',()=>{
    if(trigger.getAttribute('aria-expanded')==='true'){d.getElementById('persistent-menu')?.remove();trigger.setAttribute('aria-expanded','false');return;}
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','persistent-menu');
    d.body.insertAdjacentHTML('beforeend','<div id="persistent-menu" role="menu"><button class="model_cell">模型</button><button class="model_cell">推理</button></div>');
    const menu=d.getElementById('persistent-menu');menu.lastElementChild.addEventListener('click',()=>{
      menu.replaceChildren(...labels.map((label,index)=>{
        const option=d.createElement('button');option.setAttribute('role','menuitemradio');option.setAttribute('aria-checked',String(index===selected));option.textContent=label;
        option.addEventListener('click',()=>{
          selected=index;commits++;menu.remove();trigger.setAttribute('aria-expanded','false');trigger.focus();trigger.disabled=true;
          setTimeout(()=>{trigger.querySelector('.model_triggerEffort').textContent=label;trigger.disabled=false;trigger.focus();},0);
        });return option;
      }));
    });
  });
  await settle();d.querySelector('.codsh-reasoning-trigger').click();await settle();
  const panel=d.querySelector('.codsh-effort-control'),range=panel.querySelector('input');
  range.value='2';range.dispatchEvent(new env.dom.window.Event('change'));await settle();
  assert.equal(commits,1);assert.equal(panel.isConnected,true);assert.equal(panel.classList.contains('codsh-effort-max'),false);
  assert.equal(d.activeElement,range,'keyboard focus returns after the native asynchronous save finishes');
  range.value='2.7';range.dispatchEvent(new env.dom.window.Event('input'));assert.equal(commits,1);assert.equal(panel.classList.contains('codsh-effort-max'),true);
  assert.equal(panel.querySelector('.codsh-effort-sparks').parentElement,panel.querySelector('.codsh-effort-fill'));
  range.dispatchEvent(new env.dom.window.Event('change'));await settle();await settle();
  assert.equal(commits,2);assert.equal(selected,3);assert.equal(panel.isConnected,true);
  d.body.dispatchEvent(new env.dom.window.Event('pointerdown',{bubbles:true}));await settle();assert.equal(panel.isConnected,false);
  assert.equal(d.querySelector('.codsh-reasoning-trigger').getAttribute('aria-expanded'),'false');
  env.dispose();env.dom.window.close();
});
test('reasoning slider uses available native levels and commits once without inventing options',async()=>{
  const env=setup(),d=env.document;
  d.body.insertAdjacentHTML('beforeend','<div><button id="native-model" aria-haspopup="menu" aria-expanded="false"><svg class="model_triggerIcon"></svg><span class="model_triggerLabel">DeepSeek</span><span class="model_triggerEffort">Medium</span></button></div>');
  const trigger=d.getElementById('native-model');let commits=0,selection;
  trigger.addEventListener('click',()=>{
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','native-menu');
    d.body.insertAdjacentHTML('beforeend','<div id="native-menu" role="menu"><button class="model_cell">模型</button><button class="model_cell">推理模式</button></div>');
    d.getElementById('native-menu').lastElementChild.addEventListener('click',()=>{
      const menu=d.getElementById('native-menu');menu.replaceChildren();
      for(const [index,label] of ['Low','Medium','High'].entries()) {
        const option=d.createElement('button');option.setAttribute('role','menuitemradio');option.setAttribute('aria-checked',String(index===1));
        const span=d.createElement('span');span.className='model_modelName';span.textContent=label;option.append(span);
        option.addEventListener('click',()=>{commits++;selection=label;});menu.append(option);
      }
    });
  });
  await settle();d.querySelector('.codsh-reasoning-trigger').click();await settle();
  const slider=d.querySelector('input[type="range"]');assert.ok(slider);assert.equal(slider.max,'2');
  assert.equal(slider.value,'1');assert.equal(slider.getAttribute('aria-valuetext'),'Medium');
  slider.value='2';slider.dispatchEvent(new env.dom.window.Event('input',{bubbles:true}));assert.equal(commits,0);
  assert.equal(d.querySelector('.codsh-effort-title').textContent,'高');
  await settle();
  const originalQuery=d.querySelectorAll;let globalRefreshes=0;
  d.querySelectorAll=function(selector){if(selector==='[data-codsh-model-trigger]')globalRefreshes++;return originalQuery.call(this,selector);};
  slider.value='1.3827';slider.dispatchEvent(new env.dom.window.Event('input',{bubbles:true}));
  d.querySelector('.codsh-effort-sparks i').style.transform='translate(1px,0)';await settle();
  assert.equal(globalRefreshes,0,'local slider/particle frames must not rescan the application');
  assert.equal(slider.value,'1.3827');assert.equal(commits,0);
  d.querySelectorAll=originalQuery;
  slider.value='2';slider.dispatchEvent(new env.dom.window.Event('input',{bubbles:true}));
  slider.dispatchEvent(new env.dom.window.Event('change',{bubbles:true}));assert.equal(commits,1);assert.equal(selection,'High');
  const options=d.querySelectorAll('button[role="menuitemradio"]');options.forEach(option=>{option.disabled=true;});trigger.focus();await settle();
  assert.equal(slider.value,'2');assert.equal(d.querySelector('.codsh-effort-title').textContent,'高');
  assert.equal(slider.disabled,true);slider.dispatchEvent(new env.dom.window.Event('change',{bubbles:true}));assert.equal(commits,1);
  trigger.disabled=true;await settle();
  const oldMenu=d.getElementById('native-menu');oldMenu.remove();trigger.disabled=false;trigger.setAttribute('aria-expanded','false');await settle();
  assert.equal(slider.value,'2');assert.equal(d.querySelector('.codsh-effort-title').textContent,'高');
  assert.equal(d.querySelector('.codsh-reasoning-trigger .codsh-combined-effort').textContent,'高');
  d.body.append(oldMenu);await settle();assert.equal(slider.value,'2');
  env.dispose();assert.equal(d.querySelector('.codsh-effort-control'),null);assert.equal(d.querySelector('.codsh-reasoning-trigger'),null);
  assert.equal(d.querySelectorAll('button[role="menuitemradio"]').length,3);env.dom.window.close();
});
test('one more button remains, menu items have icons and quick pins toggle without opening a menu',async()=>{
  const env=setup(),d=env.document,row=d.querySelector('[data-row-key="workspace:project"]');
  env.workspaces.items=[{workspaceId:'project',title:'项目'}];
  row.insertAdjacentHTML('beforeend','<span class="rows_rowActions"><button aria-label="工作区“项目”的操作" aria-haspopup="menu">native</button></span>');
  await settle();const native=row.querySelector('[data-codsh-native-more]');assert.equal(env.dom.window.getComputedStyle(native).display,'none');
  const pin=row.querySelector('.codsh-row-pin');pin.click();await settle();assert.equal(pin.getAttribute('aria-pressed'),'true');assert.equal(d.querySelector('.codsh-actions-menu'),null);
  pin.click();await settle();assert.equal(pin.getAttribute('aria-pressed'),'false');
  row.querySelector('.codsh-row-menu').click();for(const button of d.querySelectorAll('.codsh-actions-menu button'))assert.ok(button.querySelector('svg'));
  env.dispose();assert.equal(native.hasAttribute('data-codsh-native-more'),false);assert.equal(d.querySelector('.codsh-row-pin'),null);env.dom.window.close();
});
test('model trigger opens only the catalog; Max is purple with flowing dots and no focus outline',async()=>{
  const env=setup(),d=env.document;const frames=[];env.dom.window.requestAnimationFrame=fn=>frames.push(fn);
  d.body.insertAdjacentHTML('beforeend','<div><button id="catalog-trigger" aria-haspopup="menu"><svg class="model_triggerIcon"></svg><span class="model_triggerLabel">DeepSeek</span><span class="model_triggerEffort">Max</span></button></div>');
  const trigger=d.getElementById('catalog-trigger');let drilled=0;
  trigger.addEventListener('click',()=>{
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','catalog-menu');
    d.body.insertAdjacentHTML('beforeend','<div id="catalog-menu" role="menu"><button class="model_cell">模型</button><button class="model_cell">推理等级</button></div>');
    const menu=d.getElementById('catalog-menu');menu.firstElementChild.addEventListener('click',()=>{drilled++;menu.innerHTML='<div class="model_groups"><button role="menuitemradio">DeepSeek-V41-Flash</button></div>';});
  });
  await settle();trigger.click();await settle();assert.equal(drilled,1);assert.equal(d.getElementById('catalog-menu').textContent,'DeepSeek-V41-Flash');
  assert.equal(d.querySelector('.codsh-effort-control'),null);
  const menu=d.getElementById('catalog-menu');menu.innerHTML='<button role="menuitemradio" aria-checked="false">Low</button><button role="menuitemradio" aria-checked="true">Max</button>';
  await settle();const panel=d.querySelector('.codsh-effort-control');assert.ok(panel.classList.contains('codsh-effort-max'));assert.equal(panel.classList.contains('codsh-effort-ultra'),false);
  assert.equal(env.dom.window.getComputedStyle(panel.querySelector('.codsh-effort-sparks')).display,'block');
  const fill=panel.querySelector('.codsh-effort-fill'),thumb=panel.querySelector('.codsh-effort-thumb');
  fill.getBoundingClientRect=()=>({left:100,height:24});let thumbLeft=300;thumb.getBoundingClientRect=()=>({left:thumbLeft});
  const dots=panel.querySelectorAll('.codsh-effort-sparks i');assert.equal(dots.length,12);
  frames.shift()(1000);assert.equal(dots[0].style.transform,'translate(198px,-50%)');assert.equal(dots[0].style.opacity,'0.9');
  assert.ok(new Set(Array.from(dots,dot=>dot.style.top)).size>dots.length/2);
  frames.shift()(1262.5);assert.equal(dots[0].style.transform,'translate(148.5px,-50%)');
  frames.shift()(1525);assert.equal(dots[0].style.transform,'translate(99px,-50%)');
  frames.shift()(1787.5);assert.equal(dots[0].style.transform,'translate(49.5px,-50%)');
  thumbLeft=400;frames.shift()(2050);assert.equal(dots[0].style.transform,'translate(298px,-50%)');

  assert.match(d.querySelector('[data-codsh-style]').textContent,/\.codsh-effort-track input:focus-visible \{outline:none/);
  env.dispose();env.dom.window.close();
});
test('session archive lives in the menu and native duplicate pin/archive controls are hidden',async()=>{
  const env=setup(),d=env.document;let archived;
  env.sessions.ids=['s'];env.sessions.byId.s={id:'s',title:'Session',updatedAt:1};
  env.context.uiWorkspace.archiveSession=async(id,options)=>{archived={id,options};};
  const project=d.querySelector('[data-row-key="workspace:project"]');
  project.parentElement.insertAdjacentHTML('beforeend','<div data-row-key="session:s" class="rows_sessionRow"><span class="rows_pinIndicator">pin</span><span class="rows_rowActions"><button aria-label="归档会话">archive</button><button aria-label="置顶会话">pin</button></span></div>');
  for(const fn of env.sessionListeners)fn();await settle();
  const row=d.querySelector('[data-row-key="session:s"]');
  for(const button of row.querySelectorAll('.rows_rowActions button'))assert.equal(env.dom.window.getComputedStyle(button).display,'none');
  assert.equal(env.dom.window.getComputedStyle(row.querySelector('.rows_pinIndicator')).display,'none');
  assert.equal(row.querySelectorAll('.codsh-row-pin').length,1);
  row.querySelector('.codsh-row-menu').click();
  const action=Array.from(d.querySelectorAll('.codsh-actions-menu button')).find(button=>button.textContent==='归档会话');assert.ok(action.querySelector('svg'));action.click();await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(archived)),{id:'s',options:{stopActivity:true}});
  env.dispose();for(const button of row.querySelectorAll('.rows_rowActions button'))assert.equal(button.hasAttribute('data-codsh-native-more'),false);env.dom.window.close();
});
test('native plugin selection clears the upper rail and upper navigation returns to conversation',async()=>{
  const env=setup(),d=env.document;const root=d.querySelector('[data-codsh-sidebar]');
  root.insertAdjacentHTML('beforeend','<nav class="sidebar_panelList"><button class="sidebar_panelRow" aria-label="插件">Plugins</button></nav>');
  const panel=root.querySelector('.sidebar_panelRow');let revealed=0;
  env.context.inject=(keys,fn)=>fn({remote:env.context.remote,layout:{selectPanel(id){assert.equal(id,null);revealed++;panel.removeAttribute('aria-current');}}});
  await settle();root.querySelector('[data-codsh-navigation="projects"]').click();await settle();
  assert.equal(root.querySelector('[data-codsh-navigation="projects"]').getAttribute('aria-pressed'),'true');
  panel.setAttribute('aria-current','page');await settle();
  for(const button of root.querySelectorAll('[data-codsh-navigation]'))assert.equal(button.getAttribute('aria-pressed'),'false');
  root.querySelector('[data-codsh-navigation="recent"]').click();await settle();assert.equal(revealed,2);assert.equal(panel.hasAttribute('aria-current'),false);assert.equal(root.querySelector('[data-codsh-navigation="recent"]').getAttribute('aria-pressed'),'true');
  assert.equal(root.querySelector('.codsh-home path').getAttribute('fill'),'none');env.dispose();env.dom.window.close();
});

test('Harness sidebar trailing slots never take space from the centered panel icon',()=>{
  const env=setup(w=>{
    const sheet=w.document.createElement('style');
    sheet.textContent='.host_panelEntryWide .host_panelTrailing{display:inline-flex;min-width:31px;margin-left:auto}';
    w.document.head.append(sheet);
  });
  const w=env.dom.window,nav=env.document.querySelector('.abc_panelList');
  nav.insertAdjacentHTML('beforeend',`<div class="host_panelEntry host_panelEntryWide">
    <button class="host_panelRow extra" aria-describedby="review-count">
      <span class="host_panelGlyph"><svg></svg></span>
      <span class="host_panelTitle host_wide">审阅</span>
      <span id="review-count" class="host_panelTrailing extra"><span data-slot-factory="sidebar.panel.trailing"></span></span>
    </button>
  </div>`);
  const row=nav.querySelector('.host_panelRow'),tail=nav.querySelector('.host_panelTrailing');
  assert.equal(w.getComputedStyle(row).position,'relative');
  assert.equal(w.getComputedStyle(row).justifyContent,'center');
  for(const count of ['','12']){
    if(count)tail.firstElementChild.innerHTML=`<span class="review_navCount" data-wide>${count}</span>`;
    const style=w.getComputedStyle(tail);
    assert.equal(style.position,'absolute');
    assert.equal(parseFloat(style.minWidth),0);
    assert.equal(style.pointerEvents,'none');
    assert.notEqual(style.display,'none');
  }
  assert.equal(w.getComputedStyle(tail.querySelector('.review_navCount')).lineHeight,'14px');
  assert.equal(env.document.getElementById(row.getAttribute('aria-describedby')).textContent,'12');
  env.dispose();
  assert.equal(w.getComputedStyle(tail).minWidth,'31px');
  w.close();
});

test('sidebar panels keep their navigation while pin and unpin actions are hidden and disabled',async()=>{
  const env=setup(),d=env.document,w=env.dom.window;
  const nav=d.querySelector('.abc_panelList');
  nav.insertAdjacentHTML('beforeend',`<div class="abc_panelEntry abc_panelEntryWide"><button class="abc_panelRow" aria-label="自动化任务"></button><button class="abc_panelUnpin" aria-label="取消固定自动化任务"></button></div>
  <div class="abc_panelEntry abc_panelEntryWide"><button class="abc_panelRow" aria-label="审阅"></button><button class="abc_panelUnpin" aria-label="取消固定审阅"></button></div>`);
  d.body.insertAdjacentHTML('beforeend',`<div class="abc_moreMenu menu_portal" role="menu">
    <div class="menu_sidebarEntry extra"><button role="menuitem">另一个面板</button><span class="menu_pinAnchor"><button class="menu_pinButton extra" role="menuitem">固定</button></span></div>
    <button role="menuitem">浏览更多插件</button></div>
  <div class="chat_viewsMoreMenu" role="menu"><button class="chat_pinButton" role="menuitem">固定对话视图</button></div>`);
  await settle();
  const more=d.querySelector('.abc_moreMenu');
  const pinActions=[...nav.querySelectorAll('.abc_panelUnpin'),more.querySelector('.menu_pinButton')];
  let pinClicks=0;
  for(const button of pinActions){
    assert.equal(w.getComputedStyle(button).display,'none');
    assert.equal(button.disabled,true);
    button.onclick=()=>{pinClicks++;};button.click();
  }
  assert.equal(pinClicks,0);
  assert.deepEqual(Array.from(more.querySelectorAll('button:not(:disabled)'),button=>button.textContent),['另一个面板','浏览更多插件']);
  const conversationPin=d.querySelector('.chat_pinButton');
  assert.equal(conversationPin.disabled,false);
  const openReview=nav.querySelector('[aria-label="审阅"]');
  let opened=false;openReview.onclick=()=>{opened=true;};openReview.click();assert.equal(opened,true);
  env.dispose();
  for(const button of pinActions){assert.notEqual(w.getComputedStyle(button).display,'none');assert.equal(button.disabled,false);}
  w.close();
});
test('conversation tabs align to padded title text rather than its outer container',async()=>{
  const env=setup(),d=env.document;
  const root=d.createElement('div');root.className='conversation_root';root.innerHTML='<div class="conversation_titleRow"><nav class="conversation_crumbs"><span class="conversation_crumb conversation_crumbCurrent" style="padding:4px 8px">Title</span></nav></div><div data-conversation-tabs><button aria-selected="true">对话</button><button aria-selected="false">轨迹</button></div>';
  const title=root.querySelector('.conversation_crumb'),tabs=root.querySelector('[data-conversation-tabs]');
  title.getBoundingClientRect=()=>({left:20,width:120});
  tabs.getBoundingClientRect=()=>({left:20+(parseFloat(tabs.style.marginLeft)||0),width:104});
  d.body.append(root);await settle();
  assert.equal(tabs.style.marginLeft,'8px');assert.equal(tabs.getBoundingClientRect().left,28);
  env.dispose();assert.equal(tabs.hasAttribute('style'),false);env.dom.window.close();
});
