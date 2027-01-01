import type { FillOutcome, FormControl, PageScan } from './types';
import { normalize } from './matching';
import {driverFor,committedValue,chooseOption,optionEquivalent} from './control-drivers';

const sections:Record<string,RegExp> = {
  education:/教育|学历|education/i, experience:/工作经历|实习经历|工作经验|实习经验|work experience|employment/i,
  projects:/项目经历|项目经验|科研经历|projects?/i, publications:/论文|发表|publications?/i, awards:/竞赛|奖项|荣誉|awards?/i,
  basic:/基本信息|个人信息|personal information/i, preferences:/求职意向|求职偏好/i, answers:/自我评价|其他信息|补充信息/i,
};
let activeScan: PageScan|undefined;
let targets = new Map<string,HTMLElement>();
let fingerprint:HTMLElement[] = [];
let expandTargets=new Map<string,HTMLElement>();
const visible = (el:HTMLElement) => !!(el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none');
const visibleControls = () => [...document.querySelectorAll<HTMLElement>('input,textarea,select,[role="combobox"],[contenteditable="true"]')].filter(el=>visible(el) || (el.matches('input[type=file]') && !!el.closest('section,[class*="apply-field-"],.ant-form-item')?.getClientRects().length));

function labelFor(el:HTMLElement):string {
  const labeled = el.getAttribute('aria-labelledby')?.split(' ').map(id=>document.getElementById(id)?.textContent || '').join(' ');
  if (labeled?.trim()) return labeled.trim();
  if (el.getAttribute('aria-label')) return el.getAttribute('aria-label')!.trim();
  const native = el as HTMLInputElement;
  if (native.labels?.length) {
    const text=[...native.labels].map(l=>{const copy=l.cloneNode(true) as HTMLElement;copy.querySelectorAll('input,textarea,select,button').forEach(c=>c.remove());return copy.textContent?.trim() || '';}).join(' ').replace(/\s+/g,' ').trim();
    if(text)return text;
  }
  // Moka's input component is wrapped by an empty LABEL. Its actual visible
  // title is a sibling of the control container, not the wrapping label.
  const mokaField=el.closest('[class^="apply-field-"],[class*=" apply-field-"]');
  const mokaTitle=mokaField?.querySelector(':scope > [class^="title-"],:scope > [class*=" title-"]');
  if(mokaTitle?.textContent?.trim())return mokaTitle.textContent.replace(/\s+/g,' ').trim();
  let p:HTMLElement|null = el.parentElement;
  for (let i=0; p && i<5; i++,p=p.parentElement) {
    const label = p.querySelector('label,.ant-form-item-label,.el-form-item__label,[data-field-label],[class*="FormItem_label"],[class*="formItemLabel"]');
    if (label && p.querySelectorAll('input,textarea,select').length===1 && label.textContent && label.textContent.trim().length <= 100) return label.textContent.replace(/\s+/g,' ').trim();
    if (p.tagName === 'FORM') break;
  }
  return (el.getAttribute('placeholder') || el.getAttribute('name') || '').trim();
}

function categoryFor(el:HTMLElement):string|undefined {
  let p:HTMLElement|null = el;
  for (let i=0;p && i<12;i++,p=p.parentElement) {
    if (p.dataset.category && sections[p.dataset.category]) return p.dataset.category;
    const headings=[...p.querySelectorAll<HTMLElement>(':scope > legend,:scope > h2,:scope > h3,:scope > h4,:scope > [data-section-title],:scope > header')];
    // On flat forms, use the nearest preceding heading, never the first heading of the entire form.
    const preceding=headings.filter(h=>h!==el && !!(h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    const heading=preceding[preceding.length-1];
    if (heading?.textContent) {
      const category = Object.entries(sections).find(([_, regex])=>regex.test(heading.textContent!))?.[0];
      if (category) return category;
    }
    if (p.tagName === 'BODY') break;
  }
  return undefined;
}

export function scanPage():PageScan {
  targets = new Map();
  const groupMaps:Record<string,HTMLElement[]> = {};
  const controls:FormControl[] = [];
  const scanId = crypto.randomUUID();
  const elements = visibleControls();
  fingerprint = elements;
  for (const el of elements) {
    if ((!visible(el) && !el.matches('input[type=file]')) || el.closest('[data-resumeflow-ui]')) continue;
    const input = el as HTMLInputElement;
    if (input.disabled || ['hidden','submit','reset','button','password','search'].includes(input.type)) continue;
    if (el.matches('input') && el.closest('[role="combobox"]') && el.closest('[role="combobox"]') !== el) continue;
    if (el.matches('[role="combobox"]') && el.querySelector('input')) {
      // The wrapper is the single unsupported control; do not mistake its inner text input for a plain field.
    }
    const id = `${scanId}:${controls.length}`;
    const category = categoryFor(el);
    const group = el.closest<HTMLElement>('[data-resume-group],[data-experience-item],[data-record],fieldset');
    let groupIndex:number|undefined;
    if (category && group) {
      groupMaps[category] ||= [];
      if (!groupMaps[category].includes(group)) groupMaps[category].push(group);
      groupIndex = groupMaps[category].indexOf(group);
    }
    const custom = el.getAttribute('role') === 'combobox' || !!el.closest('.ant-select,.el-select,[class*="sd-Select-container-"],[class*="DatePicker"],.ant-picker,[class*="datepicker"]') || (input.readOnly && input.tagName === 'INPUT');
    const kind:FormControl['kind'] = el.isContentEditable ? 'contenteditable' : custom ? 'combobox' : el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : ['file','radio','checkbox'].includes(input.type) ? input.type as FormControl['kind'] : 'input';
    const driver=driverFor(el);
    const value = el.tagName === 'SELECT' ? (el as HTMLSelectElement).value : driver ? committedValue(el) || input.value || '' : ['checkbox','radio'].includes(input.type) ? (input.checked?'已勾选':'') : input.value || '';
    const rawLabel=labelFor(el) || `未命名字段 ${controls.length+1}`;
    let label=rawLabel.replace(/\s*[*＊]\s*$/,'').trim();
    if(driver==='moka-select' && el.closest('[class*="apply-field-"]')?.querySelectorAll('input').length===2 && /手机|电话/.test(label))label='国家 / 地区区号';
    const select = el as HTMLSelectElement;
    const partText=el.dataset.datePart || el.getAttribute('placeholder') || '';
    const datePart=/^(?:年|年份|选择年份|year)$/i.test(partText)?'year':/^(?:月|月份|选择月份|month)$/i.test(partText)?'month':/^(?:日|日期|day)$/i.test(partText)?'day':undefined;
    controls.push({id,label,kind,driver,date_part:datePart,hints:[el.getAttribute('name'),el.id,el.getAttribute('autocomplete'),el.getAttribute('placeholder')].filter((s):s is string=>!!s),context:el.closest('[class*="apply-field-"],.ant-form-item,.el-form-item')?.textContent?.trim().slice(0,160),input_type:input.type || 'text',required:input.required || el.getAttribute('aria-required') === 'true' || !!el.closest('[aria-required="true"]') || /[*＊]/.test(rawLabel),
      current_value:value,category,group_index:groupIndex,group_explicit:!!group, max_length:input.maxLength > 0 ? input.maxLength : undefined,
      options:kind === 'select' ? [...select.options].map(o=>({label:o.textContent || '',value:o.value})).filter((_,i)=>!select.options[i].disabled) : undefined});
    targets.set(id,el);
  }
  const adapter = /(^|\.)mokahr\.com$/.test(location.hostname) ? 'Moka · 表单标签 + 选择器驱动' : location.pathname.includes('/demo/moka') ? 'Moka 风格测试表单' : '通用表单';
  const notices:string[] = [];
  if (!controls.length) notices.push('未找到可填写表单。请进入投递页面并登录，展开经历区域后重新扫描。');
  if (document.querySelector('iframe')) notices.push('检测到嵌入页面，当前版本仅扫描顶层文档；嵌入表单请在新标签页打开。');
  if (controls.some(c=>c.kind === 'combobox')) notices.push('自定义选择器仅点击唯一对应选项并校验选中值；级联地区、附件和声明仍需手动处理。');
  expandTargets=new Map();
  const ambiguousExpansion=new Set<string>();
  for(const button of document.querySelectorAll<HTMLElement>('button,[role="button"],a[data-add-category]')){
    if(!visible(button) || (button as HTMLButtonElement).disabled)continue;
    if(button.tagName==='BUTTON' && (button as HTMLButtonElement).type==='submit')continue;
    const text=button.textContent?.replace(/[+＋\s\ue000-\uf8ff]/g,'') || '';
    if(!/^(?:新增|添加|增加|继续添加)(?:一段|一条)?(?:教育经历|教育背景|工作经历|实习经历|项目经历|项目经验)?$/.test(text))continue;
    const category=button.dataset.addCategory || Object.entries(sections).find(([_,rx])=>rx.test(text))?.[0] || categoryFor(button);
    if(category && ['education','experience','projects'].includes(category)){
      if(ambiguousExpansion.has(category))continue;
      if(expandTargets.has(category)){expandTargets.delete(category);ambiguousExpansion.add(category);continue;}
      expandTargets.set(category,button);
    }
  }
  const repeat_sections=[...expandTargets.entries()].map(([category,button])=>({category,current_count:groupMaps[category]?.length || 0,label:button.textContent?.trim() || '添加经历'})).filter(s=>s.current_count>0);
  const title = document.title;
  activeScan = {scan_id:scanId,url:location.href,title,company:title,adapter,controls,notices,repeat_sections};
  return activeScan;
}

function getValue(el:HTMLElement):string { return driverFor(el)?committedValue(el) || (el as HTMLInputElement).value || '':(el as HTMLInputElement).value || ''; }

export async function fillPage(scanId:string, url:string, writes:Array<{id:string;value:string;field_id:string;field_version?:number}>):Promise<FillOutcome[]> {
  if (!activeScan || scanId !== activeScan.scan_id || location.href !== url) throw new Error('页面已变化，请重新扫描');
  const structure = visibleControls();
  if (structure.length !== fingerprint.length || structure.some((el,i)=>el!==fingerprint[i])) throw new Error('表单结构已变化，请重新扫描');
  const output:FillOutcome[] = [];
  const applied:Array<{el:HTMLElement;result:FillOutcome;value:string}> = [];
  for (const write of writes) {
    const descriptor = activeScan.controls.find(c=>c.id === write.id);
    const el = targets.get(write.id);
    const result:FillOutcome = {id:write.id,label:descriptor?.label || '',field_id:write.field_id,field_version:write.field_version,outcome:'skipped',written_value:'',message:''};
    output.push(result);
    if (!descriptor || !el || !el.isConnected || !visible(el) || (el as HTMLInputElement).disabled || (normalize(labelFor(el)) !== normalize(descriptor.label) && descriptor.label!=='国家 / 地区区号')) {result.message='控件已变化或不可用，请重新扫描';continue;}
    if ((!['input','textarea','select'].includes(descriptor.kind) && !(descriptor.kind==='combobox' && descriptor.driver)) || ((el as HTMLInputElement).readOnly && !descriptor.driver)) {result.message='控件需要手动操作';continue;}
    if ((el as HTMLInputElement).type !== descriptor.input_type || categoryFor(el) !== descriptor.category) {result.message='控件类型或所属区域已变化，请重新扫描';continue;}
    if (descriptor.kind === 'select') {
      const options=[...(el as HTMLSelectElement).options].filter(o=>!o.disabled).map(o=>({label:o.textContent || '',value:o.value}));
      if (JSON.stringify(options)!==JSON.stringify(descriptor.options)) {result.message='下拉选项已变化，请重新扫描';continue;}
    }
    if (getValue(el) !== descriptor.current_value || getValue(el).trim()) {result.message='页面已有内容或已被修改，保留原值';continue;}
    try {
      if(descriptor.driver){await chooseOption(el,write.value,descriptor.driver);applied.push({el,result,value:write.value});continue;}
      const prototype = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype,'value')!.set!;
      setter.call(el,write.value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
      el.dispatchEvent(new FocusEvent('blur',{bubbles:true}));
      applied.push({el,result,value:write.value});
          await new Promise(resolve=>setTimeout(resolve,100));
    } catch(e) {result.outcome='failed';result.message=e instanceof Error?e.message:'无法写入，请手动填写';}
  }
  await new Promise(resolve=>setTimeout(resolve,350));
  // Re-read after the framework has processed all events; never equate assignment with successful persistence.
  for (const {el,result,value} of applied) {
    const input = el as HTMLInputElement;
    const invalid = input.validity && !input.validity.valid;
    if (!el.isConnected || (driverFor(el)?!optionEquivalent(committedValue(el),value):getValue(el) !== value) || invalid || input.getAttribute('aria-invalid') === 'true') {
      result.outcome='failed'; result.message=input.validationMessage || '回读或页面校验未通过，请检查';
    } else {result.outcome='filled';result.written_value=value;result.message=driverFor(el)?'已点击实际选项并回读选中值':'已回读校验，跨页保存仍需检查';}
  }
  return output;
}

/** Adds only blank, recognised repeat records; returns a fresh scan after every DOM mutation. */
export async function expandPage(scanId:string,url:string,desired:Record<string,number>):Promise<{scan:PageScan;notices:string[]}>{
  if(!activeScan || activeScan.scan_id!==scanId || location.href!==url)throw new Error('页面已变化，请重新扫描');
  const current=visibleControls();
  if(current.length!==fingerprint.length || current.some((el,i)=>el!==fingerprint[i]))throw new Error('表单结构已变化，请重新扫描');
  let scan=activeScan;const notices:string[]=[];let clicks=0;
  for(const category of ['education','experience','projects']){
    const wanted=desired[category];if(!Number.isInteger(wanted) || wanted<1 || wanted>10)continue;
    while(clicks<10){
      const section=scan.repeat_sections?.find(s=>s.category===category);
      if(!section || section.current_count>=wanted)break;
      const button=expandTargets.get(category);
      if(!button || !button.isConnected || !visible(button) || (button as HTMLButtonElement).disabled)break;
      const count=section.current_count;
      button.click();clicks++;
      let grown=false;
      for(let i=0;i<30;i++){
        await new Promise(r=>setTimeout(r,80));scan=scanPage();
        if(location.href!==url)throw new Error('页面发生跳转，请检查并重新识别');
        const next=scan.repeat_sections?.find(s=>s.category===category)?.current_count;
        if(next!==undefined && next>count){grown=true;break;}
      }
      if(!grown){notices.push('点击新增后未确认经历条目增长，已停止，请手动检查。');break;}
    }
  }
  return {scan,notices};
}
