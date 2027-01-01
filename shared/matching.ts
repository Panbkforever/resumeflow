import type { FormControl, PlanEntry, ProfileField } from './types';

export const normalize = (value:string) => value.toLowerCase().replace(/[\s*＊:：()（）\[\]【】/|｜_\-·]/g, '');
const aliases: Record<string,string[]> = {
  'basic.full_name':['姓名','中文姓名','真实姓名','name','fullname','candidatename'],
  'basic.phone':['手机','手机号','手机号码','联系电话','联系电话手机','电话','phone','mobile','phonenumber'],
  'basic.email':['邮箱','电子邮箱','电子邮件','联系邮箱','email','emailaddress'],
  'basic.birth_date':['出生日期','出生年月','生日','dateofbirth','birthdate','dob'],
  'basic.gender':['性别','gender','sex'], 'basic.city':['现居城市','现居地','居住城市','所在地','当前所在地','currentcity'],
  'basic.address':['详细地址','联系地址','通讯地址','address'], 'basic.homepage':['个人主页','个人网站','homepage','website'],
  'education.school':['学校','学校名称','毕业院校','院校','就读院校','school','university'],
  'education.degree':['学历','最高学历','学位','degree','educationlevel'],
  'education.major':['专业','所学专业','专业名称','major'],
  'experience.company':['公司','公司名称','所在公司','所在单位','单位名称','实习单位','最近公司','最近工作单位','company','employer'],
  'experience.position':['职位','职位名称','担任职位','职务','岗位名称','position','jobtitle'],
  'experience.description':['工作内容','工作描述','实习内容','实习描述','职责描述','工作职责','responsibilities'],
  'projects.name':['项目名称','项目名','projectname'], 'projects.role':['担任角色','项目角色','角色','role'],
  'projects.description':['项目描述','项目内容','项目介绍','projectdescription'], 'projects.url':['项目链接','项目地址','projecturl'],
  'publications.title':['论文名称','论文题目','论文标题','papertitle'], 'publications.venue':['期刊会议','期刊','发表刊物','会议名称','venue'],
  'publications.authors':['作者','authors'], 'publications.date':['发表日期','发表时间','publicationdate'],
  'publications.url':['论文链接','论文地址'], 'publications.description':['论文说明','论文描述'],
  'awards.title':['奖项名称','竞赛名称','荣誉名称','awardname'], 'awards.organizer':['主办单位','主办方'],
  'awards.date':['获奖时间','获奖日期','awarddate'], 'awards.description':['奖项说明','获奖描述'],
  'preferences.expected_city':['期望城市','意向城市','期望工作城市','意向工作地点','期望工作地点','preferredcity'],
  'preferences.arrival_date':['到岗时间','可到岗时间','预计到岗时间','最早到岗时间','availabilitydate'],
  'preferences.salary':['期望薪资','期望薪酬','薪资期望','expectedsalary'],
  'preferences.work_authorization':['工作资格','workauthorization'],
  'answers.self_evaluation':['自我评价','个人评价','自我介绍','selfevaluation'],
  'answers.hobbies':['兴趣爱好','个人爱好','爱好','hobbies'],
  'skills.technical_skills':['专业技能','技能特长','技术能力','technicalskills','skills'],
  'skills.certifications':['资格证书','技能证书','语言能力','certifications'],
  'publications.status':['发表状态','论文状态'],
  'answers.motivation':['应聘动机','应聘原因','为什么加入我们','申请原因','motivation'],
};
const startLabels = ['开始时间','开始日期','起始时间','起始日期','入学时间','入职时间','startdate','from'];
const endLabels = ['结束时间','结束日期','毕业时间','毕业日期','离职时间','enddate','to'];
const normalizedAliases = Object.fromEntries(Object.entries(aliases).map(([key, values])=>[key,values.map(normalize)]));

export function resolveSemantic(control:FormControl):string|undefined {
  const label = normalize(control.label);
  if(/推荐人|紧急联系人|父亲|母亲|家庭成员|referee|emergencycontact/.test(label))return undefined;
  if (startLabels.map(normalize).includes(label) && control.category && ['education','experience','projects'].includes(control.category)) return `${control.category}.start_date`;
  if (endLabels.map(normalize).includes(label) && control.category && ['education','experience','projects'].includes(control.category)) return `${control.category}.end_date`;
  const matches = Object.entries(normalizedAliases).filter(([_, names])=>names.includes(label)).map(([key])=>key);
  if(matches.length===1)return matches[0];
  // Standard autofill tokens / explicit input names supplement an unrecognised label.
  const tokens:Record<string,string>={name:'basic.full_name',email:'basic.email',tel:'basic.phone',sex:'basic.gender','bday':'basic.birth_date','address-level2':'basic.city'};
  const hints=(control.hints || []).map(s=>tokens[s.toLowerCase()] || Object.entries(normalizedAliases).find(([_,names])=>names.includes(normalize(s)))?.[0]).filter(Boolean);
  return new Set(hints).size===1?hints[0]:undefined;
}

function formatValue(field:ProfileField, control:FormControl): {value?:string;error?:string} {
  let value = field.value.trim();
  if(control.date_part){
    const match=/^(\d{4})(?:[年./-](\d{1,2})(?:[月./-](\d{1,2})日?)?)?月?$/.exec(value);
    const part=match?.[control.date_part==='year'?1:control.date_part==='month'?2:3];
    if(!part)return {error:'原文日期精度不足，不能猜测缺少的年、月或日'};
    value=String(Number(part));
  }
  if (control.input_type === 'date' || control.input_type === 'month') {
    const m = /^(\d{4})[年./-](\d{1,2})(?:[月./-](\d{1,2})日?)?月?$/.exec(value);
    if (!m || (control.input_type === 'date' && !m[3])) return {error:'日期精度不足，需要补充该控件要求的完整日期'};
    const month = Number(m[2]), day = m[3] ? Number(m[3]) : 1;
    const check = new Date(Date.UTC(Number(m[1]), month - 1, day));
    if (month < 1 || month > 12 || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return {error:'日期无效，请校对档案'};
    value = `${m[1]}-${m[2].padStart(2,'0')}` + (control.input_type === 'date' ? `-${m[3].padStart(2,'0')}` : '');
  }
  if (control.kind === 'select') {
    const options = control.options?.filter(o=>normalize(o.label) === normalize(value) || normalize(o.value) === normalize(value)) || [];
    if (options.length !== 1 || options[0].value === '') return {error:'下拉框中没有唯一的对应选项，请手动选择'};
    value = options[0].value;
  }
  if (control.max_length && value.length > control.max_length) return {error:'内容超过控件长度限制，需要人工精简'};
  if (control.input_type === 'number' && !/^\d+(\.\d+)?$/.test(value)) return {error:'该控件需要明确的数字，不能自动转换文本含义'};
  return {value};
}

export function makePlan(controls:FormControl[], fields:ProfileField[], context = '', overrides:Record<string,string> = {}, today = new Date().toISOString().slice(0,10)):PlanEntry[] {
  return controls.map(control=>{
    const base = {control};
    if (['file','checkbox','radio','contenteditable'].includes(control.kind) || (control.kind==='combobox' && !control.driver)) return {...base,state:'unsupported',reason: control.kind === 'file' ? '附件需手动上传，并核对简历版本' : '此自定义控件需手动操作'};
    if (control.current_value.trim()) return {...base,state:'existing',reason:'页面已有内容，保留原值'};
    const semantic = resolveSemantic(control);
    const selected = overrides[control.id] ? fields.find(f=>f.id === overrides[control.id]) : undefined;
    if (!semantic && !selected) return {...base,state:'missing',reason:'未识别字段含义，请选择已确认的档案信息或手动填写'};
    const [category,key] = (semantic || `${selected!.category}.${selected!.key}`).split('.');
    if (control.category && control.category !== category && !selected) return {...base,state:'ambiguous',reason:'字段含义与所在经历区域不一致，需要人工选择'};
    let candidates = selected ? [selected] : fields.filter(f=>f.category === category && f.key === key && f.status !== 'conflict');
    const repeatable = ['education','experience','projects','publications','awards'].includes(category);
    if (!selected && repeatable) {
      const groupIds = [...new Set(fields.filter(f=>f.category === category && f.status !== 'conflict').map(f=>f.group_id))];
      if (/^(最近公司|最近工作单位)$/.test(normalize(control.label))) {
        const dated=groupIds.map(id=>{
          const dateField=fields.find(f=>f.group_id===id && f.key==='end_date' && f.value.trim()) || fields.find(f=>f.group_id===id && f.key==='start_date');
          const value=dateField?.status==='confirmed'?dateField.value:'';
          const m=/^(\d{4})(?:[年./-](\d{1,2}))?/.exec(value);
          return {id,date:/至今|present|current/i.test(value)?999999:m?Number(m[1])*100+Number(m[2] || 0):0};
        }).sort((a,b)=>b.date-a.date);
        if(dated.length>1 && (dated.some(d=>!d.date) || dated[0].date===dated[1].date))return {...base,state:'ambiguous',reason:'无法确定最近一段工作经历，请选择具体公司'};
        candidates=candidates.filter(f=>f.group_id===dated[0]?.id);
      } else if (control.group_explicit && control.group_index !== undefined) {
        candidates = candidates.filter(f=>f.group_id === groupIds[control.group_index!]);
      } else if (groupIds.length > 1) return {...base,state:'ambiguous',reason:'存在多段经历，无法确定对应关系，请选择具体档案字段'};
    }
    if (candidates.length !== 1) return {...base,state:candidates.length ? 'ambiguous' : 'missing',reason:candidates.length ? '存在多个候选值，需要人工选择' : '档案缺少此信息，请补充；助手不会猜测'};
    const field = candidates[0];
    if (fields.some(f=>f.status === 'conflict' && f.conflict_with === field.id) || field.status === 'conflict') return {...base,field,state:'conflict',reason:'档案存在冲突，请先在档案页处理'};
    if (!field.value.trim()) return {...base,field,state:'missing',reason:'档案尚未填写'};
    if (field.status !== 'confirmed') return {...base,field,state:'review',reason:'来源内容尚未确认，请先校对档案'};
    if (field.valid_until && field.valid_until < today) return {...base,field,state:'expired',reason:'此答案已过有效期，请更新'};
    if (field.scope && !normalize(context).includes(normalize(field.scope))) return {...base,field,state:'out_of_scope',reason:`此答案仅适用于「${field.scope}」，当前页面未确认匹配`};
    if (category === 'answers' && key === 'motivation' && !field.scope) return {...base,field,state:'review',reason:'应聘动机需指定适用公司后再复用'};
    const result = formatValue(field,control);
    if (result.error) return {...base,field,state:'review',reason:result.error};
    return {...base,field,value:result.value,state:'ready',reason:'已确认，可填写'};
  });
}
