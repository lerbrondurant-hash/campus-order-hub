const orderListEl = document.getElementById('seller-order-list');
const statusFilterEl = document.getElementById('order-status-filter');
const productTableBody = document.getElementById('product-table-body');
const notificationListEl = document.getElementById('notification-list');
const unreadBadge = document.getElementById('unread-badge');

const productForm = document.getElementById('product-form');
const productFormTitle = document.getElementById('product-form-title');
const productIdEl = document.getElementById('product-id');
const productNameEl = document.getElementById('product-name');
const productCategoryEl = document.getElementById('product-category');
const productPriceEl = document.getElementById('product-price');
const productStockEl = document.getElementById('product-stock');
const productDescEl = document.getElementById('product-desc');
const resetProductBtn = document.getElementById('btn-reset-product');

let cachedProducts = [];

// Tab switching
document.querySelectorAll('[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-orders').style.display = target === 'orders' ? 'block' : 'none';
    document.getElementById('tab-products').style.display = target === 'products' ? 'block' : 'none';
  });
});

async function loadStats() {
  try {
    const stats = await apiRequest('/api/stats');
    document.getElementById('stat-pending').textContent = stats.pending_orders ?? 0;
    document.getElementById('stat-active').textContent = stats.active_orders ?? 0;
    document.getElementById('stat-completed').textContent = stats.completed_orders ?? 0;
    document.getElementById('stat-revenue').textContent = formatPrice(stats.revenue);

    const unread = stats.unreadCount ?? 0;
    unreadBadge.textContent = unread;
    unreadBadge.style.display = unread > 0 ? 'inline-block' : 'none';
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadOrders() {
  const status = statusFilterEl.value;
  try {
    const orders = await apiRequest(`/api/orders?status=${encodeURIComponent(status)}`);
    renderOrders(orders);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderOrders(orders) {
  if (orders.length === 0) {
    orderListEl.innerHTML = '<div class="empty-state">当前筛选条件下暂无订单</div>';
    return;
  }

  orderListEl.innerHTML = orders
    .map((order) => {
      const itemsText = order.items
        .map((item) => `${escapeHtml(item.product_name)} × ${item.quantity}`)
        .join('、');

      const actions = [];
      if (order.status === 'pending') {
        actions.push(`<button class="btn btn-seller btn-sm" type="button" data-status-id="${order.id}" data-next="accepted">接单</button>`);
        actions.push(`<button class="btn btn-danger btn-sm" type="button" data-status-id="${order.id}" data-next="cancelled">拒单/取消</button>`);
      } else if (order.status === 'accepted') {
        actions.push(`<button class="btn btn-seller btn-sm" type="button" data-status-id="${order.id}" data-next="preparing">开始制作</button>`);
        actions.push(`<button class="btn btn-success btn-sm" type="button" data-status-id="${order.id}" data-next="completed">直接完成</button>`);
      } else if (order.status === 'preparing') {
        actions.push(`<button class="btn btn-success btn-sm" type="button" data-status-id="${order.id}" data-next="completed">完成订单</button>`);
      }

      return `
        <article class="order-card">
          <div class="order-head">
            <div>
              <strong>#${escapeHtml(order.order_no)}</strong>
              <span class="badge badge-${order.status}" style="margin-left: 8px;">${ORDER_STATUS_TEXT[order.status] || order.status}</span>
            </div>
            <span class="price" style="font-size: 16px;">${formatPrice(order.total_amount)}</span>
          </div>
          <div class="order-items">${itemsText}</div>
          <div class="order-meta">
            买家：${escapeHtml(order.buyer_name)}（${escapeHtml(order.buyer_phone)}） · 地址：${escapeHtml(order.delivery_address)}
            ${order.remark ? `<br/>备注：${escapeHtml(order.remark)}` : ''}
            <br/>时间：${escapeHtml(order.created_at)}
          </div>
          ${actions.length ? `<div class="order-actions">${actions.join('')}</div>` : ''}
        </article>
      `;
    })
    .join('');

  orderListEl.querySelectorAll('[data-status-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-status-id');
      const nextStatus = btn.getAttribute('data-next');
      try {
        await apiRequest(`/api/orders/${id}/status`, {
          method: 'PATCH',
          body: { status: nextStatus }
        });
        showToast(`订单已更新为「${ORDER_STATUS_TEXT[nextStatus]}」`, 'success');
        refreshAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

async function loadProducts() {
  try {
    cachedProducts = await apiRequest('/api/products');
    renderProducts(cachedProducts);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderProducts(list) {
  if (list.length === 0) {
    productTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">暂无商品，请先在上方新增</td></tr>';
    return;
  }

  productTableBody.innerHTML = list
    .map(
      (p) => `
        <tr>
          <td>
            <strong>${escapeHtml(p.name)}</strong>
            <div style="font-size: 12px; color: var(--text-muted);">${escapeHtml(p.description || '')}</div>
          </td>
          <td>${escapeHtml(p.category)}</td>
          <td>${formatPrice(p.price)}</td>
          <td>${p.stock}</td>
          <td>
            <span class="badge ${p.available ? 'badge-completed' : 'badge-cancelled'}">
              ${p.available ? '在售' : '已下架'}
            </span>
          </td>
          <td>
            <div style="display: flex; flex-wrap: wrap; gap: 6px;">
              <button class="btn btn-ghost btn-sm" type="button" data-edit-product="${p.id}">编辑</button>
              <button class="btn btn-ghost btn-sm" type="button" data-toggle-product="${p.id}" data-avail="${p.available ? 0 : 1}">
                ${p.available ? '下架' : '上架'}
              </button>
              <button class="btn btn-danger btn-sm" type="button" data-delete-product="${p.id}">删除</button>
            </div>
          </td>
        </tr>
      `
    )
    .join('');

  productTableBody.querySelectorAll('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-edit-product'));
      const p = cachedProducts.find((item) => item.id === id);
      if (!p) return;
      productIdEl.value = p.id;
      productNameEl.value = p.name;
      productCategoryEl.value = p.category;
      productPriceEl.value = p.price;
      productStockEl.value = p.stock;
      productDescEl.value = p.description || '';
      productFormTitle.textContent = `编辑商品 #${p.id}`;
      resetProductBtn.style.display = 'inline-flex';
      productNameEl.focus();
    });
  });

  productTableBody.querySelectorAll('[data-toggle-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-toggle-product');
      const available = Number(btn.getAttribute('data-avail'));
      try {
        await apiRequest(`/api/products/${id}`, {
          method: 'PUT',
          body: { available: Boolean(available) }
        });
        showToast(available ? '商品已上架' : '商品已下架', 'success');
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  productTableBody.querySelectorAll('[data-delete-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-delete-product');
      if (!confirm('确定删除该商品吗？')) return;
      try {
        await apiRequest(`/api/products/${id}`, { method: 'DELETE' });
        showToast('商品已删除', 'success');
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function resetProductForm() {
  productIdEl.value = '';
  productForm.reset();
  productFormTitle.textContent = '新增商品';
  resetProductBtn.style.display = 'none';
}

resetProductBtn.addEventListener('click', resetProductForm);

productForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = productIdEl.value;
  const payload = {
    name: productNameEl.value.trim(),
    category: productCategoryEl.value,
    price: Number(productPriceEl.value),
    stock: Number(productStockEl.value),
    description: productDescEl.value.trim()
  };

  try {
    if (id) {
      await apiRequest(`/api/products/${id}`, { method: 'PUT', body: payload });
      showToast('商品信息已更新', 'success');
    } else {
      await apiRequest('/api/products', { method: 'POST', body: payload });
      showToast('新商品已上架', 'success');
    }
    resetProductForm();
    loadProducts();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

async function loadNotifications() {
  try {
    const rows = await apiRequest('/api/notifications?role=seller');
    if (rows.length === 0) {
      notificationListEl.innerHTML = '<div class="empty-state" style="padding: 16px;">暂无消息提醒</div>';
      return;
    }

    notificationListEl.innerHTML = rows
      .map(
        (n) => `
          <div class="notif-item ${n.is_read ? 'read' : ''}" data-notif-id="${n.id}" style="cursor: pointer;">
            <div style="font-weight: 600; margin-bottom: 2px;">${escapeHtml(n.title)}</div>
            <div>${escapeHtml(n.content)}</div>
            <div style="font-size: 11px; margin-top: 4px; opacity: 0.75;">${escapeHtml(n.created_at)}</div>
          </div>
        `
      )
      .join('');

    notificationListEl.querySelectorAll('[data-notif-id]').forEach((el) => {
      el.addEventListener('click', async () => {
        const id = el.getAttribute('data-notif-id');
        await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
        loadNotifications();
        loadStats();
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.getElementById('btn-read-all').addEventListener('click', async () => {
  await apiRequest('/api/notifications/read-all?role=seller', { method: 'PATCH' });
  loadNotifications();
  loadStats();
});

statusFilterEl.addEventListener('change', loadOrders);
document.getElementById('btn-refresh-orders').addEventListener('click', refreshAll);

function refreshAll() {
  loadStats();
  loadOrders();
  loadProducts();
  loadNotifications();
}

refreshAll();

connectEvents(
  {
    'order:created': (order) => {
      showToast(`收到新订单 #${order.order_no}（¥${Number(order.total_amount).toFixed(2)}）`, 'success');
      refreshAll();
    },
    'order:updated': () => refreshAll(),
    'order:deleted': () => refreshAll(),
    'product:changed': () => loadProducts(),
    'notification:created': (n) => {
      if (n.target_role === 'seller') {
        loadNotifications();
        loadStats();
      }
    }
  },
  document.getElementById('live-dot')
);
