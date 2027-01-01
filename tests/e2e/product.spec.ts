import {test,expect,chromium,type BrowserContext,type Page} from '@playwright/test';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {exampleResume} from '../../shared/example';
import {build} from 'esbuild';
import {makePlan} from '../../shared/matching';
import type {PageScan,ProfileField} from '../../shared/types';

let context:BrowserContext,dir:string,extensionId:string,page:Page;
const origin='http://127.0.0.1:8000';
const headers={Origin:origin};
const password='test-only-password-2026';
let fields:ProfileField[];
test.beforeAll(async()=>{
  dir=await mkdtemp(join(tmpdir(),'resumeflow-chrome-'));
  context=await chromium.launchPersistentContext(dir,{channel:'chromium',headless:true,args:[`--disable-extensions-except=${resolve('extension/dist')}`,`--load-extension=${resolve('extension/dist')}`],viewport:{width:1440,height:1080}});
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  extensionId=worker.url().split('/')[2];
  page=await context.newPage();
  await mkdir('test-results/screenshots',{recursive:true});
});
test.afterAll(async()=>{await context?.close();if(dir)await rm(dir,{recursive:true,force:true});});

test('register, import, inspect evidence and confirm a fact through the UI',async()=>{
  await page.goto(origin);
  await page.getByRole('button',{name:'创建个人空间',exact:true}).click();
  await page.getByLabel('称呼',{exact:true}).fill('体验用户');
  await page.getByLabel('邮箱',{exact:true}).fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel('密码',{exact:true}).fill(password);
  await page.getByRole('button',{name:'创建个人空间',exact:true}).click();
  await expect(page.getByRole('heading',{name:'体验用户，为下一次机会做好准备。'})).toBeVisible();
  await page.getByRole('button',{name:'导入我的简历',exact:true}).click();
  await page.getByRole('button',{name:'使用虚构示例体验'}).click();
  await page.getByRole('button',{name:'开始解析',exact:true}).click();
  await expect(page.getByRole('heading',{name:'已整理，等待你确认'})).toBeVisible();
  await page.getByRole('button',{name:'去校对个人档案'}).click();
  await page.getByRole('button',{name:'编辑姓名',exact:true}).click();
  await expect(page.getByLabel('信息内容',{exact:true})).toHaveValue('林知远');
  await page.getByLabel('我已核对上述内容，确认信息真实且适用。').check();
  await page.getByRole('button',{name:'保存并确认',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.field-card').filter({has:page.getByRole('button',{name:'编辑姓名',exact:true})}).getByText('已确认',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/核对全部待确认/}).click();
  await expect(page.locator('.batch-review-group').getByRole('heading',{name:/教育经历/})).toBeVisible();
  await page.getByLabel('我已对照原文核对以上全部信息，确认内容真实且经历归属正确。').check();
  await page.getByRole('button',{name:'确认以上信息',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'简历 · 第 1 页',exact:true}).first().click();
  await expect(page.locator('.source-excerpt').getByText('姓名：林知远',{exact:true})).toBeVisible();
  await page.screenshot({path:'test-results/screenshots/profile.png',fullPage:true});
  // Confirm the rest through the authenticated API to set up the extension scenario.
  fields=await (await context.request.get(origin+'/api/profile')).json();
  for(const f of fields.filter(f=>f.status!=='confirmed')){
    const response=await context.request.patch(origin+'/api/profile/fields/'+f.id,{headers,data:{value:f.value,status:'confirmed',version:f.version}});
    expect(response.ok()).toBeTruthy();
  }
  fields=await (await context.request.get(origin+'/api/profile')).json();
  await page.getByRole('button',{name:'工作台',exact:true}).click();
  await page.screenshot({path:'test-results/screenshots/dashboard.png',fullPage:true});
  await page.reload();
  await expect(page.getByRole('heading',{name:'体验用户，为下一次机会做好准备。'})).toBeVisible();
});

test('reparse preview shows grouped facts, preserves confirmed edits and applies through the UI',async()=>{
  await page.getByRole('button',{name:'简历资料库',exact:true}).click();
  await page.getByRole('button',{name:'重新解析',exact:true}).click();
  await expect(page.getByRole('heading',{name:'重新解析预览',exact:true})).toBeVisible();
  await expect(page.locator('.reparse-records').getByText('星河大学',{exact:false}).first()).toBeVisible();
  await page.getByRole('button',{name:'应用解析结果',exact:true}).click();
  await expect(page.getByRole('heading',{name:'已补全待确认档案',exact:true})).toBeVisible();
  await expect(page.getByText('已确认与手动资料已保留。新增内容仍需你校对确认。')).toBeVisible();
  await page.getByRole('button',{name:'关闭',exact:true}).last().click();
  const after:ProfileField[]=await (await context.request.get(origin+'/api/profile')).json();
  expect(after.length).toBe(fields.length);expect(after.every(f=>f.status==='confirmed')).toBe(true);
});

test('actual unpacked extension pairs, previews, fills and records a basic form',async()=>{
  const pair=await context.request.post(origin+'/api/auth/pair-code',{headers});
  const code=(await pair.json()).code;
  const panel=await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  await panel.getByLabel('一次性连接码').fill(code);
  await panel.getByRole('button',{name:'连接个人档案 →',exact:true}).click();
  await expect(panel.getByText('已连接 · 体验用户')).toBeVisible();
  const target=await context.newPage();await target.goto(origin+'/demo/basic');
  await target.bringToFront();
  await panel.getByRole('button',{name:'识别当前页面 →',exact:true}).click();
  await expect(panel.getByRole('heading',{name:/填写预览/})).toBeVisible();
  await expect(panel.locator('.entry').filter({has:panel.getByText('年龄',{exact:true})})).toContainText('缺少信息');
  await panel.getByLabel('我已核对上述内容，同意将选中信息填入当前网站（网站可能自动保存）。').check();
  await panel.getByRole('button',{name:/填写 \d+ 项并校验/}).click();
  await expect(panel.getByRole('heading',{name:'已完成本页填写'})).toBeVisible();
  await expect(panel.getByText('填写快照已保存到投递记录')).toBeVisible();
  await expect(target.locator('#full-name')).toHaveValue('林知远');
  await expect(target.locator('#email')).toHaveValue('lin.demo@example.com');
  await expect(target.locator('#age')).toHaveValue('');
  await expect(target.locator('#address')).toHaveValue('用户已手动填写的地址');
  await expect(target.locator('#start')).toHaveValue('2022-09');
  await expect(target.locator('#degree')).toHaveValue('bachelor');
  await target.getByRole('button',{name:'保存本地测试表单',exact:true}).click();
  await target.reload();await expect(target.locator('#email')).toHaveValue('lin.demo@example.com');
  const records=await (await context.request.get(origin+'/api/applications')).json();
  expect(records[0].status).toBe('filled');
  expect(records[0].entries.some((e:any)=>e.snapshot?.value==='林知远')).toBe(true);
  await panel.screenshot({path:'test-results/screenshots/extension.png',fullPage:true});
  await panel.close();await target.close();
});

test('DOM engine validates component events, avoids custom widgets, and detects changed controls',async()=>{
  const result=await build({stdin:{contents:"import {scanPage,fillPage} from './shared/dom';window.__rfTest={scanPage,fillPage};",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022'});
  const target=await context.newPage();await target.goto(origin+'/demo/custom');
  await target.addScriptTag({content:result.outputFiles[0].text});
  const scan:PageScan=await target.evaluate(()=> (window as any).__rfTest.scanPage());
  const plan=makePlan(scan.controls,fields);
  expect(plan.find(p=>p.control.kind==='file')?.state).toBe('unsupported');
  expect(plan.find(p=>p.control.label==='现居城市')?.state).toBe('unsupported');
  const writes=plan.filter(p=>p.state==='ready').map(p=>({id:p.control.id,value:p.value,field_id:p.field!.id}));
  const outcomes=await target.evaluate(async ({scan,writes})=>await (window as any).__rfTest.fillPage(scan.scan_id,scan.url,writes),{scan,writes});
  expect(outcomes.some((o:any)=>o.label==='姓名' && o.outcome==='filled')).toBe(true);
  await expect(target.locator('#controlled-state')).toHaveText('组件状态：林知远');
  await expect(target.locator('#file')).toHaveValue('');
  await expect(target.locator('#prefilled')).toHaveValue('请保留我已有的内容');
  // A detached node must not be treated as the still-active form control.
  await target.reload();await target.addScriptTag({content:result.outputFiles[0].text});
  const next:PageScan=await target.evaluate(()=> (window as any).__rfTest.scanPage());
  await target.locator('#replace').click();
  const name=next.controls.find(c=>c.label==='姓名')!;
  const stale=await target.evaluate(async ({scan,id})=>{try{await (window as any).__rfTest.fillPage(scan.scan_id,scan.url,[{id,value:'不应写入',field_id:'test'}]);return '';}catch(e){return (e as Error).message;}},{scan:next,id:name.id});
  expect(stale).toContain('表单结构已变化');await expect(target.locator('#controlled')).toHaveValue('');
  await target.close();
});

test('Moka-style synthetic form maps expanded repeated records without mixing them',async()=>{
  const group='second-education';
  for(const [key,value] of Object.entries({school:'星海大学',degree:'硕士',major:'软件工程',start_date:'2026.09',end_date:'2028.06'})){
    const response=await context.request.post(origin+'/api/profile/fields',{headers,data:{category:'education',group_id:group,key,value}});
    expect(response.status()).toBe(201);
  }
  fields=await (await context.request.get(origin+'/api/profile')).json();
  const result=await build({stdin:{contents:"import {scanPage,fillPage} from './shared/dom';window.__rfTest={scanPage,fillPage};",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022'});
  const target=await context.newPage();await target.goto(origin+'/demo/moka');
  await target.getByRole('button',{name:'新增教育经历',exact:true}).click();
  await target.addScriptTag({content:result.outputFiles[0].text});
  const scan:PageScan=await target.evaluate(()=> (window as any).__rfTest.scanPage());
  const plan=makePlan(scan.controls,fields);
  expect(plan.find(p=>p.control.label==='现居城市')?.state).toBe('unsupported');
  const writes=plan.filter(p=>p.state==='ready').map(p=>({id:p.control.id,value:p.value,field_id:p.field!.id}));
  await target.evaluate(async ({scan,writes})=>(window as any).__rfTest.fillPage(scan.scan_id,scan.url,writes),{scan,writes});
  await expect(target.locator('#school-0')).toHaveValue('星河大学');
  await expect(target.locator('#school-1')).toHaveValue('星海大学');
  await expect(target.locator('#degree-1')).toHaveValue('master');
  await expect(target.locator('#start-1')).toHaveValue('2026-09');
  await expect(target.locator('#company-0')).toHaveValue('星河科技有限公司');
  await target.close();
});

test('mobile layout, record status, export and session isolation',async()=>{
  await page.goto(origin+'/?view=applications');
  await expect(page.getByRole('heading',{name:'投递记录',exact:true})).toBeVisible();
  await page.getByRole('button',{name:/查看.*的记录/}).first().click();
  await page.getByLabel('更新投递状态').selectOption('submitted');
  await expect(page.getByLabel('更新投递状态')).toHaveValue('submitted');
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/?view=dashboard');
  await expect(page.getByRole('button',{name:'展开导航'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/screenshots/mobile.png',fullPage:true});
  const exported=await context.request.get(origin+'/api/account/export');expect(exported.status()).toBe(200);expect(exported.headers()['content-type']).toContain('application/zip');
  await page.setViewportSize({width:1440,height:1080});
  const user=await (await context.request.get(origin+'/api/auth/me')).json();
  await context.request.post(origin+'/api/auth/logout',{headers});
  expect((await context.request.get(origin+'/api/profile')).status()).toBe(401);
  await page.reload();await expect(page.getByRole('heading',{name:'欢迎回来。'})).toBeVisible();
  await page.screenshot({path:'test-results/screenshots/login.png',fullPage:true});
  // Clean the disposable test account including the extension authorization.
  await context.request.post(origin+'/api/auth/login',{headers,data:{email:user.email,password}});
  expect((await context.request.delete(origin+'/api/account',{headers,data:{password}})).status()).toBe(200);
});
