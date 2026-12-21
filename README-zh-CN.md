# UniMart

<p align="center">
  <strong>基于 TypeScript Monorepo 的校园二手交易平台</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React"/>
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite"/>
  <img src="https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white" alt="Express"/>
  <img src="https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white" alt="Prisma"/>
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL"/>
  <img src="https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white" alt="Redis"/>
  <img src="https://img.shields.io/badge/Go-1.23-00ADD8?logo=go&logoColor=white" alt="Go"/>
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker"/>
  <img src="https://img.shields.io/badge/GitHub_Actions-CI-2088FF?logo=githubactions&logoColor=white" alt="GitHub Actions"/>
</p>

**语言：** [English](./README.md) | 简体中文

---

## 目录

- [项目简介](#项目简介)
- [项目截图](#项目截图)
- [工程决策亮点](#工程决策亮点)
- [功能模块](#功能模块)
- [技术栈](#技术栈)
- [系统架构](#系统架构)
- [目录结构](#目录结构)
- [快速开始](#快速开始)
- [Docker 部署](#docker-部署)
- [测试与质量保障](#测试与质量保障)
- [CI/CD](#cicd)
- [数据库设计](#数据库设计)
- [后续规划](#后续规划)
- [简历描述参考](#简历描述参考)
- [License](#license)

---

## 项目简介

UniMart 是一个面向高校学生的校园二手商品交易平台。学生可以在平台上发布闲置物品、浏览商品列表、通过分类和关键词筛选商品、完成交易并管理订单，买卖双方还可以通过站内消息沟通交易细节。

**这不是一个纯页面展示项目**，而是一个包含以下能力的完整全栈工程：

- **前后端分离**：React SPA + Express REST API，通过 Axios 和 JWT 通信
- **共享契约层**：`packages/shared` 维护前后端共用的 Zod Schema 和 TypeScript 类型，接口变更在编译期即可感知
- **数据库驱动**：Prisma ORM + PostgreSQL，具备完整的数据模型、索引设计和迁移链路
- **多层测试**：Jest（后端单元/集成）+ Vitest（前端组件/逻辑）+ Go 单测（Worker）+ Docker API 端到端回归
- **多运行时后端**：Node.js/Express 提供 REST API，Go Worker 通过 Redis Stream 异步消费上传图片并压缩（临时文件原子替换、幂等消费、死信流兜底）
- **容器化部署**：Docker Compose 编排前端（nginx）、后端（Node.js）、图片 Worker（Go）、Redis 和数据库（PostgreSQL），一条命令本地拉起全栈

---

## 项目截图

### 首页

![首页](docs/images/HomePage.png)

### 商品列表

![商品列表](docs/images/ProductList.png)

### 发布商品

![发布商品](docs/images/PublishPage.png)

### 后台管理

![后台管理](docs/images/BackgroundManagement.png)

**三层自动化质量保障（一条命令验证）：**

| 层级 | 工具 | 覆盖 |
| --- | --- | --- |
| 后端单元/集成 | Jest 29 + Supertest | 137 条单测（23 套件）+ 3 套数据库集成测试 |
| 前端组件/逻辑 | Vitest 1 + Testing Library | 74 条用例（14 个文件） |
| Go 图片 Worker | `go test ./...` | 8 条用例：缩放/压缩、不变大才覆盖、路径穿越拦截、损坏文件安全处理、事件契约校验 |
| Go API | `go test ./...` | 11 条用例：JWT jti、篡改拒绝、刷新令牌哈希、登录响应与 Cookie、商品分页、用户资料、收藏检查、订单流转 |
| 契约层 | `node --test` + Ajv 2020 | 13 条用例：OpenAPI/JSON Schema 示例、生成类型与 Zod 一致性 |
| 整栈 API 回归 | Docker Compose + Node fetch | `npm run test:acceptance` 启动 nginx + Express + PostgreSQL，从客户端逐接口验收 |

---

## 工程决策亮点

> 每条都按「问题 → 决策 → 结果」组织，而不是罗列技术名词。

| 决策 | 解决的问题 | 落地方式与结果 |
| --- | --- | --- |
| **共享契约层（TypeScript + Zod）** | 前后端字段与校验规则漂移 | `@unimart/shared` 同时导出 DTO 类型与 Zod Schema；后端路由中间件与前端登录/注册表单 `safeParse` 复用同一份定义，类型与运行时校验双重保障 |
| **契约优先的 REST + 事件层** | 多语言服务之间字段漂移、无版本约束 | `contracts/openapi.yaml` 与带版本的 Redis Stream 事件 JSON Schema 作为契约源；TS/Go 类型生成并提交，CI 校验生成新鲜度并用 Ajv 验证示例与 Zod 一致性 |
| **双 Token 认证** | XSS 窃取令牌与无感刷新的权衡 | 访问令牌只存内存；刷新令牌放 `httpOnly` Cookie，哈希落库并支持轮转（rotation）与吊销 |
| **Redis 限流与访问令牌吊销** | 登录接口被暴力尝试、登出后 access token 在有效期内仍可用 | 认证路由使用基于 Redis 的固定窗口限流（按 IP，返回 `RateLimit-*` / `Retry-After` 响应头，超限返回 429）；登出时把 access token 的 `jti` 写入 Redis 黑名单（TTL = 剩余有效期），改密码时吊销全部 refresh session。未配置 `REDIS_URL` 或 Redis 不可达时自动降级进程内存储保证可用性；`TRUST_PROXY` 保证反向代理后仍按真实客户端 IP 限流 |
| **Go API + Redis Stream** | 大图上传阻塞接口、浪费带宽与存储 | 上传接口落盘后向 Redis Stream `XADD` 任务（best-effort，不影响上传成功）；Go 消费组异步将宽度超过 1600px 的 JPEG/PNG 缩放并重新压缩，先写临时文件且仅在体积变小时原子替换；失败任务写入死信流。队列中的路径会校验目录穿越 |
| **Go API 绞杀者迁移** | 平滑把公共 API 迁到 Go 而不破坏客户端 | `api/` 用 pgx 与 OpenAPI 生成类型提供认证、商品、分类、用户、收藏、订单、聊天、后台与上传接口；nginx 按路径把流量切到 Go，其余域仍由 Node 承载，前端继续调用 `/api` 无需改动 |
| **订单状态机 + 事务保护** | 并发下单超卖、非法状态流转 | 状态迁移全部在 `prisma.$transaction` 内用带条件的 `updateMany` 完成（匹配旧状态才更新）；价格写入 `snapshot` 保证历史准确 |
| **分层架构** | 业务逻辑与 HTTP / ORM 耦合，难以单测 | Router → Controller → Service → Prisma；Service 抛 `BusinessException` 子类，由全局 errorHandler 统一映射 HTTP 状态码 |
| **数据库建模与索引** | 列表筛选/排序在数据量增大后变慢 | 针对 `status + createdAt`、`sellerId + createdAt`、`status + price` 等查询路径建复合索引；`ProductImage` 带 `sort_order` |
| **工程化与 CI** | 提交质量参差、集成回归靠手测 | ESLint + Prettier + Husky/lint-staged 本地守门；GitHub Actions 依次执行 lint → typecheck → test → build，再用 Docker Compose 拉起整栈跑 API 验收回归 |

---

## 功能模块

| 模块        | 功能说明                                                                | 状态      |
| ----------- | ----------------------------------------------------------------------- | --------- |
| 用户认证    | 注册、登录、登出、JWT + 刷新令牌、Cookie 管理、认证接口限流、已吊销令牌拦截                | ✅ 已实现 |
| 用户资料    | 头像上传、昵称/院系/年级/简介编辑                                       | ✅ 已实现 |
| 商品发布    | 商品创建、多图上传、分类选择、价格设置                                  | ✅ 已实现 |
| 商品管理    | 编辑、下架/重新上架、删除                                               | ✅ 已实现 |
| 商品浏览    | 列表分页、分类筛选、价格区间、关键词搜索、商品详情                      | ✅ 已实现 |
| 收藏夹      | 收藏/取消收藏、收藏列表                                                 | ✅ 已实现 |
| 订单管理    | 创建订单、订单列表、状态流转（待发货 PENDING→已发货 SHIPPED→已完成 COMPLETED/已取消 CANCELLED）、价格快照 | ✅ 已实现 |
| 站内消息    | 买卖双方围绕商品建立会话、发送消息、消息已读/撤回                       | ✅ 已实现 |
| 文件上传    | 商品图片/头像上传、静态资源访问、Go Worker 异步压缩                                | ✅ 已实现 |
| 后台管理    | 用户列表与管理、商品列表与管理、订单列表查看                            | ✅ 已实现 |
| 自动化测试  | 后端单元/集成测试（Jest）、前端组件/逻辑测试（Vitest）、Docker API 回归 | ✅ 已实现 |
| Docker 部署 | 前端、后端、数据库一键 Compose 启动，nginx 反向代理                     | ✅ 已实现 |

---

## 技术栈

| 分类     | 技术                                                                                  |
| -------- | ------------------------------------------------------------------------------------- |
| 前端     | React 18、Vite 5、TypeScript 5、Tailwind CSS 3、React Router v6、Axios、Framer Motion |
| 后端     | Node.js 20、Express 4、TypeScript 5（其余域）                                       |
| Go API   | Go 1.23、chi、pgx、OpenAPI 生成类型、JWT + bcrypt                                  |
| 数据库   | PostgreSQL 16、Prisma 6（`@prisma/adapter-pg`）                                       |
| 缓存与安全 | Redis 7（`ioredis`）、固定窗口限流、JWT `jti` 黑名单                               |
| 对象存储 | MinIO（S3 兼容）、预签名 PUT 上传、Worker 读写                                     |
| 认证     | JWT（`jsonwebtoken`）、bcrypt、httpOnly Cookie                                        |
| 异步 Worker | Go 1.23、`go-redis` v9、`golang.org/x/image`（CatmullRom 缩放）、Redis Streams      |
| 共享契约 | `packages/shared`、Zod 3、OpenAPI 3.1、JSON Schema 2020-12、生成的 TS/Go 类型 |
| 测试     | Jest 29、Supertest、Vitest 1、@testing-library/react                                  |
| 工程化   | ESLint 8、Prettier 3、Husky 9、lint-staged 15、Turborepo                                         |
| 容器化   | Docker、Docker Compose、nginx                                                         |
| CI/CD    | GitHub Actions、CodeQL、Trivy、govulncheck                                            |

---

## 系统架构

```
                              ┌─────────────────────────────────────────────┐
                              │           packages/shared                    │
                              │     Zod Schema  ·  TypeScript DTO 类型        │
                              └───────────────┬─────────────────┬───────────┘
                                              │                 │
                         ┌────────────────────┘                 └─────────────────────┐
                         ▼                                                             ▼
  ┌──────────┐    ┌──────────────────────────┐   HTTP /api/*   ┌─────────────────────────────┐
  │          │    │        frontend/          │ ─────────────► │         backend/             │
  │  用户浏览器 │───►│  React 18 · Vite · TS     │                │  Express · TypeScript · JWT  │
  │          │    │  Tailwind CSS · Router v6  │ ◄─────────────│  Multer · Zod · bcrypt       │
  └──────────┘    └──────────────────────────┘   JSON 响应     └──────────┬──────────────────┘
                              │                                             │
                      nginx /uploads                               ┌────────▼────────┐
                      静态文件代理                                │   Prisma ORM    │
                                                                   └────────┬────────┘
                                                                            │
                                                                   ┌────────▼────────┐
                                                                   │   PostgreSQL    │
                                                                   └─────────────────┘

  ╔══════════════════════════════════════════════════════════════════════════════════╗
  ║  DevOps                                                                          ║
  ║                                                                                  ║
  ║  Docker Compose ──► nginx (:80) + Node.js (:3000) + PostgreSQL (:5432)           ║
  ║                                                                                  ║
  ║  GitHub Actions  ──► lint → typecheck → test → build                            ║
  ║                            └──► Docker API 回归测试 (docker-acceptance.mjs)         ║
  ╚══════════════════════════════════════════════════════════════════════════════════╝
```

> 交互图（GitHub 原生渲染）：

```mermaid
flowchart LR
  subgraph Client["浏览器 / Browser"]
    SPA["React 18 SPA<br/>Vite · Tailwind · React Router"]
  end

  subgraph Shared["@unimart/shared (packages/shared)"]
    Contract["Zod Schemas + TypeScript DTOs"]
  end

  subgraph Stack["Docker Compose 运行栈"]
    Nginx["nginx :80<br/>静态资源 + /api 反向代理"]
    GoAPI["Go API :8080<br/>chi · pgx · OpenAPI 类型"]
    API["Express API :3000<br/>其余 REST 域"]
    DB[("PostgreSQL 16")]
    Redis[("Redis 7<br/>限流 · jti 黑名单 · 图片队列")]
    Worker["Go 图片 Worker<br/>JPEG/PNG 缩放 + 重编码"]
    Uploads["/uploads 共享目录"]
  end

  SPA -->|"HTTP /api/* (JWT / Cookie)"| Nginx
  Nginx -->|"全部 /api/* REST + /ws 实时网关"| GoAPI
  Nginx -->|"其余 /api/*"| API
  GoAPI -->|"pgx"| DB
  GoAPI -->|"INCR / SETEX / GET / XADD"| Redis
  API -->|"Prisma ORM"| DB
  API -->|"INCR / SETEX / GET / XADD"| Redis
  API -->|"写入上传文件"| Uploads
  Redis -->|"XREADGROUP"| Worker
  Worker -->|"临时文件原子替换"| Uploads
  SPA -.->|"import 类型与 Zod schema"| Contract
  API -.->|"import 类型与 Zod schema"| Contract
```

---

## 目录结构

```text
UniMart/
├─ frontend/              # React + Vite SPA（含 Tailwind、Vitest、Dockerfile）
├─ backend/               # Express REST API（含 Prisma、Jest、Dockerfile）
├─ api/                   # Go 公共 API（认证、商品、分类；pgx + chi）
├─ realtime/              # Go WebSocket 网关（Redis Pub/Sub）
├─ meilisearch + search-sync # 由 PostgreSQL 同步的全文搜索索引
├─ worker/                # Go 图片压缩 Worker（Redis Streams 消费者、Dockerfile）
├─ codec-rust/            # Rust AVIF/WebP 编码侧车（ravif + webp）
├─ contracts/             # OpenAPI + 事件 JSON Schema（契约源）
├─ packages/
│  └─ shared/             # 共享 Zod Schema、DTO 与生成的契约类型
├─ scripts/               # 辅助脚本（Docker 验收、CI 脚本等）
├─ .github/workflows/     # GitHub Actions CI 配置
├─ .workflow/             # Gitee Go 流水线配置
├─ docker-compose.yml     # Docker Compose 编排配置
├─ .env.docker.example    # Docker 环境变量模板
└─ package.json           # npm workspaces 根配置
```

子模块架构详情：

- [frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md)
- [backend/ARCHITECTURE.md](./backend/ARCHITECTURE.md)

---

## 快速开始

### 环境要求

- Node.js 20+
- npm 10+
- PostgreSQL 13+（或直接使用 Docker 方案，无需本地安装）
- Go 1.23+（仅在本地单独运行图片 Worker 时需要；Docker Compose 会自动启动）

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

```bash
# Windows PowerShell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

`backend/.env` 必填项：

| 变量           | 说明                                         |
| -------------- | -------------------------------------------- |
| `DATABASE_URL` | PostgreSQL 连接串                            |
| `JWT_SECRET`   | JWT 签名密钥                                 |
| `FRONTEND_URL` | 前端来源（CORS），如 `http://localhost:5173` |

### 3. 初始化数据库

```bash
npm --workspace unimart-backend run prisma:deploy
npm --workspace unimart-backend run prisma:generate
```

### 4. 启动开发服务器

```bash
npm run dev
```

前后端并行启动（由 `concurrently` 驱动）：

| 服务     | 地址                         |
| -------- | ---------------------------- |
| 前端     | http://localhost:5173        |
| 后端     | http://localhost:3000        |
| 健康检查 | http://localhost:3000/health |

---

## Docker 部署

一条命令拉起前端（nginx）、后端（Node.js）、Go 图片 Worker、Redis 和数据库（PostgreSQL）：

```bash
# 1. 复制环境变量模板
cp .env.docker.example .env

# 2. 按实际情况修改 .env（至少替换密码和 JWT_SECRET）

# 3. 构建并启动
docker compose up --build -d
```

| 服务       | 地址                  |
| ---------- | --------------------- |
| 前端       | http://localhost      |
| 后端 API   | http://localhost:3000（其余域） |
| Go API     | 容器内部 `http://api:8080`（认证/商品/分类/用户/收藏/订单） |
| PostgreSQL | localhost:5432        |
| Redis      | 仅容器网络内部（`redis:6379`） |
| 图片 Worker | 仅容器网络内部（消费 `unimart:image:optimize` 的 Go 服务） |

```bash
docker compose logs -f        # 查看日志
docker compose down           # 停止服务
docker compose down -v        # 停止并清除数据卷
```

> 详细配置说明、初始化机制、生产注意事项见 [docs/deployment.md](./docs/deployment.md)。

---

## 测试与质量保障

| 类型              | 工具                       | 说明                                                   |
| ----------------- | -------------------------- | ------------------------------------------------------ |
| 代码规范          | ESLint + Prettier          | 统一代码风格，支持 TypeScript + React                  |
| 提交检查          | Husky + lint-staged        | pre-commit 自动格式化与 ESLint 修复（仅暂存文件）      |
| 类型检查          | TypeScript 5               | 前后端及共享层全链路类型校验                           |
| 后端单元/集成测试 | Jest 29 + Supertest        | 覆盖 services、controllers、middlewares、routes        |
| 前端组件/逻辑测试 | Vitest 1 + Testing Library | 覆盖组件渲染、工具函数、API 请求                       |
| Go Worker 测试    | `go test ./...`            | 覆盖图片缩放/压缩、体积不变大不覆盖、路径穿越拦截、损坏文件处理、事件契约校验 |
| 契约测试          | `node --test` + Ajv        | 验证 OpenAPI/JSON Schema 示例、生成类型与 Zod 一致性                            |
| Docker API 回归   | Node.js fetch              | 拉起完整 Compose 环境，从客户侧验证接口链路            |
| CI                | GitHub Actions             | 自动执行 lint → typecheck → test → build + Docker 回归 |

```bash
npm run lint             # ESLint 全工作区
npm run typecheck        # TypeScript 全工作区
npm test                 # Jest（后端）+ Vitest（前端）
(cd worker && go test ./...)  # Go 图片 Worker 测试
npm run test:api          # Go API 测试
npm run test:contract     # OpenAPI + 事件契约测试
npm run generate:contracts # 重新生成 TS/Go 契约类型
npm run build            # 构建 shared → backend → frontend
npm run test:acceptance  # Docker API 端到端回归
```

覆盖率门禁：语句/行/函数 ≥ 80%，分支 ≥ 70%，**统计范围仅限 `backend/jest.config.js` 与 `frontend/vitest.config.ts` 显式 include 的核心模块子集（后端 16 个模块、前端 5 个文件），不代表全仓覆盖率**——`order/chat/favorite/admin` 等 service 有部分用例但未纳入该阈值。

> 完整测试验收说明见 [docs/testing-acceptance.md](./docs/testing-acceptance.md)。

---

## CI/CD

**GitHub Actions** 配置位于 `.github/workflows/ci.yml`。

| 触发条件             | 说明                      |
| -------------------- | ------------------------- |
| `push` 到 `main`     | 代码合入主干时自动运行    |
| `push` 到 `codex/**` | AI 辅助开发分支同步检查   |
| `pull_request`       | PR 合并前必须通过所有检查 |

| Job                   | 执行内容                                                                |
| --------------------- | ----------------------------------------------------------------------- |
| `code-level-tests`    | lint → typecheck → test（单元/组件/集成）→ build，上传覆盖率制品        |
| `customer-regression` | 依赖前者通过，启动 Docker Compose 整栈，运行 API 回归测试，上传验收报告 |

---

## 数据库设计

基于 `backend/prisma/schema.prisma`，核心数据模型如下：

| 实体             | 说明                                                     |
| ---------------- | -------------------------------------------------------- |
| `User`           | 用户账号（学号、手机号、密码哈希、角色、启用状态）       |
| `UserProfile`    | 用户资料（头像、昵称、院系、年级、信用分、简介）         |
| `Product`        | 商品（标题、描述、价格、原价、分类、状态、浏览量）       |
| `ProductImage`   | 商品图片（支持多图，含排序）                             |
| `Category`       | 商品分类                                                 |
| `Order`          | 订单（买家/卖家/商品关联、价格快照、线下交易地点和时间） |
| `ChatSession`    | 消息会话（买家+卖家+商品三元组唯一）                     |
| `ChatMessage`    | 消息记录（内容、类型、已读/撤回标记）                    |
| `Favorite`       | 收藏关系（用户×商品唯一约束）                            |
| `RefreshSession` | 刷新令牌会话（哈希存储、支持 Token 轮转与吊销）          |

---

## 后续规划

- 移动端响应式适配优化（当前以桌面端为主）
- 商品推荐算法与搜索结果排序优化
- 后台统计看板（交易量、活跃用户等可视化）
- 完善后台权限控制与操作日志
- 增加 Playwright E2E 浏览器端测试
- 补充带托管数据库和持久化对象存储的全栈生产部署方案

---

## 简历描述参考

> 以下描述适合直接用于简历项目经历栏，可根据实际情况微调。

基于 TypeScript Monorepo 构建校园二手交易平台，采用 React 18、Vite、Tailwind CSS、Express、Prisma 和 PostgreSQL 实现用户认证、商品发布与浏览、分类检索、订单管理、站内消息、收藏夹和后台管理等功能。通过 `packages/shared` 维护前后端共享 Zod Schema 与 TypeScript DTO，降低接口联调成本，并以 OpenAPI/JSON Schema 为契约源生成 TS/Go 类型与 CI 一致性校验；设计双 Token 认证机制（JWT 内存存储 + httpOnly 刷新 Cookie），支持无感 Token 刷新，并基于 Redis 实现认证接口限流与 access token `jti` 黑名单吊销；使用 Go + Redis Streams 实现异步图片压缩 Worker。使用 Jest、Vitest、Go test 和 Docker API 回归测试构建多层测试体系，并通过 GitHub Actions 自动化 lint、typecheck、test、build 全流程质量检查，支持 Docker Compose 一键部署。

---

## License

Copyright (c) 2026 **WangZhongWu**

本项目仅供**个人学习与作品集展示**使用。
完整许可条款见 [LICENSE](./LICENSE) 文件。
