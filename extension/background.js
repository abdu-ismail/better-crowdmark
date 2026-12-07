importScripts('common.js');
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

// One returned assessment per request, opened in a temporary inactive tab.
// No private APIs: the content script exports only pages rendered by Crowdmark.
const delay=ms=>new Promise(r=>setTimeout(r,ms));
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(message?.type!=='CBF_BULK_ONE')return;
  (async()=>{
    let tab;
    try{
      const url=CBFCommon.bulkTarget(sender,message.courseURL,message.url);
      if(!url)throw Error('Invalid course or assessment link');
      tab=await chrome.tabs.create({url,active:false});
      let result;
      for(let attempt=0;attempt<40;attempt++){
        await delay(750);
        const t=await chrome.tabs.get(tab.id);
        if(t.status!=='complete')continue;
        try{result=await chrome.tabs.sendMessage(tab.id,{type:'CBF_BULK_RENDER',feedback:!!message.feedback});}catch{continue;}
        if(result?.pending)continue;
        if(result)break;
      }
      respond(result&&!result.pending?result:{error:'Assessment did not load in time'});
    }catch(e){respond({error:e.message});}finally{if(tab?.id)try{await chrome.tabs.remove(tab.id);}catch{}}
  })();
  return true;
});
