import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/PageHeader';
import NoFoodNotice from '@/components/NoFoodNotice';
import { useCustomImage } from '@/hooks/useCustomImage';
import {
  OFFER,
  PRICING,
  KIT_OPTIONS,
  CANCEL_POLICY,
  STATUS_LABEL,
  priceBreakdown,
  orderSummary,
  produceLabel,
  kitName,
  BASE_KIT_ID,
  PRODUCE,
  LEAF_PREORDER,
  leafAmount,
  type LeafDelivery,
  normalizeChannel,
  todayKST,
  type KitId,
} from '@/data/reservationOffer';
import {
  fetchSlots,
  createReservation,
  createLeafReservation,
  startCardPayment,
  tossClientKey,
  lookupReservation,
  selfCancel,
  ApiError,
  type SlotsInfo,
  type Reservation,
} from '@/lib/reservations';

/**
 * 오픈기념 사전 고객 모집 — 사전예약 (공개)
 *
 * 채널 링크 예: /reserve?ch=daangn
 * 링크의 ch 값은 이 창이 열려 있는 동안 기억해 두었다가 예약과 함께 저장합니다.
 */

const CH_KEY = 'hyangjae_reserve_channel';

const FIELD_MSG: Record<string, string> = {
  name: '이름을 적어 주세요.',
  phone: '휴대폰 번호를 확인해 주세요.',
  product: '꾸러미를 골라 주세요.',
  kits: '키트를 모두 골라 주세요.',
  adults: '어른 수를 확인해 주세요.',
  people: `한 동에는 최대 ${PRICING.maxPeoplePerUnit}명까지 들어갈 수 있어요.`,
  kids: '아이 수를 확인해 주세요.',
  visitDate: '방문 희망일을 확인해 주세요.',
  visitTime: '방문 시간을 골라 주세요.',
  consentPrivacy: '개인정보 수집·이용에 동의해 주세요.',
  payMethod: '카드 결제를 지금 쓸 수 없어요. 계좌이체를 골라 주세요.',
};

function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const won = (n: number) => n.toLocaleString('ko-KR') + '원';

export default function ReservePage() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState<'visit' | 'leaf'>(params.get('type') === 'leaf' ? 'leaf' : 'visit');
  const maru = useCustomImage('mascot-maru', '/brand/maru.jpg');

  const channel = useMemo(() => {
    const fromUrl = params.get('ch');
    if (fromUrl) {
      try { sessionStorage.setItem(CH_KEY, fromUrl); } catch { /* 무시 */ }
      return normalizeChannel(fromUrl);
    }
    try { return normalizeChannel(sessionStorage.getItem(CH_KEY)); } catch { return normalizeChannel(null); }
  }, [params]);

  const [slots, setSlots] = useState<SlotsInfo | null>(null);
  const [kitQty, setKitQty] = useState<Record<KitId, number>>({ coloring: 0, plant: 0, ecobag: 0, plaster: 0 });
  const kits = useMemo(
    () => KIT_OPTIONS.flatMap(o => Array.from({ length: kitQty[o.id] ?? 0 }, () => o.id)),
    [kitQty],
  );
  const [adults, setAdults] = useState(2);
  const [kids, setKids] = useState(2);
  const maxPeople = PRICING.maxPeoplePerUnit;
  const today = todayKST();
  const minDate = addDays(today, OFFER.minDaysAhead);
  const maxDate = addDays(today, OFFER.maxDaysAhead);
  const [visitDate, setVisitDate] = useState(minDate);
  const [visitTime, setVisitTime] = useState<string>(OFFER.timeSlots[0]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [payMethod, setPayMethod] = useState<'card' | 'transfer'>('transfer');
  const [consentPrivacy, setConsentPrivacy] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<Reservation | null>(null);

  const cardAvailable = !!(slots?.card && tossClientKey());

  useEffect(() => {
    fetchSlots().then(s => {
      setSlots(s);
      if (s.card && tossClientKey()) setPayMethod('card');
    }).catch(() => setSlots(null));
  }, []);

  const price = priceBreakdown(adults, kids, kits);
  const amount = price.total;
  const soldOut = !!slots && slots.remaining <= 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const local: string[] = [];
    if (!name.trim()) local.push('name');
    if (!/^01\d{8,9}$/.test(phone.replace(/\D/g, ''))) local.push('phone');
    if (!consentPrivacy) local.push('consentPrivacy');
    setErrors(local);
    if (local.length) return;

    setBusy(true);
    try {
      const { reservation, orderId, mock } = await createReservation({
        name: name.trim(),
        phone,
        kits,
        adults,
        kids,
        visitDate,
        visitTime,
        payMethod: cardAvailable ? payMethod : 'transfer',
        channel,
        consentPrivacy,
        consentMarketing,
        website,
      });
      if (!mock && payMethod === 'card' && cardAvailable) {
        await startCardPayment(reservation, orderId, phone); // 결제창으로 이동
        return;
      }
      setDone(reservation);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'sold_out') setErrors(['sold_out']);
        else setErrors(err.fields?.length ? err.fields : [err.code]);
      } else {
        setErrors(['network']);
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) return <DoneView reservation={done} bankAccount={slots?.bankAccount ?? null} mock={!!slots?.mock} maru={maru} />;

  return (
    <div className="min-h-screen mesh-bg pb-safe overflow-x-hidden">
      <PageHeader title={OFFER.title} subtitle={OFFER.subtitle} backTo="/" />

      {/* ── 상단 ── */}
      <section className="px-4 pt-5">
        <div className="glass-card p-5 flex items-center gap-4">
          <img src={maru} alt="향재원 마스코트 마루" className="w-24 h-24 rounded-2xl object-cover flex-none" />
          <div className="min-w-0">
            <p className="text-[19px] leading-snug font-black text-gray-900 dark:text-gray-50 break-keep">
              고추냉이가 자라는<br />서울 도심 농장에서 쉬어 가세요
            </p>
            <p className="mt-1.5 text-[13px] text-gray-600 dark:text-gray-300">
              한 팀이 재배동 1동을 쓰고, 아이마다 기본 키트에 원하는 키트를 더해요.
            </p>
          </div>
        </div>

        <div className="glass-card mt-3 p-4" aria-live="polite">
          {slots ? (
            <>
              <div className="flex items-baseline justify-between">
                <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
                  {soldOut ? '모집이 마감됐어요' : `남은 자리 ${slots.remaining}팀`}
                </p>
                <p className="text-xs text-gray-500">정원 {slots.capacity}팀</p>
              </div>
              <div className="mt-2 h-2.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                <div className="h-full bg-wasabi-500" style={{ width: `${Math.min(100, (slots.taken / slots.capacity) * 100)}%` }} />
              </div>
              {slots.mock && (
                <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">
                  테스트 모드 — 예약은 이 기기에만 저장되고 문자·결제는 나가지 않아요.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-500">남은 자리를 확인하고 있어요…</p>
          )}
        </div>
      </section>

      <nav className="px-4 pt-4 grid grid-cols-2 gap-2" aria-label="예약 종류">
        {([['visit', '농장 방문 예약'], ['leaf', LEAF_PREORDER.title]] as ['visit' | 'leaf', string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
            className={`min-h-[48px] rounded-xl text-sm font-black ${mode === k ? 'bg-wasabi-600 text-white' : 'bg-white/80 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
            {l}
          </button>
        ))}
      </nav>

      {mode === 'leaf' ? (
        <LeafForm channel={channel} slots={slots} cardAvailable={cardAvailable} onDone={setDone} />
      ) : (
      <form onSubmit={submit} className="px-4 pt-5 pb-10 space-y-5" noValidate>
        {/* 인원 · 요금 */}
        <fieldset className="glass-card p-4">
          <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">인원</legend>
          <div className="mt-2 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-gray-700 dark:text-gray-200">
                <b>어른</b> <span className="text-gray-500">1인 {won(PRICING.adult)} · {produceLabel(visitDate)}</span>
              </span>
              <Stepper id="adults" value={adults} min={1} max={maxPeople - kids} onChange={setAdults} label="어른 수" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-gray-700 dark:text-gray-200">
                <b>아이</b> <span className="text-gray-500">1인 {won(PRICING.kid)} · 기본 키트 + {produceLabel(visitDate)}</span>
              </span>
              <Stepper id="kids" value={kids} min={0} max={maxPeople - adults} onChange={setKids} label="아이 수" />
            </div>
          </div>
          <p className="mt-3 text-[12px] text-gray-500 dark:text-gray-400">
            한 팀이 {PRICING.unitName}을 씁니다. 최대 {maxPeople}명, 키트까지 합쳐 1동 최소 {won(PRICING.minPerUnit)}이에요.
          </p>
          <p className="mt-1 text-[12px] text-wasabi-700 dark:text-wasabi-300">
            {PRODUCE.leafStart.slice(5, 7).replace(/^0/, '')}월 {PRODUCE.leafStart.slice(8).replace(/^0/, '')}일부터 오시면 1인당 고추냉이 잎 {PRODUCE.wasabiLeafG}g이 더해져요.
          </p>

          <div className="mt-3 rounded-xl bg-white/70 dark:bg-gray-800/70 p-3 text-[13px] space-y-1">
            <div className="flex justify-between"><span>어른 {adults}명 + 아이 {kids}명</span><span>{won(price.peopleSum)}</span></div>
            {kids > 0 && (
              <div className="flex justify-between text-gray-500"><span>기본 키트({kitName(BASE_KIT_ID)}) × {kids}</span><span>포함</span></div>
            )}
            {price.minTopUp > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-300">
                <span>1동 최소 금액 채움</span><span>+{won(price.minTopUp)}</span>
              </div>
            )}
            {KIT_OPTIONS.filter(o => kitQty[o.id] > 0).map(o => (
              <div key={o.id} className="flex justify-between">
                <span>{o.name} × {kitQty[o.id]}</span><span>+{won(o.price * kitQty[o.id])}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-gray-200 dark:border-gray-700 pt-1 font-black text-gray-900 dark:text-gray-50">
              <span>합계</span><span>{won(amount)}</span>
            </div>
          </div>
          <p className="mt-2 text-[11.5px] text-gray-500 dark:text-gray-400">{OFFER.produceNote}</p>
        </fieldset>

        {/* 키트 */}
        <fieldset className="glass-card p-4">
          <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">추가 키트 고르기</legend>
          <p className="mt-1 text-[12px] text-gray-500 dark:text-gray-400">
            아이 요금에는 기본 키트({kitName(BASE_KIT_ID)})가 들어 있어요. 더 하고 싶은 키트만 고르면 그 금액만 더해져요.
          </p>
          <ul className="mt-3 space-y-2">
            {KIT_OPTIONS.map(o => (
              <li key={o.id}
                className={`flex items-center gap-3 rounded-xl border-2 p-3 ${kitQty[o.id] > 0 ? 'border-wasabi-500 bg-wasabi-50 dark:bg-wasabi-900/30' : 'border-gray-200 dark:border-gray-700'}`}>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-bold text-gray-900 dark:text-gray-50">{o.name}</span>
                  <span className="block text-[12px] text-gray-500 dark:text-gray-400">{o.desc}</span>
                  <span className="block text-[13px] font-black text-wasabi-700 dark:text-wasabi-300">+{won(o.price)}</span>
                </span>
                <Stepper id={`kit-${o.id}`} value={kitQty[o.id] ?? 0} min={0} max={PRICING.maxKitQty}
                  onChange={n => setKitQty(q => ({ ...q, [o.id]: n }))} label={o.name} />
              </li>
            ))}
          </ul>
        </fieldset>

        {/* 방문 */}
        <fieldset className="glass-card p-4">
          <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">방문 일정</legend>
          <label htmlFor="visit-date" className="mt-2 block text-xs font-bold text-gray-600 dark:text-gray-300">방문 희망일</label>
          <input id="visit-date" type="date" value={visitDate} min={minDate} max={maxDate}
            onChange={e => setVisitDate(e.target.value)}
            className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
          <p className="mt-3 text-xs font-bold text-gray-600 dark:text-gray-300">시간</p>
          <div className="mt-1 grid grid-cols-4 gap-2" role="radiogroup" aria-label="방문 시간">
            {OFFER.timeSlots.map(t => (
              <button key={t} type="button" role="radio" aria-checked={visitTime === t}
                onClick={() => setVisitTime(t)}
                className={`min-h-[44px] rounded-xl text-sm font-bold ${visitTime === t ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
                {t}
              </button>
            ))}
          </div>
        </fieldset>

        {/* 예약자 */}
        <fieldset className="glass-card p-4">
          <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">예약하시는 분</legend>
          <label htmlFor="r-name" className="mt-2 block text-xs font-bold text-gray-600 dark:text-gray-300">이름</label>
          <input id="r-name" value={name} onChange={e => setName(e.target.value)} maxLength={20} autoComplete="name"
            className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
          <label htmlFor="r-phone" className="mt-3 block text-xs font-bold text-gray-600 dark:text-gray-300">휴대폰 번호</label>
          <input id="r-phone" value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel"
            placeholder="010-0000-0000"
            className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
          <p className="mt-1 text-[11px] text-gray-500">예약 안내 문자가 이 번호로 가요.</p>

          {/* 스팸 방지용 칸 — 사람에게는 보이지 않음 */}
          <input value={website} onChange={e => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"
            aria-hidden="true" className="hidden" name="website" />

          <p className="mt-4 text-xs font-bold text-gray-600 dark:text-gray-300">결제 방법</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={payMethod === 'card'} disabled={!cardAvailable}
              onClick={() => setPayMethod('card')}
              className={`min-h-[44px] rounded-xl text-sm font-bold disabled:opacity-40 ${payMethod === 'card' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
              카드 · 간편결제
            </button>
            <button type="button" aria-pressed={payMethod === 'transfer'}
              onClick={() => setPayMethod('transfer')}
              className={`min-h-[44px] rounded-xl text-sm font-bold ${payMethod === 'transfer' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
              계좌이체
            </button>
          </div>
          {!cardAvailable && <p className="mt-1 text-[11px] text-gray-500">카드 결제는 준비 중이에요. 계좌이체로 예약해 주세요.</p>}
        </fieldset>

        {/* 안내 · 동의 */}
        <section className="glass-card p-4 space-y-3">
          <div>
            <p className="text-sm font-black text-gray-900 dark:text-gray-50">취소·환불</p>
            <ul className="mt-1 space-y-0.5 text-[12.5px] text-gray-600 dark:text-gray-300">
              {CANCEL_POLICY.map(p => <li key={p.label}>· {p.label}</li>)}
            </ul>
          </div>
          <NoFoodNotice variant="banner" />
          <label className="flex items-start gap-2.5 min-h-[44px]">
            <input type="checkbox" checked={consentPrivacy} onChange={e => setConsentPrivacy(e.target.checked)}
              className="mt-1 w-5 h-5 accent-wasabi-600" />
            <span className="text-[12.5px] text-gray-700 dark:text-gray-200">
              <b>(필수)</b> 개인정보 수집·이용 동의 — 이름·휴대폰 번호·방문일을 예약 확인과 안내 문자 발송에만 쓰고,
              방문일로부터 1년 뒤 지웁니다.
            </span>
          </label>
          <label className="flex items-start gap-2.5 min-h-[44px]">
            <input type="checkbox" checked={consentMarketing} onChange={e => setConsentMarketing(e.target.checked)}
              className="mt-1 w-5 h-5 accent-wasabi-600" />
            <span className="text-[12.5px] text-gray-700 dark:text-gray-200">
              (선택) 다음 수확·꾸러미 소식을 문자로 받을게요.
            </span>
          </label>
        </section>

        {errors.length > 0 && (
          <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-700 dark:text-red-200">
            {errors.map(e => (
              <p key={e}>
                {e === 'sold_out' ? '아쉽지만 정원이 모두 찼어요.'
                  : e === 'slot_full' ? '그 시간은 재배동이 모두 찼어요. 다른 시간을 골라 주세요.'
                  : e === 'network' ? '연결이 불안정해요. 잠시 뒤 다시 눌러 주세요.'
                  : FIELD_MSG[e] ?? '예약을 받지 못했어요. 다시 시도해 주세요.'}
              </p>
            ))}
          </div>
        )}

        <button type="submit" disabled={busy || soldOut}
          className="w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-wasabi-500 to-emeraldgreen-700 text-white text-base font-black shadow-lg disabled:opacity-50">
          {soldOut ? '모집 마감' : busy ? '접수 중…' : `${won(amount)} 예약하기`}
        </button>
      </form>
      )}

      <LookupSection />
    </div>
  );
}

function Stepper({ id, value, min, max, onChange, label }: {
  id: string; value: number; min: number; max: number; onChange: (n: number) => void; label: string;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} 줄이기`} disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="w-11 h-11 rounded-xl bg-gray-100 dark:bg-gray-800 text-lg font-bold disabled:opacity-40">−</button>
      <output id={id} className="w-7 text-center text-base font-black text-gray-900 dark:text-gray-50">{value}</output>
      <button type="button" aria-label={`${label} 늘리기`} disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="w-11 h-11 rounded-xl bg-gray-100 dark:bg-gray-800 text-lg font-bold disabled:opacity-40">+</button>
    </div>
  );
}

export function DoneView({ reservation, bankAccount, mock, maru }: {
  reservation: Reservation; bankAccount: string | null; mock: boolean; maru: string;
}) {
  const paid = reservation.status !== 'pending';
  return (
    <div className="min-h-screen mesh-bg pb-safe overflow-x-hidden">
      <PageHeader title="예약이 접수됐어요" backTo="/" />
      <section className="px-4 pt-6 pb-10">
        <div className="glass-card p-6 text-center">
          <img src={maru} alt="" aria-hidden="true" className="w-28 h-28 mx-auto rounded-2xl object-cover" />
          <p className="mt-3 text-xl font-black text-gray-900 dark:text-gray-50">
            {paid ? '결제까지 끝났어요' : '예약이 접수됐어요'}
          </p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">안내 문자를 보내드렸어요.</p>
          <dl className="mt-5 text-left text-sm divide-y divide-gray-200 dark:divide-gray-700">
            {[
              ['예약번호', reservation.code],
              ['예약', orderSummary(reservation)],
              reservation.order_type === 'leaf'
                ? ['받는 날', LEAF_PREORDER.harvestLabel]
                : ['방문', `${reservation.visit_date} ${reservation.visit_time}`],
              ['금액', won(reservation.amount)],
              ['상태', STATUS_LABEL[reservation.status]],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between py-2">
                <dt className="text-gray-500">{k}</dt>
                <dd className="font-bold text-gray-900 dark:text-gray-50">{v}</dd>
              </div>
            ))}
          </dl>
          {!paid && (
            <p className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-900/30 p-3 text-[13px] text-amber-800 dark:text-amber-200 text-left">
              {bankAccount
                ? <>입금 계좌 <b>{bankAccount}</b><br />입금이 확인되면 결제 완료 문자를 드려요.</>
                : <>입금 계좌는 문자로 안내드려요. 입금이 확인되면 결제 완료 문자를 드려요.</>}
            </p>
          )}
          {mock && <p className="mt-3 text-[11px] text-amber-700">테스트 모드 — 실제 문자·결제는 나가지 않았어요.</p>}
          <p className="mt-4 text-[12px] text-gray-500">예약번호와 휴대폰 뒷자리로 아래에서 조회·취소할 수 있어요.</p>
          <Link to="/reserve#lookup" onClick={() => window.location.reload()}
            className="mt-4 inline-flex min-h-[44px] items-center px-5 rounded-xl bg-gray-900 text-white text-sm font-bold">
            예약 조회·취소
          </Link>
        </div>
      </section>
    </div>
  );
}

function LeafForm({ channel, slots, cardAvailable, onDone }: {
  channel: string; slots: SlotsInfo | null; cardAvailable: boolean; onDone: (r: Reservation) => void;
}) {
  const [packs, setPacks] = useState(1);
  const [delivery, setDelivery] = useState<LeafDelivery>('pickup');
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [payMethod, setPayMethod] = useState<'card' | 'transfer'>(cardAvailable ? 'card' : 'transfer');
  const [consentPrivacy, setConsentPrivacy] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const amount = leafAmount(packs, delivery);
  const left = slots?.leafRemaining ?? LEAF_PREORDER.capPacks;
  const soldOut = !!slots && left <= 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const local: string[] = [];
    if (!name.trim()) local.push('name');
    if (!/^01\d{8,9}$/.test(phone.replace(/\D/g, ''))) local.push('phone');
    if (delivery === 'courier' && address.trim().length < 5) local.push('address');
    if (!consentPrivacy) local.push('consentPrivacy');
    setErrors(local);
    if (local.length) return;
    setBusy(true);
    try {
      const { reservation, orderId, mock } = await createLeafReservation({
        name: name.trim(), phone, leafPacks: packs, delivery, address: address.trim(),
        payMethod: cardAvailable ? payMethod : 'transfer', channel, consentPrivacy, consentMarketing, website,
      });
      if (!mock && payMethod === 'card' && cardAvailable) {
        await startCardPayment(reservation, orderId, phone);
        return;
      }
      onDone(reservation);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrors(err instanceof ApiError ? (err.fields?.length ? err.fields : [err.code]) : ['network']);
    } finally {
      setBusy(false);
    }
  };

  const msg: Record<string, string> = {
    name: '이름을 적어 주세요.', phone: '휴대폰 번호를 확인해 주세요.', address: '택배 받을 주소를 적어 주세요.',
    leafPacks: `한 번에 ${LEAF_PREORDER.maxPacksPerOrder}팩까지 예약할 수 있어요.`,
    consentPrivacy: '개인정보 수집·이용에 동의해 주세요.', leaf_sold_out: '첫 잎 예약 수량이 모두 찼어요.',
    network: '연결이 불안정해요. 잠시 뒤 다시 눌러 주세요.',
  };

  return (
    <form onSubmit={submit} className="px-4 pt-5 pb-10 space-y-5" noValidate>
      <fieldset className="glass-card p-4">
        <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">{LEAF_PREORDER.title}</legend>
        <p className="mt-1 text-[13px] text-gray-600 dark:text-gray-300">
          {LEAF_PREORDER.harvestLabel} 고추냉이 잎·줄기를 먼저 예약하세요. 수확하는 대로 차례로 보내드려요.
        </p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm text-gray-700 dark:text-gray-200">
            <b>{LEAF_PREORDER.packG}g 1팩</b> <span className="text-gray-500">{won(LEAF_PREORDER.pricePerPack)}</span>
          </span>
          <Stepper id="leaf-packs" value={packs} min={1} max={Math.max(1, Math.min(LEAF_PREORDER.maxPacksPerOrder, left))} onChange={setPacks} label="팩 수" />
        </div>
        {slots && <p className="mt-1 text-[11.5px] text-gray-500">남은 수량 {left}팩</p>}

        <p className="mt-4 text-xs font-bold text-gray-600 dark:text-gray-300">받는 방법</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={delivery === 'pickup'} onClick={() => setDelivery('pickup')}
            className={`min-h-[44px] rounded-xl text-sm font-bold ${delivery === 'pickup' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
            농장에서 받기
          </button>
          <button type="button" aria-pressed={delivery === 'courier'} onClick={() => setDelivery('courier')}
            className={`min-h-[44px] rounded-xl text-sm font-bold ${delivery === 'courier' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
            택배 +{won(LEAF_PREORDER.courierFee)}
          </button>
        </div>
        {delivery === 'courier' && (
          <>
            <label htmlFor="leaf-address" className="mt-3 block text-xs font-bold text-gray-600 dark:text-gray-300">받을 주소</label>
            <input id="leaf-address" value={address} onChange={e => setAddress(e.target.value)} maxLength={200} autoComplete="street-address"
              className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
          </>
        )}
        <div className="mt-3 flex justify-between rounded-xl bg-white/70 dark:bg-gray-800/70 p-3 text-[14px] font-black text-gray-900 dark:text-gray-50">
          <span>합계</span><span>{won(amount)}</span>
        </div>
      </fieldset>

      <fieldset className="glass-card p-4">
        <legend className="px-1 text-sm font-black text-gray-900 dark:text-gray-50">예약하시는 분</legend>
        <label htmlFor="lf-name" className="mt-2 block text-xs font-bold text-gray-600 dark:text-gray-300">이름</label>
        <input id="lf-name" value={name} onChange={e => setName(e.target.value)} maxLength={20} autoComplete="name"
          className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
        <label htmlFor="lf-phone" className="mt-3 block text-xs font-bold text-gray-600 dark:text-gray-300">휴대폰 번호</label>
        <input id="lf-phone" value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="010-0000-0000"
          className="mt-1 w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
        <input value={website} onChange={e => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" name="website" />
        <p className="mt-4 text-xs font-bold text-gray-600 dark:text-gray-300">결제 방법</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={payMethod === 'card'} disabled={!cardAvailable} onClick={() => setPayMethod('card')}
            className={`min-h-[44px] rounded-xl text-sm font-bold disabled:opacity-40 ${payMethod === 'card' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
            카드 · 간편결제
          </button>
          <button type="button" aria-pressed={payMethod === 'transfer'} onClick={() => setPayMethod('transfer')}
            className={`min-h-[44px] rounded-xl text-sm font-bold ${payMethod === 'transfer' ? 'bg-wasabi-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
            계좌이체
          </button>
        </div>
      </fieldset>

      <section className="glass-card p-4 space-y-3">
        <p className="text-[12.5px] text-gray-600 dark:text-gray-300">
          수확 전까지는 언제든 전액 환불돼요. 수확이 늦어지면 문자로 먼저 알려드려요.
        </p>
        <label className="flex items-start gap-2.5 min-h-[44px]">
          <input type="checkbox" checked={consentPrivacy} onChange={e => setConsentPrivacy(e.target.checked)} className="mt-1 w-5 h-5 accent-wasabi-600" />
          <span className="text-[12.5px] text-gray-700 dark:text-gray-200">
            <b>(필수)</b> 개인정보 수집·이용 동의 — 이름·휴대폰 번호{delivery === 'courier' ? '·주소' : ''}를 예약 확인과 발송·안내 문자에만 쓰고, 수령 후 1년 뒤 지웁니다.
          </span>
        </label>
        <label className="flex items-start gap-2.5 min-h-[44px]">
          <input type="checkbox" checked={consentMarketing} onChange={e => setConsentMarketing(e.target.checked)} className="mt-1 w-5 h-5 accent-wasabi-600" />
          <span className="text-[12.5px] text-gray-700 dark:text-gray-200">(선택) 다음 수확 소식을 문자로 받을게요.</span>
        </label>
      </section>

      {errors.length > 0 && (
        <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-700 dark:text-red-200">
          {errors.map(e => <p key={e}>{msg[e] ?? '예약을 받지 못했어요. 다시 시도해 주세요.'}</p>)}
        </div>
      )}

      <button type="submit" disabled={busy || soldOut}
        className="w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-wasabi-500 to-emeraldgreen-700 text-white text-base font-black shadow-lg disabled:opacity-50">
        {soldOut ? '예약 마감' : busy ? '접수 중…' : `${won(amount)} 첫 잎 예약하기`}
      </button>
    </form>
  );
}

function LookupSection() {
  const [code, setCode] = useState('');
  const [phone4, setPhone4] = useState('');
  const [found, setFound] = useState<{ reservation: Reservation; refundRate: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setFound(null); setBusy(true);
    try { setFound(await lookupReservation(code, phone4)); }
    catch { setMsg('예약을 찾지 못했어요. 예약번호와 휴대폰 뒷자리 4개를 확인해 주세요.'); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!found) return;
    setBusy(true); setMsg('');
    try {
      const r = await selfCancel(found.reservation.code, phone4, '고객 직접 취소');
      setFound({ ...found, reservation: r });
      setMsg(r.refund_amount ? `취소됐어요. ${won(r.refund_amount)}이 환불돼요.` : '취소됐어요.');
    } catch (err) {
      const c = err instanceof ApiError ? err.code : '';
      setMsg(c === 'too_late' ? '방문 당일에는 직접 취소할 수 없어요. 010-4929-0070으로 연락 주세요.'
        : '취소하지 못했어요. 010-4929-0070으로 연락 주세요.');
    } finally { setBusy(false); }
  };

  const r = found?.reservation;
  const canCancel = r && r.status !== 'cancelled' && r.status !== 'visited' && (r.status === 'pending' || found.refundRate > 0);

  return (
    <section id="lookup" className="px-4 pb-16">
      <form onSubmit={lookup} className="glass-card p-4">
        <p className="text-sm font-black text-gray-900 dark:text-gray-50">내 예약 조회·취소</p>
        <div className="mt-2 grid grid-cols-[1fr_96px] gap-2">
          <label className="sr-only" htmlFor="lk-code">예약번호</label>
          <input id="lk-code" value={code} onChange={e => setCode(e.target.value)} placeholder="예약번호 (HJ…)"
            className="min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base uppercase" />
          <label className="sr-only" htmlFor="lk-phone4">휴대폰 뒷자리 4개</label>
          <input id="lk-phone4" value={phone4} onChange={e => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric" placeholder="뒷자리"
            className="min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-base" />
        </div>
        <button type="submit" disabled={busy || !code || phone4.length !== 4}
          className="mt-2 w-full min-h-[44px] rounded-xl bg-gray-900 dark:bg-gray-700 text-white text-sm font-bold disabled:opacity-40">
          조회
        </button>

        {r && (
          <div className="mt-3 rounded-xl bg-white/70 dark:bg-gray-800/70 p-3 text-sm">
            <p className="font-bold text-gray-900 dark:text-gray-50">
              {orderSummary(r)} · {r.order_type === 'leaf' ? LEAF_PREORDER.harvestLabel : `${r.visit_date} ${r.visit_time}`}
            </p>
            <p className="text-gray-600 dark:text-gray-300">{won(r.amount)} · {STATUS_LABEL[r.status]}</p>
            {canCancel && (
              <button type="button" onClick={cancel} disabled={busy}
                className="mt-2 w-full min-h-[44px] rounded-xl border-2 border-red-400 text-red-600 text-sm font-bold">
                {r.status === 'pending' ? '예약 취소' : `예약 취소 (${Math.round(found.refundRate * 100)}% 환불)`}
              </button>
            )}
          </div>
        )}
        {msg && <p role="status" className="mt-2 text-[13px] text-gray-700 dark:text-gray-200">{msg}</p>}
      </form>
    </section>
  );
}
