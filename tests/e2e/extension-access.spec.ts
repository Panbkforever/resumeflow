import {test,expect,chromium,type BrowserContext} from '@playwright/test';
import {mkdtemp,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';

const formUrl='https://recruit.resumeflow.test/apply';
const html='<!doctype html><html><head><meta charset="utf-8"><title>隔离招聘测试页</title></head><body><div class="apply-field-test"><div class="title-test">姓名</div><div class="ctrl-test"><label class="sd-Input-container-test"><input placeholder="姓名"></label></div></div><div class="apply-field-test"><div class="title-test">性别</div><div class="ctrl-test"><label class="sd-Select-container-test"><input placeholder="请选择"></label></div></div></body></html>';
const profile=[{id:'synthetic-fact',category:'basic',key:'full_name',label:'姓名',group_id:'default',value:'虚构测试姓名',status:'confirmed',version:1,source:{type:'manual',excerpt:'隔离测试虚构资料'},scope:'',valid_until:null,updated_at:'2026-01-01T00:00:00Z'}];

async function setup(granted=false,body=html,facts=profile){
  const dir=await mkdtemp(join(tmpdir(),'rf-access-'));
  const extension=join(dir,'extension');
  await cp(resolve('extension/dist'),extension,{recursive:true});
  if(granted){
    // Explicit permission in a disposable test installation emulates the state
    // after the user grants this single synthetic origin. No real site is used.
    const path=join(extension,'manifest.json');const manifest=JSON.parse(await readFile(path,'utf8'));
    manifest.host_permissions.push('https://recruit.resumeflow.test/*');await writeFile(path,JSON.stringify(manifest));
  }
  const context=await chromium.launchPersistentContext(join(dir,'profile'),{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`],viewport:{width:1200,height:900}});
  await context.route('https://recruit.resumeflow.test/**',route=>route.fulfill({contentType:'text/html',body}));
  await context.route('http://127.0.0.1:8000/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({contentType:'application/json',body:JSON.stringify(path.endsWith('/profile')?facts:path.endsWith('/resumes')?[]:{id:'synthetic-record'})});
  });
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const extensionId=worker.url().split('/')[2];
  await worker.evaluate(()=>chrome.storage.session.set({token:'synthetic-test-only',name:'权限测试'}));
  const panel=await context.newPage();await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  await expect(panel.getByText('已连接 · 权限测试')).toBeVisible();
  const target=await context.newPage();await target.goto(formUrl);await target.bringToFront();
  return {dir,context,panel,target,worker};
}

test('an open external form without a grant gets an explicit site permission action',async()=>{
  const run=await setup();
  try{
    await run.panel.getByRole('button',{name:'识别当前页面 →',exact:true}).click();
    await expect(run.panel.getByRole('button',{name:'授权此网站并识别',exact:true})).toBeVisible();
    await expect(run.panel.getByText('请打开招聘表单，并点击工具栏的简历随行图标授权当前页面')).toHaveCount(0);
    await expect(run.target.getByPlaceholder('姓名')).toHaveValue('');
  }finally{await run.context.close();await rm(run.dir,{recursive:true,force:true});}
});

test('a granted external origin scans and fills compiled Moka-style title rules',async()=>{
  const run=await setup(true);
  try{
    await run.panel.getByRole('button',{name:'识别当前页面 →',exact:true}).click();
    await expect(run.panel.getByRole('heading',{name:/填写预览/})).toBeVisible();
    await expect(run.panel.locator('.entry').filter({has:run.panel.getByText('姓名',{exact:true})})).toContainText('可填写');
    await expect(run.panel.locator('.entry').filter({has:run.panel.getByText('性别',{exact:true})})).toContainText('缺少信息');
    await expect(run.target.getByPlaceholder('姓名')).toHaveValue('');
    await run.panel.getByLabel('我已核对上述内容，同意将选中信息填入当前网站（网站可能自动保存）。').check();
    await run.panel.getByRole('button',{name:'填写 1 项并校验',exact:true}).click();
    await expect(run.panel.getByRole('heading',{name:'已完成本页填写'})).toBeVisible();
    await expect(run.target.getByPlaceholder('姓名')).toHaveValue('虚构测试姓名');
  }finally{await run.context.close();await rm(run.dir,{recursive:true,force:true});}
});

const fact=(id:string,category:string,key:string,value:string,group_id='default')=>({...profile[0],id,category,key,value,group_id});
const widgetHtml=`<!doctype html><meta charset="utf-8"><title>隔离 Moka 控件验证</title>
<style>input{width:250px;height:30px}button{padding:10px}.popup{display:none}</style>
<div class="apply-field-test"><div class="title-test">姓名</div><label><input placeholder="姓名" value="用户已填姓名"></label></div>
<div class="apply-field-test"><div class="title-test">手机号码</div><div class="sd-Dropdown-container-test"><label class="sd-Select-container-test"><span class="sd-Input-display-value-test">+86</span><input placeholder="区号"></label></div><label><input placeholder="请输入手机号" value="13800000000"></label></div>
<div class="apply-field-test"><div class="title-test">性别 *</div><div class="sd-Dropdown-container-test"><label class="sd-Select-container-test"><span class="sd-Input-display-value-test"></span><input placeholder="请选择"></label><div class="sd-Dropdown-dropdown-test popup"><div class="sd-Select-common-item-test">男</div><div class="sd-Select-common-item-test">女</div></div></div></div>
<div class="apply-field-test"><div class="title-test">所在地</div><label><input placeholder="所在地"></label></div>
<div class="apply-field-test"><div class="title-test">最近公司</div><label><input placeholder="最近公司"></label></div>
<div class="apply-field-test"><div class="title-test">外部推荐人姓名</div><label><input name="name" placeholder="外部推荐人姓名"></label></div>
<label><input type="checkbox">我确认同意声明</label>
<section data-category="education"><h2>教育经历</h2><fieldset data-record><label>学校名称<input name="school"></label><label>开始时间<input type="month"></label></fieldset><button type="button" data-add-category="education">添加教育经历</button></section>
<script>
const root=document.querySelector('.sd-Dropdown-container-test:has(input[placeholder="请选择"])');const input=root.querySelector('input');const popup=root.querySelector('.popup');
input.addEventListener('click',()=>popup.style.display='block');
root.querySelectorAll('.sd-Select-common-item-test').forEach(option=>option.addEventListener('click',()=>{root.querySelector('.sd-Input-display-value-test').textContent=option.textContent;input.value='';popup.style.display='none';}));
document.querySelector('[data-add-category]').onclick=()=>{const record=document.querySelector('fieldset').cloneNode(true);record.querySelectorAll('input').forEach(i=>i.value='');document.querySelector('[data-add-category]').before(record);};
</script>`;

test('compiled plugin expands repeated records, commits a Moka option and preserves existing/referee/agreement fields',async()=>{
 const facts=[fact('gender','basic','gender','男'),fact('city','basic','city','虚构市'),fact('co','experience','company','虚构测试公司','x'),fact('school1','education','school','星河大学','e1'),fact('date1','education','start_date','2025.09','e1'),fact('school2','education','school','云海大学','e2'),fact('date2','education','start_date','2021.09','e2')];
 const run=await setup(true,widgetHtml,facts);
 try{
  await run.panel.getByRole('button',{name:'识别当前页面 →',exact:true}).click();
  await run.panel.getByRole('button',{name:'补齐经历栏位并重新识别',exact:true}).click();
  await expect(run.target.locator('fieldset')).toHaveCount(2);
  await expect(run.panel.locator('.entry').filter({hasText:/^性别/})).toContainText('可填写');
  await run.panel.getByLabel('我已核对上述内容，同意将选中信息填入当前网站（网站可能自动保存）。').check();
  await run.panel.getByRole('button',{name:/填写 \d+ 项并校验/}).click();
  await expect(run.panel.getByRole('heading',{name:'已完成本页填写'})).toBeVisible();
  await expect(run.target.locator('label.sd-Select-container-test .sd-Input-display-value-test').last()).toHaveText('男');
  await expect(run.target.getByPlaceholder('请选择',{exact:true})).toHaveValue('');
  await expect(run.target.getByPlaceholder('姓名',{exact:true})).toHaveValue('用户已填姓名');
  await expect(run.target.getByPlaceholder('请输入手机号')).toHaveValue('13800000000');
  await expect(run.target.getByPlaceholder('区号')).toHaveValue('');
  await expect(run.target.getByPlaceholder('所在地')).toHaveValue('虚构市');
  await expect(run.target.getByPlaceholder('最近公司')).toHaveValue('虚构测试公司');
  await expect(run.target.getByPlaceholder('外部推荐人姓名')).toHaveValue('');
  await expect(run.target.getByRole('checkbox')).not.toBeChecked();
  await expect(run.target.locator('fieldset').nth(0).locator('input[name=school]')).toHaveValue('星河大学');
  await expect(run.target.locator('fieldset').nth(1).locator('input[name=school]')).toHaveValue('云海大学');
  await expect(run.target.locator('fieldset').nth(1).locator('input[type=month]')).toHaveValue('2021-09');
  await expect(run.panel.getByText('7 项回读通过 · 0 项需检查')).toBeVisible();
 }finally{await run.context.close();await rm(run.dir,{recursive:true,force:true});}
});

test('a missing dropdown option never receives a guessed typed value or a success outcome',async()=>{
 const run=await setup(true,widgetHtml,[fact('gender','basic','gender','未提供的选项')]);
 try{
  await run.panel.getByRole('button',{name:'识别当前页面 →',exact:true}).click();
  await run.panel.getByLabel('我已核对上述内容，同意将选中信息填入当前网站（网站可能自动保存）。').check();
  await run.panel.getByRole('button',{name:'填写 1 项并校验',exact:true}).click();
  await expect(run.panel.getByText('0 项回读通过 · 1 项需检查')).toBeVisible();
  await expect(run.target.getByPlaceholder('请选择',{exact:true})).toHaveValue('');
  await expect(run.target.locator('label.sd-Select-container-test .sd-Input-display-value-test').last()).toHaveText('');
 }finally{await run.context.close();await rm(run.dir,{recursive:true,force:true});}
});
