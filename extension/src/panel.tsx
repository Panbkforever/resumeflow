import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {makePlan} from '../../shared/matching';
import {requestWebsiteAccess} from './page-access';
import type {FillOutcome,PageScan,PlanEntry,ProfileField,ResumeFile} from '../../shared/types';

const stateLabels:Record<string,string> = {ready:'可填写',missing:'缺少信息',review:'待确认',conflict:'有冲突',unsupported:'手动操作',existing:'保留原值',ambiguous:'需选择',expired:'已过期',out_of_scope:'不适用'};
function Panel(){
  const [base,setBase] = useState('http://127.0.0.1:8000');
  const [token,setToken] = useState('');
  const [code,setCode] = useState('');
  const [name,setName] = useState('');
  const [error,setError] = useState('');
  const [needsSitePermission,setNeedsSitePermission] = useState(false);
  const [siteUrl,setSiteUrl] = useState('https://app.mokahr.com');
  const [busy,setBusy] = useState(false);
  const [scan,setScan] = useState<PageScan>();
  const [tabId,setTabId] = useState<number>();
  const [fields,setFields] = useState<ProfileField[]>([]);
  const [resumes,setResumes] = useState<ResumeFile[]>([]);
  const [resumeId,setResumeId] = useState('');
  const [overrides,setOverrides] = useState<Record<string,string>>({});
  const [selected,setSelected] = useState<Set<string>>(new Set());
  const [outcomes,setOutcomes] = useState<FillOutcome[]>();
  const [recordError,setRecordError] = useState('');
  const [saved,setSaved] = useState(false);
  const [company,setCompany] = useState('');
  const [position,setPosition] = useState('');
  const [pendingRecord,setPendingRecord] = useState<any>();
  const [sensitiveConsent,setSensitiveConsent] = useState(false);
  const plans:PlanEntry[] = scan ? makePlan(scan.controls,fields,company || scan.company,overrides) : [];
  const ready = plans.filter(p=>p.state === 'ready');
  const groupIndex = (f:ProfileField) => [...new Set(fields.filter(p=>p.category === f.category && p.status !== 'conflict').map(p=>p.group_id))].indexOf(f.group_id)+1;

  useEffect(()=>{chrome.storage.local.get(['server']).then(s=>typeof s.server==='string' && setBase(s.server));chrome.storage.session.get(['token','name']).then(s=>{setToken(typeof s.token==='string'?s.token:'');setName(typeof s.name==='string'?s.name:'');});},[]);
  async function api(path:string,options:RequestInit={},credential=token){
    const response=await fetch(base+ '/api'+path,{...options,credentials:'omit',headers:{...(options.body ? {'Content-Type':'application/json'} : {}),...(credential ? {Authorization:`Bearer ${credential}`} : {}),...options.headers}});
    const result=await response.json();
    if(!response.ok){if(response.status===401 && credential){setToken('');await chrome.storage.session.remove(['token','name']);}throw new Error(typeof result.detail==='string' ? result.detail : '请求失败，请检查输入');}
    return result;
  }
  async function connect(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');
    try{
      const url=new URL(base);
      if(url.username || url.password || url.search || url.hash || url.pathname !== '/' || !(url.protocol==='https:' || (url.protocol==='http:' && ['127.0.0.1','localhost'].includes(url.hostname) && url.port==='8000'))) throw new Error('本地服务请使用 http://127.0.0.1:8000；线上服务需使用 HTTPS 域名');
      if(url.protocol==='https:'){
        const granted=await chrome.permissions.request({origins:[url.origin+'/*']});
        if(!granted) throw new Error('需要授权访问你配置的服务地址');
      }
      const result=await api('/auth/pair',{method:'POST',body:JSON.stringify({code})},'');
      setToken(result.token);setName(result.user.name);setCode('');
      await chrome.storage.session.set({token:result.token,name:result.user.name});
      await chrome.storage.local.set({server:url.origin});
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function analyze(){
    setBusy(true);setError('');setNeedsSitePermission(false);setOutcomes(undefined);setRecordError('');setSaved(false);setSensitiveConsent(false);setPendingRecord(undefined);setScan(undefined);
    try{
      const ownWindow=await chrome.windows.getCurrent();
      const [profile,files,result]=await Promise.all([api('/profile'),api('/resumes'),chrome.runtime.sendMessage({type:'SCAN_ACTIVE',window_id:ownWindow.id})]);
      if(result.error){if(result.code==='NEED_SITE_PERMISSION'){setNeedsSitePermission(true);if(result.origin?.startsWith('https://'))setSiteUrl(result.origin);}throw new Error(result.error);}
      setFields(profile);setResumes(files);setTabId(result.tab_id);setScan(result.scan);setCompany(result.scan.company);setOverrides({});
      const plan=makePlan(result.scan.controls,profile,result.scan.company);
      setSelected(new Set(plan.filter(p=>p.state==='ready').map(p=>p.control.id)));
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  const desired=Object.fromEntries(['education','experience','projects'].map(category=>[category,new Set(fields.filter(f=>f.category===category && f.status==='confirmed' && f.value.trim()).map(f=>f.group_id)).size]));
  const needsExpansion=scan?.repeat_sections?.some(s=>(desired[s.category] || 0)>s.current_count);
  async function expand(){
    if(!scan)return;setBusy(true);setError('');setSensitiveConsent(false);
    try{
      const ownWindow=await chrome.windows.getCurrent();
      const r=await chrome.runtime.sendMessage({type:'EXPAND_ACTIVE',window_id:ownWindow.id,tab_id:tabId,scan_id:scan.scan_id,url:scan.url,desired});
      if(r.error)throw new Error(r.error);
      setScan({...r.scan,notices:[...r.scan.notices,...r.notices]});setOverrides({});setOutcomes(undefined);setSaved(false);
      setSelected(new Set(makePlan(r.scan.controls,fields,company || r.scan.company).filter(p=>p.state==='ready').map(p=>p.control.id)));
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function authorizeSite(){
    setError('');
    try{
      // Called directly from this button's user gesture, before any await.
      const permission=requestWebsiteAccess(siteUrl);
      setBusy(true);
      if(!await permission)throw new Error('尚未获得网站访问权限。你可以再次授权，或手动填写。');
      await analyze();
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function storeRecord(record:any){
    try{await api('/applications',{method:'POST',body:JSON.stringify(record)});setSaved(true);setRecordError('');setPendingRecord(undefined);}
    catch(e){setRecordError((e as Error).message);setPendingRecord(record);}
  }
  async function fill(){
    if(!scan || !sensitiveConsent)return;
    setBusy(true);setError('');
    const started=Date.now();
    try{
      // Fetch current facts again so a stale preview cannot fill a revoked or edited answer.
      const latest:ProfileField[]=await api('/profile');
      const verified=makePlan(scan.controls,latest,company || scan.company,overrides).filter(p=>p.state==='ready' && selected.has(p.control.id));
      const preview=ready.filter(p=>selected.has(p.control.id));
      if(verified.length!==preview.length || verified.some(p=>!preview.some(old=>old.control.id===p.control.id && old.field!.id===p.field!.id && old.field!.version===p.field!.version && old.value===p.value))) throw new Error('档案已变化，请重新扫描并确认预览');
      const ownWindow=await chrome.windows.getCurrent();
      const result=await chrome.runtime.sendMessage({type:'FILL_ACTIVE',window_id:ownWindow.id,tab_id:tabId,scan_id:scan.scan_id,url:scan.url,writes:verified.map(p=>({id:p.control.id,value:p.value,field_id:p.field!.id,field_version:p.field!.version}))});
      if(result.error)throw new Error(result.error);
      setOutcomes(result.outcomes);
      await storeRecord({company,position,url:scan.url,resume_id:resumeId || null,duration_ms:Date.now()-started,entries:result.outcomes});
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function disconnect(){try{await api('/auth/logout',{method:'POST'});}catch{}await chrome.storage.session.clear();setToken('');setScan(undefined);setFields([]);setOutcomes(undefined);}
  return <div className="panel"><header><div className="logo">随</div><div><b>简历随行</b><small>每次投递，都从容一点</small></div><span className="version">v{chrome.runtime.getManifest().version}</span></header>
    {!token ? <><div className="intro"><span className="eyebrow">YOUR NEXT CHAPTER</span><h1>把重复填写，<br/>留给随行。</h1><p>连接个人档案，预览并填写当前招聘表单。</p></div><form onSubmit={connect} className="card"><label>服务地址<input aria-label="服务地址" type="url" value={base} onChange={e=>setBase(e.target.value.replace(/\/$/,''))}/></label><label>一次性连接码<input aria-label="一次性连接码" placeholder="XXXX-XXXX-XXXX" value={code} onChange={e=>setCode(e.target.value)} required/></label><button disabled={busy}>{busy?'连接中…':'连接个人档案 →'}</button><p className="muted">在管理网页的「浏览器助手」中生成连接码。有效期 5 分钟。</p></form></> : <>
      <div className="connected"><span className="dot"/> 已连接 · {name}<button className="text" onClick={disconnect}>断开</button></div>
      <button onClick={analyze} disabled={busy} className="scan">{busy?'处理中…':scan?'重新扫描当前页面':'识别当前页面 →'}</button>
      {needsSitePermission && <section className="card site-permission"><h2>授权这个招聘网站</h2><p className="muted">网页可能已经打开，但插件还没有读取权限。请核对当前招聘页地址，Chrome 会向你确认是否允许访问该网站。</p><label>招聘网站地址<input aria-label="招聘网站地址" type="url" value={siteUrl} onChange={e=>setSiteUrl(e.target.value)} placeholder="粘贴当前招聘页面地址"/></label><button onClick={authorizeSite} disabled={busy}>授权此网站并识别</button><small>只请求这个网站的权限。切换到其他网站需要另行授权。</small></section>}
      {!scan && !needsSitePermission && <div className="empty"><span>↗</span><h2>识别当前投递表单</h2><p>保持招聘表单标签页打开，点击上方按钮。需要网站授权时，助手会在这里提示。</p></div>}
      {scan && <><div className="page-meta"><b>{scan.title}</b><small>{new URL(scan.url).hostname} · {scan.adapter}</small></div>
        {scan.notices.map(n=><div className="notice" key={n}>{n}</div>)}
        <div className="stats"><div><b>{ready.length}</b><span>可填写</span></div><div><b>{plans.filter(p=>!['ready','existing'].includes(p.state)).length}</b><span>需处理</span></div><div><b>{plans.filter(p=>p.state==='existing').length}</b><span>已保留</span></div></div>
        <details className="card context"><summary>本次投递信息与简历版本</summary><label>公司 / 页面名称<input value={company} onChange={e=>{setCompany(e.target.value);setSensitiveConsent(false);}}/></label><label>职位名称<input value={position} onChange={e=>setPosition(e.target.value)}/></label><label>简历版本（仅记录，附件请手动上传）<select value={resumeId} onChange={e=>setResumeId(e.target.value)}><option value="">未选择</option>{resumes.map(r=><option key={r.id} value={r.id}>{r.filename}</option>)}</select></label></details>
        {needsExpansion && <section className="card"><h2>经历表单尚未展开完整</h2><p className="muted">可按已确认档案新增空白经历栏位，然后重新生成填写预览。每次最多新增 10 条，不会填写或提交资料。</p><button disabled={busy} onClick={expand}>补齐经历栏位并重新识别</button></section>}
        <h3>填写预览 <span>{plans.length} 项</span></h3>
        <div className="entries">{plans.map(p=><div className={`entry ${p.state}`} key={p.control.id}>
          <div className="entry-top"><label>{p.state==='ready' && <input type="checkbox" checked={selected.has(p.control.id)} onChange={e=>{setSelected(old=>{const n=new Set(old);e.target.checked?n.add(p.control.id):n.delete(p.control.id);return n;});setSensitiveConsent(false);}}/>}<b>{p.control.label}{p.control.required && <em> *</em>}</b></label><span className="badge">{stateLabels[p.state]}</span></div>
          {p.state==='ready' && <><p className="value">{p.field!.value}</p><small>来源：{p.field!.source.type==='resume'?`简历第 ${p.field!.source.page}${p.field!.source.page_end?`–${p.field!.source.page_end}`:''} 页`:'手动维护'} · 已确认{p.field!.scope?` · ${p.field!.scope}`:''}</small></>}
          {p.state==='existing'?<p className="value muted">{p.control.current_value}</p>:p.state!=='ready' && <p className="muted">{p.reason}</p>}
          {['missing','ambiguous'].includes(p.state) && <select aria-label={`为${p.control.label}选择档案`} value={overrides[p.control.id] || ''} onChange={e=>{setOverrides(old=>({...old,[p.control.id]:e.target.value}));setSelected(old=>new Set([...old,p.control.id]));setSensitiveConsent(false);}}><option value="">选择已确认的档案字段…</option>{fields.filter(f=>f.status==='confirmed' && f.value).map(f=><option key={f.id} value={f.id}>{f.label}{f.group_id!=='default'?` · 第${groupIndex(f)}段`:''}：{f.value.slice(0,45)}</option>)}</select>}
        </div>)}</div>
        {!outcomes && ready.length>0 && <div className="fill-footer"><label className="consent"><input type="checkbox" checked={sensitiveConsent} onChange={e=>setSensitiveConsent(e.target.checked)}/><span>我已核对上述内容，同意将选中信息填入当前网站（网站可能自动保存）。</span></label><button onClick={fill} disabled={busy || !sensitiveConsent || !ready.some(p=>selected.has(p.control.id))}>填写 {ready.filter(p=>selected.has(p.control.id)).length} 项并校验</button></div>}
        {outcomes && <div className="card result" role="status"><h2>已完成本页填写</h2><p>{outcomes.filter(o=>o.outcome==='filled').length} 项回读通过 · {outcomes.filter(o=>o.outcome!=='filled').length} 项需检查</p>{outcomes.filter(o=>o.outcome!=='filled').map(o=><p className="notice" key={o.id}>{o.label}：{o.message}</p>)}<p className="muted">请检查附件、必填项和下一步保存情况，最终提交由你操作。跨页后请重新扫描。</p>{saved && <small>填写快照已保存到投递记录</small>}{recordError && <><p className="error">填写完成，但记录保存失败：{recordError}</p><button onClick={()=>storeRecord(pendingRecord)}>重试保存记录</button></>}</div>}
      </>}
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    <footer><a href={base} target="_blank" rel="noreferrer">打开管理网页 ↗</a><span>缺失留空 · 有据可查</span></footer>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Panel/>);
