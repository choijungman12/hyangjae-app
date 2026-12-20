/**
 * 사전예약 클라이언트
 *
 * 서버(/api/reservations)가 설정돼 있으면 서버를 쓰고, 아직 Supabase 를
 * 연결하지 않았거나 로컬 개발(vite)이라 /api 가 없으면 자동으로
 * 테스트 모드(이 브라우저의 localStorage)로 동작합니다.
 * 테스트 모드에서는 문자·결제가 실제로 나가지 않습니다.
 */

import {
  OFFER,
  calcAmount,
  orderSummary,
  PRICING,
  LEAF_PREORDER,
  leafAmount,
  type LeafDelivery,
  type OrderType,
  normalizeChannel,
  refundRateFor,
  type ReservationStatus,
  type MessageKind,
  type KitId,
} from '@/data/reservationOffer';

export interface Reservation {
  id: string;
  code: string;
  order_type?: OrderType;
  leaf_packs?: number;
  delivery?: LeafDelivery | null;
  address?: string | null;
  created_at?: string;
  name: string;
  phone?: string;
  channel?: string;
  product_id: string;
  kits: KitId[];
  tshirt_upgrades: number;
  adults?: number;
  kids?: number;
  visit_date: string;
  visit_time: string;
  amount: number;
  pay_method: 'card' | 'transfer';
  status: ReservationStatus;
  paid_at?: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  refund_amount?: number | null;
  memo?: string | null;
  consent_marketing?: boolean;
  message_log?: { at: string; kind: string; ok: boolean; channel: string; detail?: string }[];
}

export interface SlotsInfo {
  capacity: number;
  taken: number;
  remaining: number;
  card: boolean;
  transfer: boolean;
  bankAccount: string | null;
  leafCapacity: number;
  leafRemaining: number;
  mock?: boolean;
}

export interface CreateInput {
  name: string;
  phone: string;
  kits: KitId[];
  adults: number;
  kids: number;
  visitDate: string;
  visitTime: string;
  payMethod: 'card' | 'transfer';
  channel: string;
  consentPrivacy: boolean;
  consentMarketing: boolean;
  website?: string;
}

export class ApiError extends Error {
  code: string;
  fields?: string[];
  constructor(code: string, fields?: string[]) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

const API = '/api/reservations';
const ADMIN_TOKEN_KEY = 'hyangjae_admin_api_token';
const MOCK_KEY = 'hyangjae_reservations_mock';

/* ── 관리자 토큰 (세션 동안만 보관) ── */
export function getAdminToken(): string {
  try { return sessionStorage.getItem(ADMIN_TOKEN_KEY) ?? ''; } catch { return ''; }
}
export function setAdminToken(t: string) {
  try { sessionStorage.setItem(ADMIN_TOKEN_KEY, t); } catch { /* 저장 불가 브라우저 */ }
}

/* ── 테스트 모드 저장소 ── */
let mockMode = false;
export const isMockMode = () => mockMode;

function mockLoad(): Reservation[] {
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? (arr as Reservation[]) : [];
  } catch { return []; }
}
function mockSave(rows: Reservation[]) {
  try { localStorage.setItem(MOCK_KEY, JSON.stringify(rows)); } catch { /* 무시 */ }
}
function mockCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'HJ' + Array.from({ length: 6 }, () => c[Math.floor(Math.random() * c.length)]).join('');
}
function mockLog(r: Reservation, kind: MessageKind): Reservation {
  const entry = { at: new Date().toISOString(), kind, ok: true, channel: 'test', detail: '테스트 모드 — 실제 발송 안 됨' };
  return { ...r, message_log: [...(r.message_log ?? []), entry] };
}
function mockSlots(): SlotsInfo {
  const active = mockLoad().filter(r => r.status !== 'cancelled');
  const taken = active.filter(r => r.order_type !== 'leaf').length;
  const leafTaken = active.filter(r => r.order_type === 'leaf').reduce((s, r) => s + (r.leaf_packs ?? 0), 0);
  return {
    capacity: OFFER.capacityTeams, taken, remaining: Math.max(0, OFFER.capacityTeams - taken),
    leafCapacity: LEAF_PREORDER.capPacks, leafRemaining: Math.max(0, LEAF_PREORDER.capPacks - leafTaken),
    card: false, transfer: true, bankAccount: null, mock: true,
  };
}

/* ── 서버 호출 ── */
async function call<T>(method: 'GET' | 'POST', query: string, body?: unknown, admin = false): Promise<T | 'mock'> {
  if (mockMode) return 'mock';
  let res: Response;
  try {
    res = await fetch(API + query, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(admin ? { 'x-admin-token': getAdminToken() } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    mockMode = true;
    return 'mock';
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) { mockMode = true; return 'mock'; }
  const data = (await res.json()) as Record<string, unknown>;
  if (res.status === 503 && data.error === 'not_configured') { mockMode = true; return 'mock'; }
  if (!res.ok) throw new ApiError(String(data.error ?? 'error'), data.fields as string[] | undefined);
  return data as T;
}

export async function fetchSlots(): Promise<SlotsInfo> {
  const r = await call<SlotsInfo>('GET', '?view=slots');
  return r === 'mock' ? mockSlots() : r;
}

export interface LeafInput {
  name: string;
  phone: string;
  leafPacks: number;
  delivery: LeafDelivery;
  address: string;
  payMethod: 'card' | 'transfer';
  channel: string;
  consentPrivacy: boolean;
  consentMarketing: boolean;
  website?: string;
}

/** 3월 고추냉이 첫 잎 예약 */
export async function createLeafReservation(input: LeafInput): Promise<{ reservation: Reservation; orderId: string; mock?: boolean }> {
  const r = await call<{ reservation: Reservation; orderId: string }>('POST', '', { action: 'create', orderType: 'leaf', ...input });
  if (r !== 'mock') return r;

  const slots = mockSlots();
  if (input.leafPacks > slots.leafRemaining) throw new ApiError('leaf_sold_out');
  let row: Reservation = {
    id: crypto.randomUUID(),
    code: mockCode(),
    created_at: new Date().toISOString(),
    order_type: 'leaf',
    leaf_packs: input.leafPacks,
    delivery: input.delivery,
    address: input.delivery === 'courier' ? input.address : null,
    name: input.name,
    phone: input.phone.replace(/\D/g, ''),
    channel: normalizeChannel(input.channel),
    product_id: 'leaf',
    kits: [],
    tshirt_upgrades: 0,
    adults: 0,
    kids: 0,
    visit_date: LEAF_PREORDER.harvestStart,
    visit_time: '-',
    amount: leafAmount(input.leafPacks, input.delivery),
    pay_method: 'transfer',
    status: 'pending',
    consent_marketing: input.consentMarketing,
    message_log: [],
  };
  row = mockLog(row, 'received');
  mockSave([row, ...mockLoad()]);
  return { reservation: row, orderId: `hjr-${row.id}`, mock: true };
}

export async function createReservation(input: CreateInput): Promise<{ reservation: Reservation; orderId: string; mock?: boolean }> {
  const r = await call<{ reservation: Reservation; orderId: string }>('POST', '', { action: 'create', ...input });
  if (r !== 'mock') return r;

  const slots = mockSlots();
  if (slots.remaining <= 0) throw new ApiError('sold_out');
  const sameSlot = mockLoad().filter(r => r.status !== 'cancelled' && r.order_type !== 'leaf' && r.visit_date === input.visitDate && r.visit_time === input.visitTime).length;
  if (sameSlot >= PRICING.unitsPerSlot) throw new ApiError('slot_full');
  let row: Reservation = {
    id: crypto.randomUUID(),
    code: mockCode(),
    created_at: new Date().toISOString(),
    name: input.name,
    phone: input.phone.replace(/\D/g, ''),
    channel: normalizeChannel(input.channel),
    product_id: 'unit',
    order_type: 'visit',
    kits: input.kits,
    tshirt_upgrades: 0,
    adults: input.adults,
    kids: input.kids,
    visit_date: input.visitDate,
    visit_time: input.visitTime,
    amount: calcAmount(input.adults, input.kids, input.kits),
    pay_method: 'transfer',
    status: 'pending',
    consent_marketing: input.consentMarketing,
    message_log: [],
  };
  row = mockLog(row, 'received');
  mockSave([row, ...mockLoad()]);
  return { reservation: row, orderId: `hjr-${row.id}`, mock: true };
}

export async function confirmCardPayment(paymentKey: string, orderId: string, amount: number): Promise<Reservation> {
  const res = await fetch('/api/payments-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentKey, orderId, amount }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(String(data.message ?? data.error ?? 'confirm_failed'));
  return data.reservation as Reservation;
}

export async function lookupReservation(code: string, phone4: string): Promise<{ reservation: Reservation; refundRate: number }> {
  const q = `?view=lookup&code=${encodeURIComponent(code.trim().toUpperCase())}&phone4=${encodeURIComponent(phone4)}`;
  const r = await call<{ reservation: Reservation; refundRate: number }>('GET', q);
  if (r !== 'mock') return r;
  const row = mockLoad().find(x => x.code === code.trim().toUpperCase() && (x.phone ?? '').slice(-4) === phone4);
  if (!row) throw new ApiError('not_found');
  return { reservation: row, refundRate: refundRateFor(row.visit_date) };
}

export async function selfCancel(code: string, phone4: string, reason: string): Promise<Reservation> {
  const r = await call<{ reservation: Reservation }>('POST', '', { action: 'self-cancel', code, phone4, reason });
  if (r !== 'mock') return r.reservation;
  return mockCancel(mockLoad().find(x => x.code === code.toUpperCase())?.id ?? '', reason || '고객 직접 취소', 'policy');
}

/* ── 관리자 ── */
export async function adminList(): Promise<{ reservations: Reservation[] } & SlotsInfo> {
  const r = await call<{ reservations: Reservation[] } & SlotsInfo>('GET', '?view=admin', undefined, true);
  if (r !== 'mock') return r;
  return { reservations: mockLoad(), ...mockSlots() };
}

function mockUpdate(id: string, fn: (r: Reservation) => Reservation): Reservation {
  const rows = mockLoad();
  const i = rows.findIndex(r => r.id === id);
  if (i < 0) throw new ApiError('not_found');
  rows[i] = fn(rows[i]);
  mockSave(rows);
  return rows[i];
}

function mockCancel(id: string, reason: string, refund: 'policy' | 'full' | 'none'): Reservation {
  return mockUpdate(id, r => {
    if (r.status === 'cancelled') throw new ApiError('already_cancelled');
    const rate = refund === 'full' ? 1 : refund === 'none' ? 0 : refundRateFor(r.visit_date);
    const paid = r.status !== 'pending';
    return mockLog({
      ...r,
      status: 'cancelled',
      cancelled_at: new Date().toISOString(),
      cancel_reason: reason,
      refund_amount: paid ? Math.round(r.amount * rate) : 0,
    }, 'cancelled');
  });
}

export async function adminSetStatus(id: string, status: 'paid' | 'confirmed' | 'visited'): Promise<Reservation> {
  const r = await call<{ reservation: Reservation }>('POST', '', { action: 'status', id, status }, true);
  if (r !== 'mock') return r.reservation;
  return mockUpdate(id, x => {
    const next = { ...x, status, paid_at: status === 'paid' && !x.paid_at ? new Date().toISOString() : x.paid_at };
    return status === 'visited' ? next : mockLog(next, status);
  });
}

export async function adminCancel(id: string, reason: string, refund: 'policy' | 'full' | 'none'): Promise<Reservation> {
  const r = await call<{ reservation: Reservation }>('POST', '', { action: 'cancel', id, reason, refund }, true);
  if (r !== 'mock') return r.reservation;
  return mockCancel(id, reason, refund);
}

export async function adminSendMessage(id: string, kind: MessageKind): Promise<Reservation> {
  const r = await call<{ reservation: Reservation }>('POST', '', { action: 'message', id, kind }, true);
  if (r !== 'mock') return r.reservation;
  return mockUpdate(id, x => mockLog(x, kind));
}

export async function adminSetMemo(id: string, memo: string): Promise<Reservation> {
  const r = await call<{ reservation: Reservation }>('POST', '', { action: 'memo', id, memo }, true);
  if (r !== 'mock') return r.reservation;
  return mockUpdate(id, x => ({ ...x, memo }));
}

/* ── 토스페이먼츠 결제창 ── */
const TOSS_SDK = 'https://js.tosspayments.com/v2/standard';

interface TossPaymentsInstance {
  payment(opts: { customerKey: string }): {
    requestPayment(req: Record<string, unknown>): Promise<void>;
  };
}
declare global {
  interface Window { TossPayments?: (clientKey: string) => TossPaymentsInstance }
}

function loadToss(): Promise<NonNullable<Window['TossPayments']>> {
  if (window.TossPayments) return Promise.resolve(window.TossPayments);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TOSS_SDK;
    s.onload = () => (window.TossPayments ? resolve(window.TossPayments) : reject(new Error('toss_sdk')));
    s.onerror = () => reject(new Error('toss_sdk'));
    document.head.appendChild(s);
  });
}

export const tossClientKey = (): string => (import.meta.env.VITE_TOSS_CLIENT_KEY as string | undefined)?.trim() ?? '';

export async function startCardPayment(row: Reservation, orderId: string, phone: string) {
  const Toss = await loadToss();
  const payment = Toss(tossClientKey()).payment({ customerKey: 'ANONYMOUS' });
  const origin = window.location.origin;
  await payment.requestPayment({
    method: 'CARD',
    amount: { currency: 'KRW', value: row.amount },
    orderId,
    orderName: `향재원 ${orderSummary(row)}`.slice(0, 100),
    customerName: row.name,
    customerMobilePhone: phone.replace(/\D/g, ''),
    successUrl: `${origin}/reserve/success`,
    failUrl: `${origin}/reserve/fail`,
  });
}
