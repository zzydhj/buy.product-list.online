/**
 * 产品媒体管理（老板密码，x-admin-password 请求头）。
 * GET    /api/admin/media[?product=xxx]  媒体列表（全部或按型号）
 * POST   /api/admin/media                添加 { product, kind: image|video, url, sort? }
 * DELETE /api/admin/media?id=123         删除
 *
 * 资源本体存图床（与产品主图同一套流程，视频 mp4 同样可放），这里只存 URL。
 * 媒体按型号全局挂载：添加一次，所有含该型号的活动页轮播都生效。
 */
import { CONFIG, json, sha256Hex, rateLimit } from '../../_shared.js';

async function isOwner(request) {
  const password = request.headers.get('x-admin-password') || '';
  return !!password && (await sha256Hex(password)) === CONFIG.owner.passwordSha256;
}

/** config 里所有活动出现过的产品 id（防止手滑写错型号挂出孤儿媒体） */
function knownProductIds() {
  return new Set(CONFIG.campaigns.flatMap((c) => c.products.map((p) => p.id)));
}

const URL_RE = /^https?:\/\/[^\s]+$/i;

export async function onRequestGet({ request, env }) {
  if (!(await isOwner(request))) return json({ error: 'invalid_credentials' }, 401);
  const url = new URL(request.url);
  const product = url.searchParams.get('product');
  const stmt = product
    ? env.DB.prepare('SELECT id, product_id, kind, url, sort, created_at FROM media WHERE product_id = ?1 ORDER BY sort, id').bind(product)
    : env.DB.prepare('SELECT id, product_id, kind, url, sort, created_at FROM media ORDER BY product_id, sort, id');
  const { results } = await stmt.all();
  return json({ media: results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!(await isOwner(request))) return json({ error: 'invalid_credentials' }, 401);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!rateLimit(ip, 30)) return json({ error: 'too_many_requests' }, 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const product = String(body.product || '').trim();
  const kind = String(body.kind || 'image').trim();
  const urlStr = String(body.url || '').trim();
  const sort = Number.isInteger(body.sort) ? body.sort : 0;

  if (!knownProductIds().has(product)) return json({ error: 'unknown_product' }, 400);
  if (kind !== 'image' && kind !== 'video') return json({ error: 'invalid_kind' }, 400);
  if (!URL_RE.test(urlStr) || urlStr.length > 2048) return json({ error: 'invalid_url' }, 400);
  // 视频仅支持 mp4（浏览器原生 <video> 全兼容）；图片限常见 web 格式
  if (kind === 'video' && !/\.mp4(\?|#|$)/i.test(urlStr)) return json({ error: 'video_must_be_mp4' }, 400);
  if (kind === 'image' && !/\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(urlStr)) return json({ error: 'unsupported_image_type' }, 400);

  try {
    await env.DB.prepare(
      'INSERT INTO media (product_id, kind, url, sort) VALUES (?1, ?2, ?3, ?4)'
    ).bind(product, kind, urlStr, sort).run();
  } catch (e) {
    // UNIQUE(product_id, url) 冲突
    if (String(e?.message || e).includes('UNIQUE')) return json({ error: 'duplicate_url' }, 409);
    throw e;
  }
  const { results } = await env.DB.prepare(
    'SELECT id, product_id, kind, url, sort, created_at FROM media WHERE product_id = ?1 ORDER BY sort, id'
  ).bind(product).all();
  return json({ ok: true, media: results || [] });
}

export async function onRequestDelete({ request, env }) {
  if (!(await isOwner(request))) return json({ error: 'invalid_credentials' }, 401);
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'invalid_id' }, 400);
  const result = await env.DB.prepare('DELETE FROM media WHERE id = ?1').bind(id).run();
  if (!result.meta?.changes) return json({ error: 'not_found' }, 404);
  return json({ ok: true });
}
