// Run through verify-desktop.ps1 to exercise Desktop's actual ModelSelect.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import React, {act} from 'react';

const dom=new JSDOM('<!doctype html><html><head></head><body><div id="host"></div></body></html>',{runScripts:'outside-only',url:'http://localhost'});
const w=dom.window,d=w.document;
w.HTMLElement.prototype.scrollIntoView=()=>{};
globalThis.window=w;globalThis.document=d;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const ReactDOM=await import('react-dom');
const {createRoot}=await import('react-dom/client');
const jsx=await import('react/jsx-runtime');
const nativePath=join(process.env.LOCALAPPDATA,'Programs','DeepSeek Harness','resources','app.asar','dsh','node_modules','@deepseek-ai','dsh-client-ui-model-selection','lib','client.js');
const nativeSource=await readFile(nativePath,'utf8');
const primitives=new Proxy({
  MenuSurface:React.forwardRef((props,ref)=>React.createElement('div',{...props,ref})),
  MenuGroup:({children})=>React.createElement('div',null,children),
  useAnchoredPosition:()=>({left:100,top:100}),
  rankByName:items=>items,
  observeStickyMenuGroups:()=>()=>{},
  isMobileDevice:()=>false,
},{get:(target,key)=>target[key]||((props)=>React.createElement('svg',{className:props.className}))});
let ModelSelect,plugin,dispose;
w.__ModuleLoader__={load(entry){
  const exports=entry.factory(name=>{
    if(name==='react')return React;
    if(name==='react-dom')return ReactDOM;
    if(name==='react/jsx-runtime')return jsx;
    if(name==='@deepseek-ai/dsh-client-ui-primitives')return primitives;
    if(name==='@deepseek-ai/cordis')return {Service:class{}};
    return {};
  });
  ModelSelect=exports.ModelSelect;
}};
w.eval(nativeSource.replace('return module.exports;','exports.ModelSelect=ModelSelect;return module.exports;'));
w.__ModuleLoader__={load(entry){plugin=entry.factory(()=>{});}};
w.eval(await readFile(new URL('../dist/client.js',import.meta.url),'utf8'));
const listeners=new Set();
let state={status:'ready',pending:null,failures:[],current:{provider:'test',model:'reasoning',reasoningEffort:'low'},groups:[{id:'test',name:'Test',models:[
  {id:'reasoning',name:'Reasoning model',reasoning:{defaultEffort:'low',efforts:[{id:'low',name:'Low'},{id:'high',name:'High'}]}},
  {id:'plain',name:'Plain model'},
]}]};
const directory={getSnapshot:()=>state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
const commits=[];
const root=createRoot(d.getElementById('host'));
const render=()=>root.render(React.createElement(ModelSelect,{
  available:true,locked:false,directory,load(){},resolveText:text=>text,t:key=>key,
  renderSlot:(_name,_props,{fallback})=>fallback,
  select:async selection=>{commits.push(selection);state={...state,current:selection};for(const fn of listeners)fn();return {ok:true};},
}));
const emptyStore={getSnapshot:()=>({phase:'ready',ids:[],byId:{},items:[],archivedSessionIds:[]}),subscribe:()=>()=>{}};
plugin.apply({effect(fn){dispose=fn();},theme:{overrideTokens:()=>()=>{}},sessions:{list:emptyStore},workspaces:{list:emptyStore},uiWorkspace:{},
  remote:{$mount:async()=>()=>{}},inject(_keys,fn){fn({remote:{codshActions:{}}});}});
const flush=async()=>{for(let i=0;i<5;i++)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});};
const click=async node=>{assert.ok(node,'expected clickable control');await act(async()=>{
  node.dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true,button:0}));
  node.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true,button:0,cancelable:true}));
  node.click();
});await flush();};
try{
  await act(async()=>render());await flush();
  await click(d.querySelector('.codsh-reasoning-trigger'));
  let panel=d.querySelector('.codsh-effort-control');assert.ok(panel,'native wrapped effort choices produce a panel');
  assert.ok(panel.style.left&&panel.style.top,'panel is positioned on first open');
  await click(panel.querySelector('button[aria-label="高"]'));
  assert.equal(commits.at(-1).reasoningEffort,'high');
  assert.ok(d.querySelector('.codsh-effort-control'),'selection keeps the control open');
  await click(d.querySelector('.codsh-effort-heading'));
  assert.equal(d.querySelector('.codsh-effort-control'),null);
  const catalog=d.querySelector('[data-codsh-model-menu]');
  assert.equal(catalog.getAttribute('role'),'group');
  assert.equal(catalog.hasAttribute('data-codsh-effort-bridge'),false);
  await click(Array.from(catalog.querySelectorAll('[role="menuitemradio"]')).find(node=>node.textContent.includes('Plain model')));
  assert.equal(commits.at(-1).model,'plain');
  assert.equal(d.querySelector('.codsh-reasoning-trigger'),null,'a model without effort restores the native trigger');
  const trigger=d.querySelector('[data-codsh-model-trigger]');assert.equal(trigger.hasAttribute('data-codsh-split-model'),false);
  await click(trigger);
  assert.ok(d.querySelector('[data-codsh-model-menu]'),'native model menu reopens');
  await click(d.querySelector('[data-codsh-model-menu] [role="menuitem"]'));
  assert.ok(d.querySelector('[data-codsh-model-menu] [role="menuitemradio"]'),'native model switching still works');
  console.log('PASS: actual Desktop ModelSelect opens effort, commits, opens catalog, switches model and reopens.');
}finally{
  dispose();await act(async()=>root.unmount());w.close();
  delete globalThis.window;delete globalThis.document;delete globalThis.IS_REACT_ACT_ENVIRONMENT;
}
