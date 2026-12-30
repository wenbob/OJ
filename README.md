# C++ 在线 OJ 教学平台

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111827)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-Noncommercial%20%2B%20No%20Claude-orange)](LICENSE)

**把做题、考试、AI 辅导和课后专项练习放进同一个教学流程。**

> **公开源码 · 禁止商用 · 禁止 Claude 使用**　自 v2026.12.21 起适用[自定义许可条款](LICENSE)。

面向 C++ 入门教学、课后练习和固定小班考试的在线评测平台。学生可以编写 C++17 代码、完成选择判断题、查看反馈；老师可以组卷、跟进学情并下发个性化练习；管理员负责题库、账号和教学策略。

[访问平台](https://botcode.work) · [版本说明](CHANGELOG.md) · [学情看板指南](docs/learning-archive-2026-12-13.md) · [交互式架构图](https://wenbob.github.io/OJ/architecture/) · [快速开始](#快速开始) · [功能与角色](#功能与角色) · [AI 辅导](#ai-辅导) · [开发者导航](#开发者导航) · [部署与限制](#部署与限制)

同步仓库：[wenbob/OJ](https://github.com/wenbob/OJ) · [wenbob/2026-OJC](https://github.com/wenbob/2026-OJC)。两者维护同一套项目，任选一个克隆即可。

> [!IMPORTANT]
> 当前架构面向低并发、单实例教学，不提供高并发竞赛容量承诺。正式使用必须启用 Docker Judge、HTTPS、强随机会话密钥和数据库备份。本文中的演示账号仅由本地初始化创建，不是线上体验账号。

## v2026.12.30 三端界面升级

- **做题**　桌面编程练习默认给编辑器 54% 的宽度，保留已有分栏偏好。公开样例全部匹配显示蓝色烧杯，正式提交通过才显示绿色结果。若回执不确定，先核对提交记录。
- **学习与考试**　学生首页优先展示当前任务。客观题考试先点“检查并交卷”，按组核对漏答，再选“继续作答”或“确认交整卷”。检查时继续计时。编程考试的“提交本题代码”只提交当前题。
- **教学管理**　批量布置练习时可核对人数与冲突。组卷时，先逐行保存改过的顺序或分值，再保存整卷或发布。
- **操作反馈**　共用按钮切换到等待状态时保持宽度，键盘可以看见焦点。开启系统减少动态效果后仍显示状态文字和操作结果。

[查看实现与验收](docs/ui-upgrade-proposal/implementation.md) · [按 72 个页面逐项复核](docs/ui-upgrade-proposal/route-checklist.md) · [核对评测反馈](docs/programming-feedback-2026-10-07.md)

## 近期版本

| 上线版本 | 教学场景 | 操作入口 |
| --- | --- | --- |
| `v2026.12.30` | 紧凑导航、练习分栏、样例与正式提交分色、漏答检查及后台保存提示 | [三端界面升级](docs/ui-upgrade-proposal/implementation.md) |
| `v2026.12.28.1` | 分次读题、根据代码进度提示、核对修改后仍需检查的问题 | 日常刷题 / 专项练习 / 后台考试练习 → AI 学习助手 |
| `v2026.12.28` | 优先查看未匹配样例和输出差异，窄屏下分行查看题目与考试操作 | 首页 / 题库 / 考试列表 / 编程题结果区 |
| `v2026.12.21` | 三端共用编程练习辅导，检查当前草稿时排除旧版本的评测结果 | 日常刷题 / 专项练习 / 后台考试练习 → AI 学习助手 |
| `v2026.12.20.1` | 老师和管理员边校题边看 AI 提示，切换题面时编辑器保持原位 | 题目练习 / 考试练习 → AI 学习助手 |
| `v2026.12.20` | 看懂题目条件，按当前草稿获取下一步提示，定位代码问题并验证 | 学生日常或专项编程题 → AI 学习助手 |
| `v2026.12.16` | 学生按任务继续练习，客观考试跨组暂存、统一交卷。老师锁定共用题，再按每位学生的错题分别组题、预览和下发 | 今日学习 / 做题工作区 / 学情看板 → 个性化训练 |
| `v2026.12.14` | 同一批错题分几次发，优先覆盖还没发过的题。组卷前核对整组实考题数和总分 | 个性化训练 → 只加入未发过的题 / 预览考试范围 |
| `v2026.12.13` | 找回学生以前做错、后来改对的题，按阶段安排复习并跟进效果 | 学情看板 → 学生详情 → 做题档案 → 个性化训练 |

### 做题与组题指南

[后台体验第三期](docs/staff-experience-phase3.md)已接入老师和管理员的分组侧栏、学情目录返回、锁题换题与本机题单草稿。多人下发前可分别核对每位学生的编程专项、复习单或小测。

[学生体验第二期](docs/student-experience-phase2.md)已接入“今日学习”、三端做题工作区和客观题答题卡，沿用[第一期](docs/student-experience-phase1.md)的考试暂存、整卷计分与草稿隔离。

**找错题时**，用「题目级别」限定题目，用「做题时的阶段」限定学生当时的学习阶段。两个条件可以组合。原有的「学情概览」仍以编程提交为主，跨题型的历史记录请到「做题档案」查询。

**发题时**，调整「建议数量」后，点击「加入建议题目」并核对右侧题单。例如，选了 10 道判断小题，分布在 6 组原题中。正式考试会纳入这 6 组的所有小题，预览会列出实考题数和额外纳入的题数。只想考选中的小题，请使用「小测」。

[查看各版改动、迁移和测试结果](CHANGELOG.md) · [查看选题、下发与跟踪示例](docs/learning-archive-2026-12-13.md)

## 功能与角色

| 场景 | 已实现的能力 |
| --- | --- |
| 日常做题 | 编程题与选择判断题、Monaco 编辑器、账号隔离草稿、题名/题号搜索与筛选、题面公式与表格、提交记录、错题本和天梯 |
| 共用界面 | 三端沿用纸色、钢蓝和黏土橙；分类、标题图标、标签与空状态统一，练习题目主体及空白区域可直接进入，提交记录与管理按钮保留独立操作 |
| 编程评测 | C++17、公开样例与自定义输入试运行、样例输出差异标红、精简提交结果、Docker 资源隔离、按账号公平调度 |
| 积分奖励 | “我的奖励”独立菜单管理抽奖、挑战和历史；日常/专项新题首次通过抽奖，管理员设定范围；抽奖后 24 小时内接受挑战，接受后另有 24 小时完成，奖励计入天梯 |
| 天梯与段位 | 学生首页突出刷题入口、个人战绩和前三名；三端共用八档徽章。管理员可加分、扣分、设定总分及修改段位门槛，调分理由与历史仅管理员可见；见 [积分管理说明](docs/ladder-management-2026-10-02.md) |
| 正式考试 | 同题型组卷、发布快照、倒计时、交卷与计分、防误后退、误交卷恢复、归档保护和个人历史考试 |
| AI 辅导 | 理解题目、下一步提示、代码检查、自由追问，以及独立授权的选择判断解析 |
| 教师跟进 | 编程概览、[跨阶段做题档案和定向复习](docs/learning-archive-2026-12-13.md)、代码对照、批量作业、客观小测、指定学生考试和效果跟踪 |
| 后台管理 | Markdown 导入、题目分类与排序、软下架、用户权限、AI 配置、站点标题图标和备案页脚 |
| 问题反馈 | 学生与老师提交文字和截图、查看自己的反馈；管理员统一处理和回复 |
| 全站公告 | 管理员发布文字通知；学生和老师普通页面弹窗确认、账号级已读同步、历史公告回看，考试期间暂停提醒 |

2026-10-11 的账号草稿隔离与学生题库搜索筛选已部署到正式站点；行为与源码入口见 [草稿与题库说明](docs/drafts-and-library-2026-10-11.md)，备份与线上验收见 [发布记录](docs/ops-review-2026-10-11-drafts-library.md)。此前的编程反馈简化见 [编程反馈说明](docs/programming-feedback-2026-10-07.md) 与 [2026-10-07 发布记录](docs/ops-review-2026-10-07-programming-feedback.md)。

2026-10-12 已将题名/题号、难度、通过状态筛选补齐到老师题目练习、管理员题目练习和题目管理；行为见 [后台题库筛选说明](docs/staff-library-2026-10-11.md)，备份及验收见 [本次发布记录](docs/ops-review-2026-10-12-staff-library.md)。

| 角色 | 可以做什么 | 主要边界 | 操作手册 |
| --- | --- | --- | --- |
| 学生 | 做题、参加考试、完成专项练习、使用已授权 AI | 只读自己的提交；正式评测隐藏测试数据；客观题 AI 须单独解锁 | [学生使用说明](docs/student-guide.md) |
| 老师 | 校题、创建学生、组卷、下发作业、查看全体学生学情和 AI 使用 | 只管理自己的考试和作业；不能维护全局题库、系统设置或后台账号 | [老师端使用说明](docs/teacher-guide.md) |
| 管理员 | 管理题库、用户、全部考试与作业、天梯积分与段位、AI 策略和站点设置 | 关键操作受角色鉴权、事务、版本校验或审计约束 | [管理员使用说明](docs/admin-guide.md) |

几个容易混淆的规则：

- **试运行不等于提交**：只检查公开样例或自定义输入，不写入 `Submission`，不影响考试成绩、积分和作业进度。自定义输入只展示运行结果，不判断答案正确与否。
- **做过不等于完成作业**：专项练习须从任务入口重新提交 Accepted；普通练习、考试和历史 AC 不抵扣。
- **后退不等于交卷**：浏览器后退会被拦截；刷新、关闭或离开考试会触发交卷处理。同场切题、切换浏览器标签不交卷，服务端另行校验截止时间。
- **恢复不等于重新计时**：仅管理员或考试所属老师可恢复符合条件的误交卷记录，保留原截止时间与历史作答。
- **客观题反馈不等于 AI 解析**：普通提交和考试结果不展示标准答案；授权后的日常客观题 AI 解析可展示当前小题的正确答案与讲解，正式考试不开放该入口。

## 快速开始

以下步骤只用于新建的本地开发数据库。运行基础做题与考试功能不需要配置 AI 密钥。

### 1. 准备环境

| 组件 | 要求 |
| --- | --- |
| Node.js 与 npm | 64 位开发环境使用 Node.js 22（`>=22.13.0`）或 24；版本要求同时考虑锁文件中的应用、测试与 Lint 工具 |
| Git | 克隆仓库 |
| 评测环境，二选一 | 本地 `g++`（支持 C++17 并加入 PATH），或 Docker Engine / Docker Desktop 的 Linux 容器 |
| 浏览器 | 用于访问本地平台；Windows 的 E2E 配置另要求已安装 Google Chrome |

> 本地 `local` Judge 会直接执行代码，只用于可信代码调试。处理学生或其他不受信任来源的代码时，请使用 Docker Judge。

### 2. 获取项目并安装依赖

使用统一目录名，两个仓库的后续步骤完全相同：

```bash
git clone https://github.com/wenbob/OJ.git cpp-oj
cd cpp-oj
npm ci
```

若选择另一个仓库，仅将克隆地址替换为 `https://github.com/wenbob/2026-OJC.git`，目标目录仍为 `cpp-oj`。

### 3. 配置本地环境

Windows PowerShell：

```powershell
Copy-Item .env.example .env
```

macOS / Linux：

```bash
cp .env.example .env
```

打开 `.env`，保留以下本地配置，并把 `SESSION_SECRET` 替换为至少 32 位的随机字符串：

```env
DATABASE_URL="file:./dev.db"
SESSION_SECRET="replace-this-with-a-long-random-string"
APP_ORIGIN=http://127.0.0.1:3000
SESSION_COOKIE_SECURE=false
OJ_LISTEN_HOST=127.0.0.1
JUDGE_MODE=local
```

完整配置项及 Judge 默认限制见 [`.env.example`](.env.example)。没有 `g++` 或准备使用 Docker 时，先构建镜像：

```bash
docker build -t oj-cpp-judge ./docker/judge-cpp
```

再将 `.env` 中的 Judge 配置改为：

```env
JUDGE_MODE=docker
JUDGE_DOCKER_IMAGE=oj-cpp-judge
```

### 4. 初始化本地数据并启动

> [!WARNING]
> `db:init` 和 `seed` 都包含破坏式写入，只能对允许重建的本地数据库执行。不要在已有教学数据或生产数据库上运行，也不要把它们当成日常启动步骤。

```bash
npm run db:init
npm run seed
npm run dev -- --hostname 127.0.0.1
```

访问 [本地登录页](http://127.0.0.1:3000/login)。后续开发只需运行最后一条启动命令；保持浏览器访问地址与 `APP_ORIGIN` 一致。

仅执行上述本地 seed 后，才会创建以下账号：

| 角色 | 用户名 | 本地演示密码 |
| --- | --- | --- |
| 管理员 | `admin` | `admin123` |
| 学生 | `student1`、`student2` | `123456` |

这些密码来自 [`prisma/seed.ts`](prisma/seed.ts)，不要用于外部可访问环境。老师账号需由管理员创建；老师新建或重置学生时使用的固定初始密码是 `12345678`，与 seed 演示密码不同。

### 5. 跑通第一条教学流程

1. 以管理员登录，查看“题目管理”中的演示题，并按需创建老师和学生账号。
2. 退出后以 `student1` 登录，在“日常刷题”打开“A+B 问题”，编写代码，先运行样例再正式提交。
3. 看到“通过了”（Accepted）后，查看提交详情与天梯，确认做题、评测、记录和计分相互贯通。
4. 以管理员或老师创建并发布一场考试，再以学生身份开始、提交、交卷并查看结果。
5. 在「学情看板」打开该学生的「做题档案」，查看刚才的作答轨迹。选入编程题后，从「个性化训练」下发专项。
6. 学生从专项入口重新提交并通过后，老师在「作业与考试跟踪」检查完成进度。

[健康接口](http://127.0.0.1:3000/api/health) 返回 `ok: true`、`database: "ok"` 表示应用和数据库查询正常；它不能代替一次实际 Judge 验证。

## AI 辅导

AI 可按需开启。本站使用 DeepSeek Flash，项目也支持豆包和自定义 OpenAI-compatible 服务。密钥只从运行应用的 `.env` 读取，未使用的服务商可留空。

```env
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-flash
ARK_API_KEY=
AI_CUSTOM_API_KEY=
```

管理员在“系统设置”分别配置编程和选择判断的服务商、模型、思考模式、教学提示词和触发间隔。已保存的设置优先。上例是仓库中的默认值，部署时请核对两套配置实际使用的 Flash 模型标识。修改环境变量后重启应用。个人权限在用户管理中开通。

| 入口 | 开放条件与输出 |
| --- | --- |
| 学生编程助手 | 个人权限与日常/本场考试开关共同控制；只提供题意、提示和问题位置，服务端拦截代码片段及直接答案 |
| 学生选择判断解析 | 主开关、学生总开关、个人权限均开启，且当前大题已有一次日常提交；可按小题查看数据库标准答案和解析 |
| 正式考试中的客观题 AI | 不开放；账号有有效进行中正式考试时，在其他页面也不能绕过限制 |
| 老师与管理员后台 AI | 编程助手使用后台开关，客观题解析遵守客观题主开关，并校验资源权限；后台调用不混入学生 AI 使用统计 |

### 练习助手如何使用草稿

桌面端在左侧切换题面和 AI 学习助手，右侧保留编辑区。手机端切换助手和作答区时保留草稿与对话。使用“理解题目”分步读题，用“下一步提示”核对当前思路，修改后再点“检查当前代码”。

学生日常、专项和后台日常、考试练习共用以下逻辑。学生正式考试单独校验，服务端先查账号的全部进行中考试，不能靠省略 `examId` 转回日常练习。老师只能进入自己负责的考试。

| 操作 | 发给模型的内容与限制 |
| --- | --- |
| 理解题目 | 题面、公开样例和讲解要求。连续点击时由 `reread` 和 `readingCheck` 区分任务、示例和自查，不附草稿、提交或对话历史 |
| 下一步提示 | 结合当前草稿和已写出的语句给一步提示，不标行号。空稿和默认模板从起步提示开始 |
| 检查当前代码 | 聚焦一个可核实的问题，最多指向当前草稿的一处非空行。优先核对上次求助后的改动。没有可用的编辑摘要时，首次检查可在本站比对本人同题的一份历史练习提交 |
| 输入问题追问 | 可携带当前代码。浏览器仅保留 20 条消息，练习请求只带当前页面同版草稿的至多 12 条。改稿或刷新后，显示的旧对话不会自动变成新版上下文 |

- 练习请求只在最新提交与当前草稿统一换行后完全相同时引用脱敏评测结果。后台考试练习按考试隔离草稿和对话，代码比对仍只查本人同题的练习提交。
- `editorChange` 只接受限定格式的短摘要，`earlierTopics` 最多保留三个预设主题。旧源码、旧报错和上版诊断不作为新版事实发送给模型。学生的学习阶段用于选择讲解方式，后台练习不查询学生阶段。
- 实现见[修改摘要](src/lib/practiceRevision.ts)、[追问上下文](src/lib/practiceFollowUp.ts)与[讲解方式](src/lib/practiceTeaching.ts)。回归用例见[学生练习](e2e/ai-coach.spec.ts)和[后台练习](e2e/staff-assistant.spec.ts)。

### 流式响应是怎样实现的

编程助手采用 `fetch POST + SSE`。等待期间每 2 秒发送状态心跳；上游返回完整回复并通过安全清洗、保存审计后，再分片发送给浏览器。当前没有把模型原始 Token 直接透传给学生。

```text
浏览器发起 POST
  → 服务端校验权限，建立 SSE 响应并发送等待状态
  → 获取上游完整回复，检查与清洗，保存审计
  → 发送安全文本 chunk
  → 浏览器逐段追加文字，收到 done 或 error 后结束
```

这保留了“检查通过后才向学生展示正文”的边界；SSE 提供等待反馈，但不会缩短上游生成完整回答所需的时间。

想学习实现，可按顺序阅读：[前端请求与显示](src/components/ProblemAiAssist.tsx) → [路由与流式响应](src/lib/problemAiAssistRoute.ts) → [内容检查](src/lib/aiAssist.ts) → [SSE 编码与解析](src/lib/aiAssistStream.ts)。

编程审计保存使用者可见问答与用量统计，不保存代码快照、完整 Prompt、内部推理、密钥或请求头。详细配置见 [管理员手册](docs/admin-guide.md)。

## 开发者导航

### 系统架构

[![C++ 在线 OJ 系统整体架构：浏览器、Nginx、Next.js、Docker Judge、AI 与 SQLite](docs/architecture/overview.svg)](https://wenbob.github.io/OJ/architecture/)

**[打开可缩放、可拖动的网页版架构图](https://wenbob.github.io/OJ/architecture/)**，可切换系统总览与学生答题数据流。GitHub README 中的图片为静态预览。

<details>
<summary>展开：学生答题后的数据流</summary>

[![学生正式提交后的数据流：服务端校验、按题型判分、SQLite 持久化与脱敏返回](docs/architecture/answer-flow.svg)](https://wenbob.github.io/OJ/architecture/?view=answer)

学生点击正式提交后，服务端验证身份和考试/专项上下文；编程题经进程内队列与 Docker 评测，客观题直接在服务端判分。提交与逐测试点/小题结果写入 SQLite，继而参与考试计分、专项进度和天梯统计；返回学生前由服务端脱敏。日常编辑器草稿留在浏览器，试运行不创建正式提交。正式选择判断考试还会暂存各组答案，整卷交卷时统一判分。生产数据库为 `/www/oj/prisma/prod.db`，备份放在 `/www/backups`。正式考试发布时固定题目与分值快照，后续题库编辑不改写历史计分依据。

</details>

技术栈：Next.js 16、React 19、TypeScript 6、Tailwind CSS、Prisma 6、SQLite、Monaco、KaTeX、Vitest、Playwright。具体依赖以 [`package.json`](package.json) 和 [锁文件](package-lock.json) 为准。

### 从哪里开始读代码

| 关注点 | 入口 |
| --- | --- |
| 页面、布局、API | [`src/app/`](src/app/) |
| 三端共用 UI 与题目入口 | [`PageHeading.tsx`](src/components/PageHeading.tsx)、[`ProblemEntryLink.tsx`](src/components/ProblemEntryLink.tsx)、[组件、交互与验证清单](docs/ui-unification-2026-10-02.md) |
| 三端做题工作区 | [分栏与手机面板](src/components/ProblemWorkspace.tsx) · [客观题答题卡](src/components/ObjectiveAnswerCard.tsx) · [下一题](src/lib/nextProblem.ts) |
| Monaco 编辑器 | [`CodeEditor.tsx`](src/components/CodeEditor.tsx) |
| 账号草稿与三端题库筛选 | [`problemDraft.ts`](src/lib/problemDraft.ts)、[`problemListFilters.ts`](src/lib/problemListFilters.ts)、[草稿与学生题库](docs/drafts-and-library-2026-10-11.md)、[老师与管理员筛选](docs/staff-library-2026-10-11.md) |
| 题面渲染与导入 | [`ProblemRichText.tsx`](src/components/ProblemRichText.tsx)、[`markdownParser.ts`](src/lib/markdownParser.ts) |
| 登录与权限 | [`auth.ts`](src/lib/auth.ts)、[`src/app/api/auth/`](src/app/api/auth/) |
| 评测与队列 | [`judge.ts`](src/lib/judge.ts)、[`judgeQueue.ts`](src/lib/judgeQueue.ts)、[Judge 镜像](docker/judge-cpp/) |
| 样例对比与编程提交结果 | [`OutputComparison.tsx`](src/components/OutputComparison.tsx)、[`ProgrammingSubmissionResult.tsx`](src/components/ProgrammingSubmissionResult.tsx)、[行为与验证记录](docs/programming-feedback-2026-10-07.md) |
| 学生提交脱敏 | [`submissionVisibility.ts`](src/lib/submissionVisibility.ts) |
| 考试计分与离开保护 | [`examScoring.ts`](src/lib/examScoring.ts)、[`ExamExitGuard.tsx`](src/components/ExamExitGuard.tsx) |
| 学情与专项练习 | [`learningAnalytics.ts`](src/lib/learningAnalytics.ts)、[`learningAssignments.ts`](src/lib/learningAssignments.ts) |
| 档案、选题与跟踪 | [做题档案](src/lib/learningArchive.ts)、[个性化训练](src/lib/learningTraining.ts)、[效果跟踪](src/lib/learningTracking.ts) |
| 后台第三期改进 | [操作与验收](docs/staff-experience-phase3.md) · [后台导航](src/components/StaffFrame.tsx) · [组题工作区](src/components/PersonalTraining.tsx) |
| 学生端第二期改进 | [交互和验收](docs/student-experience-phase2.md) · [今日学习](src/components/StudentToday.tsx) · [本站编辑器资源](scripts/prepare-monaco.mjs) |
| 学生端第一期改进 | [整卷交卷、草稿保护、错题本和待办](docs/student-experience-phase1.md) · [交卷处理](src/lib/objectiveExamAnswers.ts) · [待办](src/lib/studentTasks.ts) |
| 客观题任务与定向考试 | [复习单与小测](src/lib/objectivePractice.ts)、[考试草稿](src/app/api/admin/learning/exam-drafts/route.ts)、[考试预览](src/lib/learningExamPreview.ts) |
| 问题反馈与私有截图 | [`feedback.ts`](src/lib/feedback.ts)、[`feedbackUpload.ts`](src/lib/feedbackUpload.ts)、[反馈功能说明](docs/feedback.md) |
| 数据库与迁移 | [`schema.prisma`](prisma/schema.prisma)、[`migrations/`](prisma/migrations/)、[`init.sql`](prisma/init.sql) |
| 浏览器测试与运维 | [`e2e/`](e2e/)、[`scripts/`](scripts/)、[`deploy/`](deploy/) |

<details>
<summary>展开：核心数据模型</summary>

| 模型 | 职责 |
| --- | --- |
| `User` / `StudentProfile` | 账号、角色、会话版本、头衔和两项学生 AI 权限 |
| `Problem` / `TestCase` / `ProblemCategoryOrder` | 题型、题面、分类排序、客观题内容与测试点 |
| `Submission` / `SubmissionCaseResult` | 日常/考试提交及逐测试点或逐小题结果 |
| `Exam` / `ExamProblem` / `ExamRecord` | 考试归属、发布快照、作答、截止时间与成绩 |
| `ObjectiveExamAnswer` | 正式客观题按考试记录和题组暂存，成绩结算成功后在同一事务内清除 |
| `ExamArchiveAudit` | 考试归档/取消归档动作和操作者身份快照 |
| `ExamRecordResumeAudit` | 误交卷恢复的操作者、原因与时间 |
| `LearningAssignment` / `LearningAssignmentProblem` | 专项练习、题目快照与完成进度 |
| `StudentLearningStage` / `ProblemLearningLabel` / `LearningObservation` | 学习阶段、题目标签和错因记录 |
| `ObjectivePractice` / `ObjectivePracticeItem` / `ObjectivePracticeRecipient` / `ObjectivePracticeAttempt` | 客观题任务、小题、接收人及作答 |
| `ExamAudience` / `ExamAudienceMember` | 定向考试范围及名单 |
| `LearningInsightSnapshot` | 按学生与周期缓存的学情摘要 |
| `AiConversation` / `AiConversationTurn` | 可见问答、幂等标识与调用统计，后台编程练习不计入学生看板 |
| `ObjectiveAiExplanation` | 跨角色共享的逐小题解析缓存 |
| `SystemSetting` | 站点、AI、Judge 默认值、抽奖范围、独立段位门槛配置及备案配置 |
| `RewardDraw` / `RewardChallenge` / `PointReward` | 首次通过机会、抽奖后 24 小时接受期限、接受后独立 24 小时挑战与幂等奖励流水 |
| `StudentPointAdjustment` | 管理员加分、扣分、设定总分的追加流水、理由、身份快照及幂等请求标识；总分实时汇总做题积分、奖励积分和调分 |
| `Announcement` / `AnnouncementRead` | 公告发布、撤下、发布人快照与账号级已读记录；已发布正文不直接修改 |
| `Feedback` / `FeedbackAttachment` / `FeedbackReply` | 反馈原文、私有截图与管理员回复；身份快照独立于账号生命周期 |

修改数据库结构时，须同步 Prisma schema、migration 与本地初始化 SQL。

</details>

<details>
<summary>展开：API 概览</summary>

| 范围 | 接口入口 |
| --- | --- |
| 认证 | `POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me` |
| 健康与公共配置 | `GET /api/health`、`GET /api/settings/public` |
| 题库与提交 | `/api/problems/*`、`/api/submissions/*`、`/api/exam-submissions/*` |
| 题库筛选 | `GET /api/problems`、管理员专用 `GET /api/admin/problems` 支持 `q`（题名包含或数字题号）、`difficulty`、`completion=all/accepted/unaccepted`，与题型、分类、分页组合；通过状态读取当前账号全部历史 Accepted；老师与管理员题目练习使用相同服务端筛选 |
| 编程试运行 | `POST /api/problems/[id]/run` |
| 学生 AI | `POST /api/ai/problem-assist`、`POST /api/problems/[id]/objective-explanation` |
| 后台编程和选择判断 | `POST /api/admin/problems/[id]/programming-assist`、`POST /api/admin/problems/[id]/objective-explanation` |
| 学情摘要 | `POST /api/admin/learning/insight` |
| 学生考试 | `/api/exams/*`，包括开始、答题、交卷和超时结算 |
| 题目、用户与考试管理 | `/api/admin/problems/*`、`/api/admin/users/*`、`/api/admin/exams/*` |
| 学情、专项、客观任务与定向组卷 | `/api/admin/learning/*` |
| 做题档案与学生客观题任务 | `/api/learning-archive`、`/api/objective-practice`、`/api/objective-practice/[id]` |
| 提交与 AI 审阅 | `/api/admin/submissions/*`、`/api/admin/exam-submissions/*`、`/api/admin/ai-usage/*` |
| 设置与模型发现 | `GET /api/admin/settings`、`PUT /api/admin/settings`、`POST /api/admin/ai-provider/models` |
| 问题反馈 | `/api/feedback`、`/api/feedback/[id]`、私有附件子接口；仅提交人和管理员可读 |
| 全站公告 | `/api/announcements` 及其 `/pending`、`/[id]`、`/[id]/read` 子接口；管理员通过 `/api/admin/announcements` 发布及其 `/[id]/withdraw` 子接口撤下 |
| 反馈管理 | `/api/admin/feedback` 及状态、回复子接口；严格仅限管理员，老师不可访问 |

管理 API 的 `/admin/` 路径不代表老师一律不可访问；服务端按具体操作校验角色与资源归属。普通学生题目/提交接口不返回客观题标准答案，授权的客观题 AI 解析使用单独入口。

</details>

### 常用命令与验证

| 命令 | 用途 |
| --- | --- |
| `npm run dev -- --hostname 127.0.0.1` | 启动本地开发服务 |
| `npm run test` | Vitest 单元与接口测试 |
| `npx tsc --noEmit` / `npm run lint` | 类型检查 / ESLint |
| `npm run test:e2e` | 使用隔离数据库和 3100 端口执行 Playwright |
| `npm run build` | 生成 Next.js standalone 构建 |
| `npm run start` | 检查环境、加载配置并启动已准备好的 standalone 服务 |
| `npm run check:env` | 校验生产环境要求，不是检查本地最小配置 |
| `npm run db:migrate` / `npm run db:deploy` | 开发时创建迁移 / 应用已有迁移 |
| `npm run db:status` | 查看迁移状态 |

E2E 的 Windows 配置使用已安装的 Google Chrome；macOS / Linux 首次运行可用 `npm run test:e2e:install` 安装 Chromium。具体配置见 [`playwright.config.ts`](playwright.config.ts)。这些浏览器测试覆盖关键业务边界，不能替代真实 Docker 评测和课堂并发验证。

本地验收可在启动 `npm run dev` 的进程中设置 `OJ_UI_REVIEW=1`，隐藏 Next.js 开发角标，方便检查底部操作栏。此开关不改变权限或数据，生产环境无需设置。

修改业务代码时，按影响范围运行测试、类型检查、Lint 和构建；考试、权限、Judge 或 AI 改动还应验证相应关键流程。当前仓库未配置 GitHub Actions 自动执行这些检查。

## 部署与限制

现有站点入口为 [botcode.work](https://botcode.work)，生产目录约定为 `/www/oj`。发布、备份、回滚和证书操作以 [部署手册](docs/deploy.md) 与 [协作规则](AGENTS.md) 为准；已有站点更新请从部署手册的“11. 后续更新流程”开始阅读。

- **运行配置**：当前生产入口使用 `APP_ORIGIN=https://botcode.work`、`SESSION_COOKIE_SECURE=true`、`OJ_LISTEN_HOST=127.0.0.1`；数据库使用绝对路径 `file:/www/oj/prisma/prod.db`。自行部署时应一致配置自己的 HTTPS 域名、路径与反向代理。
- **构建与启动**：低内存生产机使用本地 Linux/Docker 构建的 Ubuntu standalone 包；不可上传 Windows 构建产物。补齐 `.next/static` 和 `public`，使用 OpenSSL 3 对应的 Prisma 引擎，并通过 `npm run start` 启动。
- **数据与发布包**：发布前确认无有效进行中考试并验证备份非空；生产禁止 `seed` 和 `db:init`。归档排除所有层级的环境文件、数据库、备份、缓存、Windows 依赖和嵌套压缩包；依赖更新按部署手册准备 Linux 依赖。
- **访问与权限**：Nginx 承接公网 HTTPS，应用只监听本机。应用目录保持 `0755`，生产 `.env` 保持 `0600`；按手册完成迁移、重启和健康/静态资源/登录/Judge 验证。

<details>
<summary>展开：Judge 默认队列与资源边界</summary>

- 默认同时评测 1 个任务，最多等待 50 个，排队超时 60 秒；每账号最多运行 1 个、等待 2 个任务。
- 正式提交优先于未开始的试运行，同优先级按账号轮转，不中断已运行任务。
- 单题最多 100 个测试点；单点输入输出合计 256KB，整题 2MB；默认整任务预算 60 秒。
- 首个超时或运行异常停止后续测试；队列满、排队超时、Docker/编译器基础设施故障返回可重试 `503`。
- Docker 禁网、只读根文件系统、移除 capabilities、禁止提权，并限制 CPU、内存、PID、编译产物和输出。
- 学生正式评测结果不包含测试输入、期望输出、程序输出或内部运行错误；编译错误可保留用于排查语法问题。

队列参数见 [`.env.example`](.env.example)，完整边界见 [`AGENTS.md`](AGENTS.md)。

</details>

已知限制与后续方向：

| 当前状态 | 后续可考虑的工作，尚非已实现能力 |
| --- | --- |
| SQLite + 进程内队列，等待任务不持久化 | 先测清课堂容量；多实例部署前处理队列、限流和数据并发 |
| 健康接口只检查应用配置与数据库查询 | 接入队列指标、评测耗时、错误率与告警 |
| 已有测试脚本，未接入仓库 CI | 自动运行质量检查，并验证迁移与初始化 SQL 一致性 |
| 已有本地备份脚本和生产一致性备份步骤 | 自动核验备份、异地副本与定期隔离恢复演练 |
| 已有个人学情、题目标签与作业，尚无独立班级模型 | 按教学需求补充班级管理与成绩导出 |
| Docker 提供基础隔离，未验证高风险公网竞赛场景 | 独立评测 Worker 与进一步沙箱隔离 |

## 文档与参与

| 想了解什么 | 阅读入口 |
| --- | --- |
| 学生如何做题、考试和使用 AI | [学生使用说明](docs/student-guide.md) |
| 老师如何校题、组卷、管理学生和作业 | [老师端使用说明](docs/teacher-guide.md) |
| 管理员如何导入题目、配置权限和 AI | [管理员使用说明](docs/admin-guide.md) |
| 如何部署、备份、回滚和排查异常 | [线上部署与维护手册](docs/deploy.md) |
| 如何提交和处理私有问题反馈 | [问题反馈功能说明](docs/feedback.md) |
| 三端交互与回归 | [现行界面与验收](docs/ui-upgrade-proposal/implementation.md) · [共用组件与历史截图](docs/ui-unification-2026-10-02.md) |
| 修改代码必须遵守哪些边界 | [`AGENTS.md`](AGENTS.md) |
| 历史变更有哪些验收证据 | [`docs/`](docs/) 中的 `ops-review-*.md`；仅作历史记录，不替代当前操作手册 |

平台学生和老师可优先使用站内“问题反馈”，内容仅本人和管理员可见。项目的问题与改进建议也可通过所用仓库的 Issues 或 Pull Request 提交；GitHub Issues 是公开讨论，不要把站内反馈原文或截图直接搬到公开仓库。报告请说明角色、页面、复现步骤、预期与实际结果，并先脱敏，不要上传真实代码、账号数据、隐藏测试、数据库、`.env` 或密钥。修改前阅读协作规则，保持两个仓库的代码与文档同步。

## 许可范围

本项目自有内容可按[许可条款](LICENSE)用于非商业学习、教学、修改和分发。禁止商业使用，禁止 Anthropic 及其关联方使用，禁止将项目内容交给 Claude、Claude Code 或 Claude API 处理，包括训练、微调和评测。

旧版已授予的 [Apache 2.0 权利](legal/Apache-2.0.txt)继续有效。第三方依赖和资源按各自许可使用。
