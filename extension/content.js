(() => {
  'use strict';
  const $=(s,n=document)=>n.querySelector(s);
  const $$=(s,n=document)=>Array.from(n.querySelectorAll(s));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
  let settings={...CBFCommon.defaults}, sideOn=true, busy=false, signature='', currentURL='', cached=[], corrections={}, bookmarks={};
  const assessment=()=>CBFCommon.assessmentURL(location.href);
  const keyFor=(p,c,i)=>CBFCommon.commentKey(assessment()||location.href,p,c,i);
  function updateSettings(){sideOn=settings.sideCards;document.documentElement.style.setProperty('--cbf-side-width',settings.annotationWidth+'%');document.documentElement.style.setProperty('--cbf-font-size',settings.fontSize+'px');signature='';refresh();}
  let savedIdentity, savedURL, savedRequest = 0;
  const localMessage = message => chrome.runtime.sendMessage(message).catch(() => null);

  async function savedAction(action, fields = {}) {
    const url = assessment(), identity = CBFCachePage.identity();
    const student = await CBFCachePage.account();
    if (!student || !url || url !== assessment() || identity !== CBFCachePage.identity()) return null;
    return localMessage({ type: 'CBF_CACHE_SAVED', student, url, action, ...fields });
  }

  async function loadSaved() {
    const identity = CBFCachePage.identity(), url = assessment();
    const request = ++savedRequest;
    if (savedIdentity !== identity || savedURL !== url) {
      savedIdentity = identity; savedURL = url;
      corrections = {}; bookmarks = {}; signature = '';
    }
    const state = await savedAction('read');
    if (request !== savedRequest || identity !== CBFCachePage.identity() || url !== assessment()) return;
    corrections = state?.corrections || {};
    bookmarks = state?.bookmarks || {};
    signature = '';
    refresh();
  }

  chrome.storage.local.get('settings').then(({ settings: stored }) => {
    settings = { ...CBFCommon.defaults, ...stored };
    updateSettings();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) {
      settings = { ...CBFCommon.defaults, ...changes.settings.newValue };
      updateSettings();
    }
    if (Object.keys(changes).some(key => key.startsWith('saved:'))) loadSaved();
  });
  const extractedPages=()=>CBFExtract.collectPages(document,location.href);
  const pages=()=>extractedPages().map(item=>item._page);
  function collect(){
    return extractedPages().map(item=>({
      page:item._page,container:item._container,question:item.question,
      questionId:item.questionId,number:item.pageNumber,
      comments:item.feedback.map(comment=>({
        text:comment.text,original:comment._element,x:comment.x,y:comment.y,
        id:comment.id,author:comment.author,authorRole:comment.authorRole
      }))
    }));
  }
  const launcher=button('Feedback',()=>{panel.hidden=!panel.hidden;});
  launcher.id='cbf-launcher';launcher.hidden=true;
  const panel=el('aside');panel.id='cbf-panel';panel.hidden=true;panel.setAttribute('aria-label','Assessment feedback');
  const heading=el('h2','Assessment feedback'), toolbar=el('div','','cbf-toolbar'), list=el('div'), progress=el('p','','cbf-progress');
  const toggle=button('Show original bubbles',()=>{sideOn=!sideOn;settings.sideCards=sideOn;localMessage({ type:'CBF_CACHE_PREF', key:'sideCards', value:sideOn });applyMode();});
  const copy=button('Copy all',async()=>{try{await navigator.clipboard.writeText(collect().flatMap(p=>p.comments.map(c=>p.question+' · Page '+p.number+'\n'+c.text)).join('\n\n'));copy.textContent='Copied!';}catch{copy.textContent='Copy failed';}setTimeout(()=>copy.textContent='Copy all',1500);});
  toolbar.append(copy,toggle,button('Close',()=>panel.hidden=true));panel.append(heading,toolbar,progress,list);
  document.body.append(launcher,panel);
  function applyMode(){document.body.classList.toggle('cbf-side-on',sideOn&&pages().length>0);toggle.textContent=sideOn?'Show original bubbles':'Show side cards';}
  function makeCard(p,c,i,side=false){
    const card=el('div','','cbf-card');
    card.append(el('small',p.question+' · Page '+p.number+' · Comment '+(i+1)),el('p',c.text));
    if(settings.checklists){
      const label=el('label','','cbf-check');const input=el('input');input.type='checkbox';const key=keyFor(p,c,i);input.checked=!!corrections[key];card.classList.toggle('cbf-done',input.checked);
      label.append(input,document.createTextNode(' Addressed'));card.append(label);
      input.addEventListener('change',async()=>{const result = await savedAction('correction', { hash: key.split('|').at(-1), checked: input.checked });
        if (!result?.ok) { input.checked = !!corrections[key]; input.title = 'Show your Crowdmark account email to save corrections.'; }});
    }
    if(!side)card.append(button('View page ↗',()=>{panel.hidden=true;p.page.scrollIntoView({block:'center',behavior:'smooth'});p.page.classList.add('cbf-flash');setTimeout(()=>p.page.classList.remove('cbf-flash'),1800);}));
    return card;
  }
  function refresh(){
    installExport();installBookmark();installBulk();
    if(location.href!==currentURL){currentURL=location.href;signature='';cached=[];panel.hidden=true;}
    const data=collect();
    if(data.some(p=>p.comments.length))cached=data;
    const count=data.reduce((a,p)=>a+p.comments.length,0);
    launcher.hidden=!data.length||!settings.panel;if(!settings.panel)panel.hidden=true;
    const title='Feedback ('+count+')';if(launcher.textContent!==title)launcher.textContent=title;
    if(!data.length)panel.hidden=true;
    applyMode();
    const done=data.reduce((n,p)=>n+p.comments.filter((c,i)=>corrections[keyFor(p,c,i)]).length,0);const summary=settings.checklists?done+' of '+count+' comments addressed':'';if(progress.textContent!==summary)progress.textContent=summary;
    const next=JSON.stringify(data.map(p=>[p.question,p.number,p.comments.map(c=>c.text)]));
    if(next===signature&&data.every(p=>!p.comments.length||$('.cbf-side',p.container)))return;
    signature=next; list.replaceChildren();
    $$('.cbf-side').forEach(n=>n.remove());$$('.cbf-page-layout').forEach(n=>n.classList.remove('cbf-page-layout'));
    for(const p of data){
      if(!p.comments.length)continue;
      const side=el('aside','','cbf-side');side.setAttribute('aria-label','Page feedback');
      p.comments.forEach((c,i)=>{side.append(makeCard(p,c,i,true));list.append(makeCard(p,c,i));});
      p.container.classList.add('cbf-page-layout');p.page.after(side);
    }
    if(!count)list.append(el('p','No visible comments. Enable Crowdmark feedback if it is hidden.'));
  }
  async function imageFrom(src){const im=new Image();im.src=src;await im.decode();return im;}
  async function sourceImage(page){
    const src=$('img[alt="Page of student work"],img.cm-aspect-img',page);
    if(!src)throw Error('Submission image missing');
    src.loading='eager';
    // Let the browser resolve srcset/lazy-loaded images and decode the actual page.
    await Promise.race([src.decode().catch(()=>{}),new Promise(r=>setTimeout(r,8000))]);
    const url=src.currentSrc||src.src;
    if(!url)throw Error('Submission image has no source');
    // Local, same-origin or CORS-enabled images can be exported directly.
    if(src.naturalWidth>1&&src.naturalHeight>1){
      try{const probe=el('canvas');probe.width=probe.height=1;const ctx=probe.getContext('2d');ctx.drawImage(src,0,0,1,1);ctx.getImageData(0,0,1,1);return src;}catch{}
    }
    if(/^data:image\/(jpeg|png|webp|gif);/i.test(url)||url.startsWith('blob:https://app.crowdmark.com/'))return imageFrom(url);
    let parsed;
    try{parsed=new URL(url,location.href);}catch{throw Error('Invalid submission image source');}
    if(parsed.origin===location.origin){
      const response=await fetch(parsed.href,{credentials:'same-origin',redirect:'error'});
      if(!response.ok)throw Error('Page image unavailable ('+response.status+')');
      const bytes=new Uint8Array(await response.arrayBuffer());
      const mime=CBFCommon.rasterMime(bytes);
      if(!mime||bytes.length>25e6)throw Error('Invalid page image response');
      const local=URL.createObjectURL(new Blob([bytes],{type:mime}));
      try{return await imageFrom(local);}finally{URL.revokeObjectURL(local);}
    }
    if(!CBFCommon.assetURL(parsed.href))throw Error('Unsupported page image host: '+parsed.hostname);
    const result=await chrome.runtime.sendMessage({type:'CBF_IMAGE',url:parsed.href});
    if(!result?.data)throw Error(result?.error||'Page image download failed');
    return imageFrom(result.data);
  }
  async function drawMarks(ctx,page,w,h){
    for(const svg of $$('svg.freeform-annotations,svg.box-annotations',page)){
      if(!svg.children.length)continue;
      const clone=svg.cloneNode(true);
      clone.setAttribute('xmlns','http://www.w3.org/2000/svg');clone.setAttribute('width',w);clone.setAttribute('height',h);
      const a=$$('*',svg),b=$$('*',clone);
      a.forEach((n,i)=>{const css=getComputedStyle(n);for(const k of ['fill','stroke','stroke-width','fill-opacity','stroke-opacity','stroke-linecap','stroke-linejoin','stroke-dasharray','opacity'])b[i].style.setProperty(k,css.getPropertyValue(k));});
      const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}));
      try{ctx.drawImage(await imageFrom(url),0,0,w,h);}finally{URL.revokeObjectURL(url);}
    }
  }
  function wrap(ctx,text,max){
    const lines=[];let line='';
    for(const word of text.split(/\s+/)){if(line&&ctx.measureText(line+' '+word).width>max){lines.push(line);line='';}
      for(const char of word){if(ctx.measureText(line+char).width>max&&line){lines.push(line);line='';}line+=char;}line+=' ';}
    if(line.trim())lines.push(line.trim());return lines;
  }
  async function renderPage(p,feedback){
    const image=await sourceImage(p.page),w=image.naturalWidth,h=image.naturalHeight;
    if(w<2||h<2)throw Error('Submission image has not loaded yet; retry the export');
    const canvas=el('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0);
    if(!feedback)return canvas;
    await drawMarks(ctx,p.page,w,h);
    if(!p.comments.length)return canvas;
    const pad=Math.max(18,w*.025),font=Math.max(14,w*.019),lineH=font*1.5;
    ctx.font=font+'px Arial';
    const cards=p.comments.map((c,i)=>({c,lines:wrap(ctx,(i+1)+'. '+c.text,w-pad*4)}));
    const extra=pad*3+font*2+cards.reduce((n,c)=>n+c.lines.length*lineH+pad*2,0);
    const out=el('canvas');out.width=w;out.height=Math.ceil(h+extra);
    const g=out.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,out.height);
    g.fillStyle='#253342';g.font='bold '+font*1.25+'px Arial';g.fillText('Feedback · '+p.question+' · Page '+p.number,pad,pad+font);
    let y=pad*2+font*2;
    cards.forEach(({c,lines},i)=>{
      g.fillStyle='#f5f7fa';g.fillRect(pad,y,w-pad*2,lines.length*lineH+pad);
      g.fillStyle='#263443';g.font=font+'px Arial';
      lines.forEach((l,j)=>g.fillText(l,pad*2,y+pad/2+font+j*lineH));
      y+=lines.length*lineH+pad*2;
      const x=Math.max(font,Math.min(w-font,c.x*w/100)),cy=Math.max(font,Math.min(h-font,c.y*h/100));
      ctx.beginPath();ctx.arc(x,cy,font*.75,0,Math.PI*2);ctx.fillStyle='#a22525';ctx.fill();ctx.fillStyle='#fff';ctx.font='bold '+font*.8+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(i+1,x,cy);
    });
    g.drawImage(canvas,0,extra);return out;
  }
  async function createPDF(feedback,onProgress=()=>{},bulk=false){
    const data=collect();if(!data.length)throw Error('No submission pages found.');
    if(feedback&&data.every(p=>!p.comments.length)&&cached.some(p=>p.comments.length))throw Error('Enable Crowdmark feedback before exporting annotations.');
    const pdfPages=[];
    for(let i=0;i<data.length;i++){
      onProgress(i+1,data.length);
      if(bulk){
        data[i].page.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(r=>setTimeout(r,350));
      }
      const c=await renderPage(data[i],feedback);
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.97));
      if(!blob)throw Error('Page image encoding failed');pdfPages.push({width:c.width,height:c.height,jpeg:new Uint8Array(await blob.arrayBuffer())});
    }return CBFPDF.buildPDF(pdfPages);
  }
  function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  async function download(feedback,label){
    if(busy)return;busy=true;
    try{const pdf=await createPDF(feedback,(i,n)=>label.textContent='Exporting '+i+'/'+n);saveBlob(pdf,(location.pathname.split('/').filter(Boolean).pop()||'assignment')+(feedback?'-feedback':'-original')+'.pdf');}
    catch(e){alert('Crowdmark PDF: '+e.message);}finally{busy=false;label.textContent='Download PDF';}
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=='CBF_BULK_RENDER'||sender.id!==chrome.runtime.id)return;
    if(document.visibilityState!=='visible'||assessment()!==message.url||!$('.score-view__actions button:has(.feather-printer)')||!pages().length){respond({pending:true});return;}
    (async()=>{try{const pdf=await createPDF(!!message.feedback,()=>{},true);if(pdf.size>20e6)throw Error('PDF exceeds the bulk export size limit');const data=new Uint8Array(await pdf.arrayBuffer());let raw='';for(let i=0;i<data.length;i+=16384)raw+=String.fromCharCode(...data.subarray(i,i+16384));respond({data:btoa(raw)});}catch(e){respond({error:e.message});}})();return true;
  });
  function updateBookmark(){const b=$('#cbf-bookmark');if(b){const saved=!!bookmarks[assessment()];const label=saved?'★ Bookmarked':'☆ Bookmark';if(b.textContent!==label)b.textContent=label;b.setAttribute('aria-pressed',String(saved));}}
  function installBookmark(){
    const old=$('#cbf-bookmark');if(!settings.bookmarks||!assessment()){old?.remove();return;}
    if(old){updateBookmark();return;}
    const toolbar=$('.score-view__actions');if(!toolbar)return;
    const b=button('',async()=>{const url=assessment();if(!url)return;const result = await savedAction('bookmark', { name: document.querySelector('main h1, h1')?.textContent?.trim() || new URL(url).pathname.split('/').pop() });
      if (!result?.ok) b.title = 'Show your Crowdmark account email to save bookmarks.';});b.id='cbf-bookmark';b.className='link--button feather-icon';toolbar.append(b);updateBookmark();
  }
  function courseLinks(){const seen=new Map();for(const a of $$('a[href]')){const url=CBFCommon.assessmentURL(a.href);if(!url)continue;const name=a.textContent.trim().replace(/\s+/g,' ')||new URL(url).pathname.split('/').pop();if(!seen.has(url))seen.set(url,{url,name});}return [...seen.values()];}
  function installBulk(){
    const old=$('#cbf-bulk');const course=/^\/student\/courses\/[^/]+\/?$/.test(location.pathname);
    if(!settings.bulk||!course||!courseLinks().length){old?.remove();return;}if(old)return;
    const b=button('Bulk download PDFs',openBulk);b.id='cbf-bulk';b.className='link--button feather-icon';document.body.append(b);
  }
  function openBulk(){
    if($('#cbf-bulk-dialog'))return;
    const dialog=el('dialog');dialog.id='cbf-bulk-dialog';dialog.append(el('h2','Download course assignments'),el('p','Select assessments. A single visible export tab will open and automatically cycle through your selections. Keep the course tab open and avoid moving or switching tabs until export finishes.'));
    const mode=el('select');for(const [v,t] of [['clean','Without feedback'],['feedback','With feedback']]){const o=el('option',t);o.value=v;mode.append(o);}dialog.append(mode);
    const list=el('div','','cbf-bulk-list'), rows=courseLinks().map(item=>{const label=el('label'),input=el('input');input.type='checkbox';input.checked=true;label.append(input,document.createTextNode(' '+item.name));list.append(label);return{...item,input};});
    dialog.append(list);const status=el('p');status.setAttribute('role','status');let cancelled=false,running=false;
    const close=button('Cancel',()=>{cancelled=true;if(!running)dialog.close();});const start=button('Download ZIP',async()=>{
      const selected=CBFCommon.uniqueNames(rows.filter(r=>r.input.checked));if(!selected.length){status.textContent='Select at least one assessment.';return;}
      running=true;start.disabled=true;mode.disabled=true;rows.forEach(r=>r.input.disabled=true);const files=[],failures=[];let bytes=0;
      const courseURL=location.href;
      try{for(let i=0;i<selected.length&&!cancelled;i++){const item=selected[i];status.textContent='Exporting '+(i+1)+' of '+selected.length+': '+item.name;try{const result=await chrome.runtime.sendMessage({type:'CBF_BULK_ONE',courseURL,url:item.url,feedback:mode.value==='feedback'});if(!result?.data)throw Error(result?.error||'No returned pages');const data=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));if(bytes+data.length>200e6)throw Error('ZIP memory limit reached');bytes+=data.length;files.push({name:item.name+'.pdf',data});}catch(e){failures.push(item.name+': '+e.message);}}}finally{try{await chrome.runtime.sendMessage({type:'CBF_BULK_FINISH',courseURL});}catch{}}
      if(cancelled)failures.push('Cancelled: remaining assessments not processed.');
      if(failures.length)files.push({name:'export-report.txt',data:new TextEncoder().encode(failures.join('\n'))});
      if(files.some(f=>f.name.endsWith('.pdf')))saveBlob(CBFZip.zip(files),CBFCommon.safeName(location.pathname.split('/').pop())+'-assignments.zip');
      status.textContent=files.filter(f=>f.name.endsWith('.pdf')).length+' PDFs exported. '+failures.length+' skipped or interrupted.';running=false;close.textContent='Close';if(!files.some(f=>f.name.endsWith('.pdf'))&&failures.length)status.textContent+=' '+failures.join(' | ');
    });
    dialog.append(status,start,close);dialog.addEventListener('cancel',e=>{if(running){e.preventDefault();cancelled=true;}});dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
  }
  function installExport(){
    if(!settings.pdf){$('#cbf-pdf')?.remove();return;}
    const print=$('.score-view__actions button:has(.feather-printer)');
    if(!print||$('#cbf-pdf'))return;
    const wrap=el('div');wrap.id='cbf-pdf';
    const menu=el('div');menu.id='cbf-menu';menu.hidden=true;
    const label=el('span','Download PDF');
    const trigger=button('',()=>{if(!busy){menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));}});
    trigger.className=print.className;trigger.setAttribute('aria-expanded','false');trigger.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></svg>';
    trigger.append(label,document.createTextNode(' ▾'));
    for(const f of [true,false])menu.append(button(f?'With feedback':'Without feedback',()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');download(f,label);}));
    wrap.append(trigger,menu);print.after(wrap);
  }
  document.addEventListener('click',e=>{const w=$('#cbf-pdf');if(w&&!w.contains(e.target)){$('#cbf-menu').hidden=true;$('button',w).setAttribute('aria-expanded','false');}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){panel.hidden=true;const m=$('#cbf-menu');if(m)m.hidden=true;}});
  CBFExtract.observe(snapshot=>{
    if (savedIdentity !== CBFCachePage.identity() || savedURL !== assessment()) loadSaved();
    refresh();
    CBFCachePage.sync(snapshot);
  },{
    contextKey: CBFCachePage.identity,
    debounceMs:150,
    ignoreMutation:mutation=>{
      const target=mutation.target?.nodeType===1?mutation.target:mutation.target?.parentElement;
      return !!target?.closest?.('#cbf-panel,#cbf-pdf,#cbf-launcher,.cbf-side,#cbf-bulk-dialog');
    }
  });
})();
