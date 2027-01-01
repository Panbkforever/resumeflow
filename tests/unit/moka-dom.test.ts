// @vitest-environment jsdom
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {scanPage} from '../../shared/dom';
import {randomUUID} from 'node:crypto';
beforeEach(()=>{
  vi.stubGlobal('crypto',{randomUUID});
  vi.spyOn(HTMLElement.prototype,'getClientRects').mockImplementation(()=>[{width:100,height:30}] as unknown as DOMRectList);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.innerHTML='';});
it('reads the visible Moka title despite an empty native wrapping label',()=>{
  document.body.innerHTML='<div class="apply-field-test"><div class="title-test">姓名</div><div class="ctrl-test"><div><label class="sd-Input-container-test"><input placeholder="姓名"></label></div></div></div>';
  expect(scanPage().controls[0]).toMatchObject({label:'姓名',kind:'input'});
});
it('reads the phone title through the country-code and tooltip wrappers',()=>{
  document.body.innerHTML='<div class="apply-field-test"><div class="title-test">手机号码</div><div class="ctrl-test"><div><label class="sd-Select-container-test"><input value="+86"></label><div><label><input placeholder="请输入手机号" value="13800000000"></label></div></div></div></div>';
  const scan=scanPage();
  expect(scan.controls[0]).toMatchObject({label:'国家 / 地区区号',kind:'combobox'});
  expect(scan.controls[1]).toMatchObject({label:'手机号码',kind:'input',current_value:'13800000000'});
});
it('treats an editable-looking Moka selector as a custom widget',()=>{
  document.body.innerHTML='<div class="apply-field-test"><div class="title-test">性别</div><div class="ctrl-test"><div><label class="sd-Select-container-test"><input placeholder="请选择"></label></div></div></div>';
  expect(scanPage().controls[0]).toMatchObject({label:'性别',kind:'combobox'});
});
it('falls back to the placeholder when a generic native label is empty',()=>{
  document.body.innerHTML='<label><input placeholder="邮箱"></label>';
  expect(scanPage().controls[0].label).toBe('邮箱');
});

it('uses the closest preceding section heading in a flat form',()=>{
 document.body.innerHTML='<form><h2>教育经历</h2><fieldset><label>开始时间<input></label></fieldset><h2>项目经历</h2><fieldset><label>开始时间<input></label></fieldset></form>';
 const scan=scanPage();expect(scan.controls.map(c=>c.category)).toEqual(['education','projects']);
});
it('surfaces a hidden attachment input when its upload section is visible',()=>{
 document.body.innerHTML='<section><div class="apply-field-test"><div class="title-test">上传简历</div><input type="file" style="display:none"><button>上传简历</button></div></section>';
 vi.spyOn(HTMLElement.prototype,'getClientRects').mockImplementation(function(this:HTMLElement){return this.matches('input[type=file]')?[] as unknown as DOMRectList:[{width:100,height:30}] as unknown as DOMRectList;});
 expect(scanPage().controls[0]).toMatchObject({kind:'file',label:'上传简历'});
});
it('does not choose an arbitrary add button when the category has several candidates',()=>{
 document.body.innerHTML='<section data-category="education"><h2>教育经历</h2><fieldset><label>学校<input></label></fieldset><button type="button">添加教育经历</button><button type="button">添加教育经历</button><button type="button">添加教育经历</button></section>';
 expect(scanPage().repeat_sections).toEqual([]);
});
