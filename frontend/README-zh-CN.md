# UniMart — 前端

> 基于 React 18 + Vite + TypeScript + Tailwind CSS 的校园二手交易平台前端 SPA。

**语言 / Language：** 简体中文 | [English](./README.md)

返回根目录：[README-zh-CN.md](../README-zh-CN.md)

---

## 目录

- [技术栈](#技术栈)
- [目录结构](#目录结构)
- [环境变量](#环境变量)
- [开发命令](#开发命令)
- [测试](#测试)
- [构建与部署](#构建与部署)
- [页面与功能概览](#页面与功能概览)
- [Docker](#docker)

---

## 技术栈

| 类别   | 技术                                                        |
| ------ | ----------------------------------------------------------- |
| 框架   | React 18、React Router v6                                   |
| 构建   | Vite 5、TypeScript 5                                        |
| 样式   | Tailwind CSS 3、tailwind-merge、clsx                        |
| HTTP   | Axios                                                       |
| 动画   | Framer Motion、CSS 纸飞机动效                               |
| 图表   | Recharts                                                    |
| 图标   | Lucide React、Icon Park React                               |
| 表情   | emoji-mart                                                  |
| 滑块   | rc-slider                                                   |
| 测试   | Vitest、@testing-library/react、@testing-library/user-event |
| 共享层 | `@unimart/shared`（Zod Schema + DTO 类型）                  |

---

## 目录结构

```text
frontend/
├─ src/
│  ├─ api/               # Axios 请求封装
│  ├─ assets/            # 静态资源（图片、动画）
│  ├─ components/        # 可复用 UI 组件
│  ├─ hooks/             # 自定义 React Hooks
│  ├─ lib/               # 工具函数与辅助逻辑
│  ├─ pages/             # 路由页面组件
│  ├─ styles/            # 导航、表单、商品、交易、账号和聊天样式
│  ├─ market.css         # 共享样式入口
│  ├─ test/              # 测试辅助（setup 等）
│  ├─ App.tsx            # 路由根组件
│  ├─ main.tsx           # 应用入口
│  └─ index.css          # 全局样式
├─ public/               # 公共静态文件
├─ nginx/
│  └─ default.conf       # Docker 生产环境 nginx 配置
├─ Dockerfile            # 多阶段构建镜像
├─ vite.config.ts        # Vite 配置（含本地代理）
├─ vitest.config.ts      # Vitest 测试配置
├─ tailwind.config.js    # Tailwind 主题配置
├─ tsconfig.json         # TypeScript 配置
└─ package.json
```

---

## 环境变量

复制示例文件：

```bash
cp .env.example .env
```

| 变量           | 必填 | 默认值 | 说明                                                            |
| -------------- | ---- | ------ | --------------------------------------------------------------- |
| `VITE_API_URL` | 否   | （空） | 后端 API 地址；本地通过 Vite 代理访问 `/api` 时可留空或保持默认 |

> **注意：** 以 `VITE_` 开头的变量才会被 Vite 注入到客户端代码。不要在 `.env` 中存放任何服务端密钥。

---

## 开发命令

在 `frontend/` 目录下（或在根目录通过 `--workspace` 执行）：

```bash
# 启动开发服务器（含热更新，自动代理 /api 到 localhost:3000）
npm run dev

# TypeScript 类型检查
npm run typecheck

# ESLint 静态分析
npm run lint

# 预览生产构建结果
npm run preview
```

也可在根目录统一执行：

```bash
npm --workspace unimart-frontend run dev
```

本地开发地址：`http://localhost:5173`

---

## 测试

### 运行测试

```bash
# 单次执行
npm test

# 监听模式（文件变动自动重跑）
npm run test:watch

# 带覆盖率
npm run test:coverage

# CI 模式（生成覆盖率报告 + JUnit XML）
npm run test:ci
```

### 测试范围

| 目录                        | 覆盖内容           |
| --------------------------- | ------------------ |
| `src/components/__tests__/` | UI 组件渲染与交互  |
| `src/pages/__tests__/`      | 页面级集成行为     |
| `src/lib/__tests__/`        | 工具函数与辅助逻辑 |
| `src/api/__tests__/`        | API 请求函数       |

### 覆盖率门禁

- 语句/行/函数：≥ 80%
- 分支：≥ 70%
- 范围：入口、商品卡片、分类组件、用户展示工具等核心模块

### 报告产物

| 产物          | 路径                                       |
| ------------- | ------------------------------------------ |
| 覆盖率 HTML   | `frontend/coverage/index.html`             |
| LCOV          | `frontend/coverage/lcov.info`              |
| Cobertura XML | `frontend/coverage/cobertura-coverage.xml` |
| JUnit XML     | `frontend/reports/frontend-junit.xml`      |

---

## 构建与部署

### 生产构建

```bash
npm run build
```

构建产物输出至 `frontend/dist/`，为纯静态资源，可部署到任何静态托管服务。

> 构建前会自动触发 `@unimart/shared` 的编译（`prebuild` 钩子）。

### 本地预览构建结果

```bash
npm run preview
```

---

## 页面与功能概览

[浏览全站图集](../README-zh-CN.md#-界面与监控) · [查看界面验收记录](../design-qa.md)

发布、收藏、订单和聊天需要登录。登录后返回原页面并保留查询参数。

| 路由                       | 界面与功能                                                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                        | [首页](../docs/images/HomePage.webp)<br />校园街角首页，搜索、分类、校区筛选和快捷发布                                                                      |
| `/market`                  | [逛集市](../docs/images/ProductList.webp)<br />图文和列表视图，分类、价格、校区与排序                                                                       |
| `/search?q=…`              | [搜索结果](../docs/images/SearchResultsPage.png)<br />搜索联想、结果统计及分页                                                                              |
| `/product/:id`             | [商品详情](../docs/images/ProductDetailPage.webp)<br />商品相册、卖家、收藏、咨询及购买                                                                     |
| `/login`                   | [登录](../docs/images/LoginPage.png) · [注册账号](../docs/images/campus/register.webp)<br />登录、注册与找回密码说明，和登录弹窗共用表单                    |
| `/user/:id`                | [个人主页](../docs/images/UserProfilePage.png) · [卖家主页](../docs/images/campus/seller.webp)<br />在售及已售商品，本人可编辑资料，访客可选商品咨询        |
| `/publish`                 | [发布预览](../docs/images/PublishPage.png) · [编辑商品](../docs/images/campus/edit-product.webp)<br />登录后发布，支持标签页草稿、上传重试和封面预览        |
| `/my-products`             | [我的发布](../docs/images/MyProductsPage.png)<br />管理本人发布，查找已载入的商品并编辑                                                                     |
| `/my-favorites`            | [我的收藏](../docs/images/MyFavoritesPage.png)<br />区分可购买和暂不可买，支持撤销取消收藏                                                                  |
| `/my-orders`               | [我的订单](../docs/images/MyOrdersPage.png)<br />买入、卖出和订单状态筛选                                                                                   |
| `/checkout/:id`            | [确认订单](../docs/images/CheckoutPage.png)<br />核对商品、联系方式、交接和当面付款金额                                                                     |
| `/order-success?orderId=…` | [下单回执](../docs/images/OrderSuccessPage.png)<br />核对订单回执，联系卖家或查看详情                                                                       |
| `/order/:id`               | [交接进度](../docs/images/OrderDetailPage.png) · [确认收货](../docs/images/campus/receive.webp)<br />交易进度、交接确认和订单反馈                           |
| `/chat?sessionId=…`        | [消息会话](../docs/images/ChatPage.png)<br />会话选择、实时消息、图片和表情                                                                                 |
| `/admin`                   | [数据概览](../docs/images/BackgroundManagement.png) · [订单管理](../docs/images/campus/admin-orders.webp)<br />管理员专用的数据概览、用户、商品、订单与分类 |
| `*`                        | [页面不存在](../docs/images/campus/not-found.webp)<br />未匹配地址的返回入口                                                                                |

---

## Docker

前端生产镜像使用多阶段构建：

1. **构建阶段**：Node.js 环境下执行 `npm run build`，输出静态资源
2. **服务阶段**：nginx 提供静态文件服务，并反向代理 `/api` 和 `/uploads` 到后端

nginx 配置位于 `nginx/default.conf`，对外暴露端口 `80`。

Docker 构建（通常通过根目录 compose 执行）：

```bash
docker compose up --build -d
```

> 前端访问地址：`http://localhost`
