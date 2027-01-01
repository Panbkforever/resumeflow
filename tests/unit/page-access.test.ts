import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import {activePage,ensurePageAccess,requestWebsiteAccess,verifyFillTarget} from '../../extension/src/page-access';
let browser:any;
beforeEach(()=>{
  browser={tabs:{query:vi.fn().mockResolvedValue([{id:10,url:'https://recruit.example/apply'}]),sendMessage:vi.fn().mockRejectedValue(new Error('no script'))},
    scripting:{executeScript:vi.fn().mockResolvedValue([])},runtime:{getManifest:()=>({version:'0.1.1'})},permissions:{request:vi.fn().mockResolvedValue(true)}};
  vi.stubGlobal('chrome',browser);
});
afterEach(()=>vi.unstubAllGlobals());
describe('current page access',()=>{
  it('uses the panel window instead of the worker current window',async()=>{await activePage(17);expect(browser.tabs.query).toHaveBeenCalledWith({active:true,windowId:17});});
  it('does not confuse hidden URL metadata with no open page',async()=>{browser.tabs.query.mockResolvedValue([{id:10}]);expect((await activePage(17)).id).toBe(10);});
  it('rejects a missing active tab explicitly',async()=>{browser.tabs.query.mockResolvedValue([]);await expect(activePage(17)).rejects.toMatchObject({code:'NO_ACTIVE_TAB'});});
  it('distinguishes a browser internal page',async()=>{browser.tabs.query.mockResolvedValue([{id:10,url:'chrome://extensions/'}]);await expect(activePage(17)).rejects.toMatchObject({code:'UNSUPPORTED_PAGE'});});
  it('tries injection even if the URL was hidden',async()=>{await ensurePageAccess({id:10});expect(browser.scripting.executeScript).toHaveBeenCalledWith({target:{tabId:10},files:['content.js']});});
  it('reports permission failure without claiming no form is open',async()=>{browser.scripting.executeScript.mockRejectedValue(new Error('not permitted'));await expect(ensurePageAccess({id:10})).rejects.toMatchObject({code:'NEED_SITE_PERMISSION'});});
  it('provides only an origin for a known ungranted website',async()=>{browser.scripting.executeScript.mockRejectedValue(new Error('not permitted'));await expect(ensurePageAccess({id:10,url:'https://recruit.example/private/apply?secret=test'})).rejects.toMatchObject({origin:'https://recruit.example'});});
  it('reuses the correct content script version',async()=>{browser.tabs.sendMessage.mockResolvedValue({version:'0.1.1'});await ensurePageAccess({id:10});expect(browser.scripting.executeScript).not.toHaveBeenCalled();});
  it('updates the old injected script after an extension update',async()=>{browser.tabs.sendMessage.mockResolvedValue({ok:true});await ensurePageAccess({id:10});expect(browser.scripting.executeScript).toHaveBeenCalledOnce();});
  it('still blocks filling a different tab or a known changed URL',()=>{expect(()=>verifyFillTarget({id:11},{tab_id:10,url:'https://recruit.example/a'})).toThrow();expect(()=>verifyFillTarget({id:10,url:'https://recruit.example/b'},{tab_id:10,url:'https://recruit.example/a'})).toThrow();});
  it('lets the content script verify URL when metadata is hidden',()=>{expect(()=>verifyFillTarget({id:10},{tab_id:10,url:'https://recruit.example/a'})).not.toThrow();});
  it('requests just the explicit HTTPS origin',async()=>{await requestWebsiteAccess('https://app.mokahr.com/apply/example/#/form');expect(browser.permissions.request).toHaveBeenCalledWith({origins:['https://app.mokahr.com/*']});});
  it('does not request wildcard, internal, HTTP or credential-bearing URLs',()=>{for(const value of ['https://*','https://*.example.com','chrome://extensions/','http://example.com','https://person:password@example.com','not-a-url'])expect(()=>requestWebsiteAccess(value)).toThrow();expect(browser.permissions.request).not.toHaveBeenCalled();});
});
