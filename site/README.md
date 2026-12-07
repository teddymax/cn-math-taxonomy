# 线上站点复刻（site/）

本目录是线上站点 [math.pansgo.com](https://math.pansgo.com/) 的忠实复刻，源码来自本仓 git tag `pre-split-2026-11-25`（拆分前的完整站点，commit 601356a），不是手写仿制。数据读取当前 fork 的 `data/`，因此是最新版（4,234 知识点 / 6,671 先修边 / 17,104 题）。

与 `demo/` 的区别：`demo/` 是模式层实验演示（含 `patterns.json` 横向连接），`site/` 是原站高保真复刻。两者独立，端口不同，可并存。

## 前置条件

- Docker + Compose
- 本机 8100 端口空闲（`demo/` 用 8099，不冲突）
- `data/` 目录存在（通过 `site/data -> ../data` 软链接读取）

## 启动 / 停止

```bash
./site/start.sh               # 首次自动生成 kp 页并启动 → http://localhost:8100
```

或手动：

```bash
cd site
node gen-kp-pages.mjs --out . # 生成 kp 知识点页（仅首次 / data 更新后需要）
docker compose up -d          # 打开 http://localhost:8100
docker compose logs -f        # 看日志
docker compose down           # 停止
```

首次启动无需构建（直接用本地 `node:20-alpine` 镜像）。容器把 `site/` 挂到 `/app/site`、`data/` 挂到 `/app/data`，均为**只读**。

`site/kp/`、`sitemap.xml`、`robots.txt` 是**生成产物**，已加入 `.gitignore` 不入库——它们由 `gen-kp-pages.mjs` 从 `data/` 生成，data 更新后重跑生成器即可刷新。

## 页面清单（9 页 + 知识点索引）

| 路径 | 页面 | 数据依赖 |
| --- | --- | --- |
| `/` | 首页：学科切换 + 年级入口卡片 | topics.json / dependencies.json |
| `/explore/` | 知识图谱：学段/年级/领域筛选 + Cytoscape 局部先修图 | topics / dependencies / questions/ |
| `/diagnose/` | 诊断：答题 → 回溯 → 结果 + 分享图 | questions/ / topics / dependencies |
| `/english/` | 英语每日一句 | english/days.json |
| `/wrongbook/` | 错题本（浏览器本机记录） | questions/ |
| `/finals/` | 期末 7 天补漏计划 | topics / dependencies |
| `/goods/` | 学习好物（静态推荐） | goods-data.js |
| `/children/` | 孩子档案 | 浏览器本机记录 |
| `/children/history.html` | 盲区与历史 | topics.json |
| `/kp/<id>` | 知识点独立页（4,234 页 + 11 学科索引） | 生成时内嵌 |

导航里的「知识点索引 `kp/`」在原 tag 中是死链（生成器产物未提交），本次用 tag 自带的 `scripts/gen-kp-pages.mjs` 补齐。

## 实现说明

- `server.mjs`：Node 标准库静态服务，无 npm 依赖、无外网请求。支持目录 `index.html`、Cloudflare 风格无后缀路由（`/kp/cnm_005` → `.html`）、路径穿越防护、全站 `no-cache`（避免 service worker 缓存旧内容）。
- `data` 软链接指向 `../data`，容器内经挂载解析为 `/app/data`，不复制数据、始终读最新版。
- 统计上报（stats-config.js）指向外网 worker，本地会静默失败；账号 API 仅在登录时请求。二者都不影响本地浏览与诊断。

## 复刻来源

站点前端源码、样式、vendor 库（Cytoscape / dagre / qrcode）均原样取自 tag，未做功能改动；仅新增 `server.mjs`、`docker-compose.yml`、本 README，补齐 `kp/`，并建立 `data` 软链接。
