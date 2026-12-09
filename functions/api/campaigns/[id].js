/**
 * GET /api/campaigns/:id —— 单个活动详情 + 实时数字（活动页数据源，公开）。
 * 附带业务员名单（code + name，供抢购页下拉与众筹归属显示），不含任何密码字段。
 */
import { CONFIG, json, findCampaign, imageUrl } from '../../_shared.js';
import { campaignStats } from '../../_stats.js';

export async function onRequestGet({ params, env }) {
  const campaign = findCampaign(params.id);
  if (!campaign) return json({ error: 'campaign_not_found' }, 404);

  const stats = await campaignStats(env, campaign);
  return json({
    campaign: {
      id: campaign.id,
      type: campaign.type,
      title: campaign.title,
      subtitle: campaign.subtitle || '',
      status: campaign.status,
      start_at: campaign.start_at || null,
      end_at: campaign.end_at || null,
      products: campaign.products.map((p) => ({
        id: p.id,
        name: p.name || p.id,
        image: imageUrl(p),
        moq: p.moq || 1,
        ...(campaign.type === 'crowdfund'
          ? { target: p.target, pledged: stats.totals[p.id] || 0 }
          : { total: stats.totals[p.id]?.total ?? p.stock ?? 0, remaining: stats.totals[p.id]?.remaining ?? p.stock ?? 0 }),
      })),
    },
    salespeople: CONFIG.salespeople.map((s) => ({ code: s.code, name: s.name })),
  });
}
