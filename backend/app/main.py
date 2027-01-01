import asyncio
import io
import json
import os
import re
import secrets
import time
import zipfile
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field as PField, field_validator
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from .core import (Application, AuthSession, Base, COOKIE_SECURE, DATA, Field, ORIGINS,
                   PairCode, ROOT, Resume, Revision, SCHEMA, User, auth_session,
                   cipher, current_user, db_session, digest, dummy_hash, engine,
                   field_json, new_session, now, passwords, seal, uid, unseal)
from .parser import parse_ai, parse_local, read_document, diagnostics, VERSION


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title='简历随行 API', version='0.2.0', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_origin_regex=r'^chrome-extension://[a-p]{32}$',
                   allow_credentials=True, allow_methods=['GET', 'POST', 'PATCH', 'DELETE'], allow_headers=['Content-Type', 'Authorization'])


@app.middleware('http')
async def protection(request: Request, call_next):
    if request.url.path.startswith('/api'):
        if request.method in {'POST', 'PATCH', 'DELETE', 'PUT'}:
            origin = request.headers.get('origin')
            extension = bool(origin and re.fullmatch(r'chrome-extension://[a-p]{32}', origin))
            if origin and origin not in ORIGINS and not (extension and not request.cookies.get('rf_session')):
                return JSONResponse({'detail': '请求来源未授权'}, status_code=403)
            if request.cookies.get('rf_session') and not request.headers.get('authorization') and origin not in ORIGINS:
                return JSONResponse({'detail': '缺少有效的同源请求信息'}, status_code=403)
        length = request.headers.get('content-length', '0')
        if length.isdigit() and int(length) > 12 * 1024 * 1024:
            return JSONResponse({'detail': '请求过大，文件上限为 10 MB'}, status_code=413)
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    if request.url.path.startswith('/api'):
        response.headers['Cache-Control'] = 'no-store'
    return response


# In-process limiter for local/single-worker operation. Use a shared gateway limiter when scaling.
attempts = defaultdict(deque)


def rate_limit(request, action, limit=12):
    t = time.monotonic()
    key = (request.client.host if request.client else 'unknown', action)
    queue = attempts[key]
    while queue and queue[0] < t - 60:
        queue.popleft()
    if len(queue) >= limit:
        raise HTTPException(429, '操作过于频繁，请稍后重试')
    queue.append(t)
    if len(attempts) > 5000:
        for old in list(attempts):
            if not attempts[old] or attempts[old][-1] < t - 60:
                del attempts[old]


class Credentials(BaseModel):
    email: str = PField(min_length=3, max_length=254)
    password: str = PField(min_length=10, max_length=128)
    name: str = PField(default='求职者', min_length=1, max_length=60)

    @field_validator('email')
    @classmethod
    def email_format(cls, v):
        v = v.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', v):
            raise ValueError('请输入有效的邮箱')
        return v


def user_json(user):
    return {'id': user.id, 'email': user.email, 'name': user.name, 'created_at': user.created_at.isoformat() + 'Z'}


def set_cookie(response, token):
    response.set_cookie('rf_session', token, httponly=True, secure=COOKIE_SECURE, samesite='strict', max_age=604800, path='/')


@app.get('/api/health')
def health(db: Session = Depends(db_session)):
    try:
        db.execute(text('SELECT 1'))
    except Exception:
        raise HTTPException(503, '数据库暂时不可用')
    return {'status': 'ok', 'version': '0.2.0', 'parser_version': VERSION, 'parser': 'local', 'ai_configured': os.getenv('AI_ENABLED', 'false').lower() == 'true' and bool(os.getenv('AI_API_KEY'))}


@app.get('/api/schema')
def schema():
    return SCHEMA


@app.post('/api/auth/register', status_code=201)
def register(body: Credentials, request: Request, response: Response, db: Session = Depends(db_session)):
    rate_limit(request, 'register', 5)
    user = User(email=body.email, name=body.name.strip() or '求职者', password_hash=passwords.hash(body.password))
    db.add(user)
    try:
        db.flush()
        token = new_session(db, user.id)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, '此邮箱已注册，请登录')
    set_cookie(response, token)
    return user_json(user)


@app.post('/api/auth/login')
def login(body: Credentials, request: Request, response: Response, db: Session = Depends(db_session)):
    rate_limit(request, 'login')
    user = db.scalar(select(User).where(User.email == body.email))
    valid = passwords.verify(body.password, user.password_hash if user else dummy_hash)
    if not user or not valid:
        raise HTTPException(401, '邮箱或密码不正确')
    token = new_session(db, user.id)
    db.commit()
    set_cookie(response, token)
    return user_json(user)


@app.get('/api/auth/me')
def me(user=Depends(current_user)):
    return user_json(user)


@app.post('/api/auth/logout')
def logout(response: Response, session=Depends(auth_session), db: Session = Depends(db_session)):
    db.delete(session)
    db.commit()
    response.delete_cookie('rf_session', path='/')
    return {'ok': True}


@app.post('/api/auth/pair-code')
def pair_code(user=Depends(current_user), db: Session = Depends(db_session)):
    db.execute(delete(PairCode).where(PairCode.user_id == user.id))
    code = ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(12))
    db.add(PairCode(user_id=user.id, code_hash=digest(code), expires_at=now() + timedelta(minutes=5)))
    db.commit()
    return {'code': '-'.join(code[i:i+4] for i in range(0, 12, 4)), 'expires_in': 300}


class PairBody(BaseModel):
    code: str = PField(min_length=12, max_length=20)


@app.post('/api/auth/pair')
def pair(body: PairBody, request: Request, db: Session = Depends(db_session)):
    rate_limit(request, 'pair', 8)
    code = body.code.replace('-', '').replace(' ', '').upper()
    item = db.scalar(select(PairCode).where(PairCode.code_hash == digest(code), PairCode.expires_at > now(), PairCode.used == False))
    if not item:
        raise HTTPException(401, '连接码无效、已使用或已过期')
    consumed = db.execute(update(PairCode).where(PairCode.id == item.id, PairCode.used == False).values(used=True))
    if consumed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, '连接码已使用')
    token = new_session(db, item.user_id, 'extension')
    db.commit()
    return {'token': token, 'expires_in': 30 * 86400, 'user': user_json(db.get(User, item.user_id))}


@app.get('/api/auth/sessions')
def sessions(current=Depends(auth_session), db: Session = Depends(db_session)):
    items = db.scalars(select(AuthSession).where(AuthSession.user_id == current.user_id, AuthSession.expires_at > now())).all()
    return [{'id': s.id, 'kind': s.kind, 'current': s.id == current.id, 'created_at': s.created_at.isoformat() + 'Z', 'expires_at': s.expires_at.isoformat() + 'Z'} for s in items]


@app.delete('/api/auth/sessions/{session_id}')
def revoke(session_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    db.execute(delete(AuthSession).where(AuthSession.id == session_id, AuthSession.user_id == user.id))
    db.commit()
    return {'ok': True}


def owned(db, model, item_id, user):
    obj = db.scalar(select(model).where(model.id == item_id, model.user_id == user.id))
    if not obj:
        raise HTTPException(404, '记录不存在')
    return obj


@app.get('/api/profile')
def profile(user=Depends(current_user), db: Session = Depends(db_session)):
    return [field_json(f) for f in db.scalars(select(Field).where(Field.user_id == user.id).order_by(Field.created_at, Field.id)).all()]


class FieldBody(BaseModel):
    category: str = PField(max_length=30)
    key: str = PField(max_length=40)
    group_id: str = PField(default='default', min_length=1, max_length=64, pattern=r'^[a-zA-Z0-9_-]+$')
    value: str = PField(default='', max_length=12000)
    status: Literal['confirmed', 'unconfirmed'] = 'confirmed'
    scope: str = PField(default='', max_length=120)
    valid_until: date | None = None


class FieldPatch(BaseModel):
    value: str = PField(max_length=12000)
    status: Literal['confirmed', 'unconfirmed'] = 'confirmed'
    version: int = PField(ge=1)
    scope: str = PField(default='', max_length=120)
    valid_until: date | None = None


def validate_field(category, key, value, status):
    if category not in SCHEMA or key not in SCHEMA[category]['fields']:
        raise HTTPException(422, '未知的档案字段')
    if status == 'confirmed' and not value.strip():
        raise HTTPException(422, '空白信息不能标记为已确认')
    if status == 'confirmed' and value.strip():
        if key == 'email' and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', value.strip()):
            raise HTTPException(422, '邮箱格式不正确')
        if key in {'url', 'homepage'} and urlparse(value).scheme not in {'http', 'https'}:
            raise HTTPException(422, '链接须以 http:// 或 https:// 开头')


class VersionedField(BaseModel):
    id: str = PField(max_length=32)
    version: int = PField(ge=1)


class BatchConfirmBody(BaseModel):
    items: list[VersionedField] = PField(min_length=1, max_length=500)


@app.post('/api/profile/confirm')
def confirm_fields(body: BatchConfirmBody, user=Depends(current_user), db: Session = Depends(db_session)):
    if len({i.id for i in body.items}) != len(body.items):
        raise HTTPException(422, '同一字段不能重复确认')
    conflicts = [unseal(f.payload).get('conflict_with') for f in db.scalars(select(Field).where(Field.user_id == user.id, Field.status == 'conflict'))]
    items = []
    for entry in body.items:
        item = owned(db, Field, entry.id, user)
        if item.version != entry.version or item.status != 'unconfirmed' or item.id in conflicts:
            raise HTTPException(409, '信息状态已变化或存在冲突，请刷新后重新核对')
        validate_field(item.category, item.key, unseal(item.payload)['value'], 'confirmed')
        items.append(item)
    for item, entry in zip(items, body.items):
        previous = field_json(item)
        changed = db.execute(update(Field).where(Field.id == item.id, Field.version == entry.version).values(
            status='confirmed', version=Field.version + 1, updated_at=now()))
        if changed.rowcount != 1:
            db.rollback()
            raise HTTPException(409, '信息已更新，本次确认未保存，请刷新重试')
        db.add(Revision(user_id=user.id, field_id=item.id, payload=seal(previous)))
    db.commit()
    for item in items:
        db.refresh(item)
    return [field_json(item) for item in items]


def manual_payload(body, old=None):
    old = old or {}
    changed = old.get('value') != body.value.strip()
    source = {'type': 'manual', 'excerpt': '由用户手动填写', 'page': None} if changed or not old else old.get('source')
    return {'value': body.value.strip(), 'source': source, 'scope': body.scope.strip(),
            'valid_until': str(body.valid_until) if body.valid_until else None,
            **({'previous_source': old.get('source')} if changed and old.get('source') else {})}


@app.post('/api/profile/fields', status_code=201)
def create_field(body: FieldBody, user=Depends(current_user), db: Session = Depends(db_session)):
    validate_field(body.category, body.key, body.value, body.status)
    group = body.group_id if SCHEMA[body.category]['repeatable'] else 'default'
    if db.scalar(select(Field).where(Field.user_id == user.id, Field.category == body.category, Field.key == body.key, Field.group_id == group, Field.status != 'conflict')):
        raise HTTPException(409, '字段已存在，请刷新后修改')
    item = Field(user_id=user.id, category=body.category, key=body.key, group_id=group,
                 status=body.status, payload=seal(manual_payload(body)))
    db.add(item)
    db.commit()
    return field_json(item)


@app.patch('/api/profile/fields/{field_id}')
def patch_field(field_id: str, body: FieldPatch, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Field, field_id, user)
    if item.status == 'conflict':
        raise HTTPException(409, '请先选择保留原值或使用新值')
    validate_field(item.category, item.key, body.value, body.status)
    old = field_json(item)
    changed = db.execute(update(Field).where(Field.id == field_id, Field.version == body.version).values(
        payload=seal(manual_payload(body, old)), status=body.status, version=Field.version + 1, updated_at=now()))
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, '信息已在其他页面更新，请刷新后重试')
    db.add(Revision(user_id=user.id, field_id=field_id, payload=seal(old)))
    db.commit()
    db.refresh(item)
    return field_json(item)


@app.delete('/api/profile/fields/{field_id}')
def remove_field(field_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Field, field_id, user)
    db.add(Revision(user_id=user.id, field_id=item.id, payload=seal(field_json(item))))
    # Candidates pointing at a deleted original stay unconfirmed, never become silently trusted.
    for candidate in db.scalars(select(Field).where(Field.user_id == user.id, Field.status == 'conflict')):
        payload = unseal(candidate.payload)
        if payload.get('conflict_with') == item.id:
            payload.pop('conflict_with', None)
            candidate.payload = seal(payload)
            candidate.status = 'unconfirmed'
            candidate.version += 1
    db.delete(item)
    db.commit()
    return {'ok': True}


class ResolveBody(BaseModel):
    choice: Literal['keep', 'incoming']
    version: int = PField(ge=1)
    target_version: int = PField(ge=1)


@app.post('/api/profile/fields/{field_id}/resolve')
def resolve_conflict(field_id: str, body: ResolveBody, user=Depends(current_user), db: Session = Depends(db_session)):
    candidate = owned(db, Field, field_id, user)
    payload = unseal(candidate.payload)
    target = owned(db, Field, payload.get('conflict_with', ''), user)
    if candidate.status != 'conflict' or candidate.version != body.version or target.version != body.target_version:
        raise HTTPException(409, '冲突状态已变化，请刷新')
    if body.choice == 'incoming':
        validate_field(target.category, target.key, payload['value'], 'confirmed')
        previous = field_json(target)
        payload.pop('conflict_with', None)
        changed = db.execute(update(Field).where(Field.id == target.id, Field.version == body.target_version).values(
            payload=seal(payload), status='confirmed', version=Field.version + 1, updated_at=now()))
        if changed.rowcount != 1:
            db.rollback()
            raise HTTPException(409, '原值已更新，请刷新后重新核对')
        db.add(Revision(user_id=user.id, field_id=target.id, payload=seal(previous)))
    db.delete(candidate)
    db.commit()
    db.refresh(target)
    return field_json(target)


@app.get('/api/profile/revisions')
def revisions(user=Depends(current_user), db: Session = Depends(db_session)):
    return [{'id': r.id, 'field_id': r.field_id, 'created_at': r.created_at.isoformat() + 'Z', 'snapshot': unseal(r.payload)}
            for r in db.scalars(select(Revision).where(Revision.user_id == user.id).order_by(Revision.created_at.desc()).limit(200))]


def resume_json(item):
    pages = unseal(item.pages)
    return {'id': item.id, 'filename': item.filename, 'mime': item.mime, 'size': item.size, 'page_count': len(pages),
            'analysis': diagnostics(pages, parse_local(pages)),
            'parser': item.parser, 'created_at': item.created_at.isoformat() + 'Z'}


@app.get('/api/resumes')
def resumes(user=Depends(current_user), db: Session = Depends(db_session)):
    return [resume_json(r) for r in db.scalars(select(Resume).where(Resume.user_id == user.id).order_by(Resume.created_at.desc()))]


def merge_candidates(db, user_id, candidates, resume_id):
    existing = list(db.scalars(select(Field).where(Field.user_id == user_id, Field.status != 'conflict')))
    group_map = {}
    anchors = {'education': 'school', 'experience': 'company', 'projects': 'name', 'publications': 'title', 'awards': 'title'}
    mapped_groups = set()
    for category, anchor in anchors.items():
        for candidate in [c for c in candidates if c['category'] == category and c['key'] == anchor]:
            matches = [f for f in existing if f.category == category and f.key == anchor and unseal(f.payload)['value'] == candidate['value']]
            # A school/employer can occur more than once. Anchor + explicit dates
            # identify a record; never collapse two tenures into the same group.
            dates = {c['key']: c['value'] for c in candidates if c['category'] == category and
                     c['group_id'] == candidate['group_id'] and c['key'] in {'start_date', 'end_date'}}
            if dates:
                matches = [f for f in matches if all(not (old := next((o for o in existing if o.category == category and o.group_id == f.group_id and o.key == key), None)) or
                           unseal(old.payload)['value'] == value for key, value in dates.items())]
            matches = [f for f in matches if (category, f.group_id) not in mapped_groups]
            # Only merge when identity is unambiguous. Otherwise preserve a separate draft group.
            if len(matches) == 1:
                group_map[(category, candidate['group_id'])] = matches[0].group_id
                mapped_groups.add((category, matches[0].group_id))
    created, conflicts, same = 0, 0, 0
    for candidate in candidates:
        category, key = candidate['category'], candidate['key']
        group = group_map.get((category, candidate['group_id']), candidate['group_id'])
        value = candidate['value']
        previous = next((f for f in existing if f.category == category and f.key == key and f.group_id == group), None)
        payload = {'value': value, 'source': {**candidate['source'], 'resume_id': resume_id}, 'scope': '', 'valid_until': None}
        if previous and unseal(previous.payload)['value'] == value:
            same += 1
            continue
        if previous and any(f.status == 'conflict' and f.group_id == group and f.category == category and f.key == key and
                            unseal(f.payload).get('value') == value and unseal(f.payload).get('conflict_with') == previous.id
                            for f in db.scalars(select(Field).where(Field.user_id == user_id, Field.status == 'conflict'))):
            same += 1
            continue
        status = 'unconfirmed'
        if previous:
            payload['conflict_with'] = previous.id
            status = 'conflict'
            conflicts += 1
        else:
            created += 1
        db.add(Field(user_id=user_id, category=category, group_id=group, key=key, payload=seal(payload), status=status))
    return {'created': created, 'conflicts': conflicts, 'unchanged': same}


@app.post('/api/resumes', status_code=201)
async def upload_resume(file: UploadFile = File(...), mode: Literal['local', 'ai'] = Form('local'),
                        consent: bool = Form(False), user=Depends(current_user), db: Session = Depends(db_session)):
    data = await file.read(10 * 1024 * 1024 + 1)
    await file.close()
    if not data or len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, '文件不能为空，最大支持 10 MB')
    filename = Path((file.filename or 'resume.pdf').replace('\\', '/')).name[:240]
    pages, mime = await run_in_threadpool(read_document, data, filename)
    if mode == 'ai' and not consent:
        raise HTTPException(422, '使用模型解析前，需要明确同意将简历文字发送到已配置的模型服务')
    candidates = await parse_ai(pages) if mode == 'ai' else await run_in_threadpool(parse_local, pages)
    resume_id = uid()
    resume = Resume(id=resume_id, user_id=user.id, filename=filename, mime=mime, size=len(data), pages=seal(pages), parser=mode)
    db.add(resume)
    result = merge_candidates(db, user.id, candidates, resume_id)
    path = DATA / 'resumes' / f'{resume_id}.bin'
    try:
        path.write_bytes(cipher.encrypt(data))
        os.chmod(path, 0o600)
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    return {**resume_json(resume), 'result': result,
            'notice': '本地解析只提取可识别的原文信息，经历分段和字段含义仍需逐项校对；未提取内容可在原文中查看并手动补充。' if mode == 'local' else '模型提取已通过原文片段校验，仍需人工确认字段含义。'}


@app.get('/api/resumes/{resume_id}')
def resume_detail(resume_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Resume, resume_id, user)
    return {**resume_json(item), 'pages': unseal(item.pages)}


class ReparseBody(BaseModel):
    fingerprint: str = PField(min_length=64, max_length=64)


def reparse_plan(db, user, item, pages, candidates):
    existing = list(db.scalars(select(Field).where(Field.user_id == user.id)))
    # Only replace untouched drafts from this resume. Confirmed/manual facts survive.
    retired = [f for f in existing if f.status == 'unconfirmed' and
               unseal(f.payload).get('source', {}).get('resume_id') == item.id and
               unseal(f.payload).get('source', {}).get('type') == 'resume' and
               unseal(f.payload).get('source', {}).get('parser_version') != VERSION and
               not any(unseal(c.payload).get('conflict_with') == f.id for c in existing if c.status == 'conflict')]
    fingerprint = digest(json.dumps({'resume': item.id, 'pages': pages, 'candidates': candidates,
                                    'fields': sorted((f.id, f.version, f.status, f.payload) for f in existing)},
                                   ensure_ascii=False, sort_keys=True))
    return {'fingerprint': fingerprint, 'analysis': diagnostics(pages, candidates), 'fields': candidates,
            'replaced_drafts': [field_json(f) for f in retired],
            'protected_fields': sum(f.status == 'confirmed' or unseal(f.payload).get('source', {}).get('type') == 'manual' for f in existing)}, retired


def original_resume(item):
    path = DATA / 'resumes' / f'{item.id}.bin'
    if not path.exists():
        raise HTTPException(404, '原文件不存在，无法重新解析')
    return read_document(cipher.decrypt(path.read_bytes()), item.filename)[0]


@app.post('/api/resumes/{resume_id}/reparse-preview')
async def reparse_preview(resume_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Resume, resume_id, user)
    pages = await run_in_threadpool(original_resume, item)
    candidates = await run_in_threadpool(parse_local, pages)
    return reparse_plan(db, user, item, pages, candidates)[0]


@app.post('/api/resumes/{resume_id}/reparse')
async def reparse_resume(resume_id: str, body: ReparseBody, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Resume, resume_id, user)
    pages = await run_in_threadpool(original_resume, item)
    candidates = await run_in_threadpool(parse_local, pages)
    plan, retired = reparse_plan(db, user, item, pages, candidates)
    if body.fingerprint != plan['fingerprint']:
        raise HTTPException(409, '档案或解析结果已变化，请重新预览后应用')
    for field in retired:
        db.add(Revision(user_id=user.id, field_id=field.id, payload=seal({**field_json(field), 'action': 'reparse_replaced'})))
        db.delete(field)
    db.flush()
    result = merge_candidates(db, user.id, candidates, item.id)
    item.pages = seal(pages)
    item.parser = 'local'
    db.commit()
    return {**resume_json(item), 'result': {**result, 'replaced_drafts': len(retired)}, 'notice': plan['analysis']['notice']}


@app.get('/api/resumes/{resume_id}/file')
def resume_file(resume_id: str, download: bool = False, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Resume, resume_id, user)
    path = DATA / 'resumes' / f'{item.id}.bin'
    if not path.exists():
        raise HTTPException(404, '原文件不存在')
    from urllib.parse import quote
    body = cipher.decrypt(path.read_bytes())
    return Response(body, media_type=item.mime,
                    headers={'Content-Disposition': f'{"attachment" if download else "inline"}; filename*=UTF-8\'\'{quote(item.filename)}'})


@app.delete('/api/resumes/{resume_id}')
def delete_resume(resume_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Resume, resume_id, user)
    # Keep reviewed facts, mark evidence as removed; clear all deleted-file excerpts.
    for field in db.scalars(select(Field).where(Field.user_id == user.id)):
        payload = unseal(field.payload)
        changed = False
        for key in ['source', 'previous_source']:
            if payload.get(key, {}).get('resume_id') == item.id:
                payload[key] = {'type': 'deleted', 'excerpt': '来源简历已删除', 'page': None}
                changed = True
        if changed:
            field.payload = seal(payload)
            field.version += 1
    db.delete(item)
    db.commit()
    (DATA / 'resumes' / f'{item.id}.bin').unlink(missing_ok=True)
    return {'ok': True}


class ApplicationBody(BaseModel):
    company: str = PField(default='', max_length=150)
    position: str = PField(default='', max_length=200)
    url: str = PField(max_length=2000)
    resume_id: str | None = None
    entries: list[dict] = PField(default_factory=list, max_length=500)
    duration_ms: int = PField(default=0, ge=0, le=86400000)


def application_json(item):
    return {'id': item.id, 'status': item.status, 'created_at': item.created_at.isoformat() + 'Z', **unseal(item.payload)}


@app.get('/api/applications')
def applications(user=Depends(current_user), db: Session = Depends(db_session)):
    return [application_json(a) for a in db.scalars(select(Application).where(Application.user_id == user.id).order_by(Application.created_at.desc()).limit(500))]


@app.post('/api/applications', status_code=201)
def record_application(body: ApplicationBody, user=Depends(current_user), db: Session = Depends(db_session)):
    if urlparse(body.url).scheme not in {'http', 'https'}:
        raise HTTPException(422, '投递链接格式不正确')
    if body.resume_id:
        owned(db, Resume, body.resume_id, user)
    if len(json.dumps(body.entries)) > 250000:
        raise HTTPException(413, '记录过大')
    snapshot = []
    # Capture server-side facts rather than trusting an arbitrary client's field snapshot.
    for entry in body.entries:
        field_id = entry.get('field_id')
        field = owned(db, Field, field_id, user) if field_id else None
        snapshot_field = field_json(field) if field else None
        requested_version = entry.get('field_version')
        if field and requested_version and requested_version != field.version:
            snapshot_field = next((snap for r in db.scalars(select(Revision).where(Revision.user_id == user.id, Revision.field_id == field.id))
                                   if (snap := unseal(r.payload)).get('version') == requested_version), None)
        snapshot.append({'label': str(entry.get('label', ''))[:200], 'outcome': str(entry.get('outcome', 'unknown'))[:40],
                         'field_id': field_id, 'field_version': requested_version, 'snapshot': snapshot_field,
                         'written_value': str(entry.get('written_value', ''))[:12000], 'message': str(entry.get('message', ''))[:300]})
    payload = body.model_dump()
    payload['entries'] = snapshot
    payload['resume_note'] = '选择的简历版本，仅记录；附件仍需用户检查上传'
    item = Application(user_id=user.id, payload=seal(payload))
    db.add(item)
    db.commit()
    return application_json(item)


class ApplicationPatch(BaseModel):
    status: Literal['filled', 'submitted', 'interview', 'rejected', 'offer']


@app.patch('/api/applications/{application_id}')
def patch_application(application_id: str, body: ApplicationPatch, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Application, application_id, user)
    item.status = body.status
    db.commit()
    return application_json(item)


@app.delete('/api/applications/{application_id}')
def delete_application(application_id: str, user=Depends(current_user), db: Session = Depends(db_session)):
    item = owned(db, Application, application_id, user)
    db.delete(item)
    db.commit()
    return {'ok': True}


@app.get('/api/account/export')
def export_account(user=Depends(current_user), db: Session = Depends(db_session)):
    manifest = {'exported_at': now().isoformat() + 'Z', 'user': user_json(user),
                'profile': [field_json(f) for f in db.scalars(select(Field).where(Field.user_id == user.id))],
                'applications': [application_json(a) for a in db.scalars(select(Application).where(Application.user_id == user.id))],
                'revisions': [{'field_id': r.field_id, 'snapshot': unseal(r.payload), 'created_at': r.created_at.isoformat() + 'Z'} for r in db.scalars(select(Revision).where(Revision.user_id == user.id))],
                'resumes': []}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for resume in db.scalars(select(Resume).where(Resume.user_id == user.id)):
            manifest['resumes'].append(resume_json(resume))
            path = DATA / 'resumes' / f'{resume.id}.bin'
            if path.exists():
                archive.writestr(f'resumes/{resume.id}/{resume.filename}', cipher.decrypt(path.read_bytes()))
        archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    return Response(buffer.getvalue(), media_type='application/zip', headers={'Content-Disposition': 'attachment; filename="resumeflow-export.zip"'})


class DeleteAccountBody(BaseModel):
    password: str = PField(max_length=128)


@app.delete('/api/account')
def delete_account(body: DeleteAccountBody, response: Response, user=Depends(current_user), db: Session = Depends(db_session)):
    if not passwords.verify(body.password, user.password_hash):
        raise HTTPException(403, '密码不正确')
    paths = [DATA / 'resumes' / f'{r.id}.bin' for r in db.scalars(select(Resume).where(Resume.user_id == user.id))]
    db.delete(user)
    db.commit()
    for path in paths:
        path.unlink(missing_ok=True)
    response.delete_cookie('rf_session', path='/')
    return {'ok': True}


@app.get('/api/extension/download')
def download_extension():
    folder = ROOT / 'extension/dist'
    if not folder.exists():
        raise HTTPException(404, '请先执行 pnpm build 生成插件')
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in folder.rglob('*'):
            if path.is_file():
                archive.write(path, path.relative_to(folder))
    return Response(buffer.getvalue(), media_type='application/zip', headers={'Content-Disposition': 'attachment; filename="resumeflow-extension.zip"'})


@app.get('/demo/{kind}')
def demo_page(kind: str):
    if kind not in {'basic', 'moka', 'custom'}:
        raise HTTPException(404)
    return FileResponse(ROOT / 'fixtures' / f'{kind}.html')


dist = ROOT / 'frontend/dist'
if dist.exists():
    app.mount('/assets', StaticFiles(directory=dist / 'assets'), name='assets')

    @app.get('/{path:path}')
    def frontend(path: str):
        if path.startswith('api/'):
            raise HTTPException(404)
        return FileResponse(dist / 'index.html')
