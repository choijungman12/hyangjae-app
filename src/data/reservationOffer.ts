/**
 * 오픈기념 사전 고객 모집 (사전예약) — 요금·키트·정원·채널·안내 문구의 단일 원천
 *
 * 클라이언트(/reserve, /admin/reservations)와 서버(/api/reservations,
 * /api/payments-confirm)가 같은 파일을 읽습니다. 금액은 서버가 이 파일로
 * 다시 계산하므로, 화면에서 바꾼 금액은 결제에 반영되지 않습니다.
 *
 * ⚠️ 이 파일은 브라우저 API·React 를 쓰지 않습니다 (Edge 함수에서도 import).
 */

/* 🟢 EDIT:OFFER ─ 모집 회차 */
export const OFFER = {
  id: 'open-member-1',
  title: '오픈기념 사전 고객 모집',
  subtitle: '재배동 1동 단위 · 선착순 10팀',
  /** 모집 정원 (팀). 취소 건은 정원에서 빠집니다. */
  capacityTeams: 10,
  /** 방문 가능 시간대 */
  timeSlots: ['11:00', '13:00', '14:00', '15:00'],
  /** 방문 희망일 선택 가능 범위 (예약일 기준 며칠 뒤부터 며칠까지) */
  minDaysAhead: 3,
  maxDaysAhead: 120,
  /** 로메인 안내 — 사 온 로메인이 섞이므로 표기를 숨기지 않습니다 */
  produceNote: '로메인은 향재원 로메인과 제휴 농가 로메인을 함께 담습니다.',
} as const;

/* ──────────────────────────────────────────────
 * 요금 — 인원 + 고르는 키트 + 재배동 1동 최소 금액
 *  1팀 = 재배동 1동. (인원 금액 + 키트 금액) 합계가 최소 금액보다 적으면
 *  최소 금액을 받습니다. 같은 날 같은 시간에는 동 수만큼만 받습니다.
 * ────────────────────────────────────────────── */
/* 🟢 EDIT:PRICING */
export const PRICING = {
  /** 어른 1인 — 1인 농산물(아래 PRODUCE) */
  adult: 20000,
  /** 아이 1인 — 기본 키트 1개 + 1인 농산물(아래 PRODUCE). 추가 키트는 고른 만큼 더함 */
  kid: 25000,
  /** 재배동 1동 최소 금액 */
  minPerUnit: 40000,
  /** 1동 최대 인원 (어른 + 아이) */
  maxPeoplePerUnit: 6,
  /** 시간대마다 받을 수 있는 동 수 */
  unitsPerSlot: 8,
  /** 키트 종류당 최대 수량 */
  maxKitQty: 6,
  unitName: '재배동 1동',
} as const;

/* ──────────────────────────────────────────────
 * 1인 농산물 — 방문일에 따라 달라집니다
 *  고추냉이 잎 첫 수확(3월)부터는 로메인에 고추냉이 잎이 더해집니다.
 * ────────────────────────────────────────────── */
/* 🟢 EDIT:PRODUCE */
export const PRODUCE = {
  romaineG: 100,
  /** 고추냉이 잎 첫 수확일 — 이 날짜부터 방문하면 고추냉이 잎이 들어갑니다 */
  leafStart: '2027-03-01',
  wasabiLeafG: 20,
} as const;

export function producePerPerson(visitDate: string | undefined): { romaineG: number; wasabiLeafG: number } {
  const withLeaf = !!visitDate && visitDate >= PRODUCE.leafStart;
  return { romaineG: PRODUCE.romaineG, wasabiLeafG: withLeaf ? PRODUCE.wasabiLeafG : 0 };
}

export function produceLabel(visitDate: string | undefined): string {
  const p = producePerPerson(visitDate);
  return p.wasabiLeafG ? `로메인 ${p.romaineG}g + 고추냉이 잎 ${p.wasabiLeafG}g` : `로메인 ${p.romaineG}g`;
}

/* ──────────────────────────────────────────────
 * 3월 고추냉이 첫 잎 예약 (방문과 따로 받는 주문)
 *  가격 근거: 상품 기획서의 고추냉이 잎·줄기 200g 8,000원
 * ────────────────────────────────────────────── */
/* 🟢 EDIT:LEAF */
export const LEAF_PREORDER = {
  title: '3월 고추냉이 첫 잎 예약',
  harvestLabel: '2027년 3월 첫 수확',
  /** 받는 날 기준 — 취소·환불 규정 계산에도 씁니다 */
  harvestStart: '2027-03-01',
  packG: 200,
  pricePerPack: 8000,
  maxPacksPerOrder: 10,
  /** ⚠️ 확인 필요: 첫 수확에서 예약으로 내줄 총 팩 수 */
  capPacks: 100,
  /** ⚠️ 확인 필요: 택배비 */
  courierFee: 4000,
} as const;

export type LeafDelivery = 'pickup' | 'courier';

export function leafAmount(packs: number, delivery: LeafDelivery): number {
  const n = Math.max(0, Math.min(LEAF_PREORDER.maxPacksPerOrder, Math.floor(packs || 0)));
  return n * LEAF_PREORDER.pricePerPack + (n > 0 && delivery === 'courier' ? LEAF_PREORDER.courierFee : 0);
}

export function leafSummary(packs: number | undefined, delivery?: string | null): string {
  return `${LEAF_PREORDER.title} · ${LEAF_PREORDER.packG}g × ${packs ?? 0}${delivery === 'courier' ? ' · 택배' : ' · 농장 수령'}`;
}

/** 예전 꾸러미 상품 id — 저장 형식 호환용. 새 예약은 모두 'unit' */
export type ProductId = 'unit';

export type KitId = 'coloring' | 'plant' | 'ecobag' | 'plaster';

export interface KitOption {
  id: KitId;
  name: string;
  desc: string;
  price: number;
}

/** 아이 1인 요금에 들어 있는 기본 키트 */
export const BASE_KIT_ID: KitId = 'coloring';

/* 🟢 EDIT:KITS ─ 마루 키트 4종 (기본 키트 외에 고른 만큼 더해집니다) */
export const KIT_OPTIONS: KitOption[] = [
  { id: 'coloring', name: '마루 색칠 도안 세트', desc: '도안 8장 + 색연필',            price: 8000 },
  { id: 'plant',    name: '마루 미니 식물 키트', desc: '토분 + 흙 + 씨앗 + 물뿌리개',  price: 12000 },
  { id: 'ecobag',   name: '마루 에코백 색칠 키트', desc: '에코백 + 패브릭 마카',      price: 12000 },
  { id: 'plaster',  name: '마루 석고 페인팅 키트', desc: '석고 마루 + 물감 + 붓',     price: 13000 },
];

export const kitName = (id: string) => KIT_OPTIONS.find(k => k.id === id)?.name ?? id;

/** 키트 목록(같은 id 반복 = 수량)을 { id: 수량 } 으로 */
export function kitCounts(kits: readonly string[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of kits ?? []) out[k] = (out[k] ?? 0) + 1;
  return out;
}

/** 관리자·문자용: "기본 키트 2 + 추가: 에코백 1" */
export function kitSummary(kits: readonly string[] | undefined, kids = 0): string {
  const c = kitCounts(kits);
  const extra = Object.keys(c).map(id => `${kitName(id)} ${c[id]}`);
  const base = kids > 0 ? `기본 키트(${kitName(BASE_KIT_ID)}) ${kids}` : '';
  return [base, extra.length ? `추가: ${extra.join(', ')}` : ''].filter(Boolean).join(' + ') || '키트 없음';
}

export interface PriceBreakdown {
  adults: number;
  kids: number;
  peopleSum: number;
  kitSum: number;
  /** 최소 금액을 채우려고 더한 금액 (0 이면 없음) */
  minTopUp: number;
  total: number;
}

/** 서버·클라이언트 공통 금액 계산 */
export function priceBreakdown(adults: number, kids: number, kits: readonly string[]): PriceBreakdown {
  const a = Math.max(0, Math.floor(adults || 0));
  const k = Math.max(0, Math.floor(kids || 0));
  const peopleSum = a * PRICING.adult + k * PRICING.kid;
  const kitSum = (kits ?? []).reduce((s, id) => s + (KIT_OPTIONS.find(o => o.id === id)?.price ?? 0), 0);
  const minTopUp = Math.max(0, PRICING.minPerUnit - peopleSum - kitSum);
  return { adults: a, kids: k, peopleSum, kitSum, minTopUp, total: peopleSum + kitSum + minTopUp };
}

export function calcAmount(adults: number, kids: number, kits: readonly string[]): number {
  return priceBreakdown(adults, kids, kits).total;
}

/** 화면·문자에 쓰는 방문 예약 요약: "재배동 1동 · 어른 2 · 아이 2" */
export function unitSummary(adults: number | undefined, kids: number | undefined): string {
  return `${PRICING.unitName} · 어른 ${adults ?? 0} · 아이 ${kids ?? 0}`;
}

export type OrderType = 'visit' | 'leaf';

/** 예약 한 건 요약 — 방문 / 첫 잎 예약 공통 */
export function orderSummary(r: { order_type?: string | null; adults?: number; kids?: number; leaf_packs?: number | null; delivery?: string | null }): string {
  return r.order_type === 'leaf' ? leafSummary(r.leaf_packs ?? 0, r.delivery) : unitSummary(r.adults, r.kids);
}

/* ──────────────────────────────────────────────
 * 유입 채널
 *  - 예약 링크에 ?ch=<id> 가 붙어 들어오면 그 채널로 기록합니다.
 *  - nt_source / nt_medium 은 스마트스토어 NT 파라미터와 같은 값을 써서
 *    스마트스토어 통계와 나란히 비교할 수 있게 했습니다 (영문만 허용).
 * ────────────────────────────────────────────── */
export interface ReservationChannel {
  id: string;
  label: string;
  ntSource: string;
  ntMedium: string;
  /** 오프라인 채널은 QR 로 배포합니다 */
  offline?: boolean;
}

/* 🟢 EDIT:CHANNELS */
export const RESERVATION_CHANNELS: ReservationChannel[] = [
  { id: 'daangn',     label: '당근',            ntSource: 'daangn',     ntMedium: 'local' },
  { id: 'instagram',  label: '인스타그램',       ntSource: 'instagram',  ntMedium: 'social' },
  { id: 'momcafe-gn', label: '맘카페(강남)',     ntSource: 'naver_cafe', ntMedium: 'community' },
  { id: 'momcafe-sc', label: '맘카페(서초)',     ntSource: 'naver_cafe', ntMedium: 'community' },
  { id: 'blog',       label: '네이버 블로그',    ntSource: 'naver_blog', ntMedium: 'social' },
  { id: 'kakao',      label: '카카오톡 공유',    ntSource: 'kakao',      ntMedium: 'messenger' },
  { id: 'apt',        label: '아파트 게시판',    ntSource: 'apt_board',  ntMedium: 'offline', offline: true },
  { id: 'kinder',     label: '유치원·어린이집',  ntSource: 'kindergarten', ntMedium: 'offline', offline: true },
  { id: 'referral',   label: '지인 소개',        ntSource: 'referral',   ntMedium: 'word_of_mouth' },
];

export const UNKNOWN_CHANNEL = 'direct';

export function channelLabel(id: string | undefined | null): string {
  if (!id || id === UNKNOWN_CHANNEL) return '직접 방문';
  return RESERVATION_CHANNELS.find(c => c.id === id)?.label ?? id;
}

/** 링크에 들어오는 채널 값 정리 — 등록된 채널만 인정 */
export function normalizeChannel(raw: string | null | undefined): string {
  if (!raw) return UNKNOWN_CHANNEL;
  const v = String(raw).trim().toLowerCase();
  return RESERVATION_CHANNELS.some(c => c.id === v) ? v : UNKNOWN_CHANNEL;
}

/* ──────────────────────────────────────────────
 * 예약 상태
 * ────────────────────────────────────────────── */
export type ReservationStatus = 'pending' | 'paid' | 'confirmed' | 'visited' | 'cancelled';

export const STATUS_LABEL: Record<ReservationStatus, string> = {
  pending: '결제 대기',
  paid: '결제 완료',
  confirmed: '방문 확정',
  visited: '방문 완료',
  cancelled: '취소',
};

/* ──────────────────────────────────────────────
 * 고객 안내 문자 (SMS / 알림톡 공통 본문)
 *  - {name} {product} {date} {time} {amount} {code} {account} {phone}
 *  - 알림톡은 카카오에 승인받은 템플릿과 글자가 같아야 발송됩니다.
 *    템플릿 등록 시 아래 문구를 그대로 쓰고 {x} 를 #{x} 로 바꾸세요.
 * ────────────────────────────────────────────── */
export type MessageKind = 'received' | 'paid' | 'confirmed' | 'cancelled' | 'reminder';

/* 🟢 EDIT:MESSAGES */
export const MESSAGE_TEMPLATES: Record<MessageKind, string> = {
  received:
    '[향재원] {name}님, 오픈기념 사전 예약이 접수됐어요.\n' +
    '{product} · {date} {time}\n' +
    '금액 {amount}원\n' +
    '{account}\n' +
    '예약번호 {code}',
  paid:
    '[향재원] {name}님, 결제가 완료됐어요.\n' +
    '{product} · {date} {time}\n' +
    '방문 사흘 전에 다시 안내드릴게요. 예약번호 {code}',
  confirmed:
    '[향재원] {name}님, 방문이 확정됐어요.\n' +
    '{date} {time} · 서울 서초구 남부순환로342길 56-109\n' +
    '농장 안에서는 음식을 드실 수 없어요. 문의 {phone}',
  cancelled:
    '[향재원] {name}님, 예약이 취소됐어요.\n' +
    '결제하신 금액은 카드사 사정에 따라 3~7일 안에 돌아갑니다.\n' +
    '예약번호 {code} · 문의 {phone}',
  reminder:
    '[향재원] {name}님, 방문일이 다가왔어요.\n' +
    '{date} {time} · 고르신 마루 키트와 로메인을 준비해 둘게요.\n' +
    '문의 {phone}',
};

export function fillTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? '' : String(vars[k])));
}

/** 취소·환불 규정 (화면 고지용 · 서버의 환불 계산에도 사용) */
export const CANCEL_POLICY = [
  { daysBefore: 3, refundRate: 1, label: '방문 3일 전까지 취소: 전액 환불' },
  { daysBefore: 1, refundRate: 0.5, label: '방문 1~2일 전 취소: 50% 환불' },
  { daysBefore: 0, refundRate: 0, label: '방문 당일 취소·미방문: 환불 불가 (꾸러미는 택배로 보내드려요)' },
] as const;

/** 한국 시간 기준 오늘 날짜 (YYYY-MM-DD) */
export function todayKST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now);
}

/** 방문일까지 남은 날 수 (한국 날짜 기준) */
export function daysUntil(visitDate: string, now: Date = new Date()): number {
  const a = Date.parse(todayKST(now) + 'T00:00:00Z');
  const b = Date.parse(visitDate + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

export function refundRateFor(visitDate: string, now: Date = new Date()): number {
  const days = daysUntil(visitDate, now);
  for (const p of CANCEL_POLICY) if (days >= p.daysBefore) return p.refundRate;
  return 0;
}
