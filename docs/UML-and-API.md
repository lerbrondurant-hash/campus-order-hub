# 系统 UML 设计与接口文档

## 1. 系统用例图（Use Case Diagram）

```mermaid
flowchart LR
    Buyer["买家 (Buyer)"]
    Seller["卖家 (Seller)"]

    subgraph System["Campus Order Hub 多端点单系统"]
        UC1(["浏览与筛选商品"])
        UC2(["加入购物车并下单"])
        UC3(["修改订单地址/备注"])
        UC4(["取消或删除订单"])
        UC5(["接收订单状态实时更新"])
        UC6(["接收新订单实时提醒"])
        UC7(["接单/制作/完成/拒单"])
        UC8(["商品增删改查与上下架"])
        UC9(["查看营收与订单统计"])
    end

    Buyer --> UC1
    Buyer --> UC2
    Buyer --> UC3
    Buyer --> UC4
    Buyer --> UC5

    Seller --> UC6
    Seller --> UC7
    Seller --> UC8
    Seller --> UC9
```

## 2. 买家下单与卖家实时接单时序图（Sequence Diagram）

```mermaid
sequenceDiagram
    actor B as 买家端 (buyer.html)
    participant API as 后端服务 (server/index.js)
    participant DB as SQLite 数据库
    actor S as 卖家端 (seller.html)

    S->>API: 建立 SSE 长连接 (/api/events)
    B->>API: 建立 SSE 长连接 (/api/events)
    B->>API: POST /api/orders (提交订单)
    API->>DB: BEGIN TRANSACTION
    API->>DB: 插入 orders & order_items
    API->>DB: 扣减 products 库存
    API->>DB: 插入 notifications (target_role=seller)
    API->>DB: COMMIT
    API-->>B: 201 Created (订单详情)
    API-->>S: SSE event: order:created & notification:created
    S->>API: PATCH /api/orders/:id/status (accepted)
    API->>DB: 更新订单状态并写入通知
    API-->>B: SSE event: order:updated (买家端实时刷新)
```

## 3. 数据库实体关系图（ER Diagram）

```mermaid
erDiagram
    PRODUCTS ||--o{ ORDER_ITEMS : "referenced by"
    ORDERS ||--|{ ORDER_ITEMS : "contains"
    ORDERS ||--o{ NOTIFICATIONS : "triggers"

    PRODUCTS {
        INTEGER id PK
        TEXT name
        TEXT category
        REAL price
        INTEGER stock
        TEXT description
        INTEGER available
        TEXT created_at
        TEXT updated_at
    }

    ORDERS {
        INTEGER id PK
        TEXT order_no UK
        TEXT buyer_name
        TEXT buyer_phone
        TEXT delivery_address
        TEXT remark
        TEXT status
        REAL total_amount
        TEXT created_at
        TEXT updated_at
    }

    ORDER_ITEMS {
        INTEGER id PK
        INTEGER order_id FK
        INTEGER product_id FK
        TEXT product_name
        REAL unit_price
        INTEGER quantity
        REAL subtotal
    }

    NOTIFICATIONS {
        INTEGER id PK
        TEXT target_role
        INTEGER order_id FK
        TEXT order_no
        TEXT title
        TEXT content
        INTEGER is_read
        TEXT created_at
    }
```

## 4. RESTful API 接口清单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/events` | SSE 实时事件流（买家端/卖家端联动） |
| `GET` | `/api/stats` | 商品、订单与营业额统计 |
| `GET` | `/api/products` | 查询商品（支持 `q`、`category`、`available=1`） |
| `POST` | `/api/products` | 新增商品 |
| `PUT` | `/api/products/:id` | 修改商品或上下架 |
| `DELETE` | `/api/products/:id` | 删除商品（已关联历史订单时提示改为下架） |
| `GET` | `/api/orders` | 查询订单列表（支持 `status` 筛选） |
| `POST` | `/api/orders` | 创建订单（事务扣减库存并推送卖家通知） |
| `GET` | `/api/orders/:id` | 获取单个订单详情 |
| `PATCH` | `/api/orders/:id` | 买家修改配送地址与备注 |
| `PATCH` | `/api/orders/:id/status` | 状态流转（`accepted` / `preparing` / `completed` / `cancelled`） |
| `DELETE` | `/api/orders/:id` | 删除待接单/已完成/已取消订单 |
| `GET` | `/api/notifications` | 获取通知列表（`role=seller`） |
| `PATCH` | `/api/notifications/:id/read` | 单条通知标记已读 |
| `PATCH` | `/api/notifications/read-all` | 全部通知标记已读 |
