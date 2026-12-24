// User-controlled session launcher. No content scripts, private API calls, cookies, or message reads.
const TEAMS_URL='https://teams.live.com/v2';
let opening;
async function openTeams({active=false}={}){
 if(opening)return opening;
 opening=(async()=>{
   const tabs=await chrome.tabs.query({url:'https://teams.live.com/*'});
   const existing=tabs.find(t=>t.pinned)??tabs[0];
   if(existing?.id!==undefined){
     if(active){await chrome.tabs.update(existing.id,{active:true});if(existing.windowId!==undefined)await chrome.windows.update(existing.windowId,{focused:true});}
     return {opened:false};
   }
   await chrome.tabs.create({url:TEAMS_URL,pinned:true,active});
   return {opened:true};
 })();
 try{return await opening;}finally{opening=undefined;}
}
chrome.runtime.onStartup.addListener(async()=>{
 try{const {autoOpen}=await chrome.storage.local.get('autoOpen');if(autoOpen===true)await openTeams();}
 catch{/* Browser startup may not yet have a normal window. No login retries or scrambling. */}
});
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('popup.html')||request?.type!=='open-teams')return;
 openTeams({active:true}).then(result=>sendResponse({ok:true,...result}),()=>sendResponse({ok:false}));
 return true;
});
