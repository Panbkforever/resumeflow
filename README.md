<p align="center">
  <img src="docs/assets/logo.svg" width="88" alt="简历随行标志" />
</p>

<h1 align="center">简历随行 · Resume Flow</h1>

<p align="center">
  <strong>让资料，跟着你走。</strong><br />
  把简历整理成可复用的个人档案，让每次网申少一些重复填写。
</p>

<p align="center">
  <a href="https://github.com/Panbkforever/resumeflow"><img src="https://img.shields.io/badge/version-0.2.0-185744?style=flat-square" alt="版本 0.2.0" /></a>
  <img src="https://img.shields.io/badge/Local-first-6b8a47?style=flat-square" alt="本地优先" />
  <img src="https://img.shields.io/badge/Chrome-Manifest_V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome Manifest V3" />
  <img src="https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.10 及以上" />
</p>

<p align="center">
  <a href="#preview">界面预览</a> ·
  <a href="#quick-start">快速开始</a> ·
  <a href="#workflow">怎么使用</a> ·
  <a href="#support">支持范围</a> ·
  <a href="docs/development.md">开发与部署</a> ·
  <a href="https://github.com/Panbkforever/resumeflow/issues">反馈问题</a>
</p>

<p align="center">
  <img src="docs/assets/dashboard.png" width="1100" alt="简历随行工作台：档案确认进度、简历版本与上手指引" />
</p>

> **本地即可运行，无需模型 API。** 支持 PDF / DOCX / TXT → 档案校对 → Chrome 插件预览与填写。当前为 v0.2 本地开发版。

## ✨ 每投一家，都要重新填一遍？

上传简历之后，学校、专业、工作内容、项目经历，往往还要在招聘网站里再填一遍。简历随行把这些内容整理成一份有原文出处的档案，在你确认后，带到下一张申请表里。

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>📄 一份简历，整理成档案</h3>
      <p>提取教育、实习、项目、论文、竞赛、技能和证书。日期与经历分开保存，每项信息保留原文和页码。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🔎 对照原文，再确认</h3>
      <p>在档案旁边查看原件，按段或批量校对。上传新版本或重新解析时，保留已确认和手动维护的资料。</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🧩 打开网页，预览填写</h3>
      <p>Chrome 侧栏识别表单，展示可填写、缺失和已保留的内容。明确的重复经历区块可先展开，再重新预览。</p>
    </td>
    <td valign="top">
      <h3>🌿 每次填写，都看得清楚</h3>
      <p>只使用已确认且适用的信息；缺失项留空，页面已有值保留。写入后回读，并保存填写快照。</p>
    </td>
  </tr>
</table>

<a id="preview"></a>

## 📷 看看实际界面

以下截图来自隔离测试账户与本地合成表单，姓名、院校、公司和联系方式均为虚构示例。

### 档案与原文，放在一起核对

学校、专业、日期和工作内容各自成项；点开来源，就能找到对应原文。

![个人档案与原文对照](docs/assets/profile.png)

### 在浏览器侧栏，先看预览再填写

插件会区分可填写、缺失、待确认和已有内容。截图展示本地测试表单的识别预览。

<p align="center">
  <img src="docs/assets/assistant.png" width="420" alt="Chrome 插件窄屏侧栏：已连接、扫描当前表单、填写预览及来源" />
</p>

<a id="quick-start"></a>

## 🚀 从这里开始

准备好 **Python 3.10+（推荐 3.12）**、**Node.js 22.12+** 和 **pnpm**，运行：

```sh
git clone https://github.com/Panbkforever/resumeflow.git
cd resumeflow
./scripts/start.sh
```

首次启动会安装依赖、构建网页与插件，需要联网。服务就绪后，打开 **[http://127.0.0.1:8000](http://127.0.0.1:8000)**，创建自己的账号。

**想先看看效果？** 在“导入简历”弹窗中点击 **「使用虚构示例体验」**，即可走一遍解析和校对流程。

<details>
<summary><strong>🍎 macOS 双击启动 / 手动安装 / 更新源码</strong></summary>

macOS 可双击仓库中的 **`启动简历随行.command`**。终端保持运行，按 `Ctrl+C` 停止；服务已运行时，重复启动会复用。

手动安装：

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
pnpm install --frozen-lockfile
pnpm build
.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

源码更新后，先停止旧服务，再运行 `./scripts/start.sh --rebuild`。没有预设账号，注册密码至少 10 位。

</details>

<a id="workflow"></a>

## 🪄 四步，把档案带到招聘页面

| 步骤 | 你要做的事 | 随行帮你做什么 |
| :--- | :--- | :--- |
| **01 · 导入** | 上传文字版 PDF、DOCX 或 UTF-8 TXT | 提取字段、分段整理、保留原文 |
| **02 · 校对** | 核对经历、日期和内容，补充缺失项 | 支持按段 / 批量确认，提示新旧冲突 |
| **03 · 连接** | 安装 Chrome 插件，输入一次性连接码 | 将已确认档案连接到浏览器侧栏 |
| **04 · 填写** | 在申请表打开插件，核对预览并同意填写 | 匹配字段、填写并回读、记录本次结果 |

<details>
<summary><strong>🧩 第一次安装 Chrome 插件？展开这份操作指引</strong></summary>

1. 在管理网页的 **「浏览器助手」** 下载 ZIP 并解压，或直接使用构建后的 `extension/dist` 文件夹。
2. 在 Chrome 地址栏输入 `chrome://extensions`，开启 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选择刚才的插件文件夹，并将插件固定到工具栏。
4. 回到管理网页，生成一次性连接码，粘贴到插件中。连接码有效 **5 分钟**。
5. 打开招聘网站的实际申请表，点击插件图标，再点击 **「识别当前页面」**。需要权限时，核对并授权对应网站。
6. 检查填写预览，同意传入选中信息后执行填写。检查附件、必填项和保存状态，最终提交由你操作。

更新插件文件后，需要在扩展管理页点击 **「重新加载」**。

</details>

<a id="support"></a>

## 🧭 现在能做什么

| 能力 | 当前状态 |
| :--- | :--- |
| 文字版 PDF / DOCX / TXT 解析 | ✅ 已支持；复杂版式仍需校对 |
| 教育、工作、项目、论文状态、竞赛、技能 / 证书 | ✅ 分项整理，保留来源 |
| 原生输入框、文本域、下拉框、日期 / 月份 | ✅ 填写后回读 |
| Moka / Ant Design / Element / ARIA 单选下拉驱动 | ✅ 点击唯一匹配选项并核对实际选中值 |
| 重复经历与明确的新增按钮 | ✅ 显式分组；最多新增 10 条空白记录后重新预览 |
| 新旧简历冲突、重新解析、历史快照 | ✅ 保留确认 / 手动资料，变化先预览 |
| 扫描版 PDF / 图片 OCR | ⏳ 尚未支持 |
| 级联地区、日历弹层、富文本、附件、验证码 | ✋ 需要人工操作 |
| 跨域 iframe / Shadow DOM | ⏳ 尚未自动处理 |

> **关于实站适配：** 已检查 Moka 真实申请页的字段与下拉结构，相关驱动通过合成页面测试。不同公司的表单配置可能不同，真实填写和跨页保存仍需逐站验证；本页回读通过不等于招聘网站已保存。

## 🔐 资料由你掌握

- **本地解析默认开启。** 不配置模型服务，也可以运行解析、校对与填写流程。
- **事实确认后复用。** 年龄、日期和缺失答案不会根据其他经历补猜；冲突或过期内容暂停使用。
- **填到哪里，先看清楚。** 插件按网站请求权限，预览选中内容后再填写；网站已有值保留。
- **资料可以带走。** 支持导出原件、档案与快照，也可撤销设备连接或删除账户。

原件和档案内容使用 Fernet 加密，密码使用 Argon2 哈希。邮箱、名称等账户元数据不做内容加密。数据库与加密密钥需要妥善备份，详见[数据与部署](docs/development.md#数据与部署)。

## 🛠️ 给开发者

**React 19 · TypeScript · Vite · FastAPI · SQLAlchemy · SQLite / PostgreSQL · Chrome MV3**

```mermaid
flowchart LR
    A["📄 简历原件"] --> B["本地解析"]
    B --> C["🗂️ 个人档案"]
    C --> D["人工校对与确认"]
    D --> E["🧩 Chrome 插件预览"]
    E --> F["填写 · 回读 · 记录"]
```

| 后端与解析 | 匹配与控件 | 编译后插件浏览器测试 | 完整端到端 |
| :---: | :---: | :---: | :---: |
| **22 项** | **48 项** | **4 项** | **6 项** |

以上为 **v0.2 验证结果，共 80 项通过**，使用虚构资料与独立测试环境。运行命令、项目结构、可选模型配置与 Docker 部署，见 **[开发文档 →](docs/development.md)**。

## 💬 常见问题

<details>
<summary><strong>没有模型 API，能用吗？</strong></summary>

可以。本地解析是默认方式。后续可配置兼容 Chat Completions 的服务，上传时会要求同意发送简历文字。外部模型调用尚未完成实服务验收，配置见[可选模型解析](docs/development.md#可选模型解析)。

</details>

<details>
<summary><strong>为什么有信息识别出来，却没有自动填写？</strong></summary>

先到“我的档案”查看是否已确认，是否有冲突、是否过期或限定了适用公司。插件只使用已确认且适用的字段，缺失内容会提示补充；复杂控件可能需要手动操作。

</details>

<details>
<summary><strong>招聘网页已经打开，插件还提示授权？</strong></summary>

请停留在实际申请表标签页，通过工具栏图标打开插件，再扫描。若侧栏提示网站权限，核对当前招聘网站地址并授权。更新插件后，记得在扩展管理页重新加载。

</details>

<details>
<summary><strong>所有招聘网站都能用吗？会自动提交申请吗？</strong></summary>

不同网站的表单与组件各不相同，目前没有覆盖全部网站。插件会预览可填写和需人工处理的项目；附件、声明和最终提交由你检查与操作。

</details>

## 🤝 一起改进

遇到问题，欢迎[提交 Issue](https://github.com/Panbkforever/resumeflow/issues/new)。说明页面所属平台、复现步骤和预期结果；截图与示例简历请使用虚构资料或先移除个人信息。

欢迎贡献新的表单适配、解析样例与控件测试。提交适配时，请写清验证页面和覆盖范围，方便后续维护。

---

<p align="center">
  <strong>少一些重复填写，多一些从容投递。</strong><br />
  <sub>Resume Flow · 简历随行</sub>
</p>
