let products = [];
let cart = new Map(); // productId -> quantity

const productGrid = document.getElementById('product-grid');
const cartItemsEl = document.getElementById('cart-items');
const cartTotalEl = document.getElementById('cart-total');
const orderListEl = document.getElementById('order-list');
const searchInput = document.getElementById('search-input');
const categorySelect = document.getElementById('category-select');
const orderForm = document.getElementById('order-form');
const submitBtn = document.getElementById('btn-submit-order');

async function loadProducts() {
  const params = new URLSearchParams({ available: '1' });
  const q = searchInput.value.trim();
  const category = categorySelect.value;
  if (q) params.set('q', q);
  if (category && category !== '全部') params.set('category', category);

  try {
    products = await apiRequest(`/api/products?${params.toString()}`);
    renderProducts();
    renderCart();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderProducts() {
  if (products.length === 0) {
    productGrid.innerHTML = '<div class="empty-state">没有找到匹配的商品</div>';
    return;
  }

  productGrid.innerHTML = products
    .map((p) => {
      const disabled = p.stock <= 0 ? 'disabled' : '';
      return `
        <article class="product-card">
          <div>
            <div class="product-meta">
              <span>${escapeHtml(p.category)}</span>
              <span>库存 ${p.stock}</span>
            </div>
            <h3 style="margin: 6px 0 4px; font-size: 16px;">${escapeHtml(p.name)}</h3>
            <p style="margin: 0; font-size: 13px; color: var(--text-muted);">${escapeHtml(p.description || '新鲜现做')}</p>
          </div>
          <div style="display: flex; align-items: center; justify-content: space-between; margin-top: 6px;">
            <span class="price">${formatPrice(p.price)}</span>
            <button class="btn btn-primary btn-sm" type="button" data-add-id="${p.id}" ${disabled}>
              ${p.stock > 0 ? '加入购物车' : '已售罄'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  productGrid.querySelectorAll('[data-add-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-add-id'));
      const product = products.find((item) => item.id === id);
      if (!product) return;
      const current = cart.get(id) || 0;
      if (current >= product.stock) {
        showToast(`「${product.name}」库存不足`, 'error');
        return;
      }
      cart.set(id, current + 1);
      renderCart();
      showToast(`已添加「${product.name}」`, 'success');
    });
  });
}

function renderCart() {
  const entries = [];
  let total = 0;

  for (const [id, qty] of cart.entries()) {
    const product = products.find((p) => p.id === id);
    if (!product || qty <= 0) {
      cart.delete(id);
      continue;
    }
    const subtotal = product.price * qty;
    total += subtotal;
    entries.push({ product, qty, subtotal });
  }

  cartTotalEl.textContent = formatPrice(total);

  if (entries.length === 0) {
    cartItemsEl.innerHTML = '<div class="empty-state" style="padding: 14px;">购物车为空</div>';
    return;
  }

  cartItemsEl.innerHTML = entries
    .map(
      ({ product, qty, subtotal }) => `
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; border-bottom: 1px dashed var(--border);">
          <div>
            <div style="font-weight: 600; font-size: 14px;">${escapeHtml(product.name)}</div>
            <div style="font-size: 12px; color: var(--text-muted);">${formatPrice(product.price)} × ${qty} = ${formatPrice(subtotal)}</div>
          </div>
          <div class="qty-controls">
            <button class="btn btn-ghost btn-sm" type="button" data-dec-id="${product.id}">-</button>
            <span>${qty}</span>
            <button class="btn btn-ghost btn-sm" type="button" data-inc-id="${product.id}">+</button>
          </div>
        </div>
      `
    )
    .join('');

  cartItemsEl.querySelectorAll('[data-dec-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-dec-id'));
      const next = (cart.get(id) || 0) - 1;
      if (next <= 0) cart.delete(id);
      else cart.set(id, next);
      renderCart();
    });
  });

  cartItemsEl.querySelectorAll('[data-inc-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-inc-id'));
      const product = products.find((p) => p.id === id);
      const next = (cart.get(id) || 0) + 1;
      if (product && next > product.stock) {
        showToast(`「${product.name}」最多可选 ${product.stock} 件`, 'error');
        return;
      }
      cart.set(id, next);
      renderCart();
    });
  });
}

async function loadOrders() {
  try {
    const orders = await apiRequest('/api/orders');
    renderOrders(orders);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderOrders(orders) {
  if (orders.length === 0) {
    orderListEl.innerHTML = '<div class="empty-state">暂无订单，快去右侧提交第一笔订单吧</div>';
    return;
  }

  orderListEl.innerHTML = orders
    .map((order) => {
      const itemsText = order.items
        .map((item) => `${escapeHtml(item.product_name)} × ${item.quantity}`)
        .join('、');
      const canEdit = ['pending', 'accepted'].includes(order.status);
      const canCancel = ['pending', 'accepted', 'preparing'].includes(order.status);
      const canDelete = ['pending', 'cancelled', 'completed'].includes(order.status);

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
            收货人：${escapeHtml(order.buyer_name)}（${escapeHtml(order.buyer_phone)}） · 地址：${escapeHtml(order.delivery_address)}
            ${order.remark ? `<br/>备注：${escapeHtml(order.remark)}` : ''}
            <br/>下单时间：${escapeHtml(order.created_at)}
          </div>
          <div class="order-actions">
            ${canEdit ? `<button class="btn btn-ghost btn-sm" type="button" data-edit-order="${order.id}" data-addr="${escapeHtml(order.delivery_address)}" data-remark="${escapeHtml(order.remark)}">修改地址/备注</button>` : ''}
            ${canCancel ? `<button class="btn btn-ghost btn-sm" type="button" data-cancel-order="${order.id}">取消订单</button>` : ''}
            ${canDelete ? `<button class="btn btn-danger btn-sm" type="button" data-delete-order="${order.id}">删除记录</button>` : ''}
          </div>
        </article>
      `;
    })
    .join('');

  orderListEl.querySelectorAll('[data-edit-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-edit-order');
      const nextAddr = prompt('请输入新的配送地址：', btn.getAttribute('data-addr') || '');
      if (nextAddr === null) return;
      const nextRemark = prompt('请输入新的备注（可留空）：', btn.getAttribute('data-remark') || '');
      if (nextRemark === null) return;
      try {
        await apiRequest(`/api/orders/${id}`, {
          method: 'PATCH',
          body: { delivery_address: nextAddr, remark: nextRemark }
        });
        showToast('订单信息已更新并通知卖家', 'success');
        loadOrders();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  orderListEl.querySelectorAll('[data-cancel-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-cancel-order');
      if (!confirm('确定取消该订单吗？取消后商品库存将自动退回。')) return;
      try {
        await apiRequest(`/api/orders/${id}/status`, {
          method: 'PATCH',
          body: { status: 'cancelled' }
        });
        showToast('订单已取消', 'success');
        loadOrders();
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  orderListEl.querySelectorAll('[data-delete-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-delete-order');
      if (!confirm('确定删除这条订单记录吗？')) return;
      try {
        await apiRequest(`/api/orders/${id}`, { method: 'DELETE' });
        showToast('订单已删除', 'success');
        loadOrders();
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

orderForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (cart.size === 0) {
    showToast('请先向购物车添加商品', 'error');
    return;
  }

  const items = Array.from(cart.entries()).map(([product_id, quantity]) => ({
    product_id,
    quantity
  }));

  submitBtn.disabled = true;
  try {
    const order = await apiRequest('/api/orders', {
      method: 'POST',
      body: {
        buyer_name: document.getElementById('buyer-name').value,
        buyer_phone: document.getElementById('buyer-phone').value,
        delivery_address: document.getElementById('delivery-address').value,
        remark: document.getElementById('order-remark').value,
        items
      }
    });
    cart.clear();
    document.getElementById('order-remark').value = '';
    showToast(`下单成功！订单号 #${order.order_no}，已实时推送给卖家`, 'success');
    loadProducts();
    loadOrders();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
  }
});

searchInput.addEventListener('input', loadProducts);
categorySelect.addEventListener('change', loadProducts);
document.getElementById('btn-refresh-products').addEventListener('click', loadProducts);
document.getElementById('btn-refresh-orders').addEventListener('click', loadOrders);

loadProducts();
loadOrders();

connectEvents(
  {
    'order:updated': (order) => {
      showToast(`订单 #${order.order_no} 状态已更新为「${ORDER_STATUS_TEXT[order.status]}」`);
      loadOrders();
    },
    'order:created': () => loadOrders(),
    'order:deleted': () => loadOrders(),
    'product:changed': () => loadProducts()
  },
  document.getElementById('live-dot')
);
