const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { db } = require('./db');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// Connected SSE clients for real-time buyer <-> seller interaction
const sseClients = new Set();

function broadcastEvent(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function generateOrderNo() {
  const now = new Date();
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
  const rand = Math.floor(100 + Math.random() * 900);
  return `CO${stamp}${rand}`;
}

function getOrderWithItems(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
    .all(orderId);
  return { ...order, items };
}

function listOrders(statusFilter) {
  let orders;
  if (statusFilter && statusFilter !== 'all') {
    orders = db
      .prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC')
      .all(statusFilter);
  } else {
    orders = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  }
  const stmtItems = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
  return orders.map((order) => ({ ...order, items: stmtItems.all(order.id) }));
}

function createNotification({ targetRole = 'seller', orderId = null, orderNo = null, title, content }) {
  const result = db
    .prepare(
      `INSERT INTO notifications (target_role, order_id, order_no, title, content)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(targetRole, orderId, orderNo, title, content);
  const notification = db
    .prepare('SELECT * FROM notifications WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  broadcastEvent('notification:created', notification);
  return notification;
}

function calculateOrderTotal(items) {
  // Intentional bug for Git rollback practice: forgot to multiply by item.quantity
  return Number(
    items.reduce((sum, item) => sum + Number(item.unit_price), 0).toFixed(2)
  );
}

const VALID_STATUS_TRANSITIONS = {
  pending: ['accepted', 'cancelled'],
  accepted: ['preparing', 'completed', 'cancelled'],
  preparing: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

const STATUS_LABELS = {
  pending: '待接单',
  accepted: '已接单',
  preparing: '制作中',
  completed: '已完成',
  cancelled: '已取消'
};

function serveStaticFile(reqPath, res) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const safePath = path.normalize(normalized).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  });
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  // Health check
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { status: 'ok', timestamp: new Date().toISOString() });
  }

  // Real-time SSE stream
  if (method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('event: connected\ndata: {"ok":true}\n\n');
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
    return;
  }

  // Dashboard stats
  if (method === 'GET' && pathname === '/api/stats') {
    const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
    const orderStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total_orders,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_orders,
          SUM(CASE WHEN status IN ('accepted', 'preparing') THEN 1 ELSE 0 END) AS active_orders,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_orders,
          ROUND(COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0), 2) AS revenue
        FROM orders
      `)
      .get();
    const unreadCount = db
      .prepare("SELECT COUNT(*) AS count FROM notifications WHERE target_role = 'seller' AND is_read = 0")
      .get().count;
    return sendJson(res, 200, { productCount, ...orderStats, unreadCount });
  }

  // Products CRUD
  if (method === 'GET' && pathname === '/api/products') {
    const keyword = (url.searchParams.get('q') || '').trim();
    const category = (url.searchParams.get('category') || '').trim();
    const onlyAvailable = url.searchParams.get('available') === '1';

    const clauses = [];
    const params = [];
    if (keyword) {
      clauses.push('(name LIKE ? OR description LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`);
    }
    if (category && category !== '全部') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (onlyAvailable) {
      clauses.push('available = 1');
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM products ${whereSql} ORDER BY id DESC`).all(...params);
    return sendJson(res, 200, rows);
  }

  if (method === 'POST' && pathname === '/api/products') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const category = String(body.category || '饮品').trim() || '饮品';
    const price = Number(body.price);
    const stock = Number(body.stock ?? 0);
    const description = String(body.description || '').trim();
    const available = body.available === false || body.available === 0 ? 0 : 1;

    if (!name) return sendJson(res, 400, { error: '商品名称不能为空' });
    if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: '价格必须为非负数' });
    if (!Number.isInteger(stock) || stock < 0) return sendJson(res, 400, { error: '库存必须为非负整数' });

    const result = db
      .prepare(
        `INSERT INTO products (name, category, price, stock, description, available)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name, category, Number(price.toFixed(2)), stock, description, available);
    const product = db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get(Number(result.lastInsertRowid));
    broadcastEvent('product:changed', { action: 'created', product });
    return sendJson(res, 201, product);
  }

  const productMatch = pathname.match(/^\/api\/products\/(\d+)$/);
  if (productMatch) {
    const productId = Number(productMatch[1]);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!existing) return sendJson(res, 404, { error: '商品不存在' });

    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const name = body.name !== undefined ? String(body.name).trim() : existing.name;
      const category = body.category !== undefined ? String(body.category).trim() : existing.category;
      const price = body.price !== undefined ? Number(body.price) : existing.price;
      const stock = body.stock !== undefined ? Number(body.stock) : existing.stock;
      const description =
        body.description !== undefined ? String(body.description).trim() : existing.description;
      const available =
        body.available !== undefined ? (body.available ? 1 : 0) : existing.available;

      if (!name) return sendJson(res, 400, { error: '商品名称不能为空' });
      if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: '价格必须为非负数' });
      if (!Number.isInteger(stock) || stock < 0) return sendJson(res, 400, { error: '库存必须为非负整数' });

      db.prepare(
        `UPDATE products
         SET name = ?, category = ?, price = ?, stock = ?, description = ?, available = ?,
             updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(name, category, Number(price.toFixed(2)), stock, description, available, productId);

      const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      broadcastEvent('product:changed', { action: 'updated', product: updated });
      return sendJson(res, 200, updated);
    }

    if (method === 'DELETE') {
      const usedInOrder = db
        .prepare('SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?')
        .get(productId).count;
      if (usedInOrder > 0) {
        return sendJson(res, 409, { error: '该商品已存在历史订单记录，请改为下架操作' });
      }
      db.prepare('DELETE FROM products WHERE id = ?').run(productId);
      broadcastEvent('product:changed', { action: 'deleted', productId });
      return sendJson(res, 200, { deleted: true, id: productId });
    }
  }

  // Orders CRUD
  if (method === 'GET' && pathname === '/api/orders') {
    const statusFilter = (url.searchParams.get('status') || '').trim();
    return sendJson(res, 200, listOrders(statusFilter));
  }

  if (method === 'POST' && pathname === '/api/orders') {
    const body = await readJsonBody(req);
    const buyerName = String(body.buyer_name || '').trim();
    const buyerPhone = String(body.buyer_phone || '').trim();
    const deliveryAddress = String(body.delivery_address || '').trim();
    const remark = String(body.remark || '').trim();
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (!buyerName || !buyerPhone || !deliveryAddress) {
      return sendJson(res, 400, { error: '请填写收货人姓名、联系电话和配送地址' });
    }
    if (rawItems.length === 0) {
      return sendJson(res, 400, { error: '订单商品不能为空' });
    }

    const orderItems = [];
    for (const item of rawItems) {
      const productId = Number(item.product_id);
      const quantity = Number(item.quantity);
      if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity <= 0) {
        return sendJson(res, 400, { error: '商品 ID 或数量不合法' });
      }
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product || !product.available) {
        return sendJson(res, 400, { error: `商品 #${productId} 不存在或已下架` });
      }
      if (product.stock < quantity) {
        return sendJson(res, 400, { error: `商品「${product.name}」库存不足（剩余 ${product.stock}）` });
      }
      orderItems.push({
        product_id: product.id,
        product_name: product.name,
        unit_price: product.price,
        quantity,
        subtotal: Number((product.price * quantity).toFixed(2))
      });
    }

    const totalAmount = calculateOrderTotal(orderItems);
    const orderNo = generateOrderNo();

    db.exec('BEGIN TRANSACTION');
    let orderId;
    try {
      const insertOrder = db
        .prepare(
          `INSERT INTO orders (order_no, buyer_name, buyer_phone, delivery_address, remark, status, total_amount)
           VALUES (?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(orderNo, buyerName, buyerPhone, deliveryAddress, remark, totalAmount);
      orderId = Number(insertOrder.lastInsertRowid);

      const insertItem = db.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const deductStock = db.prepare(
        `UPDATE products
         SET stock = stock - ?, updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      );

      for (const item of orderItems) {
        insertItem.run(
          orderId,
          item.product_id,
          item.product_name,
          item.unit_price,
          item.quantity,
          item.subtotal
        );
        deductStock.run(item.quantity, item.product_id);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const createdOrder = getOrderWithItems(orderId);
    const summary = orderItems.map((i) => `${i.product_name}×${i.quantity}`).join('、');

    createNotification({
      targetRole: 'seller',
      orderId,
      orderNo,
      title: `新订单提醒 #${orderNo}`,
      content: `${buyerName}（${deliveryAddress}）下单：${summary}，合计 ¥${totalAmount.toFixed(2)}`
    });
    broadcastEvent('order:created', createdOrder);
    broadcastEvent('product:changed', { action: 'stock_updated' });

    return sendJson(res, 201, createdOrder);
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/(\d+)\/status$/);
  if (method === 'PATCH' && orderStatusMatch) {
    const orderId = Number(orderStatusMatch[1]);
    const existing = getOrderWithItems(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在' });

    const body = await readJsonBody(req);
    const nextStatus = String(body.status || '').trim();
    const allowed = VALID_STATUS_TRANSITIONS[existing.status] || [];
    if (!allowed.includes(nextStatus)) {
      return sendJson(res, 400, {
        error: `订单当前为「${STATUS_LABELS[existing.status]}」，无法变更为「${STATUS_LABELS[nextStatus] || nextStatus}」`
      });
    }

    db.exec('BEGIN TRANSACTION');
    try {
      db.prepare(
        `UPDATE orders SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(nextStatus, orderId);

      if (nextStatus === 'cancelled') {
        const restoreStock = db.prepare(
          `UPDATE products SET stock = stock + ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
        );
        for (const item of existing.items) {
          restoreStock.run(item.quantity, item.product_id);
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = getOrderWithItems(orderId);
    createNotification({
      targetRole: nextStatus === 'cancelled' ? 'seller' : 'buyer',
      orderId,
      orderNo: existing.order_no,
      title: `订单状态更新 #${existing.order_no}`,
      content: `订单状态已更新为「${STATUS_LABELS[nextStatus]}」`
    });
    broadcastEvent('order:updated', updated);
    if (nextStatus === 'cancelled') {
      broadcastEvent('product:changed', { action: 'stock_updated' });
    }
    return sendJson(res, 200, updated);
  }

  const orderMatch = pathname.match(/^\/api\/orders\/(\d+)$/);
  if (orderMatch) {
    const orderId = Number(orderMatch[1]);
    const existing = getOrderWithItems(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在' });

    if (method === 'GET') {
      return sendJson(res, 200, existing);
    }

    if (method === 'PATCH') {
      if (!['pending', 'accepted'].includes(existing.status)) {
        return sendJson(res, 400, { error: '仅待接单或已接单状态允许修改配送信息与备注' });
      }
      const body = await readJsonBody(req);
      const deliveryAddress =
        body.delivery_address !== undefined
          ? String(body.delivery_address).trim()
          : existing.delivery_address;
      const remark = body.remark !== undefined ? String(body.remark).trim() : existing.remark;
      if (!deliveryAddress) {
        return sendJson(res, 400, { error: '配送地址不能为空' });
      }

      db.prepare(
        `UPDATE orders
         SET delivery_address = ?, remark = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(deliveryAddress, remark, orderId);

      const updated = getOrderWithItems(orderId);
      createNotification({
        targetRole: 'seller',
        orderId,
        orderNo: existing.order_no,
        title: `订单信息修改 #${existing.order_no}`,
        content: `买家修改配送地址为「${deliveryAddress}」${remark ? `，备注：${remark}` : ''}`
      });
      broadcastEvent('order:updated', updated);
      return sendJson(res, 200, updated);
    }

    if (method === 'DELETE') {
      if (!['pending', 'cancelled', 'completed'].includes(existing.status)) {
        return sendJson(res, 400, { error: '进行中的订单请先取消后再删除' });
      }
      db.exec('BEGIN TRANSACTION');
      try {
        if (existing.status === 'pending') {
          const restoreStock = db.prepare(
            `UPDATE products SET stock = stock + ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
          );
          for (const item of existing.items) {
            restoreStock.run(item.quantity, item.product_id);
          }
        }
        db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      broadcastEvent('order:deleted', { id: orderId, order_no: existing.order_no });
      if (existing.status === 'pending') {
        broadcastEvent('product:changed', { action: 'stock_updated' });
      }
      return sendJson(res, 200, { deleted: true, id: orderId });
    }
  }

  // Notifications API
  if (method === 'GET' && pathname === '/api/notifications') {
    const role = (url.searchParams.get('role') || 'seller').trim();
    const rows = db
      .prepare('SELECT * FROM notifications WHERE target_role = ? ORDER BY id DESC LIMIT 50')
      .all(role);
    return sendJson(res, 200, rows);
  }

  if (method === 'PATCH' && pathname === '/api/notifications/read-all') {
    const role = (url.searchParams.get('role') || 'seller').trim();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE target_role = ?').run(role);
    return sendJson(res, 200, { ok: true });
  }

  const notifReadMatch = pathname.match(/^\/api\/notifications\/(\d+)\/read$/);
  if (method === 'PATCH' && notifReadMatch) {
    const notifId = Number(notifReadMatch[1]);
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(notifId);
    return sendJson(res, 200, { ok: true, id: notifId });
  }

  return sendJson(res, 404, { error: 'API endpoint not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    serveStaticFile(url.pathname, res);
  } catch (err) {
    console.error('[Server Error]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Internal Server Error' });
    }
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`campus-order-hub running at http://localhost:${PORT}`);
  });
}

module.exports = { server, calculateOrderTotal };
