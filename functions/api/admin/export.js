/**
 * GET /api/admin/export —— CSV 导出（需 x-admin-password 请求头）。
 * 查询参数：type=pledges|orders（必填），campaign（可选）。
 * 输出带 UTF-8 BOM，Excel 双击打开中文/邮箱不乱码。
 */
import { CONFIG, sha256Hex } from '../../_shared.js';

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  return [headers.join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\r\n');
}

export async function onRequestGet({ request, env }) {
  const password = request.headers.get('x-admin-password') || '';
  if (!password || (await sha256Hex(password)) !== CONFIG.owner.passwordSha256) {
    return new Response(JSON.stringify({ error: 'invalid_credentials' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const url = new URL(request.url);
  const type = url.searchParams.get('type');
  const campaignFilter = url.searchParams.get('campaign');

  let rows;
  let filename;
  if (type === 'pledges') {
    const { results } = await env.DB.prepare(
      `SELECT campaign_id, email, ref, items, created_at, updated_at FROM pledges
       ${campaignFilter ? 'WHERE campaign_id = ?1' : ''} ORDER BY id`
    ).bind(...(campaignFilter ? [campaignFilter] : [])).all();
    // items JSON 拍平成 型号:数量 分号串，Excel 里肉眼可读
    rows = (results || []).map((r) => ({
      campaign_id: r.campaign_id,
      email: r.email,
      salesperson: r.ref || '(direct)',
      items: Object.entries(JSON.parse(r.items)).map(([k, v]) => `${k}:${v}`).join('; '),
      created_at: r.created_at,
      updated_at: r.updated_at || '',
    }));
    filename = 'pledges.csv';
  } else if (type === 'orders') {
    const { results } = await env.DB.prepare(
      `SELECT campaign_id, product_id, qty, salesperson, created_at FROM orders
       ${campaignFilter ? 'WHERE campaign_id = ?1' : ''} ORDER BY id`
    ).bind(...(campaignFilter ? [campaignFilter] : [])).all();
    rows = results || [];
    filename = 'orders.csv';
  } else {
    return new Response(JSON.stringify({ error: 'type must be pledges or orders' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const csv = '\uFEFF' + toCsv(rows); // UTF-8 BOM
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
