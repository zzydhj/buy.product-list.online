/**
 * GET /flash —— 抢购永久短入口（可带 ?ref=业务员码）。
 * 302 到当前进行中的 flashsale 活动页；没有则回首页。
 */
import { redirectToActiveCampaign } from './_shared.js';

export async function onRequestGet({ request }) {
  return redirectToActiveCampaign(request, 'flashsale');
}
