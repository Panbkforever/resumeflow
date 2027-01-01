import {useEffect,useState} from 'react';
import {Check,ChevronDown,ExternalLink,FileSearch,History,Plus,Search,Trash2,FileText,ShieldCheck,PenLine,AlertCircle} from 'lucide-react';
import {schema,type ProfileField,type ResumeFile} from '../../shared/types';
import {useApp} from './context';
import {api,fullDate,json} from './api';
import {Badge,Empty,Modal,SectionTitle,Spinner} from './ui';

interface EditTarget {category:string;key:string;group_id:string;field?:ProfileField}
export function Profile(){
  const {fields,resumes,category,navigate,refresh,toast,confirm,openUpload}=useApp();
  const [filter,setFilter]=useState('all'),[query,setQuery]=useState('');
  const [edit,setEdit]=useState<EditTarget>();
  const [batch,setBatch]=useState<ProfileField[]>();
  const [preview,setPreview]=useState<{resume_id:string;page:number;page_end?:number;excerpt?:string}>();
  const [revisions,setRevisions]=useState<any[]>();
  const [busy,setBusy]=useState(false);
  const allPending=fields.filter(f=>f.status==='unconfirmed' && f.value.trim() && !fields.some(c=>c.conflict_with===f.id));
  const current=fields.filter(f=>f.category===category);
  const groups=schema[category].repeatable?[...new Set(current.filter(f=>f.status!=='conflict').map(f=>f.group_id))]:['default'];
  async function addGroup(){
    setBusy(true);
    try{await api('/profile/fields',json('POST',{category,key:Object.keys(schema[category].fields)[0],group_id:crypto.randomUUID(),value:'',status:'unconfirmed'}));await refresh();toast('已新增一段经历，请补充信息');}catch(e){toast((e as Error).message,true);}finally{setBusy(false);}
  }
  async function removeGroup(group:string){
    if(!await confirm('删除这段经历？','该段档案信息将被删除。历史填写快照仍会保留。'))return;
    setBusy(true);
    try{for(const f of current.filter(f=>f.group_id===group))await api('/profile/fields/'+f.id,{method:'DELETE'});await refresh();toast('已删除该段经历');}catch(e){toast((e as Error).message,true);}finally{setBusy(false);}
  }
  async function resolve(field:ProfileField,choice:'keep'|'incoming'){
    setBusy(true);
    try{await api(`/profile/fields/${field.id}/resolve`,json('POST',{choice,version:field.version,target_version:fields.find(f=>f.id===field.conflict_with)?.version}));await refresh();toast(choice==='keep'?'已保留原值':'已确认并使用新值');}catch(e){toast((e as Error).message,true);}finally{setBusy(false);}
  }
  async function showHistory(){try{setRevisions(await api('/profile/revisions'));}catch(e){toast((e as Error).message,true);}}
  const visible=(label:string,field?:ProfileField)=> (!query || `${label}${field?.value || ''}`.toLowerCase().includes(query.toLowerCase())) && (filter==='all' || (filter==='missing'?!field || !field.value:field?.status===filter));
  return <><div className="page-title"><div><span className="eyebrow">A PROFILE THAT GROWS WITH YOU</span><h1>我的档案</h1><p>确认每一项事实，让它们在下一次投递时为你所用。</p></div><div className="button-row">{allPending.length>0 && <button className="button button-primary" onClick={()=>setBatch(allPending)}>核对全部待确认（{allPending.length}）</button>}<button className="button button-secondary" onClick={showHistory}><History size={16}/>修改历史</button></div></div>
    {fields.some(f=>f.status==='conflict') && <div className="alert-banner"><AlertCircle size={18}/><div><b>新简历中有与现有档案不同的信息</b><p>已确认的原值已保留，请在对应分类中选择保留原值或使用新值。</p></div></div>}
    <div className="profile-tabs" role="tablist" aria-label="档案分类">{Object.entries(schema).map(([key,s])=><button role="tab" aria-selected={category===key} className={category===key?'active':''} key={key} onClick={()=>{navigate('profile',key);setQuery('');setFilter('all');}}>{s.label}<span>{fields.filter(f=>f.category===key && f.value).length}</span></button>)}</div>
    <div className="profile-toolbar"><div className="search-box"><Search size={16}/><input aria-label="搜索档案" placeholder="搜索本分类的信息…" value={query} onChange={e=>setQuery(e.target.value)}/></div><select aria-label="筛选档案状态" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">全部信息</option><option value="unconfirmed">待确认</option><option value="confirmed">已确认</option><option value="conflict">有冲突</option><option value="missing">待补充</option></select>{schema[category].repeatable && <button className="button button-primary button-small" disabled={busy} onClick={addGroup}><Plus size={15}/>添加经历</button>}</div>
    <div className="profile-layout"><div className="profile-fields">
      {!groups.length && <section className="panel-card"><Empty title={`添加你的${schema[category].label}`} description="可以从简历导入，也可以直接添加。尚未录入的信息不会被猜测。" action={<div className="button-row"><button className="button button-primary" disabled={busy} onClick={addGroup}><Plus size={16}/>手动添加</button><button className="button button-secondary" onClick={openUpload}>导入简历</button></div>}/></section>}
      {groups.map((group,index)=>{const groupFields=current.filter(f=>f.group_id===group),primary=groupFields.filter(f=>f.status!=='conflict'),pending=primary.filter(f=>f.status==='unconfirmed' && f.value && !fields.some(c=>c.conflict_with===f.id));return <section className="panel-card field-section" key={group}><SectionTitle title={schema[category].repeatable?`${schema[category].label} ${String(index+1).padStart(2,'0')}`:schema[category].label} description={schema[category].repeatable?'请核对该段经历的字段与原文是否对应。':'缺失信息由你补充，确认后才能自动填写。'} action={<div className="field-section-actions">{pending.length>0 && <button className="button button-secondary button-small" onClick={()=>setBatch(pending)}>核对并确认本段</button>}{schema[category].repeatable?<button className="icon-button danger-text" disabled={busy} onClick={()=>removeGroup(group)} aria-label="删除该段经历"><Trash2 size={16}/></button>:!pending.length && <span className="soft-label"><ShieldCheck size={12}/>确认后复用</span>}</div>}/>
        <div className="field-grid">{Object.entries(schema[category].fields).map(([key,label])=>{const field=primary.find(f=>f.key===key);if(!visible(label,field))return null;return <div key={key} className={`field-card ${['description','self_evaluation','hobbies','motivation','address','technical_skills','certifications'].includes(key)?'field-wide':''} ${!field?.value?'field-empty':''}`}><div className="field-top"><span>{label}</span>{field?.value?<Badge status={field.status}/>:<span className="missing-label">待补充</span>}</div><button className="field-value" onClick={()=>setEdit({category,key,group_id:group,field})} aria-label={`编辑${label}`}><span>{field?.value || '点击补充信息'}</span><PenLine size={14}/></button>{field?.value && <div className="field-source"><button onClick={()=>field.source.resume_id?setPreview({resume_id:field.source.resume_id,page:field.source.page || 1,page_end:field.source.page_end,excerpt:field.source.excerpt}):setEdit({category,key,group_id:group,field})}><FileText size={11}/>{field.source.type==='resume'?`简历 · 第 ${field.source.page}${field.source.page_end?`–${field.source.page_end}`:''} 页`:field.source.type==='deleted'?'来源已删除':'手动维护'}</button>{field.scope && <span>仅 {field.scope}</span>}{field.valid_until && <span>有效至 {field.valid_until}</span>}</div>}</div>;})}</div>
        {groupFields.filter(f=>f.status==='conflict' && (!query || `${f.label}${f.value}`.includes(query))).map(f=>{const original=fields.find(o=>o.id===f.conflict_with);return <div className="conflict-card" key={f.id}><div className="conflict-heading"><AlertCircle size={15}/><b>{f.label} · 内容冲突</b></div><div className="conflict-values"><div><small>原有档案</small><p>{original?.value || '原值已删除'}</p></div><div><small>新简历内容</small><p>{f.value}</p></div></div><div className="button-row"><button className="button button-secondary button-small" disabled={busy} onClick={()=>resolve(f,'keep')}>保留原值</button><button className="button button-primary button-small" disabled={busy} onClick={()=>resolve(f,'incoming')}>确认并使用新值</button></div></div>;})}
        {filter!=='all' && !Object.entries(schema[category].fields).some(([k,l])=>visible(l,primary.find(f=>f.key===k))) && !groupFields.some(f=>f.status==='conflict') && <div className="inline-empty">本段没有符合筛选条件的信息</div>}
      </section>;})}
    </div><aside className="source-panel panel-card"><div className="source-title"><FileSearch size={17}/><h3>对照原始资料</h3></div>{resumes.length>0 && <select aria-label="选择对照简历" value={preview?.resume_id || ''} onChange={e=>setPreview(e.target.value?{resume_id:e.target.value,page:1}:undefined)}><option value="">选择一份简历</option>{resumes.map(r=><option value={r.id} key={r.id}>{r.filename}</option>)}</select>}{preview?<ResumePreview resumeId={preview.resume_id} page={preview.page} pageEnd={preview.page_end} excerpt={preview.excerpt}/>:<div className="source-placeholder"><FileSearch size={42} strokeWidth={1}/><h4>让每条信息有出处</h4><p>点击字段下方的简历来源，<br/>在这里对照原文校对。</p>{!resumes.length && <button className="text-button" onClick={openUpload}>导入第一份简历 →</button>}</div>}<div className="source-note"><ShieldCheck size={14}/><span>模型置信度不等于事实。请核对经历分段、日期与具体内容，再确认保存。</span></div></aside></div>
    {edit && <FieldEditor target={edit} onClose={()=>setEdit(undefined)}/>}
    {batch && <BatchConfirm fields={batch} onClose={()=>setBatch(undefined)}/>}
    {revisions && <Modal title="档案修改历史" subtitle="保留修改前的快照，方便核对变化。" onClose={()=>setRevisions(undefined)}><div className="revision-list">{revisions.length?revisions.map(r=><div className="revision" key={r.id}><span>{fullDate(r.created_at)}</span><b>{r.snapshot.label} · 修改前</b><p>{r.snapshot.value || '空白'}</p><Badge status={r.snapshot.status}/></div>):<Empty title="还没有修改记录" description="修改或删除档案字段后，旧版本会出现在这里。"/>}</div></Modal>}
  </>;
}

function BatchConfirm({fields,onClose}:{fields:ProfileField[];onClose:()=>void}){
  const {refresh,toast}=useApp();
  const [checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(){if(!checked)return;setBusy(true);setError('');try{await api('/profile/confirm',json('POST',{items:fields.map(f=>({id:f.id,version:f.version}))}));await refresh();toast(`已确认 ${fields.length} 项信息`);onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const groups=[...new Set(fields.map(f=>`${f.category}:${f.group_id}`))];
  const all=groups.length>1;
  return <Modal title={`确认这 ${fields.length} 项信息`} subtitle="请逐项检查内容与原文，批量确认不会更改信息的值。" wide={all} onClose={()=>!busy && onClose()}><div className="batch-review">{groups.map(group=>{const fs=fields.filter(f=>`${f.category}:${f.group_id}`===group),s=schema[fs[0].category],anchor=fs.find(f=>['school','company','name','title','full_name'].includes(f.key));return <section className="batch-review-group" key={group}><h3>{s.label}{anchor?` · ${anchor.value}`:''}</h3>{fs.map(f=><div className="batch-review-item" key={f.id}><b>{f.label}</b><p>{f.value}</p><details><summary>{f.source.type==='resume'?`原文来源 · 第 ${f.source.page}${f.source.page_end?`–${f.source.page_end}`:''} 页`:'用户手动维护'}</summary><pre>{f.source.excerpt}</pre></details></div>)}</section>;})}</div><label className="checkbox-label"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/><span>{all?'我已对照原文核对以上全部信息，确认内容真实且经历归属正确。':'我已对照原文核对以上全部信息，确认内容真实且对应本段经历。'}</span></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button className="button button-secondary" onClick={onClose} disabled={busy}>继续核对</button><button className="button button-primary" onClick={save} disabled={!checked || busy}>{busy?<Spinner/>:<Check size={15}/>}确认以上信息</button></div></Modal>;
}

function FieldEditor({target,onClose}:{target:EditTarget;onClose:()=>void}){
  const {refresh,toast,confirm}=useApp();
  const [value,setValue]=useState(target.field?.value || ''),[scope,setScope]=useState(target.field?.scope || ''),[validUntil,setValidUntil]=useState(target.field?.valid_until || '');
  const [confirmed,setConfirmed]=useState(target.field?.status==='confirmed'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{
    const body={value,status:confirmed?'confirmed':'unconfirmed',scope,valid_until:validUntil || null};
    if(target.field) await api(`/profile/fields/${target.field.id}`,json('PATCH',{...body,version:target.field.version}));
    else await api('/profile/fields',json('POST',{...body,category:target.category,key:target.key,group_id:target.group_id}));
    await refresh();toast(confirmed?'信息已确认，可用于填写':'已保存，确认前不会自动填写');onClose();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function remove(){if(!target.field || !await confirm('删除这个字段？','历史填写记录保留原快照，该字段将不再用于之后的填写。'))return;setBusy(true);try{await api(`/profile/fields/${target.field.id}`,{method:'DELETE'});await refresh();toast('字段已删除');onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal title={schema[target.category].fields[target.key]} subtitle="请根据真实情况填写，确认后才能用于自动填写。" onClose={()=>!busy && onClose()}><form onSubmit={save} className="editor-form"><label>信息内容<textarea aria-label="信息内容" rows={['description','self_evaluation','hobbies','motivation'].includes(target.key)?7:3} value={value} maxLength={12000} placeholder="请输入真实、明确的信息" onChange={e=>{setValue(e.target.value);setConfirmed(false);}}/></label>{target.field?.source && <div className="source-excerpt"><small>原有来源 {target.field.source.page?`· 第 ${target.field.source.page} 页`:''}</small><p>{target.field.source.excerpt}</p></div>}
    <div className="form-two"><label>适用公司（可选）<input aria-label="适用公司" placeholder="留空表示通用信息" value={scope} maxLength={120} onChange={e=>{setScope(e.target.value);setConfirmed(false);}}/></label><label>有效截止日期（可选）<input aria-label="有效截止日期" type="date" value={validUntil} onChange={e=>{setValidUntil(e.target.value);setConfirmed(false);}}/></label></div>{target.key==='motivation' && <p className="form-hint">应聘动机需要指定适用公司，避免将针对某家公司的回答用于其他投递。</p>}<label className="checkbox-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>我已核对上述内容，确认信息真实且适用。</span></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions">{target.field && <button type="button" className="text-button danger-text" disabled={busy} onClick={remove}><Trash2 size={14}/>删除字段</button>}<button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>取消</button><button className="button button-primary" disabled={busy || (confirmed && !value.trim())}>{busy?<Spinner/>:<Check size={16}/>}保存{confirmed?'并确认':''}</button></div></form></Modal>;
}

export function ResumePreview({resumeId,page=1,pageEnd,excerpt}:{resumeId:string;page?:number;pageEnd?:number;excerpt?:string}){
  const [resume,setResume]=useState<ResumeFile>(),[error,setError]=useState(''),[asText,setAsText]=useState(false);
  useEffect(()=>{let active=true;setResume(undefined);setError('');api<ResumeFile>('/resumes/'+resumeId).then(r=>active && setResume(r)).catch(e=>active && setError(e.message));return()=>{active=false;};},[resumeId]);
  if(error)return <p className="form-error">{error}</p>;
  if(!resume)return <div className="loading-small"><Spinner/>正在读取原文…</div>;
  return <div className="resume-preview"><div className="preview-toolbar"><span>{resume.filename}</span>{resume.mime==='application/pdf' && <button className="text-button" onClick={()=>setAsText(!asText)}>{asText?'PDF 视图':'文字视图'}</button>}<a href={`/api/resumes/${resumeId}/file`} target="_blank" rel="noreferrer" aria-label="在新标签页查看简历"><ExternalLink size={14}/></a></div>{excerpt && <div className="source-excerpt selected-excerpt"><small>字段原文片段 · 第 {page}{pageEnd?`–${pageEnd}`:''} 页</small><p>{excerpt}</p></div>}{resume.mime==='application/pdf' && !asText?<iframe title="简历 PDF 原文" src={`/api/resumes/${resumeId}/file#page=${page}`} key={`${resumeId}-${page}`}/>:<div className="text-pages">{resume.pages?.map((text,i)=><section key={i} className={i+1===page?'selected-page':''}><small>{resume.mime.includes('word')?'DOCX 提取文本':'第 '+(i+1)+' 页'}</small><pre>{text}</pre></section>)}</div>}</div>;
}
