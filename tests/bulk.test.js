const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('bulk export reuses visible tab, retries locks and restores course tab',async()=>{
 const listeners=[],sessions={},tabs=new Map([[1,{id:1,windowId:7,url:'https://app.crowdmark.com/student/courses/test',active:true,status:'complete'}]]);let creates=0,updates=0,removes=0,lock=true;
 const chrome={runtime:{onMessage:{addListener:f=>listeners.push(f)}},storage:{session:{get:async k=>({[k]:sessions[k]}),set:async o=>Object.assign(sessions,o),remove:async k=>delete sessions[k]}},tabs:{onRemoved:{addListener:()=>{}},create:async o=>{if(lock){lock=false;throw Error('Tabs cannot be edited right now');}creates++;const t={...o,id:2,status:'complete'};tabs.set(2,t);return t;},get:async id=>{if(!tabs.has(id))throw Error('Missing tab');return tabs.get(id);},update:async(id,o)=>{updates++;Object.assign(tabs.get(id),o);return tabs.get(id);},remove:async id=>{removes++;tabs.delete(id);},sendMessage:async(id,m)=>{assert.equal(tabs.get(id).active,true);assert.equal(tabs.get(id).url,m.url);return {data:'pdf'};}}};
 const dir=path.join(__dirname,'../extension');const context=vm.createContext({chrome,URL,Promise,setTimeout:f=>{f();},console});context.importScripts=name=>vm.runInContext(fs.readFileSync(path.join(dir,name),'utf8'),context);vm.runInContext(fs.readFileSync(path.join(dir,'background.js'),'utf8'),context);
 const sender={origin:'https://app.crowdmark.com',frameId:0,tab:{id:1,windowId:7}},courseURL=tabs.get(1).url;
 const send=m=>new Promise(resolve=>listeners.forEach(f=>f({...m,courseURL},sender,resolve)));
 for(const name of ['quiz1','quiz2'])assert.equal((await send({type:'CBF_BULK_ONE',url:'https://app.crowdmark.com/student/assessments/'+name})).data,'pdf');
 assert.equal(creates,1);assert.equal(updates,1);assert.equal(removes,0);
 assert.equal((await send({type:'CBF_BULK_FINISH'})).ok,true);assert.equal(removes,1);assert.equal(updates,2);assert.equal(tabs.has(2),false);
});
