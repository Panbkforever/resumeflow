"""Exercise the actual Finder launcher with an empty shell environment.

Uses a temporary database, an ephemeral port, and no browser windows. Does not
stop or modify the user's existing service. Run after building the application.
"""
import json
import os
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    with socket.socket() as reserved:
        reserved.bind(('127.0.0.1', 0))
        port = reserved.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with tempfile.TemporaryDirectory(prefix='resumeflow-launcher-') as temp:
        folder = Path(temp)
        env = {
            'HOME': str(Path.home()),
            'PATH': '/usr/bin:/bin:/usr/sbin:/sbin',
            'RESUMEFLOW_PORT': str(port),
            'RESUMEFLOW_NO_BROWSER': '1',
            'DATA_DIR': str(folder / 'data'),
            'DATABASE_URL': f'sqlite:///{folder / "db.sqlite"}',
            'ALLOWED_ORIGINS': base,
            'AI_ENABLED': 'false',
        }
        command = ['/bin/bash', str(root / '启动简历随行.command')]
        with (folder / 'launcher.log').open('w+') as output:
            process = subprocess.Popen(command, cwd=temp, env=env, stdin=subprocess.DEVNULL,
                                       stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                ready = False
                deadline = time.monotonic() + 20
                while time.monotonic() < deadline and process.poll() is None:
                    try:
                        with opener.open(base + '/api/health', timeout=1) as response:
                            ready = json.load(response).get('status') == 'ok'
                        if ready:
                            break
                    except (OSError, urllib.error.URLError):
                        pass
                    time.sleep(0.2)
                if not ready:
                    output.flush()
                    output.seek(0)
                    raise RuntimeError('双击环境冷启动失败：\n' + output.read())
                with opener.open(base, timeout=2) as response:
                    assert response.status == 200 and b'id="root"' in response.read()
                print('通过：空 PATH 环境、从其他目录启动、独立数据库冷启动、网页 HTTP 200')
                second = subprocess.run(command, cwd=temp, env=env, stdin=subprocess.DEVNULL,
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=10)
                assert second.returncode == 0, second.stdout
                assert '已经在运行' in second.stdout, second.stdout
                print('通过：重复双击复用已有服务，不重复占用端口')
                output.flush()
                output.seek(0)
                assert 'pnpm install' not in output.read()
                print('通过：已有依赖和构建文件时无需重新安装或编译')
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=5)


if __name__ == '__main__':
    main()
