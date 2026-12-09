/**
 * POST /api/order —— 限时抢购下单（业务员代客户提交）。
 * body: { campaign, product, qty, salesperson, password }
 *
 * 规则：
 *  - 密码即身份：sha256(password) 必须匹配该业务员码的哈希；不匹配统一报
 *    "invalid_credentials"，不区分是名字错还是密码错（避免枚举）。
 *  - 防超卖：UPDATE ... WHERE remaining >= qty 原子扣减；changes=0 时返回 409 + 当前剩余。
 *  - 扣减与写流水用 D1 batch 保证同批执行，不会出现扣了库存没流水。
 */
import { json, findCampaign, findSalesperson, isPositiveInt, rateLimit, sha256Hex } from '../_shared.js';

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!rateLimit(ip, 30)) return json({ error: 'too_many_requests' }, 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const campaign = findCampaign(body.campaign);
  if (!campaign || campaign.type !== 'flashsale') return json({ error: 'campaign_not_found' }, 404);
  if (campaign.status !== 'active') return json({ error: 'campaign_not_active' }, 403);

  const person = findSalesperson(String(body.salesperson || ''));
  const password = String(body.password || '');
  if (!person || !password || (await sha256Hex(password)) !== person.passwordSha256) {
    return json({ error: 'invalid_credentials' }, 401);
  }

  const product = campaign.products.find((p) => p.id === body.product);
  if (!product) return json({ error: 'unknown_product' }, 400);

  const qty = body.qty;
  if (!isPositiveInt(qty)) return json({ error: 'invalid_qty' }, 400);
  if (product.moq && qty < product.moq) return json({ error: 'below_moq', moq: product.moq }, 400);

  // 条件插入 + 原子扣减，同一 batch（同一事务）：两条语句带同一个库存守卫条件，
  // 库存足够时双双命中；不足时双双 0 行——不会出现「扣了库存没流水」或「没扣库存却有流水」。
  // 注意不能用无条件 INSERT 进 batch：batch 只是事务不是条件执行，UPDATE 0 行不会阻止 INSERT。
  const record = env.DB.prepare(
    `INSERT INTO orders (campaign_id, product_id, qty, salesperson)
     SELECT ?1, ?2, ?3, ?4
     WHERE (SELECT remaining FROM stock WHERE campaign_id = ?1 AND product_id = ?2) >= ?3`
  ).bind(campaign.id, product.id, qty, person.code);
  const deduct = env.DB.prepare(
    `UPDATE stock SET remaining = remaining - ?1
     WHERE campaign_id = ?2 AND product_id = ?3 AND remaining >= ?1`
  ).bind(qty, campaign.id, product.id);

  const results = await env.DB.batch([record, deduct]);
  if (!results[1]?.meta?.changes) {
    // 扣减未命中：库存不足，或 stock 行未初始化
    const row = await env.DB.prepare(
      'SELECT remaining FROM stock WHERE campaign_id = ?1 AND product_id = ?2'
    ).bind(campaign.id, product.id).first();
    if (!row) return json({ error: 'stock_not_initialized' }, 500);
    return json({ error: 'insufficient_stock', remaining: row.remaining }, 409);
  }

  const after = await env.DB.prepare(
    'SELECT remaining FROM stock WHERE campaign_id = ?1 AND product_id = ?2'
  ).bind(campaign.id, product.id).first();
  return json({ ok: true, remaining: after?.remaining ?? 0 });
}
