/**
 * GET /api/campaigns —— 活动列表（首页数据源，公开）。
 * 返回每个活动的基本信息 + 实时汇总（众筹：各型号已筹；抢购：各型号剩余）。
 */
import { CONFIG, json, imageUrl } from '../_shared.js';
import { campaignStats } from '../_stats.js';

export async function onRequestGet({ env }) {
  const campaigns = [];
  for (const c of CONFIG.campaigns) {
    const stats = await campaignStats(env, c);
    campaigns.push({
      id: c.id,
      type: c.type,
      title: c.title,
      subtitle: c.subtitle || '',
      status: c.status,
      start_at: c.start_at || null,
      end_at: c.end_at || null,
      products: c.products.map((p) => ({
        id: p.id,
        name: p.name || p.id,
        image: imageUrl(p),
        ...(c.type === 'crowdfund'
          ? { target: p.target, pledged: stats.totals[p.id] || 0 }
          : { total: stats.totals[p.id]?.total ?? p.stock ?? 0, remaining: stats.totals[p.id]?.remaining ?? p.stock ?? 0 }),
      })),
    });
  }
  return json({ campaigns });
}
