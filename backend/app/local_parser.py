"""Local, evidence-preserving resume segmentation. No network/model calls."""
import re
from uuid import uuid5, NAMESPACE_URL

VERSION = 'local-2'
DATE = r'(?:19|20)\d{2}(?:[.年/\-](?:1[0-2]|0?[1-9])(?:月|[./\-](?:0?[1-9]|[12]\d|3[01])日?)?)?'
RANGE = re.compile(rf'({DATE})\s*(?:—|–|~|～|至|到|-|－)\s*({DATE}|至今|现在|present|current)', re.I)
HEADINGS = {
 'education':['教育背景','教育经历','教育信息','学习经历','education','academic background'],
 'experience':['实习经历','工作经历','实践经历','工作经验','实习经验','职业经历','employment history','work experience','internship experience','experience'],
 'projects':['项目经历','项目经验','科研项目','科研经历','项目实践','project experience','projects'],
 'publications':['学术论文','论文发表','发表论文','研究成果','论文','publications'],
 'awards':['竞赛经历','获奖经历','荣誉奖项','竞赛获奖','获奖情况','科研与竞赛','荣誉与奖励','竞赛','awards','honors'],
 'skills':['专业技能','技能特长','职业技能','技能证书','相关技能','专业能力','技术能力','技能','technical skills','skills'],
 'answers':['自我评价','个人评价','自我介绍','兴趣爱好','个人爱好','personal statement'],
 'preferences':['求职意向','求职偏好','career objective'],
 'basic':['个人信息','基本信息','联系方式','个人简历','求职简历','personal information'],
}
# The prefix accepts decorative glyphs / numbering, never arbitrary prose.
HEAD_PATTERNS = [(cat,name,re.compile(r'^\s*(?:[^\w\u4e00-\u9fff]|[\u00a0-\u02ff\ue000-\uf8ff]|\d|[一二三四五六七八九十]){0,8}' + r'\s*'.join(map(re.escape,name)) + r'\s*(?:[:：]\s*(.*)|$)',re.I)) for cat,names in HEADINGS.items() for name in sorted(names,key=len,reverse=True)]
BULLET = re.compile(r'^\s*[•●▪◦◆◇★☆‣➢\-]\s*')


def heading(line):
    for cat,name,pattern in HEAD_PATTERNS:
        m=pattern.match(line)
        if m:
            return cat,name,(m[1] or '').strip()
    return None


def segment(pages):
    sections=[]; current=None
    for page,text in enumerate(pages,1):
        for line in text.splitlines():
            line=line.strip()
            if not line: continue
            found=heading(line)
            if found:
                cat,name,tail=found
                current={'category':cat,'heading':name,'lines':[]};sections.append(current)
                if tail:current['lines'].append((page,tail))
            elif current: current['lines'].append((page,line))
    return sections


def records_for(section):
    category=section['category'];lines=section['lines']
    if category in ('publications','awards'):
        # Join wrapped continuation lines before splitting semicolon-separated awards.
        records=[];current=[]
        for p,line in lines:
            if BULLET.match(line) and current: records.append(current);current=[]
            current.append((p,line))
        if current: records.append(current)
        if category=='awards':
            output=[]
            for record in records:
                joined='\n'.join(t for _,t in record)
                # A wrapped year ("2024\n年") must stay with its award.
                for part in re.split(r'[；;]',joined):
                    if part.strip(): output.append([(record[0][0],part.strip())])
            return output
        return records
    records=[];current=[];has_range=False
    for p,line in lines:
        dated=bool(RANGE.search(line)) and len(line)<220 and not BULLET.match(line) and not re.search(r'[。；;]',line)
        school_header=category=='education' and bool(re.search(r'(大学|学院|University|College)',line,re.I)) and len(line)<140 and not BULLET.match(line)
        previous_date_only=bool(current) and bool(RANGE.fullmatch(current[-1][1]))
        if current and ((dated and has_range) or (school_header and any(re.search(r'(大学|学院|University|College)',t,re.I) for _,t in current) and not previous_date_only)):
            records.append(current);current=[];has_range=False
        current.append((p,line));has_range=has_range or dated
    if current:records.append(current)
    return records


def parse_local(pages):
    fields=[]
    def add(category,key,value,record,group='default',excerpt=None):
        value=value.strip().strip('：:|｜·•。;；').strip()
        if not value or len(value)>12000 or any(f['category']==category and f['key']==key and f['group_id']==group for f in fields):return
        text='\n'.join(t for _,t in record)
        evidence=excerpt or text
        source={'type':'resume','page':record[0][0],'excerpt':evidence,'parser_version':VERSION}
        # Keep page-spanning evidence; never invent a page for a continuation.
        if excerpt:
            source['page']=next((p for p,t in record if excerpt in t),record[0][0])
        parts=[{'page':p,'excerpt':'\n'.join(t for q,t in record if q==p)} for p in dict.fromkeys(p for p,_ in record)]
        if len(parts)>1 and not excerpt:source.update(parts=parts,page_end=parts[-1]['page'])
        fields.append(dict(category=category,key=key,value=value,group_id=group,source=source))
    lines=[(p+1,l.strip()) for p,t in enumerate(pages) for l in t.splitlines() if l.strip()]
    for p,line in lines:
        record=[(p,line)]
        # Contacts must occur in the resume header, not in a referee's section.
        if re.search(r'推荐人|紧急联系人|reference|referee',line,re.I):continue
        for key,pattern in {
          'email':r'(?<![\w.+-])[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}(?![\w.-])',
          'phone':r'(?<!\d)(?:\+?86[\s-]?)?(1[3-9]\d[\s-]?\d{4}[\s-]?\d{4})(?!\d)',
          'full_name':r'(?:姓名|Name)\s*[:：]\s*([\u4e00-\u9fff·]{2,10}|[A-Za-z][A-Za-z .-]{1,45})',
          'birth_date':rf'(?:出生日期|出生年月|生日)\s*[:：]\s*({DATE})',
          'gender':r'性别\s*[:：]\s*(男|女|其他|不愿透露)',
          'city':r'(?:现居地|现居城市|现居住地|居住地)\s*[:：]\s*([^|｜;；\n]+)',
          'address':r'(?:通讯地址|详细地址|联系地址)\s*[:：]\s*([^|｜;；\n]+)',
          'homepage':r'(?:个人主页|个人网站|Homepage)\s*[:：]\s*(https?://\S+)',
        }.items():
            m=re.search(pattern,line,re.I)
            if m:
                value=m[1] if m.lastindex else m[0]
                if key=='phone':value=re.sub(r'[\s-]','',value)
                add('basic',key,value,record,excerpt=line)
    if not any(f['key']=='full_name' for f in fields):
        for p,line in lines[:6]:
            if re.fullmatch(r'[\u4e00-\u9fff]{2,4}',line) and not heading(line):add('basic','full_name',line,[(p,line)]);break
    for section in segment(pages):
        category=section['category'];block=section['lines']
        if not block or category=='basic':continue
        if category in ('skills','answers','preferences'):
            text='\n'.join(t for _,t in block)
            if category=='skills':
                add('skills','technical_skills',text,block)
                certificates=re.findall(r'CET[-－ ]?[46]|IELTS\s*[0-9.]+|TOEFL\s*\d+|全国计算机等级考试[^。；;\n]+',text,re.I)
                if certificates:add('skills','certifications','；'.join(certificates),block)
            elif category=='answers':add(category,'hobbies' if '爱好' in section['heading'] else 'self_evaluation',text,block)
            else:
                for key,pattern in {'expected_city':r'(?:期望城市|意向城市|工作地点)\s*[:：]\s*([^|｜;；\n]+)','arrival_date':r'(?:到岗时间|可到岗时间)\s*[:：]\s*([^|｜;；\n]+)','salary':r'(?:期望薪资|期望薪酬)\s*[:：]\s*([^|｜;；\n]+)'}.items():
                    m=re.search(pattern,text)
                    if m:add(category,key,m[1],block)
            continue
        for record in records_for(section):
            text='\n'.join(t for _,t in record)
            group=uuid5(NAMESPACE_URL,'resumeflow:'+category+':'+text).hex
            header=BULLET.sub('',record[0][1]); date=RANGE.search(text)
            if date and category in ('education','experience','projects'):
                add(category,'start_date',date[1],record,group,date[0]);add(category,'end_date',date[2],record,group,date[0])
            # Some formats put dates on a separate line before the title.
            head_lines=[RANGE.sub('',BULLET.sub('',t)).strip(' |｜·—-\t') for _,t in record[:3]]
            head=next((t for t in head_lines if t),header)
            if category=='education':
                school=re.search(r'([\u4e00-\u9fffA-Za-z·]+(?:大学|学院)|[A-Za-z][A-Za-z .&-]*?(?:University|College))',head,re.I)
                if not school:school=re.search(r'([\u4e00-\u9fffA-Za-z·]+(?:大学|学院)|[A-Za-z][A-Za-z .&-]*?(?:University|College))',text,re.I)
                degree=re.search(r'博士研究生|硕士研究生|本科|硕士|博士|大专|专科|学士|Bachelor(?:\s+of\s+\w+)?|Master(?:\s+of\s+\w+)?|Ph\.?D\.?',head,re.I)
                if school:add(category,'school',school[1],record,group)
                if degree:add(category,'degree',degree[0],record,group)
                major=re.search(r'专业\s*[:：]\s*([^|｜\n·]+)',text)
                if major:add(category,'major',major[1],record,group)
                elif school and degree:
                    # Positional extraction is restricted to a compact education header.
                    remainder=head.replace(school[0],'').replace(degree[0],'').strip(' |｜·,，:：()（）')
                    if 1<len(remainder)<80 and not re.search(r'GPA|排名|绩点|课程',remainder,re.I):add(category,'major',remainder,record,group)
            elif category=='experience':
                explicit=re.search(r'(?:公司名称|所在单位|公司)\s*[:：]\s*([^|｜\n]+)',text)
                position=re.search(r'(?:职位|岗位|职务)\s*[:：]\s*([^|｜\n]+)',text)
                # Unlabelled employer + role on the same dated header, including short brand names.
                cells=[c.strip(' |｜') for c in re.split(r'\s*[|｜]\s*|\s{2,}|\t+',head) if c.strip(' |｜')]
                if len(cells)==1:
                    role=re.search(r'\s+([^\n|｜]*(?:实习生|工程师|经理|助理|专员|研究员|设计师|开发者|Intern|Engineer|Developer)[^\n|｜]*)$',head,re.I)
                    if role:cells=[head[:role.start()].strip(),role[1]]
                if explicit:add(category,'company',explicit[1],record,group)
                elif cells:add(category,'company',cells[0],record,group)
                if position:add(category,'position',position[1],record,group)
                elif len(cells)>1:add(category,'position',cells[1],record,group)
            elif category=='projects':
                name=re.sub(r'^(?:项目名称)\s*[:：]\s*','',head)
                add(category,'name',name,record,group)
                role=re.search(r'(?:担任角色|项目角色|角色)\s*[:：]\s*([^|｜\n]+)',text)
                if role:add(category,'role',role[1],record,group)
                elif len(record)>1:
                    role=re.match(r'^([^|｜]{1,25})\s*[|｜]\s*(?:技术栈|技术)',record[1][1])
                    if role:add(category,'role',role[1],record,group)
                url=re.search(r'https?://[^\s）)]+',text)
                if url:add(category,'url',url[0],record,group)
            elif category=='publications':
                # Preserve publication status explicitly; "在投" must never become "已发表".
                title=re.split(r'[,，]\s*(?:在投|投稿|发表于|发表在|已录用|已接收)|\s+(?:submitted to|published in)\s+',head,maxsplit=1,flags=re.I)[0]
                add(category,'title',title,record,group)
                venue=re.search(r'(?:在投|投稿至|发表于|发表在|已录用[于]?|submitted to|published in)\s*([^（(，,。\n]+)',text,re.I)
                if venue:add(category,'venue',venue[1],record,group)
                status=re.search(r'在投|已录用|已接收|发表于|发表在|submitted|published',text,re.I)
                if status:add(category,'status',status[0],record,group)
            elif category=='awards':
                title=BULLET.sub('',text).replace('\n','')
                add(category,'title',title,record,group)
                year=re.search(DATE,title)
                if year:add(category,'date',year[0],record,group)
            add(category,'description',text,record,group)
    return fields


def diagnostics(pages,fields):
    from .core import SCHEMA
    sections=segment(pages)
    categories=[]
    for cat,schema in SCHEMA.items():
        found=[f for f in fields if f['category']==cat]
        present=any(s['category']==cat for s in sections)
        if not found and not present:continue
        categories.append({'category':cat,'label':schema['label'],'fields':len(found),'records':len({f['group_id'] for f in found}) if schema['repeatable'] else None,'detected':present})
    warnings=[]
    for s in sections:
        if s['lines'] and s['category']!='basic' and not any(f['category']==s['category'] for f in fields):warnings.append(f'识别到“{s["heading"]}”章节，但没有生成字段，请对照原文补充。')
    for cat,anchor in {'education':'school','experience':'company','projects':'name'}.items():
        groups={f['group_id'] for f in fields if f['category']==cat}
        for group in groups:
            keys={f['key'] for f in fields if f['category']==cat and f['group_id']==group}
            if anchor not in keys or not {'start_date','end_date'}<=keys:warnings.append(f'{SCHEMA[cat]["label"]}有一段缺少名称或起止日期，请校对。')
    if len(fields)<5:warnings.append('提取结果较少，请检查文字视图是否完整，或使用 DOCX / 文字版 PDF。')
    return {'parser_version':VERSION,'characters':sum(len(p) for p in pages),'categories':categories,'warnings':list(dict.fromkeys(warnings)),'notice':'按原文生成待确认信息；未提供的字段留空。请核对经历分段、日期、论文状态与奖项级别。'}
