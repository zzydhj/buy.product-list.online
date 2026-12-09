/**
 * Functions 共享模块（下划线开头，Pages Functions 不会将其作为路由）。
 * 职责：配置读取、统一 JSON 响应、SHA-256 哈希、活动/业务员查找、图片 URL 推导、简易频率限制。
 */
import CONFIG from '../data/config.json';

export { CONFIG };

/** 统一 JSON 响应 */
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** SHA-256（hex），与 tools/hash.mjs 同一算法；workerd 提供 Web Crypto */
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function findCampaign(id) {
  return CONFIG.campaigns.find((c) => c.id === id) || null;
}

export function findSalesperson(code) {
  return CONFIG.salespeople.find((s) => s.code === code) || null;
}

/** 找到指定类型当前进行中的活动；同期多个时取 config 顺序第一个（主推的放前面） */
export function findActiveCampaignByType(type) {
  return CONFIG.campaigns.find((c) => c.type === type && c.status === 'active') || null;
}

/**
 * 短入口重定向：/flash 与 /crowd 跳到当前进行中的对应类型活动，
 * ref 归属参数原样透传；无进行中活动时退回首页。
 * 用 302（临时）：活动会换，短链接是永久的，不能被缓存死。
 */
export function redirectToActiveCampaign(request, type) {
  const url = new URL(request.url);
  const campaign = findActiveCampaignByType(type);
  // 用干净 URL /campaign：CF Pages 会把 /campaign.html 301 到 /campaign，直接用干净 URL 免多一跳
  const target = new URL(campaign ? '/campaign' : '/', url);
  if (campaign) target.searchParams.set('id', campaign.id);
  const ref = url.searchParams.get('ref');
  if (ref) target.searchParams.set('ref', ref);
  return Response.redirect(target.toString(), 302);
}

/** 产品图 URL：config 里显式给了 image 就用，否则按主站图床约定推导 */
export function imageUrl(p) {
  return p.image || `https://hande.zzydhj.com/hande/${encodeURIComponent(p.id)}.jpg`;
}

/**
 * 简易内存频率限制：同一 IP 在窗口期内最多 limit 次。
 * 局限：workerd 每个 isolate 独立计数且会随回收重置，只防误用/轻量滥用，
 * 不是严格限流（老客户 + 密码场景足够；需要强限流时再接 Turnstile）。
 */
const hits = new Map();
export function rateLimit(ip, limit = 30, windowMs = 60_000) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  // 防 Map 无限增长：超过 5000 个 key 时清掉过期条目
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    }
  }
  return arr.length <= limit;
}

/** 校验正整数（数量字段统一入口） */
export function isPositiveInt(v) {
  return Number.isInteger(v) && v > 0;
}
