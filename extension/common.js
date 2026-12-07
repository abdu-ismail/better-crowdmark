(function(root){
  const defaults={panel:true,sideCards:true,annotationWidth:32,fontSize:14,pdf:true,checklists:true,bookmarks:true,bulk:true};
  function assessmentURL(input,base='https://app.crowdmark.com'){
    try{const u=new URL(input,base);if(u.origin!=='https://app.crowdmark.com'||!/^\/student\/assessments\/[^/]+\/?$/.test(u.pathname))return null;return u.origin+u.pathname.replace(/\/$/,'');}catch{return null;}
  }
  function courseURL(input){
    try{const u=new URL(input);return u.origin==='https://app.crowdmark.com'&&/^\/student\/courses\/[^/]+\/?$/.test(u.pathname)?u.origin+u.pathname.replace(/\/$/,''):null;}catch{return null;}
  }
  function bulkTarget(sender,course,target){
    // Chrome may report the original document URL after client-side navigation.
    // Authenticate the sending frame's origin, then validate its current course URL.
    let origin;
    try{origin=sender.origin||new URL(sender.url).origin;}catch{return null;}
    if(origin!=='https://app.crowdmark.com'||sender.frameId!==0||!sender.tab||!courseURL(course))return null;
    return assessmentURL(target);
  }
  function safeName(s){return String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().slice(0,100)||'assignment';}
  function uniqueNames(items){const seen=new Set();return items.map(item=>{const base=safeName(item.name);let name=base,i=2;while(seen.has(name.toLowerCase()))name=base+' ('+i+++')';seen.add(name.toLowerCase());return {...item,name};});}
  function commentKey(url,p,c,index){const value=JSON.stringify([url,p.question,p.number,c.text,index]);let hash=2166136261;for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}return url+'|'+(hash>>>0).toString(16);}
  root.CBFCommon={defaults,assessmentURL,courseURL,bulkTarget,safeName,uniqueNames,commentKey};
})(globalThis);
