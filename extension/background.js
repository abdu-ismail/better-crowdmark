chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'CBF_IMAGE') return;
  (async () => {
    try {
      if (new URL(sender.url).origin !== 'https://app.crowdmark.com') throw Error('Invalid sender');
      const url = new URL(message.url);
      if (url.origin !== 'https://assets.crowdmark.com' || !/^\/assignments\/[^/]+\/exam_pages\//.test(url.pathname)) throw Error('Invalid page URL');
      const response = await fetch(url.href, {credentials:'omit', redirect:'error'});
      if (!response.ok) throw Error('Page image unavailable (' + response.status + ')');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > 25e6) throw Error('Page image exceeds 25 MB');
      let raw = '';
      for (let i=0;i<bytes.length;i+=16384) raw += String.fromCharCode(...bytes.subarray(i,i+16384));
      respond({data:'data:' + (response.headers.get('content-type') || 'image/jpeg').split(';')[0] + ';base64,' + btoa(raw)});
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
      const origin=new URL(sender.url);
      const url=new URL(message.url);
      if(origin.origin!=='https://app.crowdmark.com'||!/^\/student\/courses\/[^/]+\/?$/.test(origin.pathname)||url.origin!==origin.origin||!/^\/student\/assessments\/[^/]+\/?$/.test(url.pathname))throw Error('Invalid course or assessment link');
      tab=await chrome.tabs.create({url:url.href,active:false});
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
