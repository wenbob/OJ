# OJ 项目协作规则

## 项目速查

Next.js App Router + Prisma + SQLite 的 C++ 在线 OJ。生产目录 `/www/oj`，PM2 进程 `oj`，健康检查 `/api/health`，正式评测使用 Docker。

| 内容 | 权威文档 |
|---|---|
| 架构、数据模型、API、开发命令 | [README](README.md) |
| 生产发布、回滚、证书、故障排查 | [部署手册](docs/deploy.md) |
| 三端操作与专题 | [文档导航](docs/README.md) · [界面验收](docs/ui-upgrade-proposal/implementation.md) |
| 历史发布与事故证据 | `docs/ops-review-*.md` |

## 生产与数据红线

- 正式入口固定为 `https://botcode.work`；HTTP、HTTP IP 和 `www` 只做保留 URI 的 301。`https://IP` 证书不匹配属于预期。
- 生产 `.env` 必须有 `APP_ORIGIN=https://botcode.work`、`SESSION_COOKIE_SECURE=true`、`OJ_LISTEN_HOST=127.0.0.1`，并使用绝对 `DATABASE_URL=file:/www/oj/prisma/prod.db`；删除废弃的旧 IP 站点变量。
- 发布前先把 `/www/oj/prisma/prod.db` 备份到 `/www/backups` 并确认非空；常规发布禁止 `npm run seed`、`npm run db:init`。
- 不提交 `.env`、数据库、备份、`.next`、根 `node_modules`、发布压缩包或密钥；删旧备份前先确认保留备份真实存在。
- 2 核 2GB 生产机不承担常规 `npm ci` 或 Next 构建。用本地 Linux/Docker 生成 Ubuntu standalone；Windows `.next/standalone` 不能上传。
- Linux 构建需安装 OpenSSL 3；包内 Prisma 引擎必须是 `libquery_engine-debian-openssl-3.0.x.so.node`。若容器加载生产环境，使用 `npm ci --include=dev`。
- 发布包逐条目排除所有层级 `.env`、数据库、备份、`.next/cache` 和嵌套压缩包；把 `.next/static`、`public` 复制进 `.next/standalone`。Linux 打包阶段必须让归档根目录和解包后的 `/www/oj` 保持 `0755`，生产 `.env` 保持 `0600`，否则 Nginx 直出的 CSS/JS 会因无法穿透目录返回 403。启动必须走 `npm run start`，不得裸跑 standalone server。
- 依赖未变可复用服务器根 `node_modules`；依赖变化时上传 Linux 依赖或安排停机窗口。不要在 `/www/oj-new` 迁移绝对路径生产库；停 PM2、备份/复制最新 DB、切换目录后再在新 `/www/oj` 执行 `db:deploy`。
- Schema 改动即使 lockfile 未变，也须在新目录替换为本次 Linux 构建生成的 Prisma client；复用硬链接依赖时不得原地覆盖共享文件，避免破坏旧版本回滚能力。见部署手册。
- 只有无法本地构建时才按 `docs/deploy.md` 停 PM2 并用单 worker、`--max-old-space-size=768` 应急构建。
- OJ 清理只允许 `/www/oj-old-*`、失败残留 `/www/oj-new` 和 OJ 发布包；前后检查当前目录、PM2 与健康接口。不得动其它站点、股票系统或未经确认执行 Docker 全局 prune。
- 域名/证书变更先备份、`nginx -T` 核对，模板不可盲盖。证书覆盖双域名；续期先 `nginx -t` 再 reload。Beaver 403 停 HTTP-01；DNS-01 凭据最小权限且不入项目/`.env`/日志。HSTS 先 `86400`；稳定 7 天且续期 dry-run 后才升 `15552000`，不启用子域/preload。跳转、双网络 HTTPS、连续健康通过前不得删旧证书。

## Judge、提交与可见性

- 生产只用 Docker Judge；保留无网络、内存/CPU/PID、capability、`no-new-privileges` 和只读根文件系统限制。运行目录只读，编译限制产物大小。单题最多 100 个测试点，单点输入输出合计 256KB、整题 2MB；整任务默认 60 秒预算，首个 TLE/运行异常即停止。超时清理须由最终 watchdog 确认容器移除，不能占住队列槽。
- 学生可达的编程提交（创建、详情、列表）及编程 AI 最近提交必须由 `sanitizeSubmissionForStudent` 清空每个测试点的 `input`、`expectedOutput`、`actualOutput`，并把运行阶段错误替换为不含测试数据的通用提示；编译错误可保留，管理员和有权老师继续读取完整数据。不要用前端隐藏或 `isSample` 代替服务端脱敏。
- `POST /api/problems/[id]/run` 只运行编程题公开样例或自定义输入，不创建 `Submission`，不影响积分、错题本、考试成绩或专项进度。样例输入/答案只由服务端读取，自定义输入不判 Accepted/WA。
- 试运行与正式提交共用队列；正式提交优先于未开始的试运行但不中断运行中任务。同优先级按账号轮转，每账号默认最多运行 1 个、等待 2 个 Judge 任务；服务端另限制每账号一个试运行和结束后 5 秒冷却。
- 学生考试试运行必须验证发布状态、题目归属、已开始且未交卷/超时；后台校题不创建 `ExamRecord`。
- 队列满、排队超时和 Docker/编译器基础设施故障返回带 `Retry-After` 的可重试 `503`；不得把基础设施故障保存为学生 Compile Error。
- `src/components/CodeEditor.tsx` 统一管理 Monaco。自动建议、单词建议、Tab 补全、参数提示和内联建议默认关闭；字号设置也只在此实现。
- 编程及客观题草稿、客观题刷新结果必须按真实登录账号、角色、题型和题目隔离；草稿账号不能复用 AI 参数。日常与专项共用同题草稿，正式考试和后台考试练习分别按考试隔离。旧无账号草稿不自动读取、迁移或删除；格式、生命周期及验证见 [草稿与题库筛选说明](docs/drafts-and-library-2026-10-11.md)。
- 首次 AC 动效仅限练习草稿、`firstAccepted` 为真且未启用减少动态效果。`acSuccessImage.ts` 预加载并等待 `decode()`，`ProblemSubmitForm.tsx` 的遮罩 portal 到 `document.body`，失败/限时超时退回文字；图片必须直取 `/ac-success.png`，保留 `unoptimized`，禁止进入 `/_next/image`。

## 账号与后台权限

- `User.role` 只允许 `student`、`teacher`、`admin`。学生登录递增 `sessionVersion`，仅最后设备有效；新登录前结算其全部 `in_progress` 考试。老师和管理员允许多设备，但改密或改角色仍废除旧会话。
- 密码只存不可逆哈希，查询不得返回 `passwordHash`。管理员新建/改密至少 8 位、UTF-8 编码不超过 bcrypt 的 72 字节边界并二次确认；老师创建或重置学生时由服务端固定使用 `12345678`。bcrypt 前必须按账号、IP 和全局原子限制并发验证。
- 删除或降级管理员必须在应用事务和 SQLite 触发器两层保证至少保留一个管理员；不要绕过 `LAST_ADMIN_REQUIRED`。
- 老师只可枚举/创建学生、分别调整两项学生 AI 权限、重置固定密码；禁止改用户名、角色、头衔或删除学生，也禁止读取/维护老师和管理员。
- 老师不能访问系统设置、AI 模型、题目管理/导入/上下架/排序；页面隐藏不能替代 API 管理员鉴权。
- `Exam.createdById` 决定老师考试所有权；老师对他人或空归属考试的列表、详情、编辑、组卷、发布、练习、记录和删除统一得到 404。管理员可管理全部；删除老师或将其降为学生时清空归属但保留考试。
- 老师可看全部学生学情，但只能修改、归档、删除自己创建的任务；他人任务写接口返回 404。老师可看全部学生提交和自己的校题提交，不得读取其他后台账号的校题代码。
- 管理员移除题目只写 `Problem.archivedAt`，不得物理删除；下架题不再进入题库、组卷、专项推荐、提交、试运行或 AI，历史提交和积分必须保留。
- 用户管理必须服务端分页和搜索，排名只聚合当前页学生；禁止枚举全部账号并把全站 Accepted 明细加载到 Node。

## AI 安全与幂等

- 密钥仅使用 `.env` 中的 `DEEPSEEK_API_KEY`、`ARK_API_KEY`、`AI_CUSTOM_API_KEY`；不得进入 `SystemSetting`、浏览器、Git、日志、测试快照或文档示例。
- 管理员只保存两套非敏感服务商/URL/模型/思考配置与五项教学提示词。提示词为 1–4000 字，只调表达，不得覆盖题面不可信边界、完整代码/隐藏测试保护、数据库答案或结构化输出规则，也不影响教师学情摘要。
- DeepSeek/豆包 Base URL 固定；生产自定义 OpenAI-compatible 只允许公共 HTTPS，执行 DNS 全量校验与固定，阻止私网/保留地址、凭据型 URL、重定向和超大响应。模型列表上限 1MB、超时 15 秒。
- 浏览器只能调用本站服务端 API，不得直连上游；模型发现也不得返回密钥、请求头或上游正文。AI 配置数据库读取失败必须 fail closed；仅成功读取到空配置时允许旧环境变量兜底。
- 学生编程 AI 同时校验个人权限和日常/考试开关。必须先按账号查询全部 `in_progress` `ExamRecord`，再校验请求题目是否属于唯一进行中考试；考试期间不得降级到日常练习，客户端省略或伪造 `examId` 不能绕过，多条进行中记录必须失败关闭。开始考试接口同时阻止创建普通的第二条进行中记录。
- 学生选择判断 AI 另校验主开关、学生总开关、个人权限和当前大题的一次日常提交；只开放日常/专项。账号存在任意有效进行中正式考试时接口必须拒绝，考试页及结果页不得出现入口。
- 后台编程助手只受 `aiStaffProgrammingAssistEnabled` 控制并校验考试归属，不读取学生权限，不混入学生 AI 看板。
- 编程对话保留至多 20 条，随请求至多 12 条。练习追问只取本页同版草稿历史。读题不传代码和历史。修改线索仅用有界摘要和白名单主题，不传旧源码或旧错误。审计只存学生可见问答、清洗回复和统计；严禁代码快照、完整 Prompt、隐藏测试、完整错误、内部推理、密钥或请求头。
- `requestId` 重放必须匹配账号、题目、考试、scope、mode、AI profile 与客观题小题序号；冲突统一拒绝且不泄露原上下文。有效缓存/幂等重放计使用但模型调用和 Token 为 0。
- 冷却按角色和题型配置 5–600 秒，同账号同类别共享；只有真正开始上游调用时计时，上游失败仍计时，有效缓存和幂等重放绕过冷却。
- 输出不得含完整代码、可复制代码语句、最终答案或隐藏测试；练习“检查当前代码”聚焦一个问题，至多引用当前草稿一处有效非空行。读题和下一步不标行，学生正式考试沿用独立规则，代码检查最多三个问题。SSE 必须完整清洗后分片，禁止透传原始 token，并兼容旧 JSON 客户端。
- 系统设置全量保存必须携带服务端 revision 并在同一事务内比较更新；陈旧或无 revision 的写入返回 409，禁止旧标签页覆盖新 AI 策略。
- 教师 AI 摘要只发送分类级聚合统计，不得发送学生用户名、题目标题、源码、AI 对话、隐藏测试或完整错误；配置/上游失败不阻断规则诊断和任务下发，配置指纹必须进入缓存哈希。
- `ObjectiveAiExplanation` 按题目和小题跨角色共享；数据库答案唯一权威，`isCorrect` 服务端生成。同一小题跨角色加锁，失败不覆盖旧缓存，题面/选项/答案/配置/提示词变化使缓存失效。

## 业务红线

改动下列模块前必须阅读[业务规则与回归检查](docs/business-rules.md)对应章节，详细约束与本文件同等适用。

- 公告仅管理员发布、撤下，已读按账号和发布标识幂等。学生正式考试阻断弹窗，提醒统一排队。
- 反馈及截图仅本人和管理员可读，越权返回 404。截图校验、压缩后入库，禁止公开存储、缓存或记录内容。
- 学情统计限制查询范围。任务归属、题目冲突、进度与批量操作在事务内复核，仅有效任务的日常 AC 推进进度。
- 考试题型一致，发布时存快照，题单、状态与计分按事务保护。开考、恢复按学生串行，禁止同时参加多场正式考试。保留历史、归档审计及 SQLite 触发器。单进程协调，扩容前必须改用共享协调。
- 考试后退不交卷，刷新、关闭、离开仍幂等交卷。客观题不进 Docker，学生题目、考试和提交结果不得返回标准答案。
- 全库筛选先于分页。积分按唯一 AC、奖励和管理员调分流水实时汇总。抽奖只限日常或专项首次 AC，翻倍按期限、状态和唯一账本幂等结算。

## 共享界面约束

- 三端共用模块统一界面、交互和服务端逻辑。逐入口跨角色回归，保留权限、数据隔离和正式考试规则。编程 AI 三按钮覆盖学生日常与专项、老师和管理员日常刷题与考试练习。
- 三端复用 `PageHeading`、`UiIcon`、`FilterLink` / `FilterButton`、`UiBadge`、`ProblemContentSection`、`AcademyEmptyState` 和日常 `ProblemListTable`。展示组件不接管鉴权、查询或统计。
- `ActionButton` 只负责展示和禁用。调用方管理请求互斥、失败恢复和重试。`OJ_UI_REVIEW=1` 仅供本地隐藏开发角标。
- 样例匹配用蓝色烧杯，正式通过用绿色。评测繁忙与回执不确定不可显示为判题失败。
- 三端共用 `ProgrammingFeedback`、`OutputComparison` 与 `ProgrammingSubmissionResult`。标准输出保持原样，只标红程序输出的差异，复制保留原文。提交卡片显示“通过了 / 未通过”与简短原因，详情沿用服务端权限。客观题逐题反馈独立。
- 日常题库、错题本、专项题单和后台考试练习的题目主体使用原生链接扩大点击区域，保留 Enter、Ctrl 点击、新标签页与角色/复盘/任务上下文；有独立控件时使用 `ProblemEntryLink` 与 `.problem-entry`，禁止嵌套链接或用整行 `onClick` 劫持提交记录、复选、拖拽、编辑等操作。
- 题目未通过悬浮采用淡钢蓝，通过采用淡绿色，当前选中状态单独表达；保留键盘焦点、触屏可用入口和减少动态效果支持。宽表格仅在自己的容器内滚动，长标题不得撑宽页面。
- 浏览器标题/图标仅由 `BrowserIdentity.tsx` 同步系统设置；图标须为服务端校验、≤256KB 的 PNG/ICO Data URL。
- 备案页脚仅由根布局的 `SiteComplianceFooter` 读取系统设置；ICP 可单独显示，公安备案号与经校验的 PNG 图标必须成对，官方查询链接由服务端生成，禁止配置任意 URL 或 HTML。
- `AppShell` 仅在 `layout`；学生考试走 `(exam)` 锁定布局且 URL 不变。`cache()` 只请求内去重，禁跨请求缓存权限或状态。
- 选择判断 AI 桌面端为“解析在上、答案在下”；解析可内部滚动，答案编辑器使用 `clamp(360px, 44dvh, 520px)`，答案外层不增加滚动；移动端自然排列。

## 本地质量检查

```bash
npm run test
npm run test:e2e
npx tsc --noEmit
npm run lint
npm run build
```
