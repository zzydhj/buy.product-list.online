/**
 * seed 脚本：读 data/config.json，生成 tools/seed.sql（建表 + 抢购库存初始化）。
 *
 * 用法（仓库根目录）：
 *   node tools/seed.mjs                          # 生成 tools/seed.sql
 *   npx wrangler d1 execute crowd-db --local  --file=tools/seed.sql   # 本地库
 *   npx wrangler d1 execute crowd-db --remote --file=tools/seed.sql   # 云端库（需 wrangler login）
 *
 * 幂等性：建表用 IF NOT EXISTS，库存用 ON CONFLICT DO NOTHING——
 * 重复执行不会重置已售库存。要给已有活动改库存总量时，手动 UPDATE stock 而不是重跑 seed。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'config.json'), 'utf8'));
const schema = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const lines = [
  '-- 由 tools/seed.mjs 生成，勿手改；重新生成：node tools/seed.mjs',
  schema.trim(),
  '',
  '-- 抢购活动库存初始化（幂等：已存在的行不会被重置）',
];

let stockRows = 0;
for (const c of config.campaigns) {
  if (c.type !== 'flashsale') continue;
  for (const p of c.products) {
    if (!Number.isInteger(p.stock) || p.stock < 0) {
      console.error(`[!!] 活动 ${c.id} 的 ${p.id} 缺少合法 stock 数值`);
      process.exit(1);
    }
    lines.push(
      `INSERT INTO stock (campaign_id, product_id, total, remaining) VALUES (${q(c.id)}, ${q(p.id)}, ${p.stock}, ${p.stock}) ON CONFLICT(campaign_id, product_id) DO NOTHING;`
    );
    stockRows++;
  }
}

fs.writeFileSync(path.join(ROOT, 'tools', 'seed.sql'), lines.join('\n') + '\n', 'utf8');
console.log(`[ok] tools/seed.sql 已生成（库存行 ${stockRows} 条）`);
