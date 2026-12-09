-- D1 建表脚本（执行方式见 README：本地 --local / 远端 --remote）
-- 三张表职责单一：pledges 众筹提交（可更新）、orders 抢购流水（只增不改）、stock 抢购库存（原子扣减）。

CREATE TABLE IF NOT EXISTS pledges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL,
  email TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',        -- 业务员码；空串 = 客户直接访问（无归属）
  items TEXT NOT NULL,                 -- JSON: {"HY080-D":500,"HY081-D":200}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT,
  UNIQUE(campaign_id, email)           -- 按邮箱去重；冲突时只更新 items，ref 保持首次归属
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  salesperson TEXT NOT NULL,           -- 业务员码（密码校验通过后写入）
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock (
  campaign_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  total INTEGER NOT NULL,
  remaining INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, product_id)
);

-- 产品媒体（多图/视频）：按型号全局挂载，同一型号跨活动共用；
-- 资源本体存图床，这里只存 URL。主图（config 推导）永远排第一，本表是追加的角度图/细节图/视频。
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'image',   -- image | video
  url TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,      -- 小号在前
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, url)
);

CREATE INDEX IF NOT EXISTS idx_pledges_campaign ON pledges(campaign_id);
CREATE INDEX IF NOT EXISTS idx_orders_campaign ON orders(campaign_id, product_id);
CREATE INDEX IF NOT EXISTS idx_media_product ON media(product_id, sort, id);
