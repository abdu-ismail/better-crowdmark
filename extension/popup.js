const {defaults,assessmentURL}=CBFCommon;
const inputs=[...document.querySelectorAll('[data-setting]')];
const status=document.querySelector('#status');
async function refresh(){
  const state=await chrome.storage.local.get(['settings','bookmarks']);
  const settings={...defaults,...state.settings};
  for(const input of inputs){const v=settings[input.dataset.setting];if(input.type==='checkbox')input.checked=v;else input.value=v;}
  document.querySelector('#width-value').value=settings.annotationWidth+'%';
  document.querySelector('#size-value').value=settings.fontSize+' px';
  const box=document.querySelector('#bookmarks');box.replaceChildren();
  const bookmarks=state.bookmarks||{};
  Object.entries(bookmarks).forEach(([url,title])=>{if(!assessmentURL(url))return;const row=document.createElement('div');row.className='bookmark';const a=document.createElement('a');a.href=url;a.textContent=title;a.target='_blank';a.rel='noopener';const b=document.createElement('button');b.textContent='Remove';b.onclick=async()=>{const latest=(await chrome.storage.local.get('bookmarks')).bookmarks||{};delete latest[url];await chrome.storage.local.set({bookmarks:latest});refresh();};row.append(a,b);box.append(row);});
  if(!box.childElementCount)box.textContent='No saved assignments yet.';
}
for(const input of inputs)input.addEventListener('change',async()=>{const {settings={}}=await chrome.storage.local.get('settings');settings[input.dataset.setting]=input.type==='checkbox'?input.checked:Number(input.value);await chrome.storage.local.set({settings});status.textContent='Saved';refresh();});
document.querySelector('#reset').onclick=async()=>{await chrome.storage.local.set({settings:{...defaults}});status.textContent='Settings reset';refresh();};
refresh();
