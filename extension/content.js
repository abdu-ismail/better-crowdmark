(() => {
  'use strict';
  const $=(s,n=document)=>n.querySelector(s);
  const $$=(s,n=document)=>Array.from(n.querySelectorAll(s));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(text,fn)=>{const n=el('button',text);n.type='button';n.addEventListener('click',fn);return n;};
  function featherIcon(iconPath) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svgNS, 'svg');
    for (const [name, value] of Object.entries({
      class: 'feather', width: '24', height: '24', viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'
    })) icon.setAttribute(name, value);
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', iconPath);
    icon.append(path);
    return icon;
  }
  function toolbarButton(text, onClick, iconPath) {
    const control = button('', onClick);
    control.className = 'link--button feather-icon cbf-toolbar-action';
    control.append(featherIcon(iconPath), document.createTextNode(text));
    return control;
  }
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

  const courseLists = new WeakMap();
  let bookmarkCourse, courseIdentity, courseBookmarkRequest = 0;
  let pinned = new Set();

  function courseAssignmentLink(row) {
    if (row.tagName !== 'TR') return null;
    return $$('a[href]', row).find(link => link.closest('tr') === row && link.getClientRects().length
      && !link.closest('[hidden], [aria-hidden="true"]') && link.textContent.trim()
      && CBFCommon.assessmentURL(link.href));
  }

  function sortCourseBookmarks() {
    if (!CBFCommon.courseURL(location.href)) return;
    const bookmarks = settings.bookmarks ? pinned : new Set();
    for (const group of $$('main table > tbody, [role="main"] table > tbody')) {
      const current = [...group.children];
      const present = new Set(current);
      const previous = courseLists.get(group);
      const existing = previous && new Set(previous.order);
      const surviving = previous?.rendered.filter(row => present.has(row));
      let order = current;
      if (previous && current.filter(row => existing.has(row)).every((row, index) =>
        row === surviving[index])) {
        // Preserve the native relative order across our own moves and appended rows.
        order = previous.order.filter(row => present.has(row));
        for (const [index, row] of current.entries()) {
          if (existing.has(row)) continue;
          const next = current.slice(index + 1).find(item => existing.has(item));
          order.splice(next ? order.indexOf(next) : order.length, 0, row);
        }
      }
      const rendered = [], saved = [], others = [];
      const flush = () => { rendered.push(...saved, ...others); saved.length = 0; others.length = 0; };
      for (const row of order) {
        const link = courseAssignmentLink(row);
        const selected = link && bookmarks.has(CBFCommon.assessmentURL(link.href));
        const icon = row.querySelector('.cbf-course-bookmark');
        if (icon && (!selected || icon.parentElement !== link)) icon.remove();
        if (!link) { flush(); rendered.push(row); continue; }
        if (selected && !link.querySelector('.cbf-course-bookmark')) {
          const mark = featherIcon('M6 4h12v16l-6-4-6 4z');
          mark.classList.add('cbf-course-bookmark');
          mark.setAttribute('role', 'img');
          mark.removeAttribute('aria-hidden');
          mark.setAttribute('aria-label', 'Bookmarked');
          link.prepend(mark);
        }
        (selected ? saved : others).push(row);
      }
      flush();
      for (const [index, row] of rendered.entries()) {
        if (group.children[index] !== row) group.insertBefore(row, group.children[index] || null);
      }
      courseLists.set(group, { order, rendered });
    }
  }

  async function loadCourseBookmarks() {
    const url = CBFCommon.courseURL(location.href), identity = CBFCachePage.identity();
    const request = ++courseBookmarkRequest;
    if (url !== bookmarkCourse || identity !== courseIdentity) pinned = new Set();
    bookmarkCourse = url;
    courseIdentity = identity;
    if (!url || !identity) { sortCourseBookmarks(); return; }
    const result = await localMessage({ type: 'CBF_CACHE_STUDY', action: 'course-bookmarks', url });
    if (request !== courseBookmarkRequest || url !== CBFCommon.courseURL(location.href)
        || identity !== CBFCachePage.identity()) return;
    pinned = new Set(result?.ok ? result.urls : []);
    sortCourseBookmarks();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadCourseBookmarks();
  });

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
    if (Object.keys(changes).some(key => key.startsWith('saved:'))) {
      loadSaved();
      loadCourseBookmarks();
    }
  });
  const extractedPages=()=>assessment() ? CBFExtract.collectPages(document,location.href) : [];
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
  const launcher = toolbarButton('Feedback', () => setPanel(panel.hidden, true),
    'M4 5h16v11H9l-5 4z');
  const feedbackLabel = launcher.lastChild;
  launcher.id = 'cbf-launcher';
  launcher.hidden = true;
  launcher.setAttribute('aria-controls', 'cbf-panel');
  launcher.setAttribute('aria-expanded', 'false');

  const panel = el('aside', '', 'cbf-ui');
  panel.id = 'cbf-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'cbf-panel-heading');
  const heading = el('h2', 'Assessment feedback');
  heading.id = 'cbf-panel-heading';
  heading.tabIndex = -1;
  const toolbar = el('div', '', 'cbf-toolbar');
  const list = el('div', '', 'cbf-feedback-list');
  const progress = el('p', '', 'cbf-progress');
  progress.setAttribute('role', 'status');

  const notice = el('p', '', 'cbf-ui cbf-notice');
  notice.id = 'cbf-page-notice';
  notice.setAttribute('role', 'status');
  let noticeTimer;
  function notify(message, tone = 'neutral', persistent = false) {
    clearTimeout(noticeTimer);
    notice.dataset.tone = tone;
    notice.textContent = message;
    if (message && !persistent) noticeTimer = setTimeout(() => { notice.textContent = ''; }, tone === 'error' ? 9000 : 5000);
  }

  function setPanel(open, moveFocus = false) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (moveFocus) (open ? heading : launcher).focus();
  }

  const toggle = button('Side cards', async () => {
    toggle.disabled = true;
    const value = !sideOn;
    const result = await localMessage({ type: 'CBF_CACHE_PREF', key: 'sideCards', value });
    toggle.disabled = false;
    if (result?.ok) {
      settings.sideCards = value;
      sideOn = value;
      applyMode();
    } else {
      notify('Could not update the annotation layout.', 'error');
    }
  });
  const help = el('span', '', 'cbf-help');
  const tooltip = el('span', 'Switch between side cards and Crowdmark’s original comment bubbles.', 'cbf-tooltip');
  tooltip.id = 'cbf-side-tip';
  tooltip.setAttribute('role', 'tooltip');
  toggle.setAttribute('aria-describedby', tooltip.id);
  help.append(toggle, tooltip);
  help.addEventListener('pointerleave', () => delete help.dataset.dismissed);
  help.addEventListener('focusout', () => delete help.dataset.dismissed);
  help.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !help.hasAttribute('data-dismissed')) {
      help.dataset.dismissed = '';
      event.stopPropagation();
    }
  });

  const copy = button('Copy all', async () => {
    try {
      await navigator.clipboard.writeText(collect().flatMap(p =>
        p.comments.map(c => p.question + ' · Page ' + p.number + '\n' + c.text)).join('\n\n'));
      notify('Feedback copied.', 'success');
    } catch {
      notify('Could not copy feedback. Try again or select the text to copy it manually.', 'error');
    }
  });
  const close = button('Close', () => setPanel(false, true));
  close.setAttribute('aria-label', 'Close assessment feedback');
  for (const control of [toggle, copy, close]) control.className = 'cbf-button';
  const header = el('div', '', 'cbf-panel-header');
  header.append(heading, close);
  toolbar.append(copy, help);
  header.append(toolbar, progress);
  panel.append(header, list);
  const assessmentTools = el('div');
  assessmentTools.id = 'cbf-assessment-tools';
  assessmentTools.setAttribute('role', 'group');
  assessmentTools.setAttribute('aria-label', 'BetterCrowdmark');
  const toolLabel = el('span', 'BetterCrowdmark', 'cbf-assessment-tools-label');
  toolLabel.setAttribute('aria-hidden', 'true');
  assessmentTools.append(toolLabel, launcher);
  document.body.append(panel, notice);

  const sidebarSettings = el('details');
  sidebarSettings.id = 'cbf-sidebar-settings';
  const sidebarTrigger = el('summary', '', 'student-sidenav__help-link cbf-sidebar-trigger');
  const cog = featherIcon('M10 3h4l.5 2.5 1.6.9 2.4-.8 2 3.4-1.9 1.7v1.8l1.9 1.7-2 3.4-2.4-.8-1.6.9-.5 2.6h-4l-.5-2.6-1.6-.9-2.4.8-2-3.4 1.9-1.7v-1.8l-1.9-1.7 2-3.4 2.4.8 1.6-.9z M15 11.6a3 3 0 1 1-6 0 3 3 0 1 1 6 0z');
  sidebarTrigger.append(cog, document.createTextNode('BetterCrowdmark settings'));
  const sidebarForm = el('div', '', 'cbf-sidebar-settings-form');
  const sidebarStatus = el('p', '', 'cbf-sidebar-settings-status');
  sidebarStatus.setAttribute('role', 'status');
  const sidebarControls = new Map();
  for (const [key, title] of [
    ['panel', 'Feedback panel'], ['sideCards', 'Side annotation cards'],
    ['checklists', 'Correction checklists'], ['pdf', 'Assignment PDF downloads'],
    ['bulk', 'Bulk PDF downloads'], ['bookmarks', 'Assignment bookmarks']
  ]) {
    const label = el('label', '', 'toggle-switch--label');
    const input = el('input', '', 'toggle-switch__input');
    const track = el('span', '', 'toggle-switch__switch');
    track.setAttribute('aria-hidden', 'true');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = settings[key];
    input.addEventListener('change', async () => {
      input.disabled = true;
      track.classList.add('toggle-switch__switch--is-disabled');
      const result = await localMessage({ type: 'CBF_CACHE_PREF', key, value: input.checked });
      input.disabled = false;
      track.classList.remove('toggle-switch__switch--is-disabled');
      if (!result?.ok) input.checked = settings[key];
      sidebarStatus.toggleAttribute('data-error', !result?.ok);
      sidebarStatus.textContent = result?.ok ? 'Setting saved.' : 'Could not save the setting.';
    });
    sidebarControls.set(key, input);
    label.append(el('span', title), input, track);
    sidebarForm.append(label);
  }
  sidebarForm.append(sidebarStatus);
  sidebarSettings.append(sidebarTrigger, sidebarForm);
  sidebarSettings.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !sidebarSettings.open) return;
    sidebarSettings.open = false;
    sidebarTrigger.focus();
    event.preventDefault();
  });
  document.addEventListener('click', event => {
    if (sidebarSettings.open && !sidebarSettings.contains(event.target)) sidebarSettings.open = false;
  });

  const sidebarHelp = () => $('.student-sidenav > a.student-sidenav__help-link');

  function installSidebarSettings() {
    const help = sidebarHelp();
    if (!help) {
      sidebarSettings.open = false;
      sidebarSettings.remove();
      return;
    }
    if (help.previousElementSibling !== sidebarSettings) help.before(sidebarSettings);
    for (const [key, input] of sidebarControls) input.checked = settings[key];
  }

  function applyMode() {
    document.body.classList.toggle('cbf-side-on', sideOn);
    toggle.setAttribute('aria-pressed', String(sideOn));
  }

  function makeCard(p, c, i, side = false) {
    const card = el('article', '', 'cbf-card');
    const details = el('h3', p.question + ' · Page ' + p.number + ' · Comment ' + (i + 1));
    card.append(details, el('p', c.text));
    const key = keyFor(p, c, i);
    if (settings.checklists) {
      const label = el('label', '', 'cbf-check');
      const input = el('input');
      input.type = 'checkbox';
      input.dataset.cbfFocus = key;
      input.setAttribute('aria-label', 'Addressed: ' + details.textContent);
      input.checked = !!corrections[key];
      card.classList.toggle('cbf-done', input.checked);
      label.append(input, document.createTextNode('Addressed'));
      card.append(label);
      input.addEventListener('change', async () => {
        const result = await savedAction('correction', { hash: key.split('|').at(-1), checked: input.checked });
        if (!result?.ok) {
          input.checked = !!corrections[key];
          notify('Open a signed-in Crowdmark assessment to save corrections.', 'error');
        }
      });
    }
    if (!side) {
      const jump = button('View page', () => {
        setPanel(false);
        if (!p.page.hasAttribute('tabindex')) {
          p.page.tabIndex = -1;
          p.page.addEventListener('blur', () => p.page.removeAttribute('tabindex'), { once: true });
        }
        p.page.focus({ preventScroll: true });
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        p.page.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
      });
      jump.className = 'cbf-button';
      jump.dataset.cbfFocus = key + ':page';
      jump.setAttribute('aria-label', 'View ' + p.question + ', page ' + p.number);
      card.append(jump);
    }
    return card;
  }

  function refresh() {
    const nativeToolbar = assessment() && $('.score-view__actions');
    if (nativeToolbar && assessmentTools.nextElementSibling !== nativeToolbar) {
      nativeToolbar.before(assessmentTools);
    } else if (!nativeToolbar) {
      assessmentTools.remove();
    }
    installExport(nativeToolbar);
    installBookmark(nativeToolbar);
    installBulk();
    sortCourseBookmarks();
    installSidebarSettings();
    if (location.href !== currentURL) {
      currentURL = location.href;
      sidebarSettings.open = false;
      signature = '';
      cached = [];
      setPanel(false);
      notify('');
    }
    const data = collect();
    if (data.some(p => p.comments.length)) cached = data;
    const count = data.reduce((total, p) => total + p.comments.length, 0);
    launcher.hidden = !data.length || !settings.panel;
    assessmentTools.hidden = launcher.hidden && !assessmentTools.querySelector('#cbf-pdf, #cbf-bookmark');
    if (launcher.hidden || !nativeToolbar) setPanel(false);
    const title = 'Feedback (' + count + ')';
    if (feedbackLabel.data !== title) feedbackLabel.data = title;
    copy.disabled = !count;
    toggle.disabled = !count;
    applyMode();
    const done = data.reduce((n, p) => n + p.comments.filter((c, i) => corrections[keyFor(p, c, i)]).length, 0);
    const summary = settings.checklists && count ? done + ' of ' + count + ' comments addressed' : '';
    if (progress.textContent !== summary) progress.textContent = summary;
    const next = JSON.stringify(data.map(p => [p.question, p.number, p.comments.map(c => c.text)]));
    if (next === signature && data.every(p => !p.comments.length || p.page.nextElementSibling?.matches('.cbf-side'))) return;
    signature = next;
    const focused = document.activeElement;
    const focusedKey = focused?.dataset.cbfFocus;
    const focusedInPanel = panel.contains(focused);
    list.replaceChildren();
    $$('.cbf-side').forEach(node => node.remove());
    $$('.cbf-page-layout').forEach(node => node.classList.remove('cbf-page-layout'));
    $$('.cbf-page-with-side').forEach(node => node.classList.remove('cbf-page-with-side'));
    for (const p of data) {
      if (!p.comments.length) continue;
      const side = el('aside', '', 'cbf-ui cbf-side');
      side.setAttribute('aria-label', p.question + ', page ' + p.number + ' feedback');
      side.append(el('h3', 'Page feedback', 'cbf-side-heading'));
      p.comments.forEach((c, i) => {
        side.append(makeCard(p, c, i, true));
        list.append(makeCard(p, c, i));
      });
      p.container.classList.add('cbf-page-layout');
      p.page.classList.add('cbf-page-with-side');
      p.page.after(side);
    }
    if (!count) list.append(el('p', 'No comments are visible. If Crowdmark has released feedback, turn it on in the assessment.', 'cbf-empty'));
    if (focusedKey) {
      const root = focusedInPanel ? panel : document;
      const replacements = focusedInPanel ? $$('[data-cbf-focus]', root) : $$('.cbf-side [data-cbf-focus]', root);
      const replacement = replacements.find(node => node.dataset.cbfFocus === focusedKey);
      (replacement || (focusedInPanel && !panel.hidden ? heading : null))?.focus({ preventScroll: true });
    }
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
  async function download(feedback, trigger) {
    if (busy || bulkRendering) return;
    busy = true;
    trigger.setAttribute('aria-disabled', 'true');
    const name = location.pathname.split('/').filter(Boolean).at(-1) || 'assignment';
    try {
      const pdf = await createPDF(feedback, (i, total) => notify('Exporting page ' + i + ' of ' + total + '…', 'neutral', true));
      saveBlob(pdf, name + (feedback ? '-feedback' : '-original') + '.pdf');
      notify('PDF download started.', 'success');
    } catch (error) {
      notify('Could not export the PDF. ' + error.message, 'error');
    } finally {
      busy = false;
      trigger.removeAttribute('aria-disabled');
    }
  }

  let bulkRendering = false;
  async function bulkRender(message) {
    if (assessment() !== message.url || !$('.score-view__actions button:has(.feather-printer)') || !pages().length) {
      return { pending: true };
    }
    if (busy || bulkRendering) return { error: 'An export is already running in this tab.' };
    bulkRendering = true;
    try {
      if (message.student && await CBFCachePage.account() !== message.student) {
        throw Error('The Crowdmark account changed during export.');
      }
      let pdf;
      try { pdf = await createPDF(!!message.feedback, () => {}, true); }
      catch (error) {
        if (document.hidden && /image|decode|load/i.test(error.message)) return { pending: true };
        throw error;
      }
      if (assessment() !== message.url || (message.student && await CBFCachePage.account() !== message.student)) {
        throw Error('The Crowdmark page or account changed during export.');
      }
      if (pdf.size > 20e6) throw Error('PDF exceeds the bulk export size limit');
      const data = new Uint8Array(await pdf.arrayBuffer());
      let raw = '';
      for (let i = 0; i < data.length; i += 16384) raw += String.fromCharCode(...data.subarray(i, i + 16384));
      return { data: btoa(raw) };
    } finally { bulkRendering = false; }
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (message?.type === 'CBF_BULK_CHECK') {
      const matches = () => CBFCommon.courseURL(location.href) === message.course
        && courseLinks().some(item => item.url === message.url);
      if (!matches()) { respond({ ok: false }); return; }
      CBFCachePage.account().then(student => respond({ ok: matches(), student }), () => respond({ ok: false }));
      return true;
    }
    if (message?.type !== 'CBF_BULK_RENDER') return;
    bulkRender(message).then(respond, error => respond({ error: error.message }));
    return true;
  });
  function updateBookmark() {
    const control = $('#cbf-bookmark');
    if (!control) return;
    const saved = !!bookmarks[assessment()];
    if (control.getAttribute('aria-pressed') !== String(saved)) control.setAttribute('aria-pressed', String(saved));
  }

  function installBookmark(toolbar) {
    const old = assessmentTools.querySelector('#cbf-bookmark');
    if (!settings.bookmarks || !toolbar) {
      old?.remove();
      return;
    }
    if (old) {
      updateBookmark();
      return;
    }
    const control = toolbarButton('Bookmark', async () => {
      const url = assessment();
      if (!url || control.getAttribute('aria-busy') === 'true') return;
      control.setAttribute('aria-busy', 'true');
      const name = $('main h1, h1')?.textContent?.trim() || new URL(url).pathname.split('/').pop();
      const result = await savedAction('bookmark', { name });
      control.removeAttribute('aria-busy');
      if (result?.ok) {
        await loadSaved();
        if (assessment() === url) notify(bookmarks[url] ? 'Assignment bookmarked.' : 'Bookmark removed.', 'success');
      } else {
        notify('Open a signed-in Crowdmark assessment to save bookmarks.', 'error');
      }
    }, 'M6 4h12v16l-6-4-6 4z');
    control.id = 'cbf-bookmark';
    assessmentTools.append(control);
    updateBookmark();
  }

  function courseLinks() {
    const seen = new Map();
    for (const anchor of $$('a[href]')) {
      if (anchor.closest('#cbf-study, [hidden], [aria-hidden="true"]') || !anchor.getClientRects().length
          || getComputedStyle(anchor).visibility !== 'visible') continue;
      const url = CBFCommon.assessmentURL(anchor.href);
      if (!url || seen.has(url)) continue;
      const name = anchor.textContent.trim().replace(/\s+/g, ' ') || new URL(url).pathname.split('/').pop();
      seen.set(url, { url, name });
    }
    return [...seen.values()];
  }

  function installBulk() {
    const old = $('#cbf-bulk');
    if (!settings.bulk || !CBFCommon.courseURL(location.href) || !courseLinks().length) {
      old?.remove();
      return;
    }
    const heading = $('main h1, [role=main] h1');
    if (!heading || old) return;
    const control = toolbarButton('Bulk download PDFs', openBulk,
      'M3 7h7l2 2h9v10H3z M6 4h12');
    control.id = 'cbf-bulk';
    control.setAttribute('aria-haspopup', 'dialog');
    heading.after(control);
  }

  function openBulk() {
    if ($('#cbf-bulk-dialog')) return;
    const courseURL = location.href;
    const dialog = el('dialog', '', 'cbf-ui');
    dialog.id = 'cbf-bulk-dialog';
    dialog.setAttribute('aria-labelledby', 'cbf-bulk-heading');
    const heading = el('h2', 'Download course assignments');
    heading.id = 'cbf-bulk-heading';
    const intro = el('p', 'Keep this course tab open while BetterCrowdmark exports your selections in a separate tab.');
    const modeLabel = el('label', 'PDF format', 'cbf-bulk-format');
    const mode = el('select');
    for (const [value, label] of [['clean', 'Without feedback'], ['feedback', 'With feedback']]) {
      const option = el('option', label);
      option.value = value;
      mode.append(option);
    }
    modeLabel.append(mode);
    const choices = el('fieldset', '', 'cbf-bulk-choices');
    choices.append(el('legend', 'Assignments'));
    const list = el('div', '', 'cbf-bulk-list');
    const rows = courseLinks().map(item => {
      const label = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.checked = true;
      label.append(input, document.createTextNode(item.name));
      list.append(label);
      return { ...item, input };
    });
    choices.append(list);
    const status = el('p', '', 'cbf-notice cbf-bulk-status');
    status.setAttribute('role', 'status');
    const showStatus = (message, tone = 'neutral') => {
      status.textContent = message;
      status.dataset.tone = tone;
    };
    let cancelled = false;
    let running = false;
    const close = button('Cancel', () => {
      if (!running) {
        dialog.close();
      } else if (!cancelled) {
        cancelled = true;
        showStatus('Stopping after the current assessment…');
      }
    });
    close.className = 'cbf-button';
    const start = button('Download ZIP', async () => {
      const selected = CBFCommon.uniqueNames(rows.filter(row => row.input.checked));
      if (!selected.length) {
        showStatus('Select at least one assessment.', 'error');
        return;
      }
      running = true;
      start.disabled = true;
      mode.disabled = true;
      choices.disabled = true;
      close.textContent = 'Stop export';
      close.focus();
      const files = [];
      const failures = [];
      let bytes = 0;
      try {
        for (let i = 0; i < selected.length && !cancelled; i++) {
          const item = selected[i];
          showStatus('Exporting ' + (i + 1) + ' of ' + selected.length + ' · ' + item.name);
          try {
            const result = await chrome.runtime.sendMessage({
              type: 'CBF_BULK_ONE', courseURL, url: item.url, feedback: mode.value === 'feedback'
            });
            if (!result?.data) throw Error(result?.error || 'No returned pages');
            const data = Uint8Array.from(atob(result.data), char => char.charCodeAt(0));
            if (bytes + data.length > 200e6) throw Error('ZIP memory limit reached');
            bytes += data.length;
            files.push({ name: item.name + '.pdf', data });
          } catch (error) {
            failures.push(item.name + ': ' + error.message);
          }
        }
      } finally {
        const cleanup = await localMessage({ type: 'CBF_BULK_FINISH', courseURL });
        if (!cleanup?.ok) failures.push('Could not close the export tab: ' + (cleanup?.error || 'connection closed'));
      }
      const count = files.length;
      let saved = false;
      if (cancelled) failures.push('Cancelled: remaining assessments not processed.');
      if (failures.length) files.push({ name: 'export-report.txt', data: new TextEncoder().encode(failures.join('\n')) });
      try {
        if (count) {
          saveBlob(CBFZip.zip(files), CBFCommon.safeName(new URL(courseURL).pathname.split('/').filter(Boolean).at(-1)) + '-assignments.zip');
          saved = true;
          const summary = count + (count === 1 ? ' PDF exported.' : ' PDFs exported.');
          showStatus(failures.length ? summary + ' See the export report for skipped or interrupted items.' : summary, 'success');
        } else {
          showStatus(failures.length ? 'No PDFs exported. ' + failures.join(' | ') : 'No PDFs exported.', 'error');
        }
      } catch {
        showStatus('Could not create the ZIP. Try exporting fewer assessments.', 'error');
      } finally {
        running = false;
        close.textContent = 'Close';
        if (!saved) {
          cancelled = false;
          start.disabled = false;
          mode.disabled = false;
          choices.disabled = false;
        }
      }
    });
    start.className = 'cbf-button cbf-primary';
    const actions = el('div', '', 'cbf-toolbar');
    actions.append(start, close);
    dialog.append(heading, intro, modeLabel, choices, status, actions);
    dialog.addEventListener('cancel', event => {
      if (running) {
        event.preventDefault();
        close.click();
      }
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      $('#cbf-bulk')?.focus();
    });
    document.body.append(dialog);
    dialog.showModal();
    mode.focus();
  }

  function hideExportMenu(restoreFocus = false) {
    const menu = $('#cbf-menu');
    if (!menu || menu.hidden) return;
    const trigger = $('#cbf-pdf-trigger');
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus();
  }

  function installExport(toolbar) {
    const old = assessmentTools.querySelector('#cbf-pdf');
    const print = toolbar && toolbar.querySelector('button:has(.feather-printer)');
    if (!settings.pdf || !print) {
      old?.remove();
      return;
    }
    if (old) return;
    const wrap = el('div');
    wrap.id = 'cbf-pdf';
    const menu = el('div', '', 'cbf-ui');
    menu.id = 'cbf-menu';
    menu.hidden = true;
    const trigger = toolbarButton('Download PDF', () => {
      if (busy) return;
      if (!menu.hidden) {
        hideExportMenu();
      } else {
        menu.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
      }
    }, 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4');
    trigger.id = 'cbf-pdf-trigger';
    trigger.setAttribute('aria-controls', menu.id);
    trigger.setAttribute('aria-expanded', 'false');
    for (const feedback of [true, false]) {
      const option = button(feedback ? 'With feedback' : 'Without feedback', () => {
        hideExportMenu(true);
        download(feedback, trigger);
      });
      option.className = 'cbf-button';
      menu.append(option);
    }
    wrap.append(trigger, menu);
    launcher.after(wrap);
  }

  document.addEventListener('click', event => {
    const wrap = $('#cbf-pdf');
    if (wrap && !wrap.contains(event.target)) hideExportMenu();
  });
  document.addEventListener('focusin', event => {
    const wrap = $('#cbf-pdf');
    if (wrap && !wrap.contains(event.target)) hideExportMenu();
    if (!panel.hidden && !panel.contains(event.target) && event.target !== launcher) setPanel(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const wrap = $('#cbf-pdf');
    if (wrap?.contains(event.target) && !$('#cbf-menu').hidden) {
      hideExportMenu(true);
      event.preventDefault();
    } else if (!panel.hidden && (panel.contains(event.target) || event.target === launcher)) {
      setPanel(false, true);
      event.preventDefault();
    }
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'CBF_POPUP_PAGE' || sender.id !== chrome.runtime.id || sender.tab
        || sender.url !== chrome.runtime.getURL('popup.html') || message.url !== location.href) return;
    const route = CBFCommon.studyRoute(location.href);
    const graded = route?.type === 'assessment' && !!$('.score-view__actions');
    const controls = { bulk: '#cbf-bulk', feedback: '#cbf-launcher', pdf: '#cbf-pdf-trigger', bookmark: '#cbf-bookmark' };
    const allowed = route?.type === 'course' ? ['bulk'] : graded ? ['feedback', 'pdf', 'bookmark'] : [];
    const available = allowed.filter(action => {
      const control = $(controls[action]);
      return control && !control.hidden && !control.disabled && control.getClientRects().length > 0;
    });
    if (message.action) {
      if (!available.includes(message.action)) { respond({ ok: false }); return; }
      const control = $(controls[message.action]);
      control.focus();
      control.click();
      respond({ ok: true });
      return;
    }
    const heading = $('main h1, [role="main"] h1');
    const name = heading?.getClientRects().length ? heading.innerText.trim().slice(0, 180) : '';
    respond({ ok: true, name, graded, signedIn: !!CBFCachePage.identity(), actions: available });
  });

  CBFExtract.observe(snapshot=>{
    if (savedIdentity !== CBFCachePage.identity() || savedURL !== assessment()) loadSaved();
    if (bookmarkCourse !== CBFCommon.courseURL(location.href) || courseIdentity !== CBFCachePage.identity()) loadCourseBookmarks();
    refresh();
    CBFStudy.mount();
    CBFCachePage.sync(snapshot).then(result => {
      if (result?.ok) CBFStudy.refreshHistory(snapshot.url);
    });
  },{
    contextKey: () => [CBFCachePage.identity(), sidebarHelp()?.previousElementSibling !== sidebarSettings,
      CBFStudy.needsMount()],
    debounceMs:150,
    ignoreMutation:mutation=>{
      const target=mutation.target?.nodeType===1?mutation.target:mutation.target?.parentElement;
      return !!target?.closest?.('#cbf-panel,#cbf-assessment-tools,#cbf-sidebar-settings,#cbf-study,.cbf-side,#cbf-bulk-dialog,#cbf-bulk,#cbf-page-notice,#cbf-bookmark');
    }
  });
})();
