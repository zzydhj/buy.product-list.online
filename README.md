# buy.product-list.online

众筹（UI 名 Group Pre-order，内部 type=crowdfund）+ 限量款（UI 名 Limited Edition，内部 type=flashsale）活动站。
Cloudflare Pages（静态页 + Functions API）+ D1（SQLite），与 product-list-3 主站完全独立。

## 业务模型

- **众筹**：按型号设目标数量，客户通过业务员专属链接提交「邮箱 + 数量」，累计冲目标，达标排产。
  同一邮箱重复提交覆盖数量；归属按首次 ref 锁定。
- **抢购**：预设库存，业务员选自己名字 + 专属密码代客户下单，库存原子扣减，扣完即止。
- **业务员归属**：专属链接 `https://域名/flash?ref=业务员码`（抢购）或 `https://域名/crowd?ref=业务员码`（众筹）。
  短入口是**永久链接**：服务端自动 302 到当前进行中的对应类型活动，换活动/开新一期不用换链接；
  活动页顶部有 Group Pre-order / Limited Edition 互跳导航（ref 自动透传），客户发一个链接两类活动都能逛。
- **产品媒体**：卡片图支持多图/视频横向轮播，点击可全屏放大（视频卡内直接播）。
  媒体按**型号全局挂载**（跨活动共用），在管理页底部添加 URL（资源本体传图床，视频限 mp4）；
  主图永远排第一，未配媒体时卡片回退单图展示。

## 目录结构

```
public/            静态页面（CF Pages 输出目录）
  index.html       活动列表
  campaign.html    活动页（?id=活动ID [&ref=业务员码]，按类型渲染众筹/抢购形态）
  admin.html       管理页（老板密码：汇总矩阵、明细、CSV 导出）
  assets/          tailwind.css（构建产物）、favicon.svg
functions/         Pages Functions（服务端 API）
  _shared.js       共享工具（不路由）：config 读取、SHA-256、限流、短入口重定向
  _stats.js        实时数字聚合（不路由）
  _media.js        产品媒体查询（不路由）
  flash.js         GET /flash 短入口：302 到当前抢购活动（透传 ref）
  crowd.js         GET /crowd 短入口：302 到当前众筹活动（透传 ref）
  api/campaigns.js       GET 活动列表
  api/campaigns/[id].js  GET 活动详情 + 实时数字 + 媒体列表 + 业务员名单
  api/pledge.js          POST 众筹提交
  api/order.js           POST 抢购下单（密码即身份 + 原子扣减）
  api/admin/entries.js   GET 管理明细（x-admin-password 头）
  api/admin/export.js    GET CSV 导出（带 UTF-8 BOM）
  api/admin/media.js     GET/POST/DELETE 产品媒体管理（x-admin-password 头）
data/config.json   活动与人员配置（唯一手工数据文件）
schema.sql         D1 建表（pledges/orders/stock/media）
tools/hash.mjs     密码哈希生成
tools/seed.mjs     生成 seed.sql（建表 + 抢购库存初始化，幂等）
tools/smoke.mjs    全链路冒烟测试（46 项断言，含并发防超卖压测、短入口跳转与媒体管理）
```

## 本地开发

```powershell
npm run build:css                                                  # 改过 HTML 类名后重建 CSS
node tools/seed.mjs                                                # 生成 tools/seed.sql
npx wrangler d1 execute crowd-db --local --file=tools/seed.sql     # 初始化本地模拟库
npm run dev                                                        # http://127.0.0.1:8788
node tools/smoke.mjs                                               # 冒烟测试（需先起 dev）
```

重置本地数据：`npx wrangler d1 execute crowd-db --local --command "DELETE FROM orders; DELETE FROM pledges; DELETE FROM media; UPDATE stock SET remaining = total;"`

注意：提交类接口有同 IP 每分钟限流（内存级），连续多轮测试可能触发 429；重启 dev 服务或等 60 秒即可。

## Cloudflare 部署（一次性）

1. **建 D1**：控制台 → Workers & Pages → Storage & Databases → D1 → Create database，名字 `crowd-db`。
   创建后把 database_id 回填进 `wrangler.toml`。
2. **建 Pages 项目**：Workers & Pages → Create → Pages → Connect to Git → 选本仓库：
   - Build output directory: `public`
   - Build command: 留空（CSS 已构建好提交进仓库）
3. **绑定 D1**：Pages 项目 → Settings → Bindings → D1 database binding → 变量名 `DB`，选 `crowd-db`。
4. **建表 + 库存初始化**（本机执行，需先 `npx wrangler login`）：
   ```powershell
   node tools/seed.mjs
   npx wrangler d1 execute crowd-db --remote --file=tools/seed.sql
   ```
5. **绑域名**：Pages 项目 → Custom domains → 添加 `buy.product-list.online`（域名需已托管在同一 CF 账号）。
6. 之后每次更新：git push 即自动部署；**只有 config.json 里抢购活动的库存变了才需要重跑第 4 步**
   （seed 幂等，已存在的库存行不会被重置；改已有活动库存要手动 UPDATE stock）。

## 运营速查

- **加一期活动**：编辑 `data/config.json` 的 `campaigns` 数组（type 为 `crowdfund` 或 `flashsale`），
  抢购活动跑一遍 seed，git push。
- **加业务员 / 改密码**：
  ```powershell
  node tools/hash.mjs "新密码"        # 得到 SHA-256
  ```
  把 code / name / passwordSha256 写进 config.json 的 `salespeople`，git push。明文密码不进仓库。
- **业务员专属链接**：抢购发 `https://buy.product-list.online/flash?ref=code`，
  众筹发 `https://buy.product-list.online/crowd?ref=code`（短入口永久有效，自动跳到当前活动）
- **加产品图/视频**：先把文件传到图床（与产品主图同一地方，视频用 mp4），
  再到 `/admin.html` 底部 Product media 区选型号、粘 URL、Add；对所有含该型号的活动立即生效。
- **看数据 / 导 CSV**：`/admin.html`，老板密码登录（演示密码见下，上线前务必更换）。

## 演示账号（上线前必须更换）

| 角色 | 登录名 | 密码 |
|---|---|---|
| 老板（管理页） | - | owner-demo-2026 |
| 业务员 | anna | anna-demo-2026 |
| 业务员 | bob | bob-demo-2026 |

更换方法：`node tools/hash.mjs "真实密码"` 后替换 config.json 对应哈希，并同步修改 tools/smoke.mjs 顶部的测试密码常量。

## 安全说明

- 密码只存 SHA-256 哈希；登录失败统一报 invalid_credentials，不区分名字/密码错。
- 抢购下单为「条件插入 + 原子扣减」同事务，库存永不为负，流水与扣减严格一致。
- 提交类接口带同 IP 每分钟限流（内存级，防误用；强对抗需另接 Turnstile）。
- 管理接口需 `x-admin-password` 请求头，前端存 sessionStorage 仅本标签页会话有效。
