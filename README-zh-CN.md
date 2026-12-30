<div align="center">

# UniMart

**工程级校园二手交易平台 · Go / Rust / TypeScript 多语言全栈架构**

[![CI](https://github.com/Congmoow/UniMart/actions/workflows/ci.yml/badge.svg)](https://github.com/Congmoow/UniMart/actions/workflows/ci.yml)
[![Security](https://github.com/Congmoow/UniMart/actions/workflows/security.yml/badge.svg)](https://github.com/Congmoow/UniMart/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E.svg)](./LICENSE)

<p>
  <img src="https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white" alt="Go 1.26" />
  <img src="https://img.shields.io/badge/Rust-AVIF%2FWebP_Codec-B7410E?logo=rust&logoColor=white" alt="Rust Codec" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/TanStack_Query-v5-FF4154?logo=reactquery&logoColor=white" alt="TanStack Query v5" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white" alt="Redis 7" />
  <img src="https://img.shields.io/badge/Meilisearch-1.13-FF5CAA?logo=meilisearch&logoColor=white" alt="Meilisearch 1.13" />
  <img src="https://img.shields.io/badge/MinIO-S3-C72E49?logo=minio&logoColor=white" alt="MinIO" />
  <img src="https://img.shields.io/badge/OpenTelemetry-Grafana%2FPrometheus-F46800?logo=grafana&logoColor=white" alt="Observability" />
</p>

<p>
  <a href="#-界面与监控">效果展示</a> ·
  <a href="#-系统架构">系统架构</a> ·
  <a href="#-核心链路设计">核心链路</a> ·
  <a href="#-工程亮点与架构演进">工程亮点</a> ·
  <a href="#-压测基准与质量门禁">压测与验收</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="./README.md">English</a>
</p>

<br />

<a href="docs/images/HomePage.webp"><img src="docs/images/HomePage.webp" alt="校园街角搜索框、六类商品与最新发布" width="100%" /></a>

<p>截图使用虚构账号和演示商品，商品图片由 AI 生成。<a href="design-qa.md">查看界面验收记录</a></p>

</div>

---

## 项目定位

**UniMart** 是一个按生产级分布式架构标准打磨的校园二手交易平台。除了完整的发布、分面搜索、实时聊天、下单履约与后台治理业务闭环外，项目重点围绕**多语言微服务协同、并发一致性、纵深安全、契约驱动开发、全栈可观测性与自动化回归体系**进行工程落地。

| 核心维度              | 已落地并实测验证的能力                                                                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **多语言后端服务**    | Go 1.26 REST API（`chi` + `pgx`）、Go WebSocket 实时网关、Go 增量搜索同步器、Go Redis Streams 图片 Worker + **Rust** AVIF/WebP 编解码 sidecar（生产环境零 Node 运行时）           |
| **契约优先强类型**    | `contracts/openapi.yaml` + JSON Schema 2020-12 唯一事实源 → 自动生成 Go `contract.*` 结构体（零手写弱类型响应 Map）与 `@unimart/shared` TS/Zod 运行时校验                         |
| **并发安全与防线**    | `SELECT ... FOR UPDATE` 行锁防超卖（k6 8 并发实测**零超卖**）、30s 单次消费 WS Ticket + 封禁秒级断连、双 Token + Redis `jti` 黑名单、直传图片魔数/大小校验                        |
| **全链路可观测与 CI** | Prometheus RED + `pgxpool` + 运行时指标（4 抓取目标全绿）、12 面板 Grafana + OTel/Tempo + Loki；7 Job GitHub Actions CI（`-race`、PG16、Docker 验收、Playwright、k6）+ 安全流水线 |

---

<a name="-产品界面与可观测性展示"></a>

## 📸 界面与监控

[手机](#手机端)·[选购](#选购与收藏)·[发布](#发布与管理)·[交易](#消息与订单)·[账号](#账号与个人主页)·[后台](#管理后台)·[监控](#服务监控)

点击放大截图，展开各组查看其他页面。

### 手机端

首页、集市、我的订单和消息会话。

<p align="center">
  <a href="docs/images/campus/mobile-home.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-home.webp" width="48%" /><img src="docs/images/campus/mobile-home.webp" alt="手机首页的搜索和分类" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-market.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-market.webp" width="48%" /><img src="docs/images/campus/mobile-market.webp" alt="手机集市中的双列商品和筛选入口" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-orders.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-orders.webp" width="48%" /><img src="docs/images/campus/mobile-orders.webp" alt="手机订单列表和交接操作" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-chat.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-chat.webp" width="48%" /><img src="docs/images/campus/mobile-chat.webp" alt="手机聊天页的商品摘要和订单通知" width="23%" /></picture></a>
</p>

### 选购与收藏

用校区和价格缩小范围，点开商品查看照片、描述和卖家。收藏夹会标出已售商品。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>逛集市</strong><br />
      <a href="docs/images/ProductList.webp"><img src="docs/images/ProductList.webp" alt="按分类、校区和价格筛选闲置" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>商品详情</strong><br />
      <a href="docs/images/ProductDetailPage.webp"><img src="docs/images/ProductDetailPage.webp" alt="相机大图、标价、卖家和购买入口" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>展开查看搜索结果与我的收藏</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>搜索结果</strong><br />
      <a href="docs/images/SearchResultsPage.png"><img src="docs/images/SearchResultsPage.png" alt="“毕业”关键词下的四件在售商品" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>我的收藏</strong><br />
      <a href="docs/images/MyFavoritesPage.png"><img src="docs/images/MyFavoritesPage.png" alt="按可购状态整理收藏，标出已售商品" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### 发布与管理

添加封面、填写价格时可以同步预览。发布后按状态查找商品、编辑信息或重新上架。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>发布预览</strong><br />
      <a href="docs/images/PublishPage.png"><img src="docs/images/PublishPage.png" alt="填写二手教材的封面、描述、价格和校区，右侧同步预览" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>我的发布</strong><br />
      <a href="docs/images/MyProductsPage.png"><img src="docs/images/MyProductsPage.png" alt="按名称和在售、已预订、已售出状态管理商品" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>展开查看商品编辑和卖家主页</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>编辑商品</strong><br />
      <a href="docs/images/campus/edit-product.webp"><img src="docs/images/campus/edit-product.webp" alt="编辑商品照片、标题和售价" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>卖家主页</strong><br />
      <a href="docs/images/campus/seller.webp"><img src="docs/images/campus/seller.webp" alt="卖家简介、在售商品和联系入口" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### 消息与订单

在会话里约好时间地点，再到订单页核对交接进度。买家和卖家看到各自要做的下一步。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>消息会话</strong><br />
      <a href="docs/images/ChatPage.png"><img src="docs/images/ChatPage.png" alt="在会话中核对商品、约定交接并查看订单通知" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>我的订单</strong><br />
      <a href="docs/images/MyOrdersPage.png"><img src="docs/images/MyOrdersPage.png" alt="买卖角色、订单状态和确认收货入口" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>展开查看下单、交接与收货</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>确认订单</strong><br />
      <a href="docs/images/CheckoutPage.png"><img src="docs/images/CheckoutPage.png" alt="联系人、交接方式与当面应付金额" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>下单回执</strong><br />
      <a href="docs/images/OrderSuccessPage.png"><img src="docs/images/OrderSuccessPage.png" alt="核对订单号、商品和金额，联系卖家" width="100%" /></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>交接进度</strong><br />
      <a href="docs/images/OrderDetailPage.png"><img src="docs/images/OrderDetailPage.png" alt="订单进度、交接地点和反馈入口" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>确认收货</strong><br />
      <a href="docs/images/campus/receive.webp"><img src="docs/images/campus/receive.webp" alt="核对商品和价格，确认已经收到商品" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### 账号与个人主页

使用学号或手机号登录，从个人主页进入发布、订单、收藏和消息。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>登录</strong><br />
      <a href="docs/images/LoginPage.png"><img src="docs/images/LoginPage.png" alt="通过学号或手机号登录" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>个人主页</strong><br />
      <a href="docs/images/UserProfilePage.png"><img src="docs/images/UserProfilePage.png" alt="个人简介、校区与发布、订单、收藏和消息入口" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>展开查看注册账号与编辑资料</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>注册账号</strong><br />
      <a href="docs/images/campus/register.webp"><img src="docs/images/campus/register.webp" alt="填写学号和密码创建账号" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>编辑资料</strong><br />
      <a href="docs/images/campus/edit-profile.webp"><img src="docs/images/campus/edit-profile.webp" alt="修改头像、个人简介和校区" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### 管理后台

概览展示账号、商品与订单趋势。输入订单编号可以同时查找交易记录和相关反馈。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>数据概览</strong><br />
      <a href="docs/images/BackgroundManagement.png"><img src="docs/images/BackgroundManagement.png" alt="注册、商品、订单和近七天下单金额" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>订单管理</strong><br />
      <a href="docs/images/campus/admin-orders.webp"><img src="docs/images/campus/admin-orders.webp" alt="按订单编号同时查找订单和反馈" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>展开查看用户、商品、分类和订单反馈</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>用户管理</strong><br />
      <a href="docs/images/campus/admin-users.webp"><img src="docs/images/campus/admin-users.webp" alt="按学号查找账号，手机号默认遮挡" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>商品管理</strong><br />
      <a href="docs/images/campus/admin-products.webp"><img src="docs/images/campus/admin-products.webp" alt="核对商品图片和交易状态后管理商品" width="100%" /></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>分类管理</strong><br />
      <a href="docs/images/campus/admin-categories.webp"><img src="docs/images/campus/admin-categories.webp" alt="管理分类并查看每类商品数量" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>订单反馈</strong><br />
      <a href="docs/images/campus/feedback.webp"><img src="docs/images/campus/feedback.webp" alt="查看指定订单的反馈人、时间和原因" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

[手机弹窗、空页面与错误恢复](docs/images/campus/states.webp) · [404 页面](docs/images/campus/not-found.webp)

### 服务监控

Grafana 的 12 个面板覆盖 API、实时消息、图片处理和搜索同步四个服务。

<p align="center">
  <a href="docs/images/GrafanaObservability.png"><img src="docs/images/GrafanaObservability.png" alt="Grafana 服务监控面板" width="100%" /></a>
</p>

配置位于 [Grafana 自动配置目录](observability/grafana/provisioning/)。可查看 HTTP 请求量、错误率、P50/P95/P99 延迟、PostgreSQL 连接池、WebSocket 鉴权、图片任务积压和搜索同步情况。

---

## 🏗 系统架构

```mermaid
flowchart TB
  subgraph Client["浏览器客户端"]
    SPA["React 18 SPA<br/>Vite 5 · TypeScript · Tailwind<br/>TanStack Query v5 · Zod 4"]
  end

  subgraph Edge["接入层"]
    Nginx["nginx :80<br/>静态资源 + 反向代理<br/>/api · /uploads · /minio · /ws"]
  end

  subgraph Shared["共享契约与 Go Workspace"]
    Contracts["contracts/<br/>OpenAPI 3.0.3 · JSON Schema 2020-12"]
    Pkg["pkg/ (go.work)<br/>auth · metrics · objectstore · telemetry"]
  end

  subgraph Services["多语言后端服务（生产无 Node 运行时）"]
    API["Go API :8080<br/>chi · pgx · OrderService · /metrics"]
    RT["Go Realtime :8081<br/>WebSocket 网关 · /metrics"]
    Sync["Go Search-Sync :8083<br/>增量水位线 + 定期全量对账"]
    Worker["Go Image Worker :8082<br/>有界并发池 · XAUTOCLAIM · DLQ"]
    Codec["Rust Codec Sidecar<br/>ravif (AVIF) · webp"]
    Migrate["Go Migrator (一次性)<br/>版本化 SQL 迁移 + 校验和防篡改"]
  end

  subgraph Data["存储与消息中间件"]
    PG[("PostgreSQL 16<br/>行级锁 · 完整性约束")]
    Redis[("Redis 7<br/>限流 · jti 黑名单<br/>WS Ticket · Pub/Sub · Streams")]
    Meili[("Meilisearch 1.13<br/>拼写容错 · 分面检索")]
    MinIO[("MinIO (S3)<br/>原图 + AVIF/WebP 衍生图")]
  end

  subgraph Obs["可观测性平台"]
    Prom["Prometheus :9090<br/>4 抓取目标"]
    OTel["OTel Collector :4317/4318"]
    Tempo["Tempo :3200 (链路追踪)"]
    Loki["Loki :3100 (日志)"]
    Grafana["Grafana :3001<br/>12 面板看板"]
  end

  SPA --> Nginx
  Nginx -->|"/api/* · /uploads/*"| API
  Nginx -->|"/minio/*"| MinIO
  Nginx -->|"/ws?ticket=..."| RT

  API --> PG
  API --> Redis
  API --> Meili
  API --> MinIO

  RT -->|"GETDEL 票据 / PubSub / 封禁订阅"| Redis
  RT --> PG

  Sync -->|"updated_at 水位线"| PG
  Sync -->|"增量写入 / 过期清理"| Meili

  Redis -->|"XREADGROUP / XAUTOCLAIM"| Worker
  Worker --> Codec
  Worker --> MinIO

  Migrate --> PG

  Contracts -.->|"生成 TS + Go 类型"| SPA
  Contracts -.->|"生成 Go 结构体"| API
  Pkg -.-> API
  Pkg -.-> RT
  Pkg -.-> Worker

  Prom -->|"抓取 /metrics"| API
  Prom -->|"抓取 /metrics"| RT
  Prom -->|"抓取 /metrics"| Worker
  Prom -->|"抓取 /metrics"| Sync
  API -.->|"OTLP"| OTel
  RT -.->|"OTLP"| OTel
  Worker -.->|"OTLP"| OTel
  OTel --> Tempo
  Prom --> Grafana
  Tempo --> Grafana
  Loki --> Grafana
```

---

## 🔄 核心链路设计

### 1. 并发下单防超卖与搜索异步同步

在单件二手商品高并发抢购场景下，通过 PostgreSQL 事务行级锁保障零超卖，同时将搜索索引同步从写路径解耦。

```mermaid
sequenceDiagram
  autonumber
  participant B1 as 买家 A
  participant B2 as 买家 B（并发）
  participant API as Go API (OrderService)
  participant PG as PostgreSQL 16
  participant MS as Meilisearch

  par 并发提交订单
    B1->>API: POST /api/orders (productId=42)
    B2->>API: POST /api/orders (productId=42)
  end

  API->>PG: BEGIN + SELECT status FROM product WHERE id=42 FOR UPDATE
  Note over PG: 买家 A 获取行锁；<br/>买家 B 阻塞等待事务提交
  API->>PG: UPDATE product SET status='RESERVED' + INSERT orders (价格快照)
  PG-->>API: COMMIT (订单 #101)
  API-->>B1: 200 OK (强类型 contract.Order)
  API--)MS: 异步触发搜索同步（下架已预订商品）

  PG-->>API: 买家 B 读到 status='RESERVED'
  API-->>B2: 400 / 409 Conflict（商品已被预订或售出）
```

### 2. 短效单次 WebSocket Ticket 与封禁即时断连

避免将长期 Bearer JWT 暴露在 WebSocket URL 查询串或代理访问日志中，并在管理员封禁用户时立即切断其活跃长连接。

```mermaid
sequenceDiagram
  autonumber
  participant FE as 前端 (useChatSocket)
  participant API as Go API
  participant Redis as Redis 7
  participant RT as Go 实时网关

  FE->>API: POST /api/chat/ws-ticket { sessionId } (Bearer JWT)
  API->>Redis: SET ws:ticket:<rand> { userId, sessionId } EX 30
  API-->>FE: 200 { ticket, expiresIn: 30 }

  FE->>RT: WS Upgrade /ws?ticket=<rand>&sessionId=7
  RT->>Redis: GETDEL ws:ticket:<rand>（原子单次消费，重放即 401）
  RT->>Redis: 校验封禁状态 + SUBSCRIBE chat:session:7 & auth:revoke
  RT-->>FE: 101 Switching Protocols

  Note over API,RT: 管理员封禁用户 → API 写入 Redis 吊销态并广播 auth:revoke
  API->>Redis: PUBLISH auth:revoke { userId }
  Redis-->>RT: 推送吊销事件
  RT-->>FE: 主动关闭连接 (4001) 并累加 unimart_realtime_revoked_disconnects_total
```

### 3. MinIO 预签名直传与容错图片异步流水线

图片字节流不经过 API 服务内存，同时在完成确认阶段进行魔数与大小校验，并由 Go 并发池 + Rust 编解码侧车可靠生成 AVIF/WebP 衍生图。

```mermaid
sequenceDiagram
  autonumber
  participant FE as 浏览器
  participant API as Go API
  participant MinIO as MinIO (S3)
  participant Redis as Redis Streams
  participant Worker as Go Worker 并发池 (N=4)
  participant Rust as Rust Codec Sidecar

  FE->>API: POST /api/upload/presign
  API-->>FE: 预签名 PUT URL + objectKey
  FE->>MinIO: 直传原始文件（经 /minio 代理）
  FE->>API: POST /api/upload/complete { objectKey }
  API->>MinIO: Stat + 魔数嗅探（JPEG/PNG/WebP/GIF，≤10 MB）
  alt 伪装文件或超限
    API->>MinIO: DeleteObject（立即清理脏对象）
    API-->>FE: 400 Bad Request
  else 校验通过
    API->>Redis: XADD unimart:image:optimize（携带 OTel traceparent）
    API-->>FE: 200 { url }
  end

  loop 有界并发池 + 定时 XAUTOCLAIM PEL 故障恢复
    Worker->>Redis: XREADGROUP / XAUTOCLAIM 认领超时悬挂任务
    Worker->>MinIO: 拉取原图
    Worker->>Rust: 编码生成 AVIF + WebP
    alt 压缩后体积更小
      Worker->>MinIO: 上传优化图与 .avif / .webp
      Worker->>Redis: XACK
    else 超过最大重试次数 (3)
      Worker->>Redis: 写入死信成功后再 XACK
    end
  end
```

---

## 💡 工程亮点与架构演进

| 工程领域                     | 解决的真实痛点                                                                          | 落地实现与可验证收益                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **共享 `pkg/` 与 `go.work`** | 遥测、JWT 认证、MinIO 客户端在 3 个 Go 服务间重复维护                                   | 抽离统一 `pkg/` 模块（`auth`、`metrics`、`objectstore`、`telemetry`），移除 11 份重复源码；通过本地 `replace` 保持 Docker/CI 独立构建（`GOWORK=off`）                                                                                                                                                |
| **领域分层与强类型契约**     | 48 方法 God Interface、跨领域逻辑耦合在 Handler、手写 Map 响应                          | 将 `store.Store` 拆分为 7 个领域接口，提炼 `service.OrderService`，将全部 58 处 `map[string]interface{}` 响应重构为 OpenAPI 生成的 `contract.*` 结构体                                                                                                                                               |
| **性能治理与增量同步**       | 订单列表 N+1 查询、无界列表分页、全表周期扫描同步 Meilisearch                           | `hydrateOrders` 批量预加载 + SQL 状态过滤与有界分页（`limit`/`offset`/`beforeId`）；`search-sync` 升级为 `updated_at` 增量水位线同步 + 定期全量对账                                                                                                                                                  |
| **纵深安全加固**             | 伪装图片上传、伪造代理 IP 绕过限流、WS Token 泄露、封禁延迟生效                         | 上传魔数校验与脏文件自动清理、1 MB JSON 体积护栏、可信代理感知限流、封禁即时写入 Redis 吊销并踢出 WS、30s 单次 WS Ticket + 指数退避重连                                                                                                                                                              |
| **高可靠异步 Worker**        | 进程崩溃导致 Redis Stream PEL 悬挂消息、无界并发打满 CPU                                | 有界并发池（`IMAGE_WORKER_CONCURRENCY=4`）、定时 `XAUTOCLAIM` 恢复、只有死信写入成功才确认源消息、衍生图失败自动重试、`MAX_RETRIES=3`、优雅关闭排空与 `/health`/`metrics`                                                                                                                            |
| **前端架构与视觉体系重构**   | 手写 `useEffect` 缓存缺失、39 处阻塞 `alert`/`confirm`、各页视觉不统一、千行 Admin 文件 | 建立统一**校园蓝设计 Token 体系**（自定义 `BrandLogo`/SVG Favicon、共享 `Footer`、本地 WebP 校园插画与默认头像、内联 SVG 断图兜底、首页互动速卖卡片），接入 **TanStack Query v5**、全局 `ErrorBoundary` + 通知/确认总线（原生弹窗归零）、浅色极简 5 Tab `Admin` 与 `@unimart/shared` 运行时 Zod 校验 |

---

## 📊 压测基准与质量门禁

### 实时 k6 混合负载与并发防超卖压测（`perf/k6-mixed-workload.js`）

针对运行中的完整 Docker Compose 栈（经 nginx `BASE_URL=http://frontend/api`），8 个浏览/搜索并发 VU 与 8 个抢购同一件单库存商品的买家 VU 同时压测：

| 指标项                                    | 门禁阈值     | 实测结果                    | 状态 |
| ----------------------------------------- | ------------ | --------------------------- | :--: |
| 全部业务断言通过率                        | `100%`       | **490 / 490（100%）**       |  ✅  |
| 8 并发抢购单库存下单成功数                | `count == 1` | **1**                       |  ✅  |
| 8 并发抢购冲突拦截数                      | `count >= 1` | **7（零超卖）**             |  ✅  |
| 浏览与搜索延迟（`browse_latency_ms` P95） | `< 400 ms`   | **6.79 ms**（均值 3.26 ms） |  ✅  |
| 全请求 HTTP 延迟 P95（498 reqs）          | —            | **8.51 ms**                 |  ✅  |

### 五层自动化质量与安全门禁

| 门禁层级               | 工具链                                                      | 验证覆盖面                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Go 多模块（×4）**    | `gofmt` + `go vet` + `go test -race`                        | `pkg`、`api`（含 PostgreSQL 16 实库事务防超卖与迁移集成测试）、`realtime`、`worker`                                                                                |
| **Rust 编解码侧车**    | `cargo test --locked`                                       | AVIF（`ravif`）与 WebP（`webp`）编码管线及异常输入安全防护                                                                                                         |
| **前端单测与构建**     | ESLint + `tsc` + Vitest + Testing Library                   | `npm --workspace unimart-frontend run test:ci` 覆盖鉴权刷新、缓存隔离、分页、聊天、订单交互、后台与表单；覆盖率统计包含全部 `src/**/*.ts(x)`，核心文件仍保留原门槛 |
| **跨语言契约校验**     | `openapi-typescript` + `node --test` + Ajv                  | `npm run test:contract` 覆盖联系人快照、精确订单会话、反馈、分页、状态约束及 OpenAPI/JSON Schema/Go/TS/Zod 一致性                                                  |
| **整栈回归与安全扫描** | Docker Compose + Playwright + k6 + CodeQL/govulncheck/Trivy | Docker 验收覆盖迁移、活动订单保护、反馈与重启持久化；Playwright 覆盖换号隔离、订单会话、投诉和实时聊天；当前数量以报告为准                                         |

---

## 🛠 技术栈

| 层级          | 核心技术                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **前端**      | React 18、TypeScript 5、Vite 5、TanStack Query v5、React Router v7、Tailwind CSS 3、Framer Motion、Recharts、Axios      |
| **Go 后端**   | Go 1.26（`go.work`）、`chi` v5、`pgx` v5、`golang-jwt/jwt/v5`、`go-redis` v9、`minio-go` v7、`prometheus/client_golang` |
| **媒体编码**  | Rust（`ravif`、`webp`）独立侧车二进制，由 `image-worker` 调度                                                           |
| **存储检索**  | PostgreSQL 16（版本化 SQL 迁移 `0001`–`0004`）、Redis 7、Meilisearch 1.13、MinIO（S3 兼容）                             |
| **契约体系**  | OpenAPI 3.0.3、JSON Schema 2020-12、`packages/shared`（Zod 4 + 生成 TS DTO）、Go `contract`                             |
| **可观测性**  | Prometheus、Grafana 11（预置 12 面板看板）、OpenTelemetry Collector、Tempo、Loki                                        |
| **工程与 CI** | Docker Compose、nginx、GitHub Actions（7 CI Job + Security 流水线）、Vitest、Playwright、k6、Husky                      |

---

## 📁 目录结构

```text
UniMart/
├── go.work                     # Go 多模块工作区（pkg、api、realtime、worker）
├── pkg/                        # Go 共享模块：auth、metrics、objectstore、telemetry
├── api/                        # Go REST API、增量 search-sync、SQL 迁移器与 migrations/
├── realtime/                   # Go WebSocket 实时网关（单次 Ticket + Redis Pub/Sub）
├── worker/                     # Go Redis Streams 图片 Worker（并发池、XAUTOCLAIM、DLQ）
├── codec-rust/                 # Rust AVIF/WebP 编码侧车
├── contracts/                  # OpenAPI 3.0.3 与 Redis Streams 事件 JSON Schema 及契约测试
├── packages/shared/            # 共享 Zod Schema、DTO 与 OpenAPI 生成的 TS 类型
├── frontend/                   # React 18 + Vite SPA（校园蓝 UI 体系、TanStack Query、模块化 admin/、Vitest、nginx）
├── observability/              # Prometheus（4 目标）、Grafana 12 面板配置、Tempo、Loki、OTel
├── perf/                       # k6 冒烟与混合负载 / 并发防超卖压测脚本
├── e2e/                        # Playwright 浏览器与实时 WebSocket 端到端用例
├── scripts/                    # 契约代码生成、Docker 验收脚本、CI 辅助脚本
├── docs/                       # 部署文档、验收测试说明、界面与监控截图
└── .github/workflows/          # CI（7 Jobs）与 Security（CodeQL、npm audit、govulncheck、Trivy）
```

子模块文档：[frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md) · [contracts/README.md](./contracts/README.md) · [worker/README.md](./worker/README.md) · [docs/deployment.md](./docs/deployment.md) · [docs/testing-acceptance.md](./docs/testing-acceptance.md)

---

## 🚀 快速开始

### 方式一：Docker Compose 一键启动全栈（推荐）

一条命令拉起全部 15 个服务（nginx、Go API、Realtime WS、Search-Sync、Image Worker + Rust 编解码、PostgreSQL 16、Redis 7、Meilisearch、MinIO、Prometheus、Grafana、OTel Collector、Tempo、Loki）：

```bash
cp .env.docker.example .env
# 按需修改 .env 中的 POSTGRES_PASSWORD 与 JWT_SECRET

docker compose --env-file .env up -d --build
```

> **国内镜像加速提示**：若构建 Go 镜像时 `proxy.golang.org` 较慢，可附加 `--build-arg GOPROXY=https://goproxy.cn,direct`。

| 服务               | 访问地址              | 说明                                                     |
| ------------------ | --------------------- | -------------------------------------------------------- |
| **前端应用 (SPA)** | http://localhost      | nginx 托管前端并反代 `/api`、`/uploads`、`/ws`、`/minio` |
| **Go API**         | http://localhost:8080 | `/health`、`/metrics`（Prometheus RED + 连接池指标）     |
| **Grafana 看板**   | http://localhost:3001 | 默认 `admin` / `admin` → _UniMart Overview_（12 面板）   |
| **Prometheus**     | http://localhost:9090 | Targets 页面可实时确认 4 个 Go 服务抓取全绿              |
| **MinIO 控制台**   | http://localhost:9001 | 对象存储浏览器（`minioadmin` / `minioadmin`）            |

### 方式二：本地联调开发

```bash
# 1. 安装前端与共享包依赖
npm install

# 2. 启动 PostgreSQL 与 Redis
docker compose --env-file .env.docker.example up -d postgres redis

# 3. 执行版本化 SQL 迁移与幂等分类初始化
export DATABASE_URL="postgresql://unimart:unimart_dev_password@localhost:5432/unimart?sslmode=disable"
npm run db:migrate

# 4. 启动 Go API (:8080) 与 Vite 开发服务 (:5173)
npm run dev
```

### 常用验证命令

```bash
npm run test:ci            # Lint + TypeScript 检查 + 契约漂移检测 + 契约/前端单测 + 构建
npm run test:go            # 运行 pkg、api、realtime、worker 四个 Go 模块测试
npm run test:acceptance    # 整栈 Docker API、迁移保护与重启持久化验收
npm run test:e2e           # Playwright 浏览器与双端实时 WebSocket 测试
npm run perf:mixed         # k6 混合浏览搜索 + 并发抢购防超卖压测
```

浏览器、Docker 与 k6 验收请按照[验收测试说明](./docs/testing-acceptance.md)使用独立 Compose overlay，并显式设置验收入口地址，避免测试流量误连已有本地服务。

---

## 🗄 数据库设计

由 `api/cmd/migrate` 管理版本化 SQL 迁移，并通过 `schema_migrations` 记录与校验和防篡改：

- **`0001_baseline.sql`**：核心业务表（`user`、`user_profile`、`category`、`product`、`product_image`、`orders`、`chat_session`、`chat_message`、`favorite`、`refresh_session`）与针对列表筛选/排序路径设计的复合索引（`status + created_at`、`seller_id + created_at`、`status + price`）。
- **`0002_integrity_constraints.sql`**：软删除与 `ON DELETE RESTRICT` / `SET NULL` 外键完整性约束、正价格/状态合法性检查约束，兼容存量数据卷幂等升级。
- **`0003_order_integrity_and_contact_snapshot.sql`**：保存联系人、电话和备注快照，并为每个商品建立最多一笔 `PENDING` 或 `SHIPPED` 活动订单的部分唯一索引。发现存量重复活动订单时迁移会回滚，不会自动取消或选择订单，须先人工核对后重试。
- **`0004_order_reports.sql`**：新增订单反馈持久化表、订单和用户外键、长度约束及管理员分页索引。

下单时，订单、商品的 `RESERVED` 状态和首条 `SYSTEM` 聊天消息在同一个 PostgreSQL 事务中提交。消息写入失败会整体回滚。搜索索引返回旧商品时，公开搜索和联想会回查 PostgreSQL，避免已删除、已预订或已售商品继续展示。

---

## 📄 开源协议

本项目基于 **MIT License** 开源，完整条款见 [LICENSE](./LICENSE)。

Copyright (c) 2026 WangZhongWu
