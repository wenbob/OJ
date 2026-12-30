# OJ 平台线上部署与维护手册

本文档用于小规模正式部署和后续维护。当前线上环境为阿里云 ECS，项目目录约定为 `/www/oj`。

## 1. 服务器信息

当前线上服务器配置：

- 系统：Ubuntu 22.04.5 LTS
- 配置：2 核 CPU、2GB 内存、40GB 系统盘、3M 固定带宽
- 项目目录：`/www/oj`
- 对外访问：`https://botcode.work`
- 兼容入口：`http://39.105.91.81`、`http(s)://www.botcode.work` 统一跳转到正式域名

已安装组件：

- Node.js v20.20.2
- npm 10.8.2
- Docker 29.1.3
- PM2 7.0.1
- Nginx 1.18.0

生产环境建议只开放：

- `22`：SSH
- `80`：HTTP
- `443`：HTTPS 正式流量

完成 Nginx 反向代理后，建议关闭安全组中的 `3000` 对外访问。

## 2. 首次部署流程

先按第 11 节在本地 Linux 或 Docker 中构建并核验发布包。首次安装须携带同次 Linux 构建的根 `node_modules`。生产机只解包、配置、迁移和启动。已有 `/www/oj` 的服务器直接走第 11 节，禁止覆盖现有目录。

在服务器上核对发布包 SHA-256，确认目标目录不存在，再执行下列命令。`.env` 在服务器创建，按下方示例填写，不随发布包传输。

```bash
set -euo pipefail
mkdir -m 0755 /www/oj
cd /www/oj
tar -xzf /www/oj-release.tgz
chmod 0755 /www/oj
test -d node_modules
test ! -e .env
install -m 0600 /dev/null .env
nano .env
```

生产环境 `.env` 至少包含：

```env
NODE_ENV=production
DATABASE_URL="file:/www/oj/prisma/prod.db"
SESSION_SECRET="请替换成至少 32 位的强随机字符串"
APP_ORIGIN=https://botcode.work
SESSION_COOKIE_SECURE=true
OJ_LISTEN_HOST=127.0.0.1
LOGIN_RATE_LIMIT_MAX_BUCKETS=10000
LOGIN_MAX_IN_FLIGHT_GLOBAL=16
LOGIN_MAX_IN_FLIGHT_PER_IP=4
LOGIN_MAX_IN_FLIGHT_PER_ACCOUNT=1
JUDGE_MODE=docker
JUDGE_DOCKER_IMAGE=oj-cpp-judge
JUDGE_CONCURRENCY=1
JUDGE_MAX_QUEUE_SIZE=50
JUDGE_QUEUE_WAIT_TIMEOUT_MS=60000
JUDGE_MAX_RUNNING_PER_OWNER=1
JUDGE_MAX_PENDING_PER_OWNER=2
JUDGE_TASK_TIMEOUT_MS=60000
JUDGE_TIME_LIMIT_MS=2000
JUDGE_MEMORY_LIMIT_MB=128
JUDGE_COMPILE_TIMEOUT_MS=45000
JUDGE_COMPILE_MEMORY_LIMIT_MB=512
JUDGE_COMPILE_FILE_LIMIT_MB=64
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
ARK_API_KEY=
AI_CUSTOM_API_KEY=
```

不要把 `.env` 提交到 Git，也不要把真实密码、证书注册邮箱或 secret 写进文档。旧的 `NEXT_PUBLIC_SITE_URL=http://39.105.91.81` 没有代码引用，应从生产 `.env` 删除。

已有服务器可用幂等脚本只替换上述域名相关键，并把包含密钥的备份留在服务器且限制为 `600` 权限：

```bash
sh /www/oj/deploy/scripts/apply-domain-env.sh /www/oj/.env
```

AI 密钥按服务商分别放在 `DEEPSEEK_API_KEY`、`ARK_API_KEY`、`AI_CUSTOM_API_KEY`。缺少未使用服务商的密钥不会影响 OJ 启动；管理员页面只显示当前密钥槽是否已配置。

生产环境使用 SQLite 时，`DATABASE_URL` 必须使用绝对路径。不要写 `file:./prod.db`；standalone 运行时会把相对路径解析到 `.next/standalone/node_modules/.prisma/client/` 附近，可能连到空数据库，导致登录接口报 `main.User does not exist`。

检查环境变量：

```bash
npm run check:env
```

应用数据库迁移：

```bash
npm run db:deploy
```

迁移后运行 `npm run db:status`。生产禁止执行 `npm run seed` 或 `npm run db:init`。迁移只准备表结构及迁移中声明的数据。空库首次开放前须通过受控流程配置管理员并验证登录，`npm run admin:password` 只能修改已有管理员。

构建 Docker Judge 镜像：

```bash
docker build -t oj-cpp-judge ./docker/judge-cpp
```

启动服务：

```bash
pm2 start npm --name oj -- run start
pm2 save
```

`npm run start` 会先执行生产环境变量检查，再通过 `scripts/load-env.mjs` 预加载 `.env`，最后使用 Next.js standalone 服务启动。

如果需要配置 PM2 开机自启：

```bash
pm2 startup
```

按命令输出执行生成的 systemd 命令，然后再次执行：

```bash
pm2 save
```

### AI 配置与验收

本项目使用 DeepSeek Flash。上面的 `DEEPSEEK_MODEL` 与 [环境模板](../.env.example)一致。管理员在 `/admin/settings` 分别核对编程题和选择判断的服务商、模型标识和思考模式。以服务商返回的可用 Flash 标识为准。已保存的配置优先，未单独设置选择判断时沿用编程配置。只有成功读取且无已保存配置时才可回退到环境变量，读取失败应拒绝调用。

密钥只存于生产 `.env`，改动后用 `pm2 restart oj --update-env` 重新加载。模型发现仅管理员可用。DeepSeek 与豆包分别固定访问 `https://api.deepseek.com` 和 `https://ark.cn-beijing.volces.com/api/v3`。自定义服务须使用不带凭据、查询或片段的公共 HTTPS 地址。服务端校验全部解析地址并固定连接目标，拒绝私网、保留地址和重定向。仅开发环境允许本机 HTTP 调试。

浏览器只请求本站服务端。下列入口均使用 POST。

| 场景 | 路径 | 验收重点 |
| --- | --- | --- |
| 学生编程 | `/api/ai/problem-assist` | 个人权限开启。先核对所有进行中考试，无考试时检查日常开关，有考试时验证唯一有效考试、题目及该场开关 |
| 老师和管理员编程 | `/api/admin/problems/[id]/programming-assist` | `aiStaffProgrammingAssistEnabled` 开启，老师考试练习只允许自己的考试 |
| 学生选择判断 | `/api/problems/[id]/objective-explanation` | 主开关、学生总开关和个人权限均开启，且该大题已有日常提交。仅日常和专项可用，正式考试期间拒绝 |
| 后台选择判断 | `/api/admin/problems/[id]/objective-explanation` | 校验后台权限及解析主开关。按题目和小题共享解析，答案以数据库为准 |
| 教师和管理员学情摘要 | `/api/admin/learning/insight` | 使用编程配置，只发送分类级聚合统计 |

- 触发间隔按角色和题型配置为 5–600 秒，学生编程默认 20 秒，其余默认 30 秒。同一账号同一模型类别共享冷却。缓存和幂等重放不触发冷却，调用上游后即使失败也计时。
- 编程辅助的单次上游请求超时为 240 秒，输出预算为 4096 tokens。SSE 先发心跳，完整清洗后才分片返回，兼容 JSON 客户端。禁止透传原始 token 或内部推理。
- 对话审计仅保存可见问答和统计，禁止写入源码快照、完整提示词、客户端历史、隐藏测试、密钥或请求头。学生看板排除后台校题。命中缓存或幂等重放时模型调用和 Token 为零。默认保留 180 天，可改为 30、90、365 天或永久。
- 发布前在隔离环境运行 `npm run test:e2e -- ai-coach.spec.ts staff-assistant.spec.ts practice-feedback.spec.ts`。按[编程辅助说明](../README.md#ai-辅导)核对三端按钮、改稿追问和正式考试限制。线上复核避免使用真实学生账号或提交学生代码。

## 3. Docker Judge 镜像说明

当前 Judge 镜像使用 Ubuntu 22.04，并切换到阿里云 Ubuntu 软件源，避免部分服务器拉取 Docker Hub `gcc:13` 超时：

```dockerfile
FROM ubuntu:22.04

RUN sed -i 's@http://archive.ubuntu.com/ubuntu/@http://mirrors.aliyun.com/ubuntu/@g' /etc/apt/sources.list \
    && sed -i 's@http://security.ubuntu.com/ubuntu/@http://mirrors.aliyun.com/ubuntu/@g' /etc/apt/sources.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends g++ make \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
```

构建命令：

```bash
docker build -t oj-cpp-judge ./docker/judge-cpp
```

检查镜像：

```bash
docker images oj-cpp-judge
```

检查 Docker daemon：

```bash
docker info
```

生产环境必须使用：

```env
JUDGE_MODE=docker
```

不要在生产环境使用 local Judge。

如果学生提交显示 `Docker 编译超时`，通常是小规格服务器在 Docker 冷启动和 g++ 编译时超过了编译超时阈值。可以在 `.env` 中适当调大：

```env
JUDGE_COMPILE_TIMEOUT_MS=45000
```

修改后重启服务：

```bash
pm2 restart oj --update-env
```

## 4. 域名、证书与 Nginx

仓库中的 `deploy/nginx/oj.conf` 是站点结构和性能配置的基线，但其中证书路径指向 Let’s Encrypt，不能无条件覆盖生产现有配置。每次修改前先用 `nginx -T` 核对当前 `server_name`、证书路径和静态资源 location，再备份 `/etc/nginx/sites-available/oj`。在新的证书文件真实存在且 `nginx -t` 通过前，必须保留当前有效证书路径。仓库的 `install-domain-nginx-bootstrap.sh` 会把模板路径替换为服务器现有的阿里云证书路径；只有 Let’s Encrypt 双域名证书签发成功后，才可直接安装模板。

根域名保留 A 记录 `39.105.91.81`，并在 DNS 增加：

```text
www  CNAME  botcode.work
```

先确认两个域名已经在公网解析，再处理证书。中国大陆阿里云 ECS 还必须先确认域名已完成 ICP 备案：未备案时，公网 HTTP 请求会在到达 Nginx 前被阿里云的 `Server: Beaver` 页面拦截并返回 `403 Non-compliance ICP Filing`，此时 HTTP-01/Webroot 必然失败。不要只从服务器本机 `curl` 验证 ACME 路径；必须再从服务器外部网络访问一次。

如果外部验证返回上述 `403`，应立即停止重复签发并保留当前有效证书。后续只能选择其一：完成 ICP 备案后继续本节的 HTTP-01 流程；或另行使用 DNS-01 自动化，并为阿里云 DNS 创建只允许维护 `_acme-challenge` 所需记录的最小权限 RAM 凭据。禁止使用主账号 AccessKey，凭据只能保存到服务器 root 专用的 `0600` 文件，不得写入项目 `.env`、仓库或日志。

确认外部 HTTP 可达后，切换前备份现有配置并准备 ACME Webroot：

```bash
stamp=$(date +%Y%m%d-%H%M%S)
cp /etc/nginx/sites-available/oj /etc/nginx/sites-available/oj.before-certbot-${stamp}
mkdir -p /var/www/certbot/.well-known/acme-challenge
```

首次签发前，只在当前 HTTP 域名块中加入 `www.botcode.work` 和下面的 location；当前 443 块及阿里云证书保持不动，避免证书文件尚不存在时中断线上 HTTPS：

```nginx
location ^~ /.well-known/acme-challenge/ {
    root /var/www/certbot;
    default_type text/plain;
    try_files $uri =404;
}
```

当前项目服务器也可以使用仓库脚本生成同等的临时配置；脚本会先备份当前文件，校验或 reload 失败会自动恢复：

```bash
sh /www/oj/deploy/scripts/install-domain-nginx-bootstrap.sh \
  /www/oj/deploy/nginx/oj.conf
```

执行 `nginx -t` 并 reload 后，用真实通知邮箱签发双域名证书：

```bash
apt-get update
apt-get install -y certbot
certbot certonly --webroot -w /var/www/certbot \
  -d botcode.work -d www.botcode.work \
  --email '替换为证书通知邮箱' --agree-tos --no-eff-email
```

签发失败时先检查外部响应头和正文；看到备案拦截页时不要继续重试。只有 `/etc/letsencrypt/live/botcode.work/fullchain.pem` 与 `privkey.pem` 都已生成，才允许安装引用 Let’s Encrypt 路径的最终 Nginx 配置。

证书成功后再安装最终配置和续期 hook：

```bash
cp /www/oj/deploy/nginx/oj.conf /etc/nginx/sites-available/oj
install -m 750 /www/oj/deploy/certbot/reload-nginx.sh \
  /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
nginx -t
systemctl reload nginx
systemctl enable --now certbot.timer
certbot renew --dry-run
```

最终行为固定为：HTTP 主域名、HTTP IP、HTTP/HTTPS `www` 均 301 到 `https://botcode.work`；只有主域名 HTTPS 代理到 `127.0.0.1:3000`。ACME 路径不跳转，供自动续期使用。AI 路由保留 600 秒上游超时和关闭缓冲，普通健康检查不放宽超时，以免掩盖 Next.js 上游冻结。

性能配置也属于正式基线：upstream 使用 HTTP/1.1 和 `keepalive 16`；哈希文件 `/_next/static/` 由 Nginx 直接映射到 `/www/oj/.next/standalone/.next/static/`，启用 gzip 和一年 immutable 缓存；普通页面、用户数据和 RSC 响应继续 `proxy_cache off`，不得做共享缓存。应用为动态响应发送 `X-Accel-Buffering: no` 以支持流式加载；Nginx 可能消费该响应头，所以公网不回显不代表未生效，应同时检查直连 Next 的响应。`location` 内重新声明 `add_header` 会中断继承，修改静态 location 时必须保留 HSTS 与 `X-Content-Type-Options: nosniff`。

初始 HSTS 为一天。连续稳定运行 7 天且当前证书续期机制验证正常后，可把两个 HTTPS 块的 `max-age=86400` 提升为 `max-age=15552000`；使用 Certbot 时还必须先通过 `certbot renew --dry-run`。不要增加 `includeSubDomains` 或 preload。

配置失败时恢复 `oj.before-certbot-*`，执行 `nginx -t` 后 reload；确认新证书和续期正常前不要删除原阿里云证书。

## 5. 健康检查

服务启动后检查：

```bash
curl http://127.0.0.1:3000/api/health
curl https://botcode.work/api/health
```

期望返回类似：

```json
{"ok":true,"database":"ok","timestamp":"..."}
```

健康接口只暴露服务和数据库状态，不再返回 Judge 模式或环境错误详情。生产 Judge 模式必须通过 `.env`、`npm run check:env` 或 PM2 环境确认，正式使用必须保持 `JUDGE_MODE=docker`。

基础安全响应头检查：

```bash
curl -fsSI https://botcode.work/login | grep -Ei 'strict-transport-security|content-security-policy|x-content-type-options|x-frame-options|referrer-policy|permissions-policy'
```

流式响应、动态缓存和静态资源检查：

```bash
# 直连 Next 应看到 X-Accel-Buffering: no；公网层可能由 Nginx 消费该头
curl -fsSI http://127.0.0.1:3000/login | grep -Ei 'x-accel-buffering|cache-control'

# 普通页面和 RSC 都应保持私有、不做共享缓存
curl -fsS -D - -o /dev/null https://botcode.work/login | grep -i cache-control
curl -fsS -D - -o /dev/null -H 'RSC: 1' https://botcode.work/login | grep -i cache-control

# 把路径替换为登录页实际引用的哈希 CSS/JS；应有 gzip 和一年 immutable 缓存
curl -fsS -D - -o /dev/null -H 'Accept-Encoding: gzip' \
  https://botcode.work/_next/static/chunks/实际文件.css \
  | grep -Ei 'content-encoding|cache-control|expires|strict-transport-security|x-content-type-options'
```

## 6. SQLite 数据备份

问题反馈的压缩截图保存在 `FeedbackAttachment` 的二进制字段中，备份数据库即包含附件，不需要单独备份上传目录。每条反馈最多增加约 3 MiB 图片数据；定期检查数据库与备份的磁盘占用。首次启用需按常规发布流程应用 `0019_problem_feedback` 迁移，并确认 Linux 构建产物中可加载 `sharp`；不得用 `db:init` 或 `seed` 升级已有数据。截图上传上限为 16 MiB，当前 Nginx 模板的 `client_max_body_size 25m` 无需调大。详见 [问题反馈功能说明](feedback.md)。

### 一致性备份

生产库为 `/www/oj/prisma/prod.db`。在服务器的 Bash 会话中定义下列函数，使用 Python 3 自带的 SQLite 备份接口，包含已提交到 WAL 的内容。备份目录应只允许受信任的运维账号写入。命令成功时只输出已验证的备份路径。

```bash
backup_oj_db() {
  python3 - <<'PY'
import os, sqlite3, tempfile
from contextlib import closing
from pathlib import Path
from time import strftime

src = Path("/www/oj/prisma/prod.db")
dest = Path("/www/backups")
if not src.is_file() or not src.stat().st_size:
    raise SystemExit("生产库不存在或为空")
dest.mkdir(mode=0o700, exist_ok=True)
fd, name = tempfile.mkstemp(prefix=strftime("prod-%Y%m%d-%H%M%S-"), suffix=".partial", dir=dest)
os.close(fd)
tmp = Path(name)
with closing(sqlite3.connect(src.as_uri() + "?mode=ro", uri=True)) as db, \
     closing(sqlite3.connect(name)) as snapshot:
    db.backup(snapshot)
    if snapshot.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise SystemExit("完整性检查失败")
    if snapshot.execute("PRAGMA foreign_key_check").fetchone():
        raise SystemExit("存在外键异常")
    if not snapshot.execute('SELECT 1 FROM "User" WHERE role = ?', ("admin",)).fetchone():
        raise SystemExit("未找到管理员，核对数据库路径")
if not tmp.stat().st_size:
    raise SystemExit("备份为空")
out = tmp.with_suffix(".db")
os.link(tmp, out)
tmp.unlink()
print(out)
PY
}
```

建议每天至少备份一次。发布前和停服后各执行一次，保留两次输出路径。把函数放入定时任务时也要检查退出码并记录失败，不能将 `.partial` 文件当作有效备份。

```bash
snapshot=$(backup_oj_db) || exit 1
test -s "$snapshot" || exit 1
ls -lh "$snapshot"
```

### 数据恢复

代码回滚优先保留最新数据，流程见第 11 节。仅在确认数据库受损、误写或需要恢复指定时间点时执行数据恢复。

1. 阻止新的写入并停止 `oj`。另存当前数据库及配套的 `-wal`、`-shm`、`-journal` 文件（如有），保留现场。
2. 核对目标备份时间、大小和权限。在隔离副本上检查完整性、外键、迁移状态及关键业务行，明确恢复会丢失的时间段并确认可接受。
3. 确认原库及旧的附属文件已移出恢复路径。将验证过的副本放到生产绝对路径，恢复服务账号属主和受限权限。禁止把旧 WAL 与恢复后的库混用。
4. 用兼容版本核对 `npm run db:status`，按第 11 节启动、验收后再开放写入。

## 7. 常用维护命令

查看服务状态：

```bash
pm2 status
pm2 logs oj
```

重启服务：

```bash
pm2 restart oj
```

查看端口：

```bash
ss -lntp | grep 3000
```

查看 Docker：

```bash
docker info
docker images
docker ps -a
```

检查数据库迁移：

```bash
npm run db:status
```

### 服务器应急构建

常规发布走第 11 节。只有本地 Linux 构建不可用、依赖未变且已安排维护窗口时，才在服务器应急构建。先保留可恢复的旧版本并完成第 6 节备份，确认无有效考试和在途任务，停止 PM2 并再次备份。不得在 2GB 主机上同时运行生产进程和 Next 构建。

```bash
set -euo pipefail
cd /www/oj
npm run check:env
NEXT_TELEMETRY_DISABLED=1 NEXT_PRIVATE_BUILD_WORKER_COUNT=1 NODE_OPTIONS='--max-old-space-size=768' npm run build
```

按第 11 节补齐 standalone 静态资源、核对 Prisma 引擎和客户端，再迁移、重启并验收。`/www/oj-new` 仅作常规发布的解包预检目录。

### 清理 OJ 旧版本目录

磁盘空间不足时，先确认当前服务健康，再只清理 OJ 明确路径。不要扫描或删除其它网站目录。

只读检查：

```bash
df -h /
free -h
du -sh /www/oj /www/oj-old-* /www/oj-new /www/oj-release.tgz /www/oj.zip 2>/dev/null || true
ls -lh /www/backups/prod-*.db 2>/dev/null || true
docker system df
curl http://127.0.0.1:3000/api/health
pm2 list
```

可以清理的 OJ 残留：

- 已确认不再需要回滚的 `/www/oj-old-*`。
- 失败发布残留的 `/www/oj-new`。
- OJ 发布压缩包 `/www/oj-release.tgz` 或历史 `/www/oj.zip`。

执行删除前先打印目标：

```bash
find /www -maxdepth 1 -type d -name 'oj-old-*' -print | sort
ls -lh /www/oj-release.tgz /www/oj.zip 2>/dev/null || true
```

核实保留的备份非空、回滚目录仍在且 PM2 指向 `/www/oj`。仅逐个处理确认可删的绝对路径。禁止批量删除全部旧目录。若涉及 `/www/oj-new`，须确认它是失败残留、没有发布任务使用且当前站点健康。

清理后复查：

```bash
df -h /
curl http://127.0.0.1:3000/api/health
curl https://botcode.work/api/health
pm2 list
```

Docker 注意事项：

- `docker system df` 是只读检查，可以执行。
- `docker system prune`、`docker builder prune` 是全局清理，可能影响同机股票系统的构建缓存；除非用户明确确认，否则不要执行。
- 做 OJ 清理时不要删除 `stock-fund-advisor*` 容器、镜像或相关目录。
- SQLite 备份通常很小，默认保留；确实要删旧备份时，先确认要保留的最新备份路径真实存在。

## 8. 安全收尾清单

上线后请逐项确认：

- [ ] 默认管理员密码已修改。
- [ ] 文档、代码、`.env.example` 中没有真实管理员密码。
- [ ] `.env` 没有提交到 Git。
- [ ] `prod.db` 没有提交到 Git。
- [ ] `node_modules` 没有提交到 Git。
- [ ] `.next` 没有提交到 Git。
- [ ] 阿里云安全组关闭公网 `3000` 端口。
- [ ] 安全组只保留必要端口：`22`、`80`、`443`。
- [ ] 后续可以把 `22` 端口限制为固定 IP。
- [ ] 不开放任何数据库端口。
- [ ] Docker Judge 使用 `JUDGE_MODE=docker`。
- [ ] `/api/health` 返回正常。
- [ ] `botcode.work` 与 `www.botcode.work` 均包含在当前证书中。
- [ ] 当前证书的实际续期机制已验证；使用 Certbot 时 timer 已启用且 `renew --dry-run` 通过。
- [ ] HTTP、HTTP IP 和 `www` 均跳转到 `https://botcode.work`。
- [ ] 登录 Cookie 包含 `Secure`、`HttpOnly`、`SameSite=Lax`。
- [ ] 登录页响应包含基础安全头：`Content-Security-Policy`、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`。
- [ ] 已完成一次 SQLite 备份。

## 9. 上课前检查清单

- [ ] Docker Engine 正常：`docker info`
- [ ] PM2 进程正常：`pm2 status`
- [ ] 健康检查正常：`curl http://127.0.0.1:3000/api/health`
- [ ] 数据库已备份。
- [ ] 管理员可以登录。
- [ ] 学生账号可以登录。
- [ ] 编程题“运行样例”和“自定义输入”正常，试运行前后 `Submission` 数量不变。
- [ ] 简单题提交 Accepted。
- [ ] 今日考试已发布。
- [ ] 考试题目、时长、分值确认无误。

## 10. 故障排查

学生提交一直失败：

```bash
docker info
pm2 logs oj
curl http://127.0.0.1:3000/api/health
```

Docker Judge 镜像不存在或异常：

```bash
docker images oj-cpp-judge
docker build -t oj-cpp-judge ./docker/judge-cpp
pm2 restart oj
```

Nginx 无法访问：

```bash
nginx -t
systemctl status nginx
systemctl reload nginx
curl http://127.0.0.1:3000
```

PM2 显示 `online`，但站点间歇 504：

1. 不要把 PM2 状态或端口监听当成应用健康证明。先分别直连 Next 和经本机 Nginx 的健康接口；公网地址另做同样检查：

```bash
curl --max-time 5 -v http://127.0.0.1:3000/api/health
curl --max-time 5 -v http://127.0.0.1/api/health
```

2. 如果直连 Next 也超时，故障在应用上游，不是 Nginx 本身。继续检查进程、端口、资源和日志增量：

```bash
pm2 status
ss -ltnp | grep ':3000'
free -h
df -h /
pm2 logs oj --lines 100
grep -a ' 504 ' /var/log/nginx/access.log | tail -n 30
```

3. 如果故障紧随 `Accepted` 出现，检查 AC 图片是否被错误送入 Next.js 图片优化器：

```bash
grep -a '/_next/image?url=%2Fac-success.png' /var/log/nginx/access.log | tail -n 20
grep -n 'unoptimized' /www/oj/src/components/ProblemSubmitForm.tsx
```

`public/ac-success.png` 必须由浏览器直接请求 `/ac-success.png`，`ProblemSubmitForm.tsx` 中的 Next Image 必须保留 `unoptimized`。不要在生产环境手动请求可疑的 `/_next/image` 地址；该动作可能再次冻结应用。`pm2 restart oj --update-env` 可以临时恢复已经冻结的进程，但永久修复仍须按标准 Linux standalone 流程构建、审计和发布。

恢复或发布后，至少验证直连健康接口、实际 CSS/JS、`/ac-success.png`、浏览器网络请求和 Nginx 504 日志增量。完整事故证据见 [2026-08-04 间歇性 504 与 AC 图片优化器修复记录](ops-review-2026-08-04.md)。

数据库误操作时停止新写入，按第 6 节保留现场并验证恢复副本。不要直接覆盖生产库。

## 11. 后续更新流程

### 11.1 在本地构建和审计

界面发布先按[三端验收清单](ui-upgrade-proposal/route-checklist.md)在隔离环境复核。`OJ_UI_REVIEW=1` 仅用于本地开发时隐藏 Next.js 角标。生产环境和 Linux 构建保持未设置。

记录待发布的提交、依赖变化和迁移范围，先完成[本地检查](../AGENTS.md#本地质量检查)。经授权发布工作区快照时，另记文件范围和包的 SHA-256。GitHub、Gitee 等仓库只作为源码来源，禁止在生产目录直接 `git pull` 后安装或构建。

使用与 Ubuntu 兼容的 Linux 或 Docker 环境，限制构建内存和并行度。先安装 OpenSSL 3（如 `node:22-bookworm-slim` 中的 `openssl`），再执行下列命令。`--include=dev` 保证生产模式下仍安装 TypeScript、Tailwind 等构建依赖。禁止上传 Windows 构建产物。

```bash
set -euo pipefail
npm ci --include=dev
npm run prisma:generate
NEXT_TELEMETRY_DISABLED=1 NEXT_PRIVATE_BUILD_WORKER_COUNT=1 npm run build
mkdir -p .next/standalone/.next/static .next/standalone/public
cp -a .next/static/. .next/standalone/.next/static/
cp -a public/. .next/standalone/public/
monaco_version=$(node -p "require('monaco-editor/package.json').version")
test -s ".next/standalone/public/vendor/monaco/$monaco_version/vs/loader.js"
test -s ".next/standalone/public/vendor/monaco/$monaco_version/vs/editor/editor.main.js"
test -s .next/standalone/node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node
```

`npm run build` 会先运行 `scripts/prepare-monaco.mjs`，复制编辑器与许可文件。使用干净的构建目录和独立打包目录。将源码、package 文件、配置、`prisma`、`scripts`、`public`、`.next/standalone` 和 `.next/static` 放入打包目录。保留 standalone 内的运行依赖。首次安装或依赖变化时，另带同次 Linux 构建的根 `node_modules`。其余发布不带根依赖。

逐项排除所有层级的 `.env` 及其变体、数据库和附属文件、备份、密钥、`.next/cache`、`.git`、运维记录和嵌套压缩包。特别检查 Next 追踪生成的 `.next/standalone/.env`。不要把发布包写入打包目录。

Linux 下将 `stage` 设为已核对的打包目录绝对路径，在目录外执行。`mktemp -d` 默认的 `0700` 权限会使 Nginx 无法读取静态文件，归档根目录和解包目录都应为 `0755`。

```bash
set -euo pipefail
test -d "$stage/.next/standalone/.next/static"
test -s "$stage/.next/standalone/public/ac-success.png"
chmod 0755 "$stage"
tar -czf oj-release.tgz -C "$stage" .
tar -tzf oj-release.tgz > oj-release.entries
if grep -Ei '(^|/)(\.env[^/]*|\.git|\.next/cache|backups?|ops-review-[^/]*)(/|$)|\.(db|sqlite3?)(-(wal|shm|journal))?$|\.(bak|backup|key|pem|pfx|zip|7z|rar|tar|gz|tgz|bz2|xz|zst)$' oj-release.entries; then
  echo "发布包包含禁止项" >&2
  exit 1
fi
grep -Fx './.next/standalone/node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node' oj-release.entries
sha256sum oj-release.tgz
```

另用 `tar -tvzf oj-release.tgz` 复核根权限、目录范围、符号链接和引擎版本。拒绝绝对路径、父目录跳转、指向包外的链接、错误平台依赖和含敏感内容的条目。只有复核通过才上传到服务器 `/www/oj-release.tgz`，并在服务器复算 SHA-256 对照本地值。

### 11.2 备份与解包预检

在服务器执行第 6 节的一致性备份并记录结果。确认磁盘空间足够，记录运行中的应用目录、PM2 启动方式及旧版本。新目录如果已存在则停止并查清来源，不覆盖或自动清理。

```bash
set -euo pipefail
cd /www
mkdir -m 0755 /www/oj-new
cd /www/oj-new
tar -xzf /www/oj-release.tgz
chmod 0755 /www/oj-new
install -m 0600 /www/oj/.env .env
test "$(stat -c %a .)" = 755
test "$(stat -c %a .env)" = 600
test -d .next/standalone/.next/static
test -s .next/standalone/public/ac-success.png
test -s .next/standalone/node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node
if [ ! -d node_modules ]; then
  diff --strip-trailing-cr /www/oj/package-lock.json package-lock.json >/dev/null
  diff --strip-trailing-cr /www/oj/package.json package.json >/dev/null
  cp -al /www/oj/node_modules ./node_modules
  test ! -e prisma-client-before
  mv node_modules/.prisma prisma-client-before
  cp -a .next/standalone/node_modules/.prisma node_modules/.prisma
fi
test -s node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node
npm run check:env
docker image inspect oj-cpp-judge >/dev/null
```

上例仅在两个依赖清单均一致时复用旧依赖，忽略 CRLF 差异。复用的是硬链接，即使只改了 schema 也要先移走新目录下的旧 `.prisma`，再复制本次 Linux 客户端。不要原地写共享文件。若清单不同，重新准备包含 Linux 根依赖的包。生产机不执行常规 `npm ci`。

### 11.3 迁移预演与停服条件

`/www/oj-new/.env` 指向正在使用的绝对路径。**禁止在该目录执行生产迁移。** 有迁移时，把已验证的备份复制到独立演练目录，用新版本迁移文件和单独的 `DATABASE_URL` 指向该副本。先核实实际目标，再在隔离目录执行 `npm run db:deploy` 和 `npm run db:status`。对比迁移前后业务行、设置、外键及新表，原始备份保持不变。

- 奖励和公告迁移 `0020`～`0022` 允许新增声明的设置并回填接受期限，保留旧设置，不重置挑战期限或补发积分。见[奖励与公告发布记录](ops-review-2026-09-27-rewards-announcements.md)。
- 天梯迁移 `0023` 允许新增 `__ladderTierConfig`。用 `key, value` 比对设置。已有调分或修改门槛后，回滚版本必须识别这些记录。见[天梯发布记录](ops-review-2026-10-02-ladder.md)。
- 客观题暂存迁移 `0029` 引入 `ObjectiveExamAnswer`。有未结算作答时先由兼容版本完成结算，禁止切到不识别暂存表的旧代码。

切换前按开始时间、时长和当前时间只读核对 `in_progress` 考试。仍有有效考试就延期，不强制交卷。已超时的记录交由应用正常结算。暂停接收新写入，等待评测、提交和 AI 请求结束。PowerShell 传送多行脚本时上传经检查的 UTF-8、LF 文件，避免 CRLF 导致误判失败。

### 11.4 切换与验收

在同一个 Bash 会话中先定义第 6 节的 `backup_oj_db`。确认 PM2 的 `oj` 在 `/www/oj` 通过 `npm run start` 启动。停服后重新备份，用这份最新快照切换。每步失败均停止，按实际目录状态处理，切勿盲目重跑。

```bash
set -euo pipefail
cd /www
type backup_oj_db >/dev/null
previous="/www/oj-old-$(date +%Y%m%d-%H%M%S)"
test ! -e "$previous"
test ! -L "$previous"
test -d /www/oj-new/prisma
test ! -e /www/oj-new/prisma/prod.db
printf '保留回滚目录 %s\n' "$previous"
pm2 stop oj
latest=$(backup_oj_db)
test -s "$latest"
printf '切换备份 %s\n' "$latest"
install -m 0600 "$latest" /www/oj-new/prisma/prod.db
cmp "$latest" /www/oj-new/prisma/prod.db
mv -T /www/oj "$previous"
mv -T /www/oj-new /www/oj
cd /www/oj
npm run check:env
npm run db:deploy
npm run db:status
pm2 restart oj --update-env
```

- 服务启动预留至少 60 秒的重试窗口。按第 5 节连续验证直连和公网 `/api/health`，同时要求 HTTP 200、`ok=true`、`database="ok"`。核对 PM2 状态、`127.0.0.1:3000` 监听和日志。`npm run start` 会检查并加载环境，禁止裸跑 `server.js`。
- 复核 HTTPS 跳转、登录页引用的真实 CSS/JS、Monaco、gzip 和 immutable 缓存，动态页与 RSC 不共享缓存。HTML 正常而静态资源 403 时核对目录权限，404 时核对 standalone 内的静态副本。
- 在公网浏览器确认登录页命中新构建，检查真实 CSS 和 JS、窄屏横向溢出、按钮焦点和减少动态效果。三端登录、正式考试和写入操作用隔离账号与测试库复核，避免影响真实学生会话。
- `/ac-success.png` 必须直取，不能进入 `/_next/image`。在隔离测试环境验证练习首次通过、重复通过、减少动态效果和图片失败回退。三端 AI 核对见第 2 节，正式考试权限另测。
- 确认迁移、业务行、Judge 和服务均正常再恢复写入。发布记录单独保存提交、包摘要、备份路径、回滚目录和验收结果。仅在用户要求时同步 GitHub，并分别回读授权远端的分支及标签。

### 11.5 回滚

1. 若尚未切换，核对旧目录和数据库仍在原位，恢复原 PM2 服务。若只完成第一次重命名，先将本次记录的旧目录移回空缺的 `/www/oj`。
2. 若已切换，阻止新写入，停服并保留故障版本、日志和最新数据库。用第 6 节方法备份当前库，检查两版迁移兼容性及切换后是否已有新写入。
3. 仅使用本次记录的明确回滚目录。优先让兼容的旧代码使用最新已验证的数据副本，保留新表和新业务记录。回滚目录中的旧库及其附属文件先单独保存。不得按目录名猜测版本，也不得用发布前备份覆盖新记录。
4. 当前库无法读取或旧代码不兼容时停止自动切换，评估兼容修复或第 6 节数据恢复。回滚后重新核对环境、数据库状态、健康接口和静态资源，再恢复写入。

## 12. 当前服务器容量建议

当前线上规格为 2 核 CPU、2GB 内存、4GB swap、3M 带宽，且 `JUDGE_CONCURRENCY=1` 表示同一时间只运行一个评测任务。建议：

```text
固定小班、每次 1-3 个并发评测：适合长期运行
短时间 4-5 个并发评测：可以使用，但会进入队列
持续 8-10 个并发评测：等待会明显变长
长期高并发：建议升级服务器并拆分数据库和 Judge
```

页面浏览不是主要瓶颈，真正瓶颈是 Docker Judge 的编译运行。扩大人数时优先考虑 4 核 8GB、PostgreSQL、Redis 队列和独立 Judge Worker。

如果 40GB 根分区空间不足，优先清理已确认不再需要的 `/www/oj-old-*` 和 OJ 发布压缩包。Docker build cache 虽然可能占用较大，但属于全局缓存，同机还有股票系统 Docker 容器，不能在未确认的情况下执行全局 prune。
