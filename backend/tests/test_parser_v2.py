import io
from collections import Counter
from docx import Document
from app.parser import parse_local, read_document
from app.local_parser import diagnostics
from app.core import Field, SessionLocal, seal, select, Revision, unseal
from conftest import upload

# Fictional fixture retains layout pitfalls, contains no user resume text or personal details.
DECORATED = '''林知远
电话：13800000000
邮箱：fictional@example.com
ŵ 教育背景
星河大学 软件工程·硕士研究生 2025.09 - 2028.06
云海理工大学 信息与计算科学·本科 2021.09 - 2025.07
ë 实习经历
星河（北京） 大模型数据实习生（数学方向） 2025.01 - 2025.06
• 评测模型并记录结果。
ʢ 项目经历
文档检索 Agent 2026.04 - 2026.12
核心参与者　 | 　技术栈：Python、SQLite
• 完成检索与评测。
芯片查询 Agent 2026.06 - 2026.12
核心开发 | 技术栈：Python
• 完成查询工具。
Ĳ 专业技能
编程：Python、C++；CET-4、全国计算机等级考试二级（C 语言）。
Ô 科研与竞赛
论文：
• Example-A：示例方法研究，在投 Example Journal（一区）。
• Example-B：示例抽取研究，发表于 TEST（会议）。
竞赛：2023 年示例算法竞赛国家级三等奖；2024
年示例建模比赛三等奖；2025 年示例程序设计竞赛团体二等奖。
'''


def test_icon_headings_inline_education_unlabelled_employer_projects_and_publication_status():
    fs=parse_local([DECORATED])
    groups={cat:len({f['group_id'] for f in fs if f['category']==cat}) for cat in ('education','experience','projects','publications','awards')}
    assert groups=={'education':2,'experience':1,'projects':2,'publications':2,'awards':3}
    assert [f['value'] for f in fs if f['key']=='major']==['软件工程','信息与计算科学']
    assert next(f['value'] for f in fs if f['key']=='position')=='大模型数据实习生（数学方向）'
    assert [f['value'] for f in fs if f['category']=='projects' and f['key']=='end_date']==['2026.12','2026.12']
    assert [f['value'] for f in fs if f['key']=='name']==['文档检索 Agent','芯片查询 Agent']
    assert [f['value'] for f in fs if f['key']=='role']==['核心参与者','核心开发']
    assert [f['value'] for f in fs if f['key']=='status']==['在投','发表于']
    assert all('竞赛' not in f['value'] for f in fs if f['category']=='publications')
    assert next(f['value'] for f in fs if f['key']=='certifications')=='CET-4；全国计算机等级考试二级（C 语言）'
    assert not diagnostics([DECORATED],fs)['warnings']
    assert not any(f['key'] in ('gender','birth_date','city','salary') for f in fs)


def test_numbered_spaced_headings_and_dates_on_separate_lines():
    fs=parse_local(['1. 教 育 经 历\n2020.10 — 2024.12\n云海大学 | 本科 | 计算机科学\n2、项目经历：\n2024.01~2024.12 示例系统\n完成内容。'])
    assert next(f['value'] for f in fs if f['key']=='school')=='云海大学'
    assert next(f['value'] for f in fs if f['key']=='major')=='计算机科学'
    assert next(f['value'] for f in fs if f['key']=='name')=='示例系统'


def test_docx_tables_keep_section_order():
    doc=Document();doc.add_paragraph('教育背景');table=doc.add_table(rows=1,cols=3)
    for cell,text in zip(table.rows[0].cells,['云海大学','本科 | 专业：软件工程','2020.09 - 2024.06']):cell.text=text
    doc.add_paragraph('项目经历');doc.add_paragraph('2024.01 - 2024.12 示例项目');doc.add_paragraph('完成开发。')
    b=io.BytesIO();doc.save(b);pages,_=read_document(b.getvalue(),'resume.docx');fs=parse_local(pages)
    assert pages[0].index('云海大学')<pages[0].index('项目经历')
    assert next(f['value'] for f in fs if f['key']=='school')=='云海大学'
    assert next(f['value'] for f in fs if f['key']=='name')=='示例项目'


def test_reparse_preview_apply_is_guarded_idempotent_and_protects_manual_facts(client,account):
    r=upload(client,DECORATED).json();rid=r['id']
    manual=client.post('/api/profile/fields',json={'category':'basic','key':'city','value':'虚构城市','status':'confirmed'}).json()
    # Emulate an old parser's incorrect untouched draft.
    with SessionLocal() as db:
        user=db.scalar(select(Field).where(Field.id==manual['id'])).user_id
        old=Field(user_id=user,category='publications',key='title',group_id='old-parser',status='unconfirmed',payload=seal({'value':'错误合并草稿','source':{'type':'resume','resume_id':rid,'page':1,'excerpt':'旧版合并'},'scope':'','valid_until':None}))
        db.add(old);db.commit();old_id=old.id
    preview=client.post(f'/api/resumes/{rid}/reparse-preview').json()
    assert len(preview['replaced_drafts'])==1
    # Concurrent manual edit invalidates a stale preview.
    client.patch('/api/profile/fields/'+manual['id'],json={'value':'另一个虚构城市','version':manual['version'],'status':'confirmed'})
    assert client.post(f'/api/resumes/{rid}/reparse',json={'fingerprint':preview['fingerprint']}).status_code==409
    preview=client.post(f'/api/resumes/{rid}/reparse-preview').json()
    result=client.post(f'/api/resumes/{rid}/reparse',json={'fingerprint':preview['fingerprint']})
    assert result.status_code==200,result.text
    fs=client.get('/api/profile').json()
    assert next(f for f in fs if f['id']==manual['id'])['value']=='另一个虚构城市'
    assert not any(f['id']==old_id for f in fs)
    assert any(r['snapshot'].get('action')=='reparse_replaced' for r in client.get('/api/profile/revisions').json())
    p=client.post(f'/api/resumes/{rid}/reparse-preview').json()
    repeat=client.post(f'/api/resumes/{rid}/reparse',json={'fingerprint':p['fingerprint']}).json()
    assert repeat['result']['created']==0 and repeat['result']['conflicts']==0
    assert len(client.get('/api/profile').json())==len(fs)
    assert all(f['status']=='unconfirmed' for f in fs if f['category']!='basic')


def test_same_employer_different_tenures_never_merge_into_one_record(client,account):
    one='姓名：虚构姓名\n实习经历\n2024.01 - 2024.03 示例公司 | 开发实习生\n完成任务。'
    upload(client,one)
    upload(client,one+'\n2025.01 - 2025.03 示例公司 | 测试实习生\n完成另一项任务。')
    fs=client.get('/api/profile').json()
    companies=[f for f in fs if f['category']=='experience' and f['key']=='company' and f['status']!='conflict']
    assert len(companies)==2
    for company in companies:
        assert len([f for f in fs if f['group_id']==company['group_id'] and f['key']=='start_date'])==1
