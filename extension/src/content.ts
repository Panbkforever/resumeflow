import { scanPage, fillPage, expandPage } from '../../shared/dom';
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if (sender.id !== chrome.runtime.id) return;
  if (message.type === 'RF_PING') {sendResponse({ok:true,version:chrome.runtime.getManifest().version});return;}
  if (message.type === 'RF_SCAN') {sendResponse({scan:scanPage()});return;}
  if(message.type==='RF_EXPAND'){expandPage(message.scan_id,message.url,message.desired).then(sendResponse).catch(e=>sendResponse({error:e.message}));return true;}
  if (message.type === 'RF_FILL') {
    fillPage(message.scan_id,message.url,message.writes).then(outcomes=>sendResponse({outcomes})).catch(e=>sendResponse({error:e.message}));
    return true;
  }
});
