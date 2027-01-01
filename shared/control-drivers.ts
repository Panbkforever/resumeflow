/** Widget interaction is local and constrained to existing options. Never clicks submit/add/delete. */
import {normalize} from './matching';
export type Driver = 'moka-select'|'aria-select'|'ant-select'|'el-select';
export const isVisible=(el:Element) => !!(el.getClientRects().length && getComputedStyle(el).visibility!=='hidden' && getComputedStyle(el).display!=='none');
const tick=(ms=60)=>new Promise(r=>setTimeout(r,ms));
export function driverFor(el:HTMLElement):Driver|undefined {
  const placeholder=el.getAttribute('placeholder') || el.querySelector('input')?.getAttribute('placeholder') || '';
  if(el.closest('.ant-cascader,.el-cascader') || el.getAttribute('aria-haspopup')==='tree' || /省.*市.*区|province.*city/i.test(placeholder))return undefined;
  if(el.closest('[class*="sd-Select-container-"]'))return 'moka-select';
  if(el.closest('.ant-select'))return 'ant-select';
  if(el.closest('.el-select'))return 'el-select';
  if(el.getAttribute('role')==='combobox' && (el.hasAttribute('aria-controls') || el.hasAttribute('aria-owns')))return 'aria-select';
  return undefined;
}
export function committedValue(el:HTMLElement):string {
  const driver=driverFor(el);
  if(driver==='moka-select')return el.closest('[class*="sd-Select-container-"]')?.querySelector('[class*="sd-Input-display-value-"]')?.textContent?.trim() || '';
  if(driver==='ant-select')return el.closest('.ant-select')?.querySelector('.ant-select-selection-item')?.textContent?.trim() || '';
  if(driver==='el-select')return el.closest('.el-select')?.querySelector('.el-select__selected-item:not(.is-transparent),.el-select__tags-text')?.textContent?.trim() || (el as HTMLInputElement).value || '';
  return (el as HTMLInputElement).value || (driver ? el.getAttribute('aria-valuetext') || '' : '');
}
function popupFor(el:HTMLElement,driver:Driver):Element|undefined {
  const ids=(el.getAttribute('aria-controls') || el.getAttribute('aria-owns') || '').split(/\s+/).filter(Boolean);
  const linked=ids.map(id=>document.getElementById(id)).filter((e):e is HTMLElement=>!!e && isVisible(e));
  if(linked.length===1)return linked[0];
  if(driver==='moka-select'){
    const local=[...el.closest('[class*="sd-Dropdown-container-"]')?.querySelectorAll('[class*="sd-Dropdown-dropdown-"]') || []].filter(isVisible);
    if(local.length===1)return local[0];
  }
  // Portals must be uniquely visible and adjacent to the originating control.
  const selector=driver==='moka-select'?'[class*="sd-Dropdown-dropdown-"]':driver==='ant-select'?'.ant-select-dropdown':driver==='el-select'?'.el-select__popper':'[role="listbox"]';
  const rect=el.getBoundingClientRect();
  const candidates=[...document.querySelectorAll(selector)].filter(isVisible).filter(p=>{const r=p.getBoundingClientRect();return Math.abs(r.left-rect.left)<Math.max(80,rect.width) && Math.min(Math.abs(r.top-rect.bottom),Math.abs(r.bottom-rect.top))<100;});
  return candidates.length===1?candidates[0]:undefined;
}
export const optionEquivalent=(option:string,value:string) => {
  const canonical=(s:string)=>normalize(s).replace(/^硕士研究生$/,'硕士').replace(/^博士研究生$/,'博士').replace(/^(\d{1,4})[年月日]$/,'$1').replace(/^0([1-9])$/,'$1');
  return canonical(option)===canonical(value);
};
export async function chooseOption(el:HTMLElement,value:string,driver:Driver):Promise<void>{
  if(committedValue(el).trim() || (el as HTMLInputElement).value?.trim())throw new Error('控件已有选中值，保留原值');
  const before=[...document.querySelectorAll('[role="listbox"],[class*="sd-Dropdown-dropdown-"],.ant-select-dropdown,.el-select__popper')].filter(isVisible);
  if(before.length)throw new Error('页面有其他打开的选择器，请关闭后重新扫描');
  if(el.matches('button[type=submit],a[href]') || (el.tagName==='BUTTON' && (el as HTMLButtonElement).type==='submit'))throw new Error('无法确认此选择器触发器安全，请手动操作');
  el.focus();el.click();
  let popup:Element|undefined;
  try{
    for(let i=0;i<20;i++){popup=popupFor(el,driver);if(popup)break;await tick();}
    if(!popup)throw new Error('未找到与此控件唯一对应的选项面板，请手动选择');
    const selector=driver==='moka-select'?'[class*="sd-Select-common-item-"],[data-key="sugar.select.label"]':driver==='ant-select'?'.ant-select-item-option':driver==='el-select'?'.el-select-dropdown__item':'[role="option"]';
    const options=[...popup.querySelectorAll<HTMLElement>(selector)].filter(isVisible).filter(o=>!o.matches('button[type=submit],a[href]') && !(o.tagName==='BUTTON' && (o as HTMLButtonElement).type==='submit')).filter(o=>o.getAttribute('aria-disabled')!=='true' && !/(?:^|\s)(?:is-disabled|ant-select-item-option-disabled)(?:\s|$)/.test(o.className));
    // Remove nested representations of the same option, never choose by index.
    const matching=options.filter(o=>optionEquivalent(o.textContent?.trim() || '',value)).filter((o,_,all)=>!all.some(other=>other!==o && other.contains(o)));
    if(matching.length!==1)throw new Error('没有唯一精确匹配的选项，请手动选择；未写入猜测值');
    matching[0].click();
    for(let i=0;i<20;i++){await tick();if(optionEquivalent(committedValue(el),value))return;}
    throw new Error('选项点击后未读到已提交的选中值，请手动检查');
  }finally{
    if(popup && isVisible(popup)){
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));el.blur();
      // Moka listens for outside mousedown rather than Escape.
      if(isVisible(popup)){document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));document.body.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
    }
  }
}
