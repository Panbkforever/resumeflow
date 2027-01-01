# 简历随行 · Resume Flow

本地简历解析、个人档案管理与招聘网站填表助手。上传简历，核对提取内容，再通过 Chrome 插件预览并填写招聘表单。

**当前版本：v0.2.0。** React 管理端、FastAPI 后端、SQLite / PostgreSQL 数据存储和 Chrome Manifest V3 插件。默认在本地解析，无需模型 API。

## 功能

- 解析 PDF、DOCX、UTF-8 TXT，提取基本信息、教育、工作 / 实习、项目、论文状态、竞赛、技能和证书。
- 兼容带装饰符、编号、空格的章节标题，保留字段对应的原文片段和页码。
- 简历原件预览、个人档案编辑、按段或全部批量校对、冲突处理、修改历史。
- 已上传简历支持重新解析：先预览，再应用；保留已确认与手动资料。
- Chrome 侧栏连接档案、识别表单、预览字段、填写并回读，记录填写快照。
- 原生文本、下拉、日期 / 月份，以及 Moka、Ant Design、Element、ARIA 单选下拉驱动。
- 识别明确的新增经历按钮，补齐空白栏位后重新预览。
- 注册、登录、会话与插件连接撤销、资料导出和账户删除。

## 快速开始

需要 Python 3.10+（推荐 3.12）、Node.js 22.12+、pnpm。依赖版本见 `backend/requirements.lock` 与 `pnpm-lock.yaml`。

```sh
git clone https://github.com/Panbkforever/resumeflow.git
cd resumeflow
./scripts/start.sh
```

首次启动会安装依赖并构建网页和插件，需要联网。打开 <http://127.0.0.1:8000>，创建自己的账号并上传简历。没有预设账号；密码至少 10 位。

macOS 也可双击 `启动简历随行.command`。终端保持运行，`Ctrl+C` 停止服务。已有健康服务时，重复启动会复用。源码更新后使用 `./scripts/start.sh --rebuild` 重新构建，已运行的服务需先停止。

也可以手动准备：

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
pnpm install --frozen-lockfile
pnpm build
.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

## 使用 Chrome 插件

1. 在管理网页的“浏览器助手”下载 ZIP 并解压，或使用构建后的 `extension/dist`。
2. 打开 `chrome://extensions`，开启开发者模式，选择“加载已解压的扩展程序”。
3. 在管理网页生成一次性连接码，粘贴到插件侧栏中。连接码有效 5 分钟。
4. 在真实招聘表单标签页打开插件，点击“识别当前页面”。需要网站访问权限时，只授权对应网站。
5. 核对预览、确认信息传入当前网站，再执行填写；检查结果和必填项后自行提交。

插件仅使用已确认且适用的字段。网站已有内容会保留；缺失信息不猜测。更新插件文件后，需要在扩展管理页点击“重新加载”。

## 支持边界

| 项目 | 状态 |
| --- | --- |
| 文字版 PDF / DOCX / TXT | 已实现；复杂版式仍需校对 |
| 扫描版 PDF、图片 OCR | 尚未支持 |
| 普通输入、原生下拉、日期 / 月份 | 支持，并回读验证 |
| 自定义单选下拉 | 仅点击唯一匹配的实际选项，并核对选中值 |
| 重复经历 | 显式分组；识别明确新增按钮后补齐空白条目，最多新增 10 条 |
| 级联地区、日历弹层、富文本、附件、验证码 | 需要人工操作 |
| 跨域 iframe、Shadow DOM | 尚未自动处理 |
| 真实招聘网站跨页保存 | 需实站逐页验证；本页回读不等于服务端保存 |

已检查 Moka 真实申请页的字段与下拉结构，相关驱动通过合成页面测试。不同租户和表单配置可能不同，尚不能宣称覆盖全部 Moka 表单或全部招聘网站。`fixtures/` 是本地合成测试页，使用虚构资料。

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
