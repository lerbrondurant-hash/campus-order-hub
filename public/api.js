const ORDER_STATUS_TEXT = {
  pending: '待接单',
  accepted: '已接单',
  preparing: '制作中',
  completed: '已完成',
  cancelled: '已取消'
};

async function apiRequest(url, options = {}) {
  const init = {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  };
  if (init.body && typeof init.body !== 'string') {
    init.body = JSON.stringify(init.body);
  }
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `请求失败 (${response.status})`);
  }
  return data;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatPrice(value) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

function connectEvents(handlers, statusEl) {
  const source = new EventSource('/api/events');

  source.addEventListener('connected', () => {
    if (statusEl) {
      statusEl.classList.add('connected');
      statusEl.title = '实时同步已连接';
    }
  });

  source.onerror = () => {
    if (statusEl) {
      statusEl.classList.remove('connected');
      statusEl.title = '连接断开，正在重连...';
    }
  };

  for (const [eventName, fn] of Object.entries(handlers)) {
    source.addEventListener(eventName, (event) => {
      try {
        fn(JSON.parse(event.data));
      } catch (err) {
        console.error('SSE parse error:', err);
      }
    });
  }

  return source;
}
