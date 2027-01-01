import hashlib
import json
import os
import secrets
from datetime import datetime, timedelta
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request
from pwdlib import PasswordHash
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, create_engine, event, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / '.env')
DATA = Path(os.getenv('DATA_DIR', str(ROOT / 'data'))).resolve()
DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
(DATA / 'resumes').mkdir(exist_ok=True, mode=0o700)
key = os.getenv('DATA_ENCRYPTION_KEY')
if not key:
    key_path = DATA / 'encryption.key'
    try:
        with key_path.open('xb') as f:
            os.chmod(key_path, 0o600)
            f.write(Fernet.generate_key())
    except FileExistsError:
        pass
    key = key_path.read_bytes()
cipher = Fernet(key)
SCHEMA = json.loads((ROOT / 'shared/schema.json').read_text())
ORIGINS = os.getenv('ALLOWED_ORIGINS', 'http://127.0.0.1:8000,http://localhost:8000,http://127.0.0.1:5173,http://localhost:5173').split(',')
COOKIE_SECURE = os.getenv('COOKIE_SECURE', 'false').lower() == 'true'
url = os.getenv('DATABASE_URL', f'sqlite:///{DATA / "resumeflow.db"}')
if url.startswith('sqlite:///./'):
    url = 'sqlite:///' + str(ROOT / url[len('sqlite:///./'):])
engine = create_engine(url, connect_args={'check_same_thread': False} if url.startswith('sqlite') else {}, pool_pre_ping=True)
if url.startswith('sqlite'):
    @event.listens_for(engine, 'connect')
    def sqlite_config(conn, _):
        conn.execute('PRAGMA foreign_keys=ON')
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('PRAGMA busy_timeout=5000')
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def now():
    return datetime.utcnow()


def uid():
    return secrets.token_hex(16)


def seal(value):
    return cipher.encrypt(json.dumps(value, ensure_ascii=False).encode()).decode()


def unseal(value):
    return json.loads(cipher.decrypt(value.encode()))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = 'users'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(60))
    password_hash: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class AuthSession(Base):
    __tablename__ = 'sessions'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(20), default='web')
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class PairCode(Base):
    __tablename__ = 'pair_codes'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used: Mapped[bool] = mapped_column(Boolean, default=False)


class Resume(Base):
    __tablename__ = 'resumes'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str] = mapped_column(String(100))
    pages: Mapped[str] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer)
    parser: Mapped[str] = mapped_column(String(30), default='local')
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Field(Base):
    __tablename__ = 'fields'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    category: Mapped[str] = mapped_column(String(30))
    group_id: Mapped[str] = mapped_column(String(64), default='default')
    key: Mapped[str] = mapped_column(String(40))
    payload: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default='unconfirmed')
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Revision(Base):
    __tablename__ = 'revisions'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    field_id: Mapped[str] = mapped_column(String(32))
    payload: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Application(Base):
    __tablename__ = 'applications'
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    payload: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default='filled')
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


passwords = PasswordHash.recommended()
dummy_hash = passwords.hash('not-a-real-account-password')


def db_session():
    with SessionLocal() as db:
        yield db


def auth_session(request: Request, db: Session = Depends(db_session)):
    auth = request.headers.get('authorization', '')
    token = auth[7:] if auth.startswith('Bearer ') else request.cookies.get('rf_session')
    if not token:
        raise HTTPException(401, '请先登录或连接插件')
    session = db.scalar(select(AuthSession).where(AuthSession.token_hash == digest(token), AuthSession.expires_at > now()))
    if not session:
        raise HTTPException(401, '登录已过期，请重新登录或连接')
    return session


def current_user(session: AuthSession = Depends(auth_session), db: Session = Depends(db_session)):
    return db.get(User, session.user_id)


def new_session(db, user_id, kind='web'):
    token = secrets.token_urlsafe(48)
    session = AuthSession(user_id=user_id, token_hash=digest(token), kind=kind, expires_at=now() + timedelta(days=30 if kind == 'extension' else 7))
    db.add(session)
    return token


def field_json(field):
    return {'id': field.id, 'category': field.category, 'group_id': field.group_id, 'key': field.key,
            'label': SCHEMA[field.category]['fields'][field.key], 'status': field.status,
            'version': field.version, 'created_at': field.created_at.isoformat() + 'Z', 'updated_at': field.updated_at.isoformat() + 'Z', **unseal(field.payload)}
