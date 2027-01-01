// @vitest-environment jsdom
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {chooseOption,committedValue,driverFor} from '../../shared/control-drivers';
beforeEach(()=>{vi.spyOn(HTMLElement.prototype,'getClientRects').mockImplementation(()=>[{width:100,height:30}] as unknown as DOMRectList);});
afterEach(()=>{vi.restoreAllMocks();document.body.innerHTML='';});
function moka(options:string[],commit=true){
 document.body.innerHTML='<div class="sd-Dropdown-container-test"><label class="sd-Select-container-test"><span class="sd-Input-display-value-test"></span><input></label><div class="sd-Dropdown-dropdown-test" style="display:none"></div></div>';
 const input=document.querySelector('input')!,popup=document.querySelector<HTMLElement>('.sd-Dropdown-dropdown-test')!,selected=document.querySelector('.sd-Input-display-value-test')!;
 input.onclick=()=>popup.style.display='block';
 for(const label of options){const item=document.createElement('div');item.className='sd-Select-common-item-test';item.textContent=label;item.onclick=()=>{if(commit)selected.textContent=label;popup.style.display='none';};popup.append(item);}
 return {input,popup,selected};
}
it('Moka commits through an option click and reads the display value instead of the search input',async()=>{
 const {input,selected}=moka(['男','女']);await chooseOption(input,'男','moka-select');expect(selected.textContent).toBe('男');expect(input.value).toBe('');expect(committedValue(input)).toBe('男');
});
it('never types an absent option or selects between ambiguous duplicates',async()=>{
 let run=moka(['本科','硕士']);await expect(chooseOption(run.input,'博士','moka-select')).rejects.toThrow('没有唯一');expect(run.input.value).toBe('');expect(run.selected.textContent).toBe('');
 run=moka(['男','男']);await expect(chooseOption(run.input,'男','moka-select')).rejects.toThrow('没有唯一');
});
it('preserves a user typed search even before it is committed',async()=>{
 const {input,popup}=moka(['男']);input.value='用户正在输入';await expect(chooseOption(input,'男','moka-select')).rejects.toThrow('已有');expect(popup.style.display).toBe('none');
});
it('does not call a click successful if the component never commits selection',async()=>{
 const {input}=moka(['男'],false);await expect(chooseOption(input,'男','moka-select')).rejects.toThrow('未读到');
});
for(const [driver,root,item,selected] of [['ant-select','ant-select','ant-select-item-option','ant-select-selection-item'],['el-select','el-select','el-select-dropdown__item','el-select__selected-item']] as const){
 it(`commits ${driver} through its explicit ARIA-linked popup`,async()=>{
  document.body.innerHTML=`<div class="${root}"><span class="${selected}"></span><input aria-controls="choices"></div><div id="choices" style="display:none"><div class="${item}">硕士</div></div>`;
  const input=document.querySelector('input')!,popup=document.querySelector<HTMLElement>('#choices')!;
  input.onclick=()=>popup.style.display='block';document.querySelector<HTMLElement>('.'+item)!.onclick=()=>{document.querySelector('.'+selected)!.textContent='硕士';popup.style.display='none';};
  expect(driverFor(input)).toBe(driver);await chooseOption(input,'硕士研究生',driver);expect(committedValue(input)).toBe('硕士');
 });
}
it('commits an ARIA combobox from its linked listbox',async()=>{
 document.body.innerHTML='<input role="combobox" aria-controls="choices"><div role="listbox" id="choices" style="display:none"><div role="option">上海</div></div>';
 const input=document.querySelector('input')!,popup=document.querySelector<HTMLElement>('#choices')!;
 input.onclick=()=>popup.style.display='block';document.querySelector<HTMLElement>('[role=option]')!.onclick=()=>{input.value='上海';input.setAttribute('aria-expanded','false');popup.style.display='none';};
 await chooseOption(input,'上海','aria-select');expect(committedValue(input)).toBe('上海');
});
