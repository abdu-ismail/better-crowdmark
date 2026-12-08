importScripts('common.js');
importScripts('cache-model.js');
importScripts('cache-db.js');
importScripts('grade-calculator-model.js');
importScripts('cache-worker.js');
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'CBF_IMAGE') return;
  (async () => {
    try {
      const origin = sender.origin || new URL(sender.url).origin;
      if (sender.id !== chrome.runtime.id || origin !== 'https://app.crowdmark.com'
          || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) {
        throw Error('Invalid sender');
      }
      const url = CBFCommon.assetURL(message.url);
      if (!url) throw Error('Unsupported page image host');
      const tab = await chrome.tabs.get(sender.tab.id);
      if (!CBFCommon.assessmentURL(tab.url)) throw Error('Invalid sender');
      const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000) });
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

importScripts('bulk-worker.js');
