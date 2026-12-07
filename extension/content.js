(() => {
  'use strict';
  const $=(s,n=document)=>n.querySelector(s);
  const $$=(s,n=document)=>Array.from(n.querySelectorAll(s));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
  let sideOn=true, busy=false, signature='', currentURL='', cached=[];
  const pages=()=>$$('.score-view__page').filter(p=>$('img[alt="Page of student work"],img.cm-aspect-img',p));
  function collect(){
    let question='Feedback', number=0;
    return pages().map(page=>{
      const container=page.closest('.score-view__page-container')||page.parentElement;
      const label=$('.question-label',container);
      if(label){question=label.textContent.trim();number=0;}
      number++;
      const comments=$$('.cm-comment',page).map(original=>{
        const content=$('.comment__preview-container .processed-text',original)||$('.comment__preview-container',original);
        if(!content)return null;
        const clone=content.cloneNode(true);
        $$('.MathJax',clone).forEach(m=>{
          const math=$('.MJX_Assistive_MathML',m);
          m.replaceWith(document.createTextNode((math||m).textContent));
        });
        $$('script,style,.MathJax_Preview,mjx-assistive-mml',clone).forEach(n=>n.remove());
        const text=clone.textContent.replace(/\s+/g,' ').trim();
        return {text,original,x:parseFloat(original.style.left)||0,y:parseFloat(original.style.top)||0};
      }).filter(c=>c?.text);
      return {page,container,question,number,comments};
    });
  }
  const launcher=button('Feedback',()=>{panel.hidden=!panel.hidden;});
  launcher.id='cbf-launcher';launcher.hidden=true;
  const panel=el('aside');panel.id='cbf-panel';panel.hidden=true;panel.setAttribute('aria-label','Assessment feedback');
  const heading=el('h2','Assessment feedback'), toolbar=el('div','','cbf-toolbar'), list=el('div');
  const toggle=button('Show original bubbles',()=>{sideOn=!sideOn;applyMode();});
  const copy=button('Copy all',async()=>{try{await navigator.clipboard.writeText(collect().flatMap(p=>p.comments.map(c=>p.question+' · Page '+p.number+'\n'+c.text)).join('\n\n'));copy.textContent='Copied!';}catch{copy.textContent='Copy failed';}setTimeout(()=>copy.textContent='Copy all',1500);});
  toolbar.append(copy,toggle,button('Close',()=>panel.hidden=true));panel.append(heading,toolbar,list);
  document.body.append(launcher,panel);
  function applyMode(){document.body.classList.toggle('cbf-side-on',sideOn&&pages().length>0);toggle.textContent=sideOn?'Show original bubbles':'Show side cards';}
  function makeCard(p,c,i,side=false){
    const card=el('div','','cbf-card');
    card.append(el('small',p.question+' · Page '+p.number+' · Comment '+(i+1)),el('p',c.text));
    if(!side)card.append(button('View page ↗',()=>{panel.hidden=true;p.page.scrollIntoView({block:'center',behavior:'smooth'});p.page.classList.add('cbf-flash');setTimeout(()=>p.page.classList.remove('cbf-flash'),1800);}));
    return card;
  }
  function refresh(){
    installExport();
    if(location.href!==currentURL){currentURL=location.href;signature='';cached=[];panel.hidden=true;}
    const data=collect();
    if(data.some(p=>p.comments.length))cached=data;
    const count=data.reduce((a,p)=>a+p.comments.length,0);
    launcher.hidden=!data.length;
    const title='Feedback ('+count+')';if(launcher.textContent!==title)launcher.textContent=title;
    if(!data.length)panel.hidden=true;
    applyMode();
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
    const url=src.currentSrc||src.src;
    const result=await chrome.runtime.sendMessage({type:'CBF_IMAGE',url});
    if(result?.error)throw Error(result.error);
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
  async function download(feedback,label){
    if(busy)return;busy=true;
    try{
      const data=collect();if(!data.length)throw Error('No submission pages found.');
      if(feedback&&data.every(p=>!p.comments.length)&&cached.some(p=>p.comments.length))throw Error('Enable Crowdmark feedback before exporting annotations.');
      const pdfPages=[];
      for(let i=0;i<data.length;i++){
        label.textContent='Exporting '+(i+1)+'/'+data.length;
        const c=await renderPage(data[i],feedback);
        const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.97));
        if(!blob)throw Error('Page image encoding failed');pdfPages.push({width:c.width,height:c.height,jpeg:new Uint8Array(await blob.arrayBuffer())});
      }
      const url=URL.createObjectURL(CBFPDF.buildPDF(pdfPages)),a=el('a');
      a.href=url;a.download=(location.pathname.split('/').filter(Boolean).pop()||'assignment')+(feedback?'-feedback':'-original')+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){alert('Crowdmark PDF: '+e.message);}finally{busy=false;label.textContent='Download PDF';}
  }
  function installExport(){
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
  let timer;new MutationObserver(mutations=>{if(mutations.every(m=>m.target.closest?.('#cbf-panel,#cbf-pdf,#cbf-launcher,.cbf-side')))return;clearTimeout(timer);timer=setTimeout(refresh,150);}).observe(document.body,{subtree:true,childList:true,characterData:true});
  refresh();
})();
