const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'campus_order.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '饮品',
      price REAL NOT NULL CHECK (price >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      description TEXT DEFAULT '',
      available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      buyer_name TEXT NOT NULL,
      buyer_phone TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      remark TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'preparing', 'completed', 'cancelled')),
      total_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      subtotal REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_role TEXT NOT NULL DEFAULT 'seller',
      order_id INTEGER,
      order_no TEXT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    );
  `);
}

function seedIfEmpty() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM products').get();
  if (count > 0) return;

  const insertProduct = db.prepare(`
    INSERT INTO products (name, category, price, stock, description, available)
    VALUES (?, ?, ?, ?, ?, 1)
  `);

  const sampleProducts = [
    ['杨枝甘露', '饮品', 14.0, 50, '新鲜芒果搭配西柚粒，冰爽解腻'],
    ['生椰拿铁', '饮品', 12.0, 60, '醇香浓缩咖啡融合厚椰乳，校园人气款'],
    ['黑椒鸡排饭', '主食', 18.0, 40, '现炸酥脆鸡排配秘制黑椒汁与时蔬'],
    ['番茄肥牛面', '主食', 20.0, 35, '慢熬浓汤番茄搭配嫩滑肥牛卷'],
    ['奥尔良鸡翅(4只)', '小吃', 15.0, 45, '烤箱现烤，外焦里嫩'],
    ['抹茶千层蛋糕', '甜点', 16.0, 25, '宇治抹茶奶油层层叠叠，口感细腻'],
    ['草莓冰沙杯', '饮品', 13.0, 40, '鲜草莓现打冰沙，酸甜清爽'],
    ['黄金脆皮薯条', '小吃', 9.0, 80, '现炸金黄薯条，配番茄酱']
  ];

  for (const item of sampleProducts) {
    insertProduct.run(...item);
  }
}

initSchema();
seedIfEmpty();

module.exports = { db, DB_PATH };
