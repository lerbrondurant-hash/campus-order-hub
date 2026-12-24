# Campus Order Hub · 校园点单与商品交易多端管理系统

软件工程与 UML 课程实践项目（整合 **Git 与远程仓库基础协作流程** 与 **前后端 + 数据库 + 多端实时互动** 要求）。

## 功能特点

- **前后端 + 数据库一体化**：基于 Node.js 22 原生 HTTP 与内置 `node:sqlite`，**零第三方依赖**，开箱即用。
- **买家端 (`/buyer.html`)**：商品搜索与分类筛选、实时库存、购物车加减数量、下单事务扣减库存、修改配送地址/备注、取消/删除订单、实时接收卖家状态更新。
- **卖家端 (`/seller.html`)**：SSE 实时新订单提醒与未读角标、一键接单/开始制作/完成/拒单、商品完整 CRUD（增删改查/上下架/调价/库存管理）、实时营业额统计。
- **多端实时联动**：通过 Server-Sent Events (`/api/events`) 实现买家下单 → 卖家实时弹窗提醒 → 卖家接单 → 买家实时状态更新，无需手动刷新页面。

## 目录结构

```text
campus-order-hub/
├── docs/
│   └── UML-and-API.md      # 用例图、时序图、ER 图与 REST API 文档
├── public/
│   ├── index.html          # 多端入口首页与统计看板
│   ├── buyer.html          # 买家端页面
│   ├── buyer.js            # 买家端交互逻辑
│   ├── seller.html         # 卖家端页面
│   ├── seller.js           # 卖家端交互逻辑
│   ├── api.js              # API 请求与 SSE 封装
│   └── styles.css          # 共享响应式样式
├── server/
│   ├── db.js               # SQLite 建表与演示数据初始化
│   └── index.js            # HTTP 静态服务、REST API 与 SSE 服务
├── package.json
└── README.md
```

## 快速启动（本地）

环境要求：**Node.js >= 22.5.0**（已内置 `node:sqlite`）。

```bash
git clone https://github.com/lerbrondurant-hash/campus-order-hub.git
cd campus-order-hub
npm start
```

启动后访问：

- 首页入口：`http://localhost:3000/`
- 买家端：`http://localhost:3000/buyer.html`
- 卖家端：`http://localhost:3000/seller.html`

> 支持通过环境变量配置端口与数据库路径：`PORT=8080 DB_PATH=./data/prod.db npm start`。

## 服务器部署与跨网络访问

1. **云服务器部署（推荐 Ubuntu + PM2 + Nginx）**
   ```bash
   # 启动服务（监听 0.0.0.0:3000）
   npm install -g pm2
   pm2 start server/index.js --name campus-order-hub
   pm2 save
   ```
   Nginx 反向代理需关闭 SSE 缓冲：
   ```nginx
   location / {
     proxy_pass http://127.0.0.1:3000;
     proxy_http_version 1.1;
     proxy_set_header Host $host;
     proxy_set_header Connection "";
     proxy_buffering off;
   }
   ```
2. **公网临时演示**：可使用 Cloudflare Tunnel / ngrok / cpolar 将本地 `3000` 端口映射到公网 URL，方便不同网络访问验收。

## Git 版本控制与回滚实践记录

本项目按模块化节奏分步提交，并完整演示了**错误提交 → 版本回滚**流程：

1. `Initial commit`：创建含 README 的公开仓库并克隆到本地
2. `chore: init project structure and SQLite database layer`：初始化工程结构与 SQLite 数据层
3. `feat(server): implement REST API and SSE real-time notifications`：完成后端 API 与实时推送
4. `feat(ui): add shared design system, API helper, and portal page`：完成共享样式与首页入口
5. `feat(buyer): implement buyer catalog, cart, and order tracking`：完成买家端完整功能
6. `feat(seller): implement seller order alerts and product CRUD`：完成卖家端与商品管理
7. `fix(order): simplify order total calculation`（`470df32`）：故意引入计价漏乘数量的错误提交
8. `Revert "fix(order): simplify order total calculation"`（`0831ca6`）：使用 `git revert` 安全回滚并恢复正确计价
9. `docs: add UML diagrams, API docs, and deployment guide`：补充 UML 设计图、接口与部署文档
