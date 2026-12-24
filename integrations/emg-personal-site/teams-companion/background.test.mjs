import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const code=readFileSync(new URL('./background.js',import.meta.url),'utf8');
function fixture({autoOpen=false,tabs=[]}={}){
 let startup,listener;const created=[],updated=[];
 const chrome={storage:{local:{get:async()=>({autoOpen})}},tabs:{query:async()=>tabs,create:async(t)=>{created.push(t);tabs.push({id:7,pinned:t.pinned,windowId:1})},update:async(id,opts)=>{updated.push({id,...opts})}},windows:{update:async()=>{}},
 runtime:{id:'test',getURL:path=>'chrome-extension://test/'+path,onStartup:{addListener:x=>startup=x},onMessage:{addListener:x=>listener=x}}};
 vm.runInNewContext(code,{chrome});
 return {startup,listener,created,updated};
}
test('startup is opt-in and never creates another Teams tab if one exists',async()=>{const disabled=fixture();await disabled.startup();assert.equal(disabled.created.length,0);
 const enabled=fixture({autoOpen:true});await enabled.startup();await enabled.startup();assert.equal(enabled.created.length,1);assert.equal(enabled.created[0].active,false);assert.equal(enabled.created[0].pinned,true);assert.equal(enabled.created[0].url,'https://teams.live.com/v2');});
test('only the extension popup can request interactive focus',async()=>{const f=fixture({tabs:[{id:1,pinned:true,windowId:1}]});assert.equal(f.listener({type:'open-teams'},{id:'other'},()=>{}),undefined);
 await new Promise(resolve=>{assert.equal(f.listener({type:'open-teams'},{id:'test',url:'chrome-extension://test/popup.html'},r=>{assert.equal(r.ok,true);resolve()}),true);});assert.equal(f.updated[0].id,1);assert.equal(f.created.length,0);});
