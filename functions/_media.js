/**
 * 产品媒体查询（多图/视频轮播数据源）。
 * media 按型号全局挂载：同一型号出现在多个活动时共用一套媒体。
 */

/**
 * 批量取媒体：返回 { [productId]: [{ id, kind, url, sort }] }，按 sort,id 升序。
 * 用 IN 一次查完，避免每型号一条查询。
 */
export async function listMedia(env, productIds) {
  const ids = [...new Set(productIds)];
  if (!ids.length) return {};
  const placeholders = ids.map((_, i) => `?${i + 1}`).join(',');
  const { results } = await env.DB.prepare(
    `SELECT id, product_id, kind, url, sort FROM media
     WHERE product_id IN (${placeholders}) ORDER BY sort, id`
  ).bind(...ids).all();
  const byProduct = {};
  for (const r of results || []) {
    if (!byProduct[r.product_id]) byProduct[r.product_id] = [];
    byProduct[r.product_id].push({ id: r.id, kind: r.kind, url: r.url, sort: r.sort });
  }
  return byProduct;
}
