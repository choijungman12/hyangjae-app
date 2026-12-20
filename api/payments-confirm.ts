/**
 * 카드 결제 승인 (Vercel Edge Function)
 *
 * 토스페이먼츠 결제창이 successUrl(/reserve/success)로 돌아오면
 * 화면이 { paymentKey, orderId, amount } 를 이 함수로 보냅니다.
 * 금액은 저장된 예약 금액과 같아야만 승인합니다 (화면 금액 변조 방지).
 */

import {
  json,
  preflight,
  dbReady,
  tossReady,
  getReservation,
  patchReservation,
  notifyAndLog,
  tossConfirm,
  idFromOrderId,
  publicView,
} from './_lib/reservationServer';

export const config = { runtime: 'edge' };

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!dbReady() || !tossReady()) return json({ error: 'not_configured' }, 503);

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const paymentKey = typeof body.paymentKey === 'string' ? body.paymentKey.slice(0, 200) : '';
    const orderId = typeof body.orderId === 'string' ? body.orderId.slice(0, 64) : '';
    const amount = Number(body.amount);
    const id = idFromOrderId(orderId);
    if (!paymentKey || !id || !Number.isFinite(amount)) return json({ error: 'bad_request' }, 400);

    const row = await getReservation(id);
    if (!row) return json({ error: 'not_found' }, 404);
    if (row.status !== 'pending') {
      // 새로고침 등으로 두 번 들어온 경우 — 이미 처리된 결과를 돌려줌
      return json({ reservation: publicView(row), already: true });
    }
    if (row.amount !== amount) return json({ error: 'amount_mismatch' }, 400);

    const r = await tossConfirm(paymentKey, orderId, amount);
    if (!r.ok) {
      return json({ error: 'confirm_failed', code: r.body.code ?? null, message: r.body.message ?? null }, 402);
    }

    let updated = await patchReservation(row.id, {
      status: 'paid',
      payment_key: paymentKey,
      paid_at: new Date().toISOString(),
    });
    updated = await notifyAndLog(updated, 'paid');
    return json({ reservation: publicView(updated) });
  } catch (e) {
    return json({ error: 'server_error', detail: String(e).slice(0, 200) }, 500);
  }
}
