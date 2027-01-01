export type AccessCode='NO_ACTIVE_TAB'|'UNSUPPORTED_PAGE'|'NEED_SITE_PERMISSION'|'PAGE_CHANGED'|'PAGE_UNAVAILABLE';
export class PageAccessError extends Error {
  constructor(message:string,public code:AccessCode,public origin?:string){super(message);}
}

export function requestWebsiteAccess(value:string){
  const url=new URL(value);
  if(url.protocol!=='https:' || url.username || url.password || url.hostname.includes('*'))throw new Error('请粘贴当前招聘网页的 HTTPS 地址；授权范围只包含该网站。');
  return chrome.permissions.request({origins:[url.origin+'/*']});
}

export async function activePage(windowId?:number){
  // A service worker has no own window. Use the side panel's window rather than
  // whichever Chrome window happened to be focused most recently.
  const query=Number.isInteger(windowId)?{active:true,windowId:windowId!}:{active:true,lastFocusedWindow:true};
  const [tab]=await chrome.tabs.query(query);
  if(tab?.id===undefined)throw new PageAccessError('未找到此浏览器窗口的活动标签页。','NO_ACTIVE_TAB');
  if(tab.url && !/^https?:\/\//.test(tab.url))throw new PageAccessError('当前标签页是浏览器内部页，无法读取。请切换到招聘网站的申请表单。','UNSUPPORTED_PAGE');
  // URL can legitimately be absent without a host/activeTab grant. Do not
  // interpret absent metadata as evidence that no application page is open.
  return tab as chrome.tabs.Tab & {id:number};
}

export function verifyFillTarget(tab:{id?:number;url?:string},message:{tab_id:number;url:string}){
  if(tab.id!==message.tab_id || (tab.url && tab.url!==message.url))throw new PageAccessError('当前标签页已变化，请重新扫描并核对预览。','PAGE_CHANGED');
  // The content script additionally verifies its exact URL and scan ID.
}

export async function ensurePageAccess(tab:{id:number;url?:string}){
  try{
    const ping=await chrome.tabs.sendMessage(tab.id,{type:'RF_PING'});
    if(ping?.version===chrome.runtime.getManifest().version)return;
  }catch{}
  try{
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['content.js']});
  }catch{
    let origin:string|undefined;
    try{if(tab.url)origin=new URL(tab.url).origin;}catch{}
    throw new PageAccessError('插件暂时无法读取当前网页。请确认下方招聘网站地址，授权后重新识别。','NEED_SITE_PERMISSION',origin);
  }
}
