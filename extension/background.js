importScripts('common.js');
importScripts('cache-model.js');
importScripts('cache-db.js');
importScripts('cache-worker.js');
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'CBF_IMAGE') return;
  (async () => {
    try {
      if ((sender.origin || new URL(sender.url).origin) !== 'https://app.crowdmark.com' || sender.frameId !== 0 || !sender.tab) throw Error('Invalid sender');
      const url = CBFCommon.assetURL(message.url);
      if (!url) throw Error('Unsupported page image host');
      const response = await fetch(url, {credentials:'omit', redirect:'error'});
      if (!response.ok) throw Error('Page image unavailable (' + response.status + ')');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > 25e6) throw Error('Page image exceeds 25 MB');
      const mime = CBFCommon.rasterMime(bytes);
      if (!mime) throw Error('Page response was not a supported image');
      let raw = '';
      for (let i=0;i<bytes.length;i+=16384) raw += String.fromCharCode(...bytes.subarray(i,i+16384));
      respond({data:'data:' + mime + ';base64,' + btoa(raw)});
    } catch(e) { respond({error:e.message}); }
  })();
  return true;
});

// Reuse a visible worker tab for the entire batch. Crowdmark can defer image
// rendering in inactive tabs; opening and closing tabs repeatedly also causes
// Chromium's transient "Tabs cannot be edited right now" errors.
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function courseSender(sender,course){
  return !!CBFCommon.bulkTarget(sender,course,'https://app.crowdmark.com/student/assessments/check');
}
function workerKey(id){return 'cbf-worker-'+id;}
async function editTab(operation){return CBFCommon.retryTabEdit(operation,delay);}
async function getWorker(sender,url){
  const key=workerKey(sender.tab.id);
  const stored=(await chrome.storage.session.get(key))[key];
  let tab;
  if(stored){
    try{tab=await chrome.tabs.get(stored);}catch{}
    if(tab&&tab.windowId===sender.tab.windowId&&CBFCommon.assessmentURL(tab.url||tab.pendingUrl||'')){
      return editTab(()=>chrome.tabs.update(tab.id,{url,active:true}));
    }
    await chrome.storage.session.remove(key);
  }
  tab=await editTab(()=>chrome.tabs.create({url,active:true,windowId:sender.tab.windowId}));
  await chrome.storage.session.set({[key]:tab.id});
  return tab;
}
async function finishWorker(ownerId,restore=true){
  const key=workerKey(ownerId);
  const worker=(await chrome.storage.session.get(key))[key];
  if(worker!=null){
    let tab;try{tab=await chrome.tabs.get(worker);}catch{}
    if(tab&&CBFCommon.assessmentURL(tab.url||tab.pendingUrl||''))await editTab(()=>chrome.tabs.remove(worker));
    await chrome.storage.session.remove(key);
  }
  if(restore){try{await editTab(()=>chrome.tabs.update(ownerId,{active:true}));}catch{}}
}
chrome.tabs.onRemoved.addListener(id=>{finishWorker(id,false).catch(()=>{});});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!['CBF_BULK_ONE','CBF_BULK_FINISH'].includes(message?.type))return;
  (async()=>{
    try{
      if(!courseSender(sender,message.courseURL))throw Error('Invalid course or assessment link');
      if(message.type==='CBF_BULK_FINISH'){
        await finishWorker(sender.tab.id);
        respond({ok:true});return;
      }
      const url=CBFCommon.bulkTarget(sender,message.courseURL,message.url);
      if(!url)throw Error('Invalid course or assessment link');
      const tab=await getWorker(sender,url);
      let result;
      for(let attempt=0;attempt<60;attempt++){
        await delay(750);
        const t=await chrome.tabs.get(tab.id);
        if(t.status!=='complete'||CBFCommon.assessmentURL(t.url)!==url)continue;
        if(!t.active){await editTab(()=>chrome.tabs.update(tab.id,{active:true}));await delay(300);}
        try{result=await chrome.tabs.sendMessage(tab.id,{type:'CBF_BULK_RENDER',url,feedback:!!message.feedback});}catch{continue;}
        if(result?.pending)continue;
        if(result)break;
      }
      respond(result&&!result.pending?result:{error:'Assessment did not load in time'});
    }catch(e){respond({error:e.message});}
  })();
  return true;
});
