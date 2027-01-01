# 开发、配置与部署

[← 返回项目首页](../README.md)

## 可选模型解析

不配置模型即可运行本地流程。复制 `.env.example` 为 `.env`，配置兼容 Chat Completions 的服务：

```dotenv
AI_ENABLED=true
AI_BASE_URL=https://your-provider.example/v1
AI_MODEL=your-model
AI_API_KEY=your-api-key
```

重启后上传弹窗会提供模型模式，每次使用均需同意发送简历文字。密钥只在后端使用。模型返回内容必须有原文依据；字段语义、日期和经历归属仍需校对。外部模型调用尚未完成实服务验收。

## 开发与测试

```sh
pnpm dev                       # 前端开发服务器，后端需另外启动
pnpm build                     # 类型检查、网页和插件构建
.venv/bin/python -m pytest -q   # 后端与解析测试
pnpm test                      # 匹配、权限、DOM 和控件测试
pnpm exec playwright install chromium
pnpm test:extension            # 独立合成域名下的编译后插件测试
pnpm test:e2e                  # 网页与插件完整流程
```

完整检查：`./scripts/check.sh`。端到端测试独占 8000 端口，请先停止本地服务。测试使用独立数据库、临时 Chromium 配置和虚构资料。v0.2 验证结果：后端 22 项、单元 48 项、插件浏览器 4 项、完整流程 6 项，共 80 项通过；启动脚本烟雾检查通过。

```text
backend/app/       API、认证、解析、加密内容存储
backend/tests/     后端行为、用户隔离、解析与重新解析测试
frontend/src/      React 管理界面
shared/            字段定义、匹配、DOM 扫描及控件驱动
extension/src/     Chrome 后台、内容脚本、React 侧栏
fixtures/          本地合成表单
tests/             单元与浏览器端到端测试
scripts/           启动、构建与检查
```

后端接口文档：<http://127.0.0.1:8000/docs>。

## 数据与部署

数据默认保存在 `data/`，该目录已被 Git 忽略。简历原件、提取文字、档案内容及快照使用 Fernet 加密，密码使用 Argon2 哈希，会话凭据仅保存摘要。邮箱、名称、时间和关联 ID 等账户元数据不做内容加密。

首次启动生成 `data/encryption.key`。需要迁移或备份时，停止服务并保管数据库、文件和密钥；密钥丢失后无法恢复加密内容。导出 ZIP 包含解密后的个人资料。仓库只包含源码、配置模板和虚构测试资料。

Docker + PostgreSQL：

```sh
cp .env.example .env
# 在 .env 增加 POSTGRES_PASSWORD，使用足够长的字母数字随机串。
docker compose up --build -d
```

默认绑定本机 `127.0.0.1:8000`，数据库不暴露宿主机端口，数据使用持久卷。公网部署需 HTTPS、正确的 `ALLOWED_ORIGINS`、`COOKIE_SECURE=true` 及妥善管理的 `DATA_ENCRYPTION_KEY`。当前限流为单进程内存实现，多实例应配置共享限流；模型变更需引入数据库迁移。PostgreSQL / Docker 配置尚未完成运行验收。
