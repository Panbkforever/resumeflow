import {activePage,ensurePageAccess,PageAccessError,verifyFillTarget} from './page-access';
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('panel.html'))) return;
  if (!['SCAN_ACTIVE','FILL_ACTIVE','EXPAND_ACTIVE'].includes(message.type)) return;
  (async()=>{
    const tab=await activePage(message.window_id);
    if(message.type!=='SCAN_ACTIVE')verifyFillTarget(tab,message);
    await ensurePageAccess(tab);
    const result = await chrome.tabs.sendMessage(tab.id,message.type === 'SCAN_ACTIVE' ? {type:'RF_SCAN'} : {type:message.type==='EXPAND_ACTIVE'?'RF_EXPAND':'RF_FILL',scan_id:message.scan_id,url:message.url,writes:message.writes,desired:message.desired});
    if (result.error) throw new Error(result.error);
    return {...result,tab_id:tab.id};
  })().then(result=>sendResponse(result)).catch(error=>sendResponse({error:error.message || '无法访问页面，请重新扫描',code:error instanceof PageAccessError?error.code:'PAGE_UNAVAILABLE',origin:error instanceof PageAccessError?error.origin:undefined}));
  return true;
});
