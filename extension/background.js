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
