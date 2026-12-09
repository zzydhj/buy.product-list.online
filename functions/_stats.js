/**
 * 实时数字聚合（众筹已筹合计 / 抢购库存余量），campaigns 列表与详情两个路由共用。
 *
 * 众筹口径：pledges.items 是 JSON 串，SQL 无法直接 SUM，取该活动全部记录后在 JS 层累加。
 * 数据量预期为老客户级别（单活动几百条），全量拉取可接受；量大后再迁 D1 json_each。
 */

/** 众筹：{ [productId]: 已筹合计 } */
export async function crowdfundTotals(env, campaignId) {
  const { results } = await env.DB.prepare('SELECT items FROM pledges WHERE campaign_id = ?1')
    .bind(campaignId)
    .all();
  const totals = {};
  for (const row of results || []) {
    let items;
    try {
      items = JSON.parse(row.items);
    } catch {
      continue; // 坏行跳过，不让单条脏数据打挂整页
    }
    for (const [pid, qty] of Object.entries(items)) {
      if (Number.isInteger(qty) && qty > 0) totals[pid] = (totals[pid] || 0) + qty;
    }
  }
  return totals;
}

/** 抢购：{ [productId]: { total, remaining } }；stock 未 seed 的行由调用方回退 config 值 */
export async function flashsaleStock(env, campaignId) {
  const { results } = await env.DB.prepare('SELECT product_id, total, remaining FROM stock WHERE campaign_id = ?1')
    .bind(campaignId)
    .all();
  const totals = {};
  for (const row of results || []) {
    totals[row.product_id] = { total: row.total, remaining: row.remaining };
  }
  return totals;
}

/** 按活动类型分发，返回 { totals }（结构见上两个函数） */
export async function campaignStats(env, campaign) {
  if (campaign.type === 'crowdfund') {
    return { totals: await crowdfundTotals(env, campaign.id) };
  }
  return { totals: await flashsaleStock(env, campaign.id) };
}
