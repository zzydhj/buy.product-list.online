/**
 * POST /api/pledge —— 众筹提交。
 * body: { campaign, email, ref?, items: { [productId]: qty } }
 *
 * 规则：
 *  - 按 (campaign, email) upsert：重复提交覆盖数量，ref 保持首次归属（ON CONFLICT 不更新 ref）。
 *  - ref 必须是 salespeople 名单中的 code；允许为空（客户直接访问），记为空串。
 *  - items 的型号必须在活动清单内，数量为正整数且 <= target * 2（防手滑输错）。
 */
import { json, findCampaign, findSalesperson, isPositiveInt, rateLimit } from '../_shared.js';
import { crowdfundTotals } from '../_stats.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!rateLimit(ip, 20)) return json({ error: 'too_many_requests' }, 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const campaign = findCampaign(body.campaign);
  if (!campaign || campaign.type !== 'crowdfund') return json({ error: 'campaign_not_found' }, 404);
  if (campaign.status !== 'active') return json({ error: 'campaign_not_active' }, 403);

  const email = String(body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: 'invalid_email' }, 400);

  const ref = String(body.ref || '').trim();
  if (ref && !findSalesperson(ref)) return json({ error: 'unknown_ref' }, 400);

  const items = body.items;
  if (!items || typeof items !== 'object' || Array.isArray(items)) return json({ error: 'invalid_items' }, 400);
  const cleaned = {};
  for (const [pid, qty] of Object.entries(items)) {
    const product = campaign.products.find((p) => p.id === pid);
    if (!product) return json({ error: `unknown_product:${pid}` }, 400);
    if (!isPositiveInt(qty)) return json({ error: `invalid_qty:${pid}` }, 400);
    if (qty > product.target * 2) return json({ error: `qty_too_large:${pid}` }, 400);
    cleaned[pid] = qty;
  }
  if (!Object.keys(cleaned).length) return json({ error: 'empty_items' }, 400);

  // upsert：冲突时只覆盖 items 与 updated_at，ref 保持首次写入值（首次归属锁定）
  await env.DB.prepare(
    `INSERT INTO pledges (campaign_id, email, ref, items)
     VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(campaign_id, email) DO UPDATE SET
       items = excluded.items,
       updated_at = datetime('now')`
  )
    .bind(campaign.id, email, ref, JSON.stringify(cleaned))
    .run();

  const totals = await crowdfundTotals(env, campaign.id);
  return json({ ok: true, totals });
}
