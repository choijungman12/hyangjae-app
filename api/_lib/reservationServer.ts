/**
 * 사전예약 서버 공용 모듈 (Vercel Edge Function 전용)
 *
 * 파일 이름이 `_` 로 시작하는 폴더는 Vercel 이 라우트로 만들지 않습니다.
 *
 * 필요한 서버 환경변수 (Vercel → Settings → Environment Variables)
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   예약 저장소
 *   ADMIN_API_TOKEN                           관리자 화면 접근 토큰 (긴 임의 문자열)
 *   TOSS_SECRET_KEY                           카드 결제 승인·취소 (test_sk_… 로 먼저 시험)
 *   SOLAPI_API_KEY, SOLAPI_API_SECRET, SOLAPI_SENDER   문자 발송 (발신번호 사전 등록 필수)
 *   SOLAPI_PF_ID, SOLAPI_TPL_RECEIVED/PAID/CONFIRMED/CANCELLED/REMINDER   알림톡 (선택)
 *   RESERVATION_BANK_ACCOUNT                  계좌이체 안내 문구 (선택)
 *
 * 값이 비어 있으면 해당 기능만 건너뜁니다. 저장소가 없으면 503 을 돌려주고,
 * 화면은 테스트 모드(브라우저 저장)로 동작합니다.
 */

import {
  OFFER,
  MESSAGE_TEMPLATES,
  fillTemplate,
  orderSummary,
  LEAF_PREORDER,
  type MessageKind,
} from '../../src/data/reservationOffer';

declare const process: { env: Record<string, string | undefined> };

export const env = (k: string): string => (process.env[k] ?? '').trim();

export const FARM_PHONE = '010-4929-0070';

/* ── 응답 ── */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-admin-token',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

/* ── 관리자 토큰 ── */
export function isAdmin(req: Request): boolean {
  const want = env('ADMIN_API_TOKEN');
  const got = req.headers.get('x-admin-token') ?? '';
  if (!want || want.length < 16 || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/* ── 저장소 (Supabase PostgREST) ── */
export interface ReservationRow {
  id: string;
  code: string;
  offer_id: string;
  created_at: string;
  name: string;
  phone: string;
  channel: string;
  product_id: string;
  kits: string[];
  tshirt_upgrades: number;
  adults: number;
  kids: number;
  visit_date: string;
  visit_time: string;
  amount: number;
  pay_method: 'card' | 'transfer';
  status: string;
  payment_key: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  refund_amount: number | null;
  memo: string | null;
  consent_marketing: boolean;
  message_log: { at: string; kind: string; ok: boolean; channel: string; detail?: string }[];
  order_type: 'visit' | 'leaf';
  leaf_packs: number;
  delivery: 'pickup' | 'courier' | null;
  address: string | null;
}

export const dbReady = (): boolean => !!(env('SUPABASE_URL') && env('SUPABASE_SERVICE_ROLE_KEY'));

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  const base = env('SUPABASE_URL').replace(/\/$/, '');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(`${base}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers ?? {}),
    },
  });
}

export async function listReservations(): Promise<ReservationRow[]> {
  const r = await rest(`reservations?offer_id=eq.${encodeURIComponent(OFFER.id)}&order=created_at.desc&limit=1000`);
  if (!r.ok) throw new Error(`db_list_${r.status}`);
  return (await r.json()) as ReservationRow[];
}

export async function getReservation(id: string): Promise<ReservationRow | null> {
  const r = await rest(`reservations?id=eq.${encodeURIComponent(id)}&limit=1`);
  if (!r.ok) throw new Error(`db_get_${r.status}`);
  const rows = (await r.json()) as ReservationRow[];
  return rows[0] ?? null;
}

export async function findByCode(code: string): Promise<ReservationRow | null> {
  const r = await rest(`reservations?code=eq.${encodeURIComponent(code)}&limit=1`);
  if (!r.ok) throw new Error(`db_get_${r.status}`);
  const rows = (await r.json()) as ReservationRow[];
  return rows[0] ?? null;
}

/**
 * 정원에 들어가는 예약 수. 취소 건과, 카드 결제창에서 30분 넘게
 * 결제하지 않은 건(결제 포기)은 빼고 셉니다.
 */
export async function countActiveTeams(): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const abandoned = `or=(pay_method.eq.transfer,status.neq.pending,created_at.gt.${encodeURIComponent(cutoff)})`;
  const r = await rest(
    `reservations?offer_id=eq.${encodeURIComponent(OFFER.id)}&order_type=eq.visit&status=neq.cancelled&${abandoned}&select=id`,
    { headers: { Prefer: 'count=exact' } },
  );
  if (!r.ok) throw new Error(`db_count_${r.status}`);
  const range = r.headers.get('content-range') ?? '';
  const total = Number(range.split('/')[1]);
  if (Number.isFinite(total)) return total;
  return ((await r.json()) as unknown[]).length;
}

/** 같은 날·같은 시간에 잡힌 동 수 (취소·결제 포기 제외) */
export async function countSlotUnits(visitDate: string, visitTime: string): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const abandoned = `or=(pay_method.eq.transfer,status.neq.pending,created_at.gt.${encodeURIComponent(cutoff)})`;
  const r = await rest(
    `reservations?visit_date=eq.${encodeURIComponent(visitDate)}&visit_time=eq.${encodeURIComponent(visitTime)}` +
      `&order_type=eq.visit&status=neq.cancelled&${abandoned}&select=id`,
    { headers: { Prefer: 'count=exact' } },
  );
  if (!r.ok) throw new Error(`db_count_${r.status}`);
  const total = Number((r.headers.get('content-range') ?? '').split('/')[1]);
  if (Number.isFinite(total)) return total;
  return ((await r.json()) as unknown[]).length;
}

/** 첫 잎 예약으로 잡힌 팩 수 합계 (취소·결제 포기 제외) */
export async function countLeafPacks(): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const abandoned = `or=(pay_method.eq.transfer,status.neq.pending,created_at.gt.${encodeURIComponent(cutoff)})`;
  const r = await rest(
    `reservations?offer_id=eq.${encodeURIComponent(OFFER.id)}&order_type=eq.leaf&status=neq.cancelled&${abandoned}&select=leaf_packs`,
  );
  if (!r.ok) throw new Error(`db_leaf_${r.status}`);
  return ((await r.json()) as { leaf_packs: number }[]).reduce((s, x) => s + (x.leaf_packs || 0), 0);
}

export async function insertReservation(row: Omit<ReservationRow, 'id' | 'created_at'>): Promise<ReservationRow> {
  const r = await rest('reservations', { method: 'POST', body: JSON.stringify(row) });
  if (!r.ok) throw new Error(`db_insert_${r.status}`);
  return ((await r.json()) as ReservationRow[])[0];
}

export async function patchReservation(id: string, patch: Partial<ReservationRow>): Promise<ReservationRow> {
  const r = await rest(`reservations?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error(`db_patch_${r.status}`);
  return ((await r.json()) as ReservationRow[])[0];
}

/* ── 문자 · 알림톡 (솔라피) ── */
async function solapiAuthHeader(): Promise<string> {
  const apiKey = env('SOLAPI_API_KEY');
  const secret = env('SOLAPI_API_SECRET');
  const date = new Date().toISOString();
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = Array.from(saltBytes, b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(date + salt));
  const signature = Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

export function messageVars(row: ReservationRow): Record<string, string> {
  const product = orderSummary(row);
  const isLeaf = row.order_type === 'leaf';
  const account = row.pay_method === 'transfer' && env('RESERVATION_BANK_ACCOUNT')
    ? `입금 계좌: ${env('RESERVATION_BANK_ACCOUNT')}`
    : '';
  return {
    name: row.name,
    product,
    date: isLeaf ? LEAF_PREORDER.harvestLabel : row.visit_date,
    time: isLeaf ? (row.delivery === 'courier' ? '택배' : '농장 수령') : row.visit_time,
    amount: row.amount.toLocaleString('ko-KR'),
    code: row.code,
    account,
    phone: FARM_PHONE,
  };
}

const TPL_ENV: Record<MessageKind, string> = {
  received: 'SOLAPI_TPL_RECEIVED',
  paid: 'SOLAPI_TPL_PAID',
  confirmed: 'SOLAPI_TPL_CONFIRMED',
  cancelled: 'SOLAPI_TPL_CANCELLED',
  reminder: 'SOLAPI_TPL_REMINDER',
};

/**
 * 안내 메시지 발송. 알림톡 템플릿이 설정돼 있으면 알림톡, 아니면 문자.
 * 발송 실패는 예약 처리를 막지 않고 message_log 에 남깁니다.
 */
export async function sendCustomerMessage(row: ReservationRow, kind: MessageKind) {
  const at = new Date().toISOString();
  if (!env('SOLAPI_API_KEY') || !env('SOLAPI_API_SECRET') || !env('SOLAPI_SENDER')) {
    return { at, kind, ok: false, channel: 'none', detail: 'not_configured' };
  }
  const vars = messageVars(row);
  const text = fillTemplate(MESSAGE_TEMPLATES[kind], vars).replace(/\n{2,}/g, '\n');
  const pfId = env('SOLAPI_PF_ID');
  const templateId = env(TPL_ENV[kind]);
  const useAlimtalk = !!(pfId && templateId);
  const message: Record<string, unknown> = {
    to: row.phone.replace(/\D/g, ''),
    from: env('SOLAPI_SENDER').replace(/\D/g, ''),
    text,
  };
  if (useAlimtalk) {
    message.type = 'ATA';
    message.kakaoOptions = { pfId, templateId };
  } else {
    message.autoTypeDetect = true;
  }
  try {
    const r = await fetch('https://api.solapi.com/messages/v4/send-many', {
      method: 'POST',
      headers: { Authorization: await solapiAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [message] }),
    });
    const detail = r.ok ? undefined : (await r.text()).slice(0, 200);
    return { at, kind, ok: r.ok, channel: useAlimtalk ? 'alimtalk' : 'sms', detail };
  } catch (e) {
    return { at, kind, ok: false, channel: useAlimtalk ? 'alimtalk' : 'sms', detail: String(e).slice(0, 200) };
  }
}

export async function notifyAndLog(row: ReservationRow, kind: MessageKind): Promise<ReservationRow> {
  const entry = await sendCustomerMessage(row, kind);
  const log = [...(row.message_log ?? []), entry].slice(-30);
  try {
    return await patchReservation(row.id, { message_log: log });
  } catch {
    return { ...row, message_log: log };
  }
}

/* ── 카드 결제 (토스페이먼츠) ── */
export const tossReady = (): boolean => !!env('TOSS_SECRET_KEY');

function tossAuth(): string {
  return 'Basic ' + btoa(env('TOSS_SECRET_KEY') + ':');
}

export async function tossConfirm(paymentKey: string, orderId: string, amount: number) {
  const r = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
    method: 'POST',
    headers: { Authorization: tossAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentKey, orderId, amount }),
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, body: body as Record<string, unknown> };
}

export async function tossCancel(paymentKey: string, reason: string, cancelAmount?: number) {
  const payload: Record<string, unknown> = { cancelReason: reason.slice(0, 200) || '고객 요청' };
  if (cancelAmount !== undefined) payload.cancelAmount = cancelAmount;
  const r = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(paymentKey)}/cancel`, {
    method: 'POST',
    headers: { Authorization: tossAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, body: body as Record<string, unknown> };
}

/** 결제 주문번호 ↔ 예약 id (토스 규칙: 10~64자, 영문·숫자·-_=) */
export const orderIdFor = (id: string) => `hjr-${id}`;
export const idFromOrderId = (orderId: string) => (orderId.startsWith('hjr-') ? orderId.slice(4) : '');

/** 고객에게 보여줄 때 개인정보를 줄인 형태 */
export function publicView(row: ReservationRow) {
  return {
    id: row.id,
    code: row.code,
    name: row.name.slice(0, 1) + '*'.repeat(Math.max(1, row.name.length - 1)),
    product_id: row.product_id,
    order_type: row.order_type,
    leaf_packs: row.leaf_packs,
    delivery: row.delivery,
    adults: row.adults,
    kids: row.kids,
    kits: row.kits,
    tshirt_upgrades: row.tshirt_upgrades,
    visit_date: row.visit_date,
    visit_time: row.visit_time,
    amount: row.amount,
    pay_method: row.pay_method,
    status: row.status,
    refund_amount: row.refund_amount,
  };
}
