# 本地演示站

用同一份 `data/` 起一个只读的展示站点，把知识点、先修边、题库和思维模式层串起来看。线上站点 math.pansgo.com 的页面源码在私有仓，本目录不是线上站点的复刻，只是基于本仓数据的本地演示。

## 前置条件

- Docker 与 Docker Compose
- 本机 `8099` 端口空闲
- 仓库根的 `data/patterns.json` 存在（本演示的模式层依赖它；原上游仓库没有这个文件）

## 启动

在仓库根目录执行：

```bash
cd demo
docker compose up -d --build
```

打开 <http://localhost:8099>。

其他命令：

```bash
docker compose logs -f               # 看日志
docker compose restart               # 重启
docker compose down                  # 停止并移除容器
```

端口或挂载路径要改，编辑 `docker-compose.yml`。

## 数据挂载

`../data` 以 **只读**（`:ro`）挂到容器的 `/app/data`。服务只读取、不写回原数据。容器内尝试写入会返回 `Read-only file system`。

## 四个视图

顶部可切换 11 个学科（数学 / 语文 / 英语 / 物理 / 化学 / 生物 / 历史 / 地理 / 道德与法治 / 科学 / 思想政治），筛选维度对齐线上站点：**学科 → 学段 → 年级/册次 → 领域 → 章**。筛选状态写入 URL hash，可分享链接。

| 视图 | 内容 |
| --- | --- |
| 首页 | 当前学科的实时统计、三步说明、按小学/初中/高中分组的年级入口卡片 |
| 知识图谱 | 学段 tab（全部/小学/初中/高中）+ 年级 + 领域 + 搜索；结果按「年级·册·章」折叠，章可展开收起；右侧详情含年级册章、领域、类型、先修、被依赖、样题（答案折叠）、模式层归属 |
| 模式层 | 方案 B 的年级切片：切换学生年级，验证高年级内容不会被加载 |
| 诊断演示 | 先按学段/年级筛选选题，再答题 → 判分 → 答错沿先修回溯 → 叠加模式层区分「没学会」和「没迁移」 |

高中册次标签按学科区分（数学「高一/高二/选必一…」、语文「必修上/必修下/选必上…」、英语「必修第一册…选择性必修第四册」、物理「必修一/二/三…」等），不使用统一的「高一/高二」。

## API

| 路径 | 说明 |
| --- | --- |
| `/api/health` | 健康检查与数据统计 |
| `/api/topics` | 知识点索引（含题数） |
| `/api/topic?id=<id>` | 知识点详情：先修、后续、题目、模式层归属 |
| `/api/questions?topicId=<id>` | 某知识点的题目 |
| `/api/question?id=<id>` | 单题原文 |
| `/api/prereqs?id=<id>&depth=<n>` | 先修链，按层展开，`depth` 1–8 |
| `/api/check` | POST 判分，body `{"questionId":"...","answer":"..."}` |
| `/api/patterns` | 思维模式层数据 |

判分规则：`choice` 按选项 key 比较；`numeric` 按答案字符串规范化后比较（忽略空白与中英文标点）。`verify` 字段是数据的自动验算依据，不作为判分依据。

## 技术说明

- 基于 `node:20-alpine`，无 npm 依赖、无外网请求，离线可跑。
- 后端 `server.mjs` 只用 Node 标准库；前端 `static/index.html` 是单文件，无构建步骤。
- 数据全部在启动时载入内存；改了 `data/` 需要 `docker compose restart`。
- 校验模式层：`python3 scripts/check_patterns.py`（在仓库根目录执行）。
