import io
import json
import zipfile
from datetime import timedelta

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from docx import Document
from sqlalchemy import select

from app.core import DATA, AuthSession, Field, Resume, SessionLocal, digest, now, unseal
from app.main import app
from app.parser import parse_local
from conftest import upload


def test_authentication_and_logout(client, account):
    assert client.get('/api/auth/me').json()['email'] == account['email']
    assert client.post('/api/auth/logout').status_code == 200
    assert client.get('/api/profile').status_code == 401
    assert client.post('/api/auth/login', json={**account, 'password': 'incorrect-pass'}).status_code == 401
    assert client.post('/api/auth/login', json=account).status_code == 200


def test_password_minimum_and_duplicate_account(client, account):
    assert client.post('/api/auth/register', json={**account, 'password': 'short'}).status_code == 422
    assert client.post('/api/auth/register', json=account).status_code == 409


def test_csrf_origin_protection(client, account):
    assert client.post('/api/auth/pair-code', headers={'Origin': 'https://untrusted.example'}).status_code == 403
    assert client.post('/api/auth/pair-code', headers={'Origin': ''}).status_code == 403


def test_local_import_keeps_facts_unconfirmed_and_missing_unknown(client, account, resume_text):
    result = upload(client, resume_text)
    assert result.status_code == 201, result.text
    fields = client.get('/api/profile').json()
    assert all(f['status'] == 'unconfirmed' for f in fields)
    assert next(f for f in fields if f['key'] == 'email')['value'] == 'demo@example.com'
    assert not any(f['key'] in {'age', 'birth_date', 'salary'} for f in fields)
    assert all(f['source']['resume_id'] == result.json()['id'] for f in fields)
    assert any(f['category'] == 'experience' and f['key'] == 'company' for f in fields)


def test_confirm_optimistic_concurrency_and_history(client, account):
    item = client.post('/api/profile/fields', json={'category': 'basic', 'key': 'full_name', 'value': '旧姓名', 'status': 'unconfirmed'}).json()
    change = {'value': '新姓名', 'status': 'confirmed', 'version': item['version']}
    result = client.patch('/api/profile/fields/'+item['id'], json=change)
    assert result.status_code == 200
    assert result.json()['version'] == 2
    assert result.json()['source']['type'] == 'manual'
    assert client.patch('/api/profile/fields/'+item['id'], json=change).status_code == 409
    assert client.get('/api/profile/revisions').json()[0]['snapshot']['value'] == '旧姓名'


def test_batch_confirmation_is_atomic_and_versioned(client, account, resume_text):
    upload(client, resume_text)
    fields = client.get('/api/profile').json()[:2]
    items = [{'id': f['id'], 'version': f['version']} for f in fields]
    stale = [items[0], {**items[1], 'version': 99}]
    assert client.post('/api/profile/confirm', json={'items': stale}).status_code == 409
    assert all(f['status'] == 'unconfirmed' for f in client.get('/api/profile').json())
    result = client.post('/api/profile/confirm', json={'items': items})
    assert result.status_code == 200
    assert all(f['status'] == 'confirmed' and f['version'] == 2 for f in result.json())


def test_conflicts_do_not_replace_confirmed_facts(client, account, resume_text):
    original = client.post('/api/profile/fields', json={'category': 'basic', 'key': 'email', 'value': 'original@example.com'}).json()
    upload(client, resume_text)
    fields = client.get('/api/profile').json()
    old = next(f for f in fields if f['id'] == original['id'])
    conflict = next(f for f in fields if f.get('conflict_with') == old['id'])
    assert old['value'] == 'original@example.com' and old['status'] == 'confirmed'
    assert conflict['status'] == 'conflict'
    result = client.post(f'/api/profile/fields/{conflict["id"]}/resolve', json={'choice': 'incoming', 'version': conflict['version'], 'target_version': old['version']})
    assert result.status_code == 200 and result.json()['value'] == 'demo@example.com'
    assert not any(f['status'] == 'conflict' for f in client.get('/api/profile').json())


def test_keep_original_and_blank_confirmation_blocked(client, account, resume_text):
    client.post('/api/profile/fields', json={'category': 'basic', 'key': 'email', 'value': 'original@example.com'})
    upload(client, resume_text)
    conflict = next(f for f in client.get('/api/profile').json() if f['status'] == 'conflict')
    result = client.post(f'/api/profile/fields/{conflict["id"]}/resolve', json={'choice': 'keep', 'version': conflict['version'], 'target_version': 1})
    assert result.json()['value'] == 'original@example.com'
    assert client.post('/api/profile/fields', json={'category': 'basic', 'key': 'full_name', 'value': ''}).status_code == 422


def test_cross_user_isolation_for_records_files_and_history(client, account, resume_text):
    resume = upload(client, resume_text).json()
    field = client.get('/api/profile').json()[0]
    client.post('/api/auth/logout')
    client.post('/api/auth/register', json={'email': 'other-user@example.com', 'password': 'other-password-2026', 'name': '另一个人'})
    assert client.get('/api/profile').json() == []
    assert client.get('/api/resumes/'+resume['id']).status_code == 404
    assert client.get('/api/resumes/'+resume['id']+'/file').status_code == 404
    assert client.patch('/api/profile/fields/'+field['id'], json={'value': 'hijack', 'version': 1}).status_code == 404
    assert client.get('/api/profile/revisions').json() == []


def test_pair_code_one_time_expiry_and_session_revocation(client, account):
    code = client.post('/api/auth/pair-code').json()['code']
    paired = client.post('/api/auth/pair', json={'code': code})
    assert paired.status_code == 200
    token = paired.json()['token']
    assert client.post('/api/auth/pair', json={'code': code}).status_code == 401
    header = {'Authorization': f'Bearer {token}'}
    assert client.get('/api/profile', headers=header).status_code == 200
    sessions = client.get('/api/auth/sessions').json()
    extension = next(s for s in sessions if s['kind'] == 'extension')
    client.delete('/api/auth/sessions/'+extension['id'])
    assert client.get('/api/profile', headers=header).status_code == 401
    with SessionLocal() as db:
        web = db.scalar(select(AuthSession).where(AuthSession.token_hash == digest(client.cookies['rf_session'])))
        web.expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert client.get('/api/profile').status_code == 401


def test_encrypted_storage_and_authorized_export(client, account, resume_text):
    result = upload(client, resume_text).json()
    encrypted = (DATA/'resumes'/f'{result["id"]}.bin').read_bytes()
    assert resume_text.encode() not in encrypted and b'demo@example.com' not in encrypted
    with SessionLocal() as db:
        for field in db.scalars(select(Field)):
            assert 'demo@example.com' not in field.payload
        assert resume_text not in db.get(Resume, result['id']).pages
    export = client.get('/api/account/export')
    with zipfile.ZipFile(io.BytesIO(export.content)) as archive:
        manifest = json.loads(archive.read('manifest.json'))
        assert manifest['user']['email'] == account['email']
        assert 'password_hash' not in manifest['user']
        assert archive.read(f'resumes/{result["id"]}/resume.txt').decode() == resume_text


def test_pdf_text_extract_and_scanned_pdf_rejected(client, account):
    writer = PdfWriter()
    page = writer.add_blank_page(width=595, height=842)
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
    page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): writer._add_object(font)})})
    stream = DecodedStreamObject()
    stream.set_data(b'BT /F1 14 Tf 50 780 Td (Email: pdf-demo@example.com) Tj ET')
    page[NameObject('/Contents')] = writer._add_object(stream)
    buffer = io.BytesIO(); writer.write(buffer)
    result = client.post('/api/resumes', files={'file': ('resume.pdf', buffer.getvalue(), 'application/pdf')})
    assert result.status_code == 201, result.text
    assert any(f['value'] == 'pdf-demo@example.com' for f in client.get('/api/profile').json())
    blank = PdfWriter(); blank.add_blank_page(width=595, height=842); buffer = io.BytesIO(); blank.write(buffer)
    result = client.post('/api/resumes', files={'file': ('scanned.pdf', buffer.getvalue(), 'application/pdf')})
    assert result.status_code == 422 and '扫描版' in result.json()['detail']


def test_upload_validation_and_ai_consent(client, account, resume_text):
    assert upload(client, 'bad', 'file.exe').status_code == 415
    assert upload(client, resume_text, mode='ai').status_code == 422
    assert upload(client, resume_text, mode='ai', consent='true').status_code == 409
    result = client.post('/api/resumes', files={'file': ('huge.txt', b'x'*(10*1024*1024+1))})
    assert result.status_code == 413


def test_docx_extraction_and_multi_page_evidence(client, account):
    doc = Document()
    doc.add_paragraph('姓名：文档测试')
    doc.add_paragraph('邮箱：docx@example.com')
    buffer = io.BytesIO(); doc.save(buffer)
    result = client.post('/api/resumes', files={'file': ('resume.docx', buffer.getvalue())})
    assert result.status_code == 201, result.text
    assert any(f['value'] == 'docx@example.com' for f in client.get('/api/profile').json())
    fields = parse_local(['项目经历\n2025.01 - 2025.03 示例项目\n完成第一部分。', '完成第二部分。'])
    description = next(f for f in fields if f['key'] == 'description')
    assert description['source']['page'] == 1
    assert description['source']['page_end'] == 2
    assert description['source']['parts'][1]['excerpt'] == '完成第二部分。'


def test_delayed_application_record_uses_the_actual_preview_version(client, account):
    field = client.post('/api/profile/fields', json={'category': 'basic', 'key': 'full_name', 'value': '填写时的姓名'}).json()
    client.patch('/api/profile/fields/'+field['id'], json={'version': 1, 'value': '之后的新姓名'})
    result = client.post('/api/applications', json={'url': 'https://example.com/apply', 'entries': [{'label': '姓名', 'field_id': field['id'], 'field_version': 1, 'outcome': 'filled', 'written_value': '填写时的姓名'}]})
    assert result.status_code == 201
    assert result.json()['entries'][0]['snapshot']['value'] == '填写时的姓名'


def test_application_snapshot_and_status_are_owned(client, account):
    field = client.post('/api/profile/fields', json={'category': 'basic', 'key': 'full_name', 'value': '用户确认的事实'}).json()
    result = client.post('/api/applications', json={'url': 'https://example.com/apply', 'company': '示例企业', 'entries': [{'label': '姓名', 'field_id': field['id'], 'outcome': 'filled', 'written_value': field['value']}]})
    assert result.status_code == 201, result.text
    item = result.json()
    assert item['status'] == 'filled'
    client.patch('/api/profile/fields/'+field['id'], json={'version': 1, 'value': '之后修改的事实'})
    assert client.get('/api/applications').json()[0]['entries'][0]['snapshot']['value'] == '用户确认的事实'
    assert client.patch('/api/applications/'+item['id'], json={'status': 'submitted'}).json()['status'] == 'submitted'


def test_delete_file_keeps_reviewable_facts_and_delete_account_cascades(client, account, resume_text):
    resume = upload(client, resume_text).json()
    assert client.delete('/api/resumes/'+resume['id']).status_code == 200
    assert not (DATA/'resumes'/f'{resume["id"]}.bin').exists()
    assert all(f['source']['type'] == 'deleted' for f in client.get('/api/profile').json())
    assert client.request('DELETE', '/api/account', json={'password': 'wrong-password'}).status_code == 403
    # httpx DELETE helper intentionally has no json argument; use request.
    result = client.request('DELETE', '/api/account', json={'password': account['password']})
    assert result.status_code == 200
    assert client.get('/api/auth/me').status_code == 401
    assert client.post('/api/auth/login', json=account).status_code == 401
