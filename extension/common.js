(function(root){
  const defaults={panel:true,sideCards:true,annotationWidth:32,fontSize:14,pdf:true,checklists:true,bookmarks:true,bulk:true,
    courseGrades:true,courseColors:false,courseSort:true,courseFilter:true,courseSearch:true,courseSelect:true,
    courseSelectAll:true,courseSelectedDownload:true,courseExport:true,courseStats:true,courseManualMarks:true,
    courseCalculator:true,appearance:'light',highContrast:false,reduceMotion:false,compactAssignments:false,
    textScale:100,focusHighlights:true};
  function validPreference(key, value) {
    if (!Object.hasOwn(defaults, key)) return false;
    if (typeof defaults[key] === 'boolean') return typeof value === 'boolean';
    if (key === 'appearance') return ['light', 'dark', 'system'].includes(value);
    const [min, max] = key === 'fontSize' ? [12, 20] : key === 'textScale' ? [100, 130] : [25, 45];
    return Number.isInteger(value) && value >= min && value <= max;
  }
  const courseParallelism = { marks: 3, pdf: 2 };
  async function runCourseBatch(items, mode, shouldContinue, task) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(items.length, courseParallelism[mode]) }, async (_, lane) => {
      while (next < items.length && shouldContinue()) {
        const index = next++;
        await task(items[index], index, lane);
      }
    }));
  }
  function assessmentURL(input,base='https://app.crowdmark.com'){
    try{const u=new URL(input,base);if(u.origin!=='https://app.crowdmark.com'||!/^\/student\/assessments\/[^/]+\/?$/.test(u.pathname))return null;return u.origin+u.pathname.replace(/\/$/,'');}catch{return null;}
  }
  function courseURL(input){
    try{const u=new URL(input);return u.origin==='https://app.crowdmark.com'&&/^\/student\/courses\/[^/]+\/?$/.test(u.pathname)?u.origin+u.pathname.replace(/\/$/,''):null;}catch{return null;}
  }
  function studyRoute(input) {
    try {
      const url = new URL(input);
      if (url.origin !== 'https://app.crowdmark.com' || url.username || url.password) return null;
      const assessment = assessmentURL(url);
      const course = courseURL(url);
      if (assessment) return { type: 'assessment', url: assessment, id: assessment.split('/').at(-1) };
      if (course) return { type: 'course', url: course, id: course.split('/').at(-1) };
      if (/^\/student(?:\/courses)?\/?$/.test(url.pathname)) {
        return { type: 'index', url: url.origin + url.pathname.replace(/\/$/, '') };
      }
      return null;
    } catch { return null; }
  }
  function bulkTarget(sender,course,target){
    // Chrome may report the original document URL after client-side navigation.
    // Authenticate the sending frame's origin, then validate its current course URL.
    let origin;
    try{origin=sender.origin||new URL(sender.url).origin;}catch{return null;}
    if(origin!=='https://app.crowdmark.com'||sender.frameId!==0||!sender.tab||!courseURL(course))return null;
    return assessmentURL(target);
  }
  function assetURL(input){
    try{const u=new URL(input);return u.origin==='https://assets.crowdmark.com'&&!u.username&&!u.password?u.href:null;}catch{return null;}
  }
  function rasterMime(bytes){
    if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
    if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return 'image/png';
    if(bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80)return 'image/webp';
    if(bytes[0]===71&&bytes[1]===73&&bytes[2]===70)return 'image/gif';
    return null;
  }
  async function retryTabEdit(operation,wait,attempts=8){
    for(let i=0;;i++){
      try{return await operation();}
      catch(e){
        if(i+1>=attempts||!/tabs cannot be edited|dragging a tab|tab strip is not editable/i.test(e?.message||String(e)))throw e;
        await wait(Math.min(2000,250*2**i));
      }
    }
  }
  async function withTimeout(promise, ms, message, signal) {
    let timer, abort;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        if (signal?.aborted) { reject(signal.reason); return; }
        timer = setTimeout(() => reject(Error(message)), ms);
        if (signal) {
          abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
        }
      })]);
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener('abort', abort);
    }
  }
  function safeName(s){return String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().slice(0,100)||'assignment';}
  function uniqueNames(items){const seen=new Set();return items.map(item=>{const base=safeName(item.name);let name=base,i=2;while(seen.has(name.toLowerCase()))name=base+' ('+i+++')';seen.add(name.toLowerCase());return {...item,name};});}
  function commentKey(url,p,c,index){const value=JSON.stringify([url,p.question,p.number,c.text,index]);let hash=2166136261;for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}return url+'|'+(hash>>>0).toString(16);}
  root.CBFCommon={defaults,validPreference,courseParallelism,runCourseBatch,assessmentURL,courseURL,studyRoute,bulkTarget,assetURL,rasterMime,retryTabEdit,withTimeout,safeName,uniqueNames,commentKey};
})(globalThis);
