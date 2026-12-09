/**
 * 全链路冒烟测试：对本地 wrangler pages dev 实例跑完整业务断言。
 *
 * 用法：
 *   1. npx wrangler d1 execute crowd-db --local --file=tools/seed.sql  （首次或重置后）
 *   2. npm run dev                                                     （起本地服务）
 *   3. node tools/smoke.mjs [baseUrl]                                  （默认 http://127.0.0.1:8788）
 *
 * 注意：测试会向本地 D1 写入演示数据（t1@example.com 的众筹、若干抢购订单）。
 * 想恢复干净库：删除 .wrangler/state 目录后重新执行第 1 步。
 * 密码使用 data/config.json 里的演示账号，上线换成真实名单后本脚本需同步改。
 */
const BASE = process.argv[2] || 'http://127.0.0.1:8788';
const OWNER_PW = 'owner-demo-2026';
const ANNA_PW = 'anna-demo-2026';
const BOB_PW = 'bob-demo-2026';
const CROWD = 'psa-back-groupbuy-dec2026';
const FLASH = 'flash-psa-dec2026';

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  [ok] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name} ${extra}`); }
}
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  let body = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) body = await res.json();
  else body = await res.text();
  return { status: res.status, body };
}
const post = (path, data, headers = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });

console.log(`== 冒烟测试 ${BASE} ==`);

// ---------- 静态页面 ----------
{
  const r1 = await req('/');
  check('GET / 200 且是 HTML', r1.status === 200 && r1.body.includes('<div id="list"'), `status=${r1.status}`);
  const r2 = await req(`/campaign.html?id=${CROWD}`);
  check('GET /campaign.html 200', r2.status === 200 && r2.body.includes('pledge-panel'), `status=${r2.status}`);
  const r3 = await req('/admin.html');
  check('GET /admin.html 200', r3.status === 200 && r3.body.includes('admin-password'), `status=${r3.status}`);
  const r4 = await req('/assets/tailwind.css');
  check('GET tailwind.css 200', r4.status === 200, `status=${r4.status}`);
}

// ---------- 短入口（/flash 与 /crowd 永久链接，302 到当前活动并透传 ref） ----------
{
  // fetch 默认跟随重定向，用最终 URL 验证跳转目标
  const f = await fetch(`${BASE}/flash?ref=anna`);
  check('/flash?ref=anna 落到抢购活动页且带 ref', f.status === 200 && f.url.includes('/campaign?') && f.url.includes(`id=${FLASH}`) && f.url.includes('ref=anna'), f.url);
  const c = await fetch(`${BASE}/crowd?ref=bob`);
  check('/crowd?ref=bob 落到众筹活动页且带 ref', c.status === 200 && c.url.includes(`id=${CROWD}`) && c.url.includes('ref=bob'), c.url);
  const bare = await fetch(`${BASE}/flash`);
  check('/flash 无 ref 也能落到活动页（不带 ref 参数）', bare.status === 200 && bare.url.includes(`id=${FLASH}`) && !bare.url.includes('ref='), bare.url);
}

// ---------- 活动读取 ----------
{
  const r = await req('/api/campaigns');
  check('GET /api/campaigns 200', r.status === 200, `status=${r.status}`);
  check('返回 2 个活动', r.body?.campaigns?.length === 2, JSON.stringify(r.body?.campaigns?.map((c) => c.id)));
  const flash = r.body.campaigns.find((c) => c.id === FLASH);
  check('抢购活动含 remaining/total', flash?.products?.[0]?.remaining >= 0 && flash?.products?.[0]?.total === 2000, JSON.stringify(flash?.products?.[0]));
  const r2 = await req(`/api/campaigns/${CROWD}`);
  check('GET 众筹详情 200 + salespeople', r2.status === 200 && r2.body?.salespeople?.length === 2, `status=${r2.status}`);
  const r3 = await req('/api/campaigns/no-such');
  check('GET 未知活动 404', r3.status === 404, `status=${r3.status}`);
}

// ---------- 众筹提交 ----------
{
  const bad = await post('/api/pledge', { campaign: CROWD, email: 'not-an-email', items: { 'HY079-D': 100 } });
  check('坏邮箱 400', bad.status === 400 && bad.body.error === 'invalid_email', JSON.stringify(bad.body));

  const badRef = await post('/api/pledge', { campaign: CROWD, email: 't1@example.com', ref: 'nobody', items: { 'HY079-D': 100 } });
  check('未知 ref 400', badRef.status === 400 && badRef.body.error === 'unknown_ref', JSON.stringify(badRef.body));

  const over = await post('/api/pledge', { campaign: CROWD, email: 't1@example.com', ref: 'anna', items: { 'HY079-D': 999999 } });
  check('超目标2倍 400', over.status === 400 && String(over.body.error).startsWith('qty_too_large'), JSON.stringify(over.body));

  const ok1 = await post('/api/pledge', { campaign: CROWD, email: 't1@example.com', ref: 'anna', items: { 'HY079-D': 500, 'HY080-D': 200 } });
  check('首次提交 ok + 合计', ok1.status === 200 && ok1.body.totals['HY079-D'] === 500 && ok1.body.totals['HY080-D'] === 200, JSON.stringify(ok1.body));

  const ok2 = await post('/api/pledge', { campaign: CROWD, email: 't1@example.com', ref: 'bob', items: { 'HY079-D': 800 } });
  check('同邮箱再提交覆盖数量', ok2.status === 200 && ok2.body.totals['HY079-D'] === 800 && ok2.body.totals['HY080-D'] === undefined, JSON.stringify(ok2.body));

  const entries = await req('/api/admin/entries', { headers: { 'x-admin-password': OWNER_PW } });
  const row = entries.body.pledges.find((p) => p.email === 't1@example.com');
  check('首次归属锁定（ref 仍是 anna）', row?.ref === 'anna', JSON.stringify(row));
  check('upsert 未产生重复行', entries.body.pledges.filter((p) => p.email === 't1@example.com').length === 1);
}

// ---------- 抢购下单 ----------
{
  const wrongPw = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 100, salesperson: 'anna', password: 'wrong' });
  check('错密码 401', wrongPw.status === 401 && wrongPw.body.error === 'invalid_credentials', JSON.stringify(wrongPw.body));

  const wrongPerson = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 100, salesperson: 'nobody', password: ANNA_PW });
  check('未知业务员 401（同一错误不泄露细节）', wrongPerson.status === 401 && wrongPerson.body.error === 'invalid_credentials', JSON.stringify(wrongPerson.body));

  const crossPw = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 100, salesperson: 'anna', password: BOB_PW });
  check('A 名字 + B 密码 401', crossPw.status === 401, JSON.stringify(crossPw.body));

  const belowMoq = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 10, salesperson: 'bob', password: BOB_PW });
  check('低于 MOQ 400', belowMoq.status === 400 && belowMoq.body.error === 'below_moq' && belowMoq.body.moq === 50, JSON.stringify(belowMoq.body));

  const ok = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 300, salesperson: 'bob', password: BOB_PW });
  check('正常下单 300 → remaining 1700', ok.status === 200 && ok.body.remaining === 1700, JSON.stringify(ok.body));

  // 并发压测：6 个并发各 300，库存 1700 → 最多 5 个成功，绝不超卖
  const results = await Promise.all(
    Array.from({ length: 6 }, () => post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 300, salesperson: 'anna', password: ANNA_PW }))
  );
  const succeeded = results.filter((r) => r.status === 200);
  const conflict = results.filter((r) => r.status === 409);
  check('并发 6x300 只成功 5 个', succeeded.length === 5, `成功=${succeeded.length} 409=${conflict.length}`);
  check('失败者拿到 409 + remaining', conflict.length === 1 && conflict[0].body.error === 'insufficient_stock' && conflict[0].body.remaining === 200, JSON.stringify(conflict[0]?.body));

  const after = await req(`/api/campaigns/${FLASH}`);
  const p80 = after.body.campaign.products.find((p) => p.id === 'HY080-D');
  check('库存终值 = 200（2000-300-5x300，不为负）', p80.remaining === 200, JSON.stringify(p80));

  const tooBig = await post('/api/order', { campaign: FLASH, product: 'HY080-D', qty: 300, salesperson: 'anna', password: ANNA_PW });
  check('超剩余库存 409', tooBig.status === 409 && tooBig.body.remaining === 200, JSON.stringify(tooBig.body));
}

// ---------- 管理端 ----------
{
  const noPw = await req('/api/admin/entries');
  check('无密码 401', noPw.status === 401, `status=${noPw.status}`);
  const badPw = await req('/api/admin/entries', { headers: { 'x-admin-password': 'wrong' } });
  check('错密码 401', badPw.status === 401, `status=${badPw.status}`);

  const entries = await req('/api/admin/entries', { headers: { 'x-admin-password': OWNER_PW } });
  check('entries 200 + orders=6', entries.status === 200 && entries.body.orders.length === 6, `orders=${entries.body?.orders?.length}`);
  check('entries 含 stock 现状', entries.body.stock.some((s) => s.product_id === 'HY080-D' && s.remaining === 200), JSON.stringify(entries.body.stock));

  // BOM 验证用原始字节：fetch 规范里 text() 会剥掉 UTF-8 BOM，只有 arrayBuffer 能看到真实首字节 EF BB BF
  const csvRes = await fetch(`${BASE}/api/admin/export?type=pledges`, { headers: { 'x-admin-password': OWNER_PW } });
  const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
  const hasBom = csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf;
  const csvText = new TextDecoder('utf-8').decode(csvBytes.slice(3)); // 去 BOM 后检内容
  check('pledges CSV：BOM + 表头 + 数据', csvRes.status === 200 && hasBom && csvText.includes('email') && csvText.includes('t1@example.com'), `status=${csvRes.status} bom=${hasBom}`);
  const csvO = await req('/api/admin/export?type=orders', { headers: { 'x-admin-password': OWNER_PW } });
  check('orders CSV 200', csvO.status === 200 && csvO.body.includes('HY080-D'), `status=${csvO.status}`);
  const csvBad = await req('/api/admin/export?type=nope', { headers: { 'x-admin-password': OWNER_PW } });
  check('非法 type 400', csvBad.status === 400, `status=${csvBad.status}`);
}

// ---------- 产品媒体（卡片轮播多图/视频素材） ----------
{
  const H = { 'x-admin-password': OWNER_PW };
  const IMG = 'https://hande.zzydhj.com/hande/HY080-D-angle.jpg';
  const VID = 'https://hande.zzydhj.com/hande/HY080-D-demo.mp4';

  const noPw = await post('/api/admin/media', { product: 'HY080-D', kind: 'image', url: IMG });
  check('无密码添加媒体 401', noPw.status === 401, `status=${noPw.status}`);

  const unknown = await post('/api/admin/media', { product: 'NO-SUCH', kind: 'image', url: IMG }, H);
  check('未知型号 400', unknown.status === 400 && unknown.body.error === 'unknown_product', JSON.stringify(unknown.body));

  const badVideo = await post('/api/admin/media', { product: 'HY080-D', kind: 'video', url: 'https://x.com/a.mov' }, H);
  check('视频非 mp4 400', badVideo.status === 400 && badVideo.body.error === 'video_must_be_mp4', JSON.stringify(badVideo.body));

  const badImg = await post('/api/admin/media', { product: 'HY080-D', kind: 'image', url: 'https://x.com/a.exe' }, H);
  check('图片非图片扩展名 400', badImg.status === 400 && badImg.body.error === 'unsupported_image_type', JSON.stringify(badImg.body));

  const add1 = await post('/api/admin/media', { product: 'HY080-D', kind: 'image', url: IMG }, H);
  check('添加图片 ok', add1.status === 200 && add1.body.media.length === 1, JSON.stringify(add1.body));

  const dup = await post('/api/admin/media', { product: 'HY080-D', kind: 'image', url: IMG }, H);
  check('重复 URL 409', dup.status === 409 && dup.body.error === 'duplicate_url', JSON.stringify(dup.body));

  const add2 = await post('/api/admin/media', { product: 'HY080-D', kind: 'video', url: VID }, H);
  check('添加视频 ok（共 2 条）', add2.status === 200 && add2.body.media.length === 2, JSON.stringify(add2.body));

  const detail = await req(`/api/campaigns/${FLASH}`);
  const p80m = detail.body.campaign.products.find((p) => p.id === 'HY080-D');
  check('活动详情 media = 主图+2 条（主图第一位）',
    p80m.media.length === 3 && p80m.media[0].url === p80m.image && p80m.media[1].kind === 'image' && p80m.media[2].kind === 'video',
    JSON.stringify(p80m.media));

  const list = await req('/api/admin/media?product=HY080-D', { headers: H });
  check('管理端列表 2 条（不含主图）', list.status === 200 && list.body.media.length === 2, JSON.stringify(list.body));

  // 自清理：删掉测试添加的媒体，保证脚本可重复跑（不依赖外部重置 media 表）
  let delOk = true;
  for (const m of add2.body.media) {
    const d = await req(`/api/admin/media?id=${m.id}`, { method: 'DELETE', headers: H });
    if (d.status !== 200) delOk = false;
  }
  check('删除媒体 ok（测试自清理）', delOk);
  const gone = await req(`/api/admin/media?id=${add2.body.media[0].id}`, { method: 'DELETE', headers: H });
  check('再删已删 id 404', gone.status === 404, `status=${gone.status}`);
}

console.log(`\n== 结果：${pass} 通过 / ${fail} 失败 ==`);
process.exit(fail ? 1 : 0);
