import os
import tempfile
import uuid
from pathlib import Path

import pytest

TEST_DIR = Path(tempfile.mkdtemp(prefix='resumeflow-tests-'))
os.environ['DATA_DIR'] = str(TEST_DIR)
os.environ['DATABASE_URL'] = f'sqlite:///{TEST_DIR / "test.db"}'
os.environ['ALLOWED_ORIGINS'] = 'http://testserver'
os.environ['AI_ENABLED'] = 'false'

from fastapi.testclient import TestClient
from app.main import app, attempts


@pytest.fixture
def client():
    attempts.clear()
    with TestClient(app, headers={'Origin': 'http://testserver'}) as client:
        yield client


@pytest.fixture
def account(client):
    email = f'test-{uuid.uuid4().hex[:10]}@example.com'
    credentials = {'email': email, 'password': 'test-password-2026', 'name': '测试用户'}
    result = client.post('/api/auth/register', json=credentials)
    assert result.status_code == 201, result.text
    return credentials


@pytest.fixture
def resume_text():
    return ('林知远\n姓名：林知远\n邮箱：demo@example.com\n手机号：13800000000\n'
            '教育背景\n2022.09 - 2026.06 星河大学 | 本科\n专业：计算机科学与技术\n'
            '实习经历\n2025.06 - 2025.09 星河科技有限公司\n职位：前端开发实习生\n负责表单体验优化。\n'
            '兴趣爱好\n徒步、摄影。\n')


def upload(client, text, name='resume.txt', **data):
    return client.post('/api/resumes', files={'file': (name, text.encode(), 'text/plain')}, data=data)
