const auto=document.querySelector('#auto'),status=document.querySelector('#status'),button=document.querySelector('#open');
async function restore(){try{const {autoOpen}=await chrome.storage.local.get('autoOpen');auto.checked=autoOpen===true;}catch{status.textContent='Could not read settings.';}}
auto.addEventListener('change',async()=>{try{await chrome.storage.local.set({autoOpen:auto.checked});status.textContent=auto.checked?'Reopen enabled.':'Reopen disabled.';}catch{await restore();status.textContent='Could not save settings.';}});
button.addEventListener('click',async()=>{button.disabled=true;try{const r=await chrome.runtime.sendMessage({type:'open-teams'});status.textContent=r?.ok?'Teams opened. Sign in if asked.':'Could not open Teams.';}catch{status.textContent='Could not open Teams.';}finally{button.disabled=false;}});
restore();
