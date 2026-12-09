/**
 * GET /api/admin/entries —— 老板管理页数据源（需 x-admin-password 请求头）。
 * 查询参数：campaign（可选，按活动过滤）。
 * 返回：众筹明细 + 抢购流水 + 库存现状 + 业务员码表 + 活动目标/库存配置，
 * 汇总矩阵由前端计算（API 只给原始明细，保持职责单一）。
 */
import { CONFIG, json, sha256Hex } from '../../_shared.js';

export async function onRequestGet({ request, env }) {
  const password = request.headers.get('x-admin-password') || '';
  if (!password || (await sha256Hex(password)) !== CONFIG.owner.passwordSha256) {
    return json({ error: 'invalid_credentials' }, 401);
  }

  const url = new URL(request.url);
  const campaignFilter = url.searchParams.get('campaign');

  const bindCampaign = (stmt) => (campaignFilter ? stmt.bind(campaignFilter) : stmt);

  const pledges = await bindCampaign(
    env.DB.prepare(
      `SELECT id, campaign_id, email, ref, items, created_at, updated_at FROM pledges
       ${campaignFilter ? 'WHERE campaign_id = ?1' : ''} ORDER BY id DESC`
    )
  ).all();

  const orders = await bindCampaign(
    env.DB.prepare(
      `SELECT id, campaign_id, product_id, qty, salesperson, created_at FROM orders
       ${campaignFilter ? 'WHERE campaign_id = ?1' : ''} ORDER BY id DESC`
    )
  ).all();

  const stock = await bindCampaign(
    env.DB.prepare(
      `SELECT campaign_id, product_id, total, remaining FROM stock
       ${campaignFilter ? 'WHERE campaign_id = ?1' : ''}`
    )
  ).all();

  return json({
    pledges: pledges.results || [],
    orders: orders.results || [],
    stock: stock.results || [],
    salespeople: CONFIG.salespeople.map((s) => ({ code: s.code, name: s.name })),
    campaigns: CONFIG.campaigns.map((c) => ({
      id: c.id,
      type: c.type,
      title: c.title,
      status: c.status,
      products: c.products.map((p) => ({
        id: p.id,
        name: p.name || p.id,
        ...(c.type === 'crowdfund' ? { target: p.target } : { stock: p.stock }),
      })),
    })),
  });
}
