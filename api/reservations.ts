/**
 * 오픈기념 사전 고객 모집 (사전예약) API (Vercel Edge Function)
 *
 * 공개
 *   GET  /api/reservations?view=slots                 남은 자리·결제수단
 *   GET  /api/reservations?view=lookup&code=..&phone4=..   내 예약 조회
 *   POST /api/reservations {action:'create', ...}      예약 접수
 *   POST /api/reservations {action:'self-cancel', code, phone4, reason}
 *
 * 관리자 (헤더 x-admin-token = ADMIN_API_TOKEN)
 *   GET  /api/reservations?view=admin                  전체 목록
 *   POST {action:'status',  id, status}                결제 완료 / 방문 확정 / 방문 완료
 *   POST {action:'cancel',  id, reason, refund:'policy'|'full'|'none'}
 *   POST {action:'message', id, kind}                  안내 문자 재발송
 *   POST {action:'memo',    id, memo}
 */

import {
  OFFER,
  KIT_OPTIONS,
  PRICING,
  LEAF_PREORDER,
  leafAmount,
  calcAmount,
  normalizeChannel,
  daysUntil,
  refundRateFor,
  type ReservationStatus,
  type MessageKind,
} from '../src/data/reservationOffer';
import {
  json,
  preflight,
  isAdmin,
  dbReady,
  tossReady,
  env,
  listReservations,
  getReservation,
  findByCode,
  countActiveTeams,
  countSlotUnits,
  countLeafPacks,
  insertReservation,
  patchReservation,
  notifyAndLog,
  tossCancel,
  publicView,
  type ReservationRow,
} from './_lib/reservationServer';

export const config = { runtime: 'edge' };

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return 'HJ' + Array.from(b, x => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : NaN);

function slotsInfo(taken: number, leafTaken = 0) {
  return {
    capacity: OFFER.capacityTeams,
    taken,
    remaining: Math.max(0, OFFER.capacityTeams - taken),
    leafCapacity: LEAF_PREORDER.capPacks,
    leafRemaining: Math.max(0, LEAF_PREORDER.capPacks - leafTaken),
    card: tossReady(),
    transfer: true,
    bankAccount: env('RESERVATION_BANK_ACCOUNT') || null,
  };
}

async function handleCreate(body: Record<string, unknown>): Promise<Response> {
  if (str(body.website, 100)) return json({ error: 'rejected' }, 400); // 스팸 방지용 숨은 칸
  if (str(body.orderType, 10) === 'leaf') return handleLeafCreate(body);

  const name = str(body.name, 20);
  const phone = str(body.phone, 20).replace(/\D/g, '');
  const kits = Array.isArray(body.kits) ? body.kits.map(k => str(k, 20)) : [];
  const adults = int(body.adults);
  const kids = int(body.kids);
  const visitDate = str(body.visitDate, 10);
  const visitTime = str(body.visitTime, 5);
  const payMethod = str(body.payMethod, 10) === 'card' ? 'card' : 'transfer';

  const errors: string[] = [];
  if (!name) errors.push('name');
  if (!/^01\d{8,9}$/.test(phone)) errors.push('phone');
  if (!(adults >= 1 && adults <= PRICING.maxPeoplePerUnit)) errors.push('adults');
  if (!(kids >= 0 && kids <= PRICING.maxPeoplePerUnit)) errors.push('kids');
  if (adults + kids > PRICING.maxPeoplePerUnit) errors.push('people');
  const kitCount: Record<string, number> = {};
  for (const k of kits) kitCount[k] = (kitCount[k] ?? 0) + 1;
  if (kits.some(k => !KIT_OPTIONS.some(o => o.id === k)) || Object.values(kitCount).some(n => n > PRICING.maxKitQty)) {
    errors.push('kits');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) errors.push('visitDate');
  else {
    const d = daysUntil(visitDate);
    if (d < OFFER.minDaysAhead || d > OFFER.maxDaysAhead) errors.push('visitDate');
  }
  if (!(OFFER.timeSlots as readonly string[]).includes(visitTime)) errors.push('visitTime');
  if (body.consentPrivacy !== true) errors.push('consentPrivacy');
  if (payMethod === 'card' && !tossReady()) errors.push('payMethod');
  if (errors.length) return json({ error: 'invalid', fields: errors }, 400);

  const taken = await countActiveTeams();
  if (taken >= OFFER.capacityTeams) return json({ error: 'sold_out', ...slotsInfo(taken) }, 409);
  if ((await countSlotUnits(visitDate, visitTime)) >= PRICING.unitsPerSlot) return json({ error: 'slot_full' }, 409);

  let row: ReservationRow | null = null;
  for (let i = 0; i < 3 && !row; i++) {
    try {
      row = await insertReservation({
        code: newCode(),
        offer_id: OFFER.id,
        name,
        phone,
        channel: normalizeChannel(str(body.channel, 40)),
        product_id: 'unit',
        kits,
        tshirt_upgrades: 0,
        adults,
        kids,
        visit_date: visitDate,
        visit_time: visitTime,
        amount: calcAmount(adults, kids, kits),
        pay_method: payMethod,
        status: 'pending',
        payment_key: null,
        paid_at: null,
        cancelled_at: null,
        cancel_reason: null,
        refund_amount: null,
        memo: null,
        consent_marketing: body.consentMarketing === true,
        message_log: [],
        order_type: 'visit',
        leaf_packs: 0,
        delivery: null,
        address: null,
      });
    } catch (e) {
      if (i === 2) throw e; // 예약번호 충돌이면 다시 시도
    }
  }

  // 계좌이체는 접수 즉시 입금 안내, 카드 결제는 결제가 끝난 뒤 안내
  if (row && payMethod === 'transfer') row = await notifyAndLog(row, 'received');
  return json({ reservation: publicView(row!), orderId: `hjr-${row!.id}` }, 201);
}

/** 3월 고추냉이 첫 잎 예약 접수 */
async function handleLeafCreate(body: Record<string, unknown>): Promise<Response> {
  const name = str(body.name, 20);
  const phone = str(body.phone, 20).replace(/\D/g, '');
  const packs = int(body.leafPacks);
  const delivery = str(body.delivery, 10) === 'courier' ? 'courier' : 'pickup';
  const address = delivery === 'courier' ? str(body.address, 200) : '';
  const payMethod = str(body.payMethod, 10) === 'card' ? 'card' : 'transfer';

  const errors: string[] = [];
  if (!name) errors.push('name');
  if (!/^01\d{8,9}$/.test(phone)) errors.push('phone');
  if (!(packs >= 1 && packs <= LEAF_PREORDER.maxPacksPerOrder)) errors.push('leafPacks');
  if (delivery === 'courier' && address.length < 5) errors.push('address');
  if (body.consentPrivacy !== true) errors.push('consentPrivacy');
  if (payMethod === 'card' && !tossReady()) errors.push('payMethod');
  if (errors.length) return json({ error: 'invalid', fields: errors }, 400);

  const leafTaken = await countLeafPacks();
  if (leafTaken + packs > LEAF_PREORDER.capPacks) {
    return json({ error: 'leaf_sold_out', leafRemaining: Math.max(0, LEAF_PREORDER.capPacks - leafTaken) }, 409);
  }

  let row: ReservationRow | null = null;
  for (let i = 0; i < 3 && !row; i++) {
    try {
      row = await insertReservation({
        code: newCode(),
        offer_id: OFFER.id,
        name,
        phone,
        channel: normalizeChannel(str(body.channel, 40)),
        product_id: 'leaf',
        kits: [],
        tshirt_upgrades: 0,
        adults: 0,
        kids: 0,
        visit_date: LEAF_PREORDER.harvestStart,
        visit_time: '-',
        amount: leafAmount(packs, delivery),
        pay_method: payMethod,
        status: 'pending',
        payment_key: null,
        paid_at: null,
        cancelled_at: null,
        cancel_reason: null,
        refund_amount: null,
        memo: null,
        consent_marketing: body.consentMarketing === true,
        message_log: [],
        order_type: 'leaf',
        leaf_packs: packs,
        delivery,
        address: address || null,
      });
    } catch (e) {
      if (i === 2) throw e;
    }
  }
  if (row && payMethod === 'transfer') row = await notifyAndLog(row, 'received');
  return json({ reservation: publicView(row!), orderId: `hjr-${row!.id}` }, 201);
}

async function cancelRow(row: ReservationRow, reason: string, refundRate: number): Promise<{ row?: ReservationRow; error?: string }> {
  if (row.status === 'cancelled') return { error: 'already_cancelled' };
  const paid = row.status !== 'pending';
  const refund = paid ? Math.round(row.amount * refundRate) : 0;

  if (paid && row.pay_method === 'card' && row.payment_key && refund > 0) {
    const r = await tossCancel(row.payment_key, reason, refund < row.amount ? refund : undefined);
    if (!r.ok) return { error: `refund_failed:${String(r.body.message ?? r.body.code ?? '')}` };
  }
  let updated = await patchReservation(row.id, {
    status: 'cancelled',
    cancelled_at: new Date().toISOString(),
    cancel_reason: reason || null,
    refund_amount: refund,
  });
  updated = await notifyAndLog(updated, 'cancelled');
  return { row: updated };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return preflight();
  if (!dbReady()) return json({ error: 'not_configured' }, 503);

  try {
    const url = new URL(req.url);

    if (req.method === 'GET') {
      const view = url.searchParams.get('view');
      if (view === 'slots') return json(slotsInfo(await countActiveTeams(), await countLeafPacks()));
      if (view === 'lookup') {
        const row = await findByCode(str(url.searchParams.get('code'), 12).toUpperCase());
        const p4 = str(url.searchParams.get('phone4'), 4);
        if (!row || row.phone.slice(-4) !== p4) return json({ error: 'not_found' }, 404);
        return json({ reservation: publicView(row), refundRate: refundRateFor(row.visit_date) });
      }
      if (view === 'admin') {
        if (!isAdmin(req)) return json({ error: 'unauthorized' }, 401);
        const rows = await listReservations();
        const active = rows.filter(r => r.status !== 'cancelled');
        return json({
          reservations: rows,
          ...slotsInfo(
            active.filter(r => r.order_type !== 'leaf').length,
            active.filter(r => r.order_type === 'leaf').reduce((s, r) => s + (r.leaf_packs || 0), 0),
          ),
        });
      }
      return json({ error: 'bad_request' }, 400);
    }

    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = str(body.action, 20);

    if (action === 'create') return await handleCreate(body);

    if (action === 'self-cancel') {
      const row = await findByCode(str(body.code, 12).toUpperCase());
      if (!row || row.phone.slice(-4) !== str(body.phone4, 4)) return json({ error: 'not_found' }, 404);
      const rate = refundRateFor(row.visit_date);
      if (row.status !== 'pending' && rate === 0) return json({ error: 'too_late' }, 409);
      if (row.status === 'visited') return json({ error: 'already_visited' }, 409);
      const out = await cancelRow(row, str(body.reason, 200) || '고객 직접 취소', rate);
      if (out.error) return json({ error: out.error }, 409);
      return json({ reservation: publicView(out.row!) });
    }

    /* ── 여기부터 관리자 ── */
    if (!isAdmin(req)) return json({ error: 'unauthorized' }, 401);
    const row = await getReservation(str(body.id, 64));
    if (!row) return json({ error: 'not_found' }, 404);

    if (action === 'status') {
      const status = str(body.status, 20) as ReservationStatus;
      if (!['paid', 'confirmed', 'visited'].includes(status) || row.status === 'cancelled') {
        return json({ error: 'bad_status' }, 400);
      }
      let updated = await patchReservation(row.id, {
        status,
        paid_at: status === 'paid' && !row.paid_at ? new Date().toISOString() : row.paid_at,
      });
      if (status === 'paid' || status === 'confirmed') updated = await notifyAndLog(updated, status);
      return json({ reservation: updated });
    }

    if (action === 'cancel') {
      const mode = str(body.refund, 10);
      const rate = mode === 'full' ? 1 : mode === 'none' ? 0 : refundRateFor(row.visit_date);
      const out = await cancelRow(row, str(body.reason, 200) || '관리자 취소', rate);
      if (out.error) return json({ error: out.error }, 409);
      return json({ reservation: out.row });
    }

    if (action === 'message') {
      const kind = str(body.kind, 20) as MessageKind;
      if (!['received', 'paid', 'confirmed', 'cancelled', 'reminder'].includes(kind)) return json({ error: 'bad_kind' }, 400);
      return json({ reservation: await notifyAndLog(row, kind) });
    }

    if (action === 'memo') {
      return json({ reservation: await patchReservation(row.id, { memo: str(body.memo, 500) || null }) });
    }

    return json({ error: 'bad_request' }, 400);
  } catch (e) {
    return json({ error: 'server_error', detail: String(e).slice(0, 200) }, 500);
  }
}
