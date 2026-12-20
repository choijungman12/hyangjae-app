import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAdminAuth } from './page';
import {
  OFFER,
  orderSummary,
  LEAF_PREORDER,
  RESERVATION_CHANNELS,
  kitSummary,
  STATUS_LABEL,
  MESSAGE_TEMPLATES,
  UNKNOWN_CHANNEL,
  channelLabel,
  fillTemplate,
  refundRateFor,
  type ReservationStatus,
  type MessageKind,
} from '@/data/reservationOffer';
import {
  adminList,
  adminSetStatus,
  adminCancel,
  adminSendMessage,
  adminSetMemo,
  getAdminToken,
  setAdminToken,
  isMockMode,
  ApiError,
  type Reservation,
} from '@/lib/reservations';

/**
 * 사전예약 · 채널 관리
 *
 *  - 예약 현황: 15초마다 새로 읽어 옵니다.
 *  - 채널별 성과: 어느 링크로 들어와 예약했는지 집계
 *  - 채널 링크: 채널마다 예약 링크·QR 코드 생성
 *
 * 서버 접근은 Vercel 환경변수 ADMIN_API_TOKEN 과 같은 값을 넣어야 합니다.
 * (화면 비밀번호는 화면만 가리고, 데이터는 이 토큰이 지킵니다.)
 */

const POLL_MS = 15000;
const won = (n: number) => n.toLocaleString('ko-KR') + '원';

const STATUS_STYLE: Record<ReservationStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  paid: 'bg-blue-100 text-blue-800',
  confirmed: 'bg-wasabi-100 text-wasabi-800',
  visited: 'bg-gray-200 text-gray-700',
  cancelled: 'bg-red-100 text-red-700',
};

const MESSAGE_LABEL: Record<MessageKind, string> = {
  received: '접수 안내',
  paid: '결제 완료',
  confirmed: '방문 확정',
  cancelled: '취소 안내',
  reminder: '방문 전날 안내',
};

type Tab = 'list' | 'channels' | 'links';

export default function AdminReservations() {
  const navigate = useNavigate();
  const { isAuth } = useAdminAuth();
  const [tab, setTab] = useState<Tab>('list');
  const [rows, setRows] = useState<Reservation[]>([]);
  const [capacity, setCapacity] = useState<number>(OFFER.capacityTeams);
  const [needToken, setNeedToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { if (!isAuth()) navigate('/admin'); }, [isAuth, navigate]);

  const load = useCallback(async () => {
    try {
      const data = await adminList();
      setRows(data.reservations);
      setCapacity(data.capacity);
      setLoadedAt(new Date());
      setNeedToken(false);
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'unauthorized') setNeedToken(true);
      else setError('예약 목록을 불러오지 못했어요.');
    }
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const replace = (r: Reservation) => setRows(rs => rs.map(x => (x.id === r.id ? { ...x, ...r } : x)));

  const active = rows.filter(r => r.status !== 'cancelled');
  const revenue = rows.reduce((s, r) => {
    if (r.status === 'pending') return s;
    if (r.status === 'cancelled') return s + (r.paid_at ? r.amount - (r.refund_amount ?? 0) : 0);
    return s + r.amount;
  }, 0);

  if (needToken) {
    return (
      <Shell title="사전예약 관리">
        <form className="mx-4 mt-6 rounded-2xl bg-white p-5 shadow" onSubmit={e => { e.preventDefault(); setAdminToken(tokenInput.trim()); load(); }}>
          <label htmlFor="adm-token" className="block text-sm font-black text-gray-900">관리자 토큰</label>
          <p className="mt-1 text-xs text-gray-500">Vercel 환경변수 ADMIN_API_TOKEN 에 넣은 값을 입력하세요. 이 창을 닫으면 지워져요.</p>
          <input id="adm-token" type="password" value={tokenInput} onChange={e => setTokenInput(e.target.value)}
            autoComplete="off" className="mt-3 w-full min-h-[44px] rounded-xl border border-gray-300 px-3 text-base" />
          <button type="submit" className="mt-3 w-full min-h-[44px] rounded-xl bg-gray-900 text-white font-bold">확인</button>
          {getAdminToken() && <p className="mt-2 text-xs text-red-600">토큰이 맞지 않아요.</p>}
        </form>
      </Shell>
    );
  }

  return (
    <Shell title="사전예약 관리" onRefresh={load} loadedAt={loadedAt}>
      {isMockMode() && (
        <p className="mx-4 mt-3 rounded-xl bg-amber-100 p-3 text-xs text-amber-800">
          테스트 모드 — 서버(Supabase)가 아직 연결되지 않아 이 브라우저에 저장된 예약만 보여요. 문자·결제·환불은 실제로 나가지 않아요.
        </p>
      )}
      {error && <p className="mx-4 mt-3 rounded-xl bg-red-100 p-3 text-xs text-red-700">{error}</p>}

      {/* 요약 */}
      <section className="px-4 pt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label="남은 자리" value={`${Math.max(0, capacity - active.length)} / ${capacity}팀`} />
        <Stat label="결제 대기" value={`${rows.filter(r => r.status === 'pending').length}건`} />
        <Stat label="결제·확정" value={`${rows.filter(r => ['paid', 'confirmed', 'visited'].includes(r.status)).length}건`} />
        <Stat label="실매출 (환불 차감)" value={won(revenue)} />
      </section>

      <nav className="px-4 pt-4 flex gap-2" aria-label="보기 전환">
        {([['list', '예약 목록'], ['channels', '채널별 성과'], ['links', '채널 링크·QR']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={`min-h-[44px] px-4 rounded-xl text-sm font-bold ${tab === k ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 shadow-sm'}`}>
            {l}
          </button>
        ))}
      </nav>

      {tab === 'list' && <ListView rows={rows} onChange={replace} />}
      {tab === 'channels' && <ChannelStats rows={rows} />}
      {tab === 'links' && <ChannelLinks />}
    </Shell>
  );
}

function Shell({ title, children, onRefresh, loadedAt }: {
  title: string; children: React.ReactNode; onRefresh?: () => void; loadedAt?: Date | null;
}) {
  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <header className="bg-gradient-to-r from-gray-900 to-gray-800 shadow-xl sticky top-0 z-50">
        <div className="px-4 py-3.5 flex items-center gap-3">
          <Link to="/admin" className="w-11 h-11 flex items-center justify-center hover:bg-white/10 rounded-xl" aria-label="뒤로 가기">
            <i className="ri-arrow-left-line text-xl text-white" aria-hidden="true" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-black text-white">{title}</h1>
            {loadedAt && <p className="text-[11px] text-gray-400">{loadedAt.toLocaleTimeString('ko-KR')} 기준 · 15초마다 갱신</p>}
          </div>
          {onRefresh && (
            <button type="button" onClick={onRefresh} aria-label="새로 고침"
              className="w-11 h-11 flex items-center justify-center hover:bg-white/10 rounded-xl">
              <i className="ri-refresh-line text-xl text-white" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm">
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className="mt-0.5 text-lg font-black text-gray-900">{value}</p>
    </div>
  );
}

/* ── 예약 목록 ── */
function ListView({ rows, onChange }: { rows: Reservation[]; onChange: (r: Reservation) => void }) {
  const [status, setStatus] = useState<'all' | ReservationStatus>('all');
  const [channel, setChannel] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const list = rows.filter(r =>
    (status === 'all' || r.status === status) &&
    (channel === 'all' || (r.channel ?? UNKNOWN_CHANNEL) === channel) &&
    (!q || r.name.includes(q) || (r.phone ?? '').includes(q.replace(/\D/g, '') || '§') || r.code.includes(q.toUpperCase())),
  );

  return (
    <section className="px-4 pt-4">
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="f-status">상태</label>
        <select id="f-status" value={status} onChange={e => setStatus(e.target.value as typeof status)}
          className="min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-base">
          <option value="all">전체 상태</option>
          {(Object.keys(STATUS_LABEL) as ReservationStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-channel">채널</label>
        <select id="f-channel" value={channel} onChange={e => setChannel(e.target.value)}
          className="min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-base">
          <option value="all">전체 채널</option>
          {[...RESERVATION_CHANNELS.map(c => c.id), UNKNOWN_CHANNEL].map(id => <option key={id} value={id}>{channelLabel(id)}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-q">검색</label>
        <input id="f-q" value={q} onChange={e => setQ(e.target.value)} placeholder="이름·번호·예약번호"
          className="flex-1 min-w-[140px] min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-base" />
      </div>

      {list.length === 0 ? (
        <p className="mt-8 text-center text-sm text-gray-500">
          {rows.length === 0 ? '아직 예약이 없어요. 「채널 링크·QR」에서 링크를 만들어 올려 보세요.' : '조건에 맞는 예약이 없어요.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {list.map(r => (
            <ReservationItem key={r.id} r={r} open={open === r.id}
              onToggle={() => setOpen(o => (o === r.id ? null : r.id))} onChange={onChange} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ReservationItem({ r, open, onToggle, onChange }: {
  r: Reservation; open: boolean; onToggle: () => void; onChange: (r: Reservation) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState(r.memo ?? '');
  const [kind, setKind] = useState<MessageKind>('reminder');
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<'policy' | 'full' | 'none'>('policy');
  const kits = kitSummary(r.kits, r.kids ?? 0);
  const isLeaf = r.order_type === 'leaf';

  const run = async (fn: () => Promise<Reservation>, ok: string) => {
    setBusy(true); setNote('');
    try { onChange(await fn()); setNote(ok); }
    catch (e) { setNote(e instanceof ApiError ? `처리하지 못했어요 (${e.code})` : '처리하지 못했어요.'); }
    finally { setBusy(false); }
  };

  const preview = fillTemplate(MESSAGE_TEMPLATES[kind], {
    name: r.name, product: orderSummary(r),
    date: isLeaf ? LEAF_PREORDER.harvestLabel : r.visit_date,
    time: isLeaf ? (r.delivery === 'courier' ? '택배' : '농장 수령') : r.visit_time,
    amount: r.amount.toLocaleString('ko-KR'), code: r.code, account: '', phone: '010-4929-0070',
  }).replace(/\n{2,}/g, '\n');

  const copy = async () => {
    try { await navigator.clipboard.writeText(preview); setNote('문구를 복사했어요. 카톡에 붙여 넣으세요.'); }
    catch { setNote('복사하지 못했어요. 아래 문구를 길게 눌러 복사하세요.'); }
  };

  const policyRate = refundRateFor(r.visit_date);

  return (
    <li className="rounded-2xl bg-white shadow-sm">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="w-full text-left p-3 flex items-center gap-3 min-h-[44px]">
        <span className={`flex-none text-[11px] font-bold px-2 py-1 rounded-full ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-gray-900 truncate">{r.name} · {isLeaf ? `첫 잎 ${r.leaf_packs}팩` : `어른 ${r.adults ?? 0} · 아이 ${r.kids ?? 0}`}</span>
          <span className="block text-xs text-gray-500">{isLeaf ? LEAF_PREORDER.harvestLabel : `${r.visit_date} ${r.visit_time}`} · {channelLabel(r.channel)} · {r.code}</span>
        </span>
        <span className="text-sm font-black text-gray-900">{won(r.amount)}</span>
      </button>

      {open && (
        <div className="border-t border-gray-100 p-3 space-y-3 text-sm">
          <dl className="grid grid-cols-[72px_1fr] gap-y-1 text-[13px]">
            <dt className="text-gray-500">연락처</dt>
            <dd><a href={`tel:${r.phone}`} className="font-bold text-blue-700">{r.phone}</a></dd>
            {isLeaf ? (
              <>
                <dt className="text-gray-500">첫 잎</dt><dd>{LEAF_PREORDER.packG}g × {r.leaf_packs} · {r.delivery === 'courier' ? '택배' : '농장 수령'}</dd>
                {r.delivery === 'courier' && (<><dt className="text-gray-500">주소</dt><dd className="break-words">{r.address}</dd></>)}
              </>
            ) : (
              <><dt className="text-gray-500">인원</dt><dd>어른 {r.adults} · 아이 {r.kids}</dd></>
            )}
            {!isLeaf && <><dt className="text-gray-500">키트</dt><dd>{kits}</dd></>}
            <dt className="text-gray-500">결제</dt><dd>{r.pay_method === 'card' ? '카드' : '계좌이체'}{r.paid_at ? ` · ${new Date(r.paid_at).toLocaleString('ko-KR')}` : ''}</dd>
            {r.status === 'cancelled' && (<><dt className="text-gray-500">환불</dt><dd>{won(r.refund_amount ?? 0)} · {r.cancel_reason}</dd></>)}
            <dt className="text-gray-500">소식 수신</dt><dd>{r.consent_marketing ? '동의' : '안 함'}</dd>
          </dl>

          {r.status !== 'cancelled' && (
            <div className="flex flex-wrap gap-2">
              {r.status === 'pending' && (
                <ActionBtn disabled={busy} onClick={() => run(() => adminSetStatus(r.id, 'paid'), '입금 확인 처리하고 문자를 보냈어요.')}>입금 확인</ActionBtn>
              )}
              {!isLeaf && (r.status === 'paid' || r.status === 'pending') && (
                <ActionBtn disabled={busy} onClick={() => run(() => adminSetStatus(r.id, 'confirmed'), '방문 확정 문자를 보냈어요.')}>방문 확정</ActionBtn>
              )}
              {(r.status === 'confirmed' || (isLeaf && r.status === 'paid')) && (
                <ActionBtn disabled={busy} onClick={() => run(() => adminSetStatus(r.id, 'visited'), isLeaf ? '수령 완료로 바꿨어요.' : '방문 완료로 바꿨어요.')}>
                  {isLeaf ? '수령·발송 완료' : '방문 완료'}
                </ActionBtn>
              )}
            </div>
          )}

          {/* 문자 */}
          <div className="rounded-xl bg-gray-50 p-3">
            <div className="flex flex-wrap gap-2 items-center">
              <label className="sr-only" htmlFor={`kind-${r.id}`}>보낼 안내</label>
              <select id={`kind-${r.id}`} value={kind} onChange={e => setKind(e.target.value as MessageKind)}
                className="min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-base">
                {(Object.keys(MESSAGE_LABEL) as MessageKind[]).map(k => <option key={k} value={k}>{MESSAGE_LABEL[k]}</option>)}
              </select>
              <ActionBtn disabled={busy} onClick={() => run(() => adminSendMessage(r.id, kind), '문자를 보냈어요.')}>문자 보내기</ActionBtn>
              <ActionBtn disabled={busy} onClick={copy}>카톡용 복사</ActionBtn>
            </div>
            <pre className="mt-2 whitespace-pre-wrap break-words text-[12px] text-gray-700 font-sans">{preview}</pre>
            {(r.message_log?.length ?? 0) > 0 && (
              <ul className="mt-2 space-y-0.5 text-[11px] text-gray-500">
                {r.message_log!.slice(-5).reverse().map((m, i) => (
                  <li key={i}>
                    {new Date(m.at).toLocaleString('ko-KR')} · {MESSAGE_LABEL[m.kind as MessageKind] ?? m.kind} ·{' '}
                    {m.channel === 'alimtalk' ? '알림톡' : m.channel === 'sms' ? '문자' : m.channel === 'test' ? '테스트' : '미설정'} ·{' '}
                    <span className={m.ok ? 'text-wasabi-700' : 'text-red-600'}>{m.ok ? '성공' : `실패${m.detail ? ` (${m.detail})` : ''}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 메모 */}
          <div className="flex gap-2">
            <label className="sr-only" htmlFor={`memo-${r.id}`}>메모</label>
            <input id={`memo-${r.id}`} value={memo} onChange={e => setMemo(e.target.value)} placeholder="메모"
              className="flex-1 min-h-[44px] rounded-xl border border-gray-300 px-3 text-base" />
            <ActionBtn disabled={busy} onClick={() => run(() => adminSetMemo(r.id, memo), '메모를 저장했어요.')}>저장</ActionBtn>
          </div>

          {/* 취소 */}
          {r.status !== 'cancelled' && (
            <details className="rounded-xl border border-red-200 p-3">
              <summary className="cursor-pointer text-[13px] font-bold text-red-700 min-h-[28px]">예약 취소·환불</summary>
              <div className="mt-2 space-y-2">
                <label className="sr-only" htmlFor={`reason-${r.id}`}>취소 사유</label>
                <input id={`reason-${r.id}`} value={reason} onChange={e => setReason(e.target.value)} placeholder="취소 사유"
                  className="w-full min-h-[44px] rounded-xl border border-gray-300 px-3 text-base" />
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="환불 방식">
                  {([
                    ['policy', `규정대로 (${Math.round(policyRate * 100)}%)`],
                    ['full', '전액 환불'],
                    ['none', '환불 없음'],
                  ] as ['policy' | 'full' | 'none', string][]).map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={refund === k} onClick={() => setRefund(k)}
                      className={`min-h-[44px] px-3 rounded-xl text-xs font-bold ${refund === k ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
                      {l}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500">
                  {r.status === 'pending' ? '아직 결제 전이라 환불할 금액이 없어요.'
                    : r.pay_method === 'card' ? '카드 결제는 토스페이먼츠로 자동 환불돼요.'
                    : '계좌이체는 환불 금액만 기록돼요. 직접 이체해 주세요.'}
                </p>
                <button type="button" disabled={busy}
                  onClick={() => run(() => adminCancel(r.id, reason || '관리자 취소', refund), '취소하고 안내 문자를 보냈어요.')}
                  className="w-full min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-50">
                  이 예약 취소하기
                </button>
              </div>
            </details>
          )}

          {note && <p role="status" className="text-[12px] text-gray-700">{note}</p>}
        </div>
      )}
    </li>
  );
}

function ActionBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="min-h-[44px] px-4 rounded-xl bg-gray-900 text-white text-xs font-bold disabled:opacity-40">
      {children}
    </button>
  );
}

/* ── 채널별 성과 ── */
function ChannelStats({ rows }: { rows: Reservation[] }) {
  const stats = useMemo(() => {
    const ids = [...RESERVATION_CHANNELS.map(c => c.id), UNKNOWN_CHANNEL];
    return ids.map(id => {
      const mine = rows.filter(r => (r.channel ?? UNKNOWN_CHANNEL) === id);
      const paid = mine.filter(r => ['paid', 'confirmed', 'visited'].includes(r.status));
      return {
        id,
        label: channelLabel(id),
        total: mine.length,
        active: mine.filter(r => r.status !== 'cancelled').length,
        paid: paid.length,
        revenue: paid.reduce((s, r) => s + r.amount, 0),
      };
    }).sort((a, b) => b.active - a.active || b.total - a.total);
  }, [rows]);
  const max = Math.max(1, ...stats.map(s => s.active));

  return (
    <section className="px-4 pt-4">
      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-sm font-black text-gray-900">채널별 예약 (취소 제외)</p>
        <ul className="mt-3 space-y-2.5">
          {stats.map(s => (
            <li key={s.id}>
              <div className="flex justify-between text-[13px]">
                <span className="font-bold text-gray-800">{s.label}</span>
                <span className="text-gray-600">{s.active}팀 · 결제 {s.paid} · {won(s.revenue)}</span>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full bg-wasabi-500" style={{ width: `${(s.active / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-gray-500">
          「직접 방문」은 채널 표시(?ch=) 없이 들어온 예약이에요. 링크를 채널마다 따로 쓰면 이 숫자가 줄어요.
        </p>
      </div>
    </section>
  );
}

/* ── 채널 링크 · QR ── */
function ChannelLinks() {
  const [base, setBase] = useState(() => `${window.location.origin}/reserve`);
  const [qr, setQr] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState('');

  const links = useMemo(() => RESERVATION_CHANNELS.map(c => {
    let url = '';
    try {
      const u = new URL(base);
      u.searchParams.set('ch', c.id);
      url = u.toString();
    } catch { url = ''; }
    return { ...c, url };
  }), [base]);

  useEffect(() => {
    let alive = true;
    Promise.all(links.filter(l => l.url).map(async l => [l.id, await QRCode.toDataURL(l.url, { width: 360, margin: 2 })] as const))
      .then(pairs => { if (alive) setQr(Object.fromEntries(pairs)); })
      .catch(() => { if (alive) setQr({}); });
    return () => { alive = false; };
  }, [links]);

  const copy = async (id: string, url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(id); }
    catch { setCopied(''); }
  };

  return (
    <section className="px-4 pt-4 space-y-3">
      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <label htmlFor="link-base" className="block text-sm font-black text-gray-900">예약 페이지 주소</label>
        <p className="mt-1 text-[11px] text-gray-500">배포한 앱 주소의 /reserve 입니다. 도메인이 바뀌면 여기만 고치세요.</p>
        <input id="link-base" value={base} onChange={e => setBase(e.target.value)}
          className="mt-2 w-full min-h-[44px] rounded-xl border border-gray-300 px-3 text-base" />
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map(l => (
          <li key={l.id} className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-gray-900">{l.label}</p>
              {l.offline && <span className="text-[10px] font-bold rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">QR 인쇄용</span>}
            </div>
            <p className="mt-1 break-all text-[12px] text-gray-600">{l.url || '주소를 확인하세요'}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={!l.url} onClick={() => copy(l.id, l.url)}
                className="min-h-[44px] px-4 rounded-xl bg-gray-900 text-white text-xs font-bold disabled:opacity-40">
                {copied === l.id ? '복사됨' : '링크 복사'}
              </button>
              {qr[l.id] && (
                <a href={qr[l.id]} download={`향재원-예약-QR-${l.id}.png`}
                  className="min-h-[44px] px-4 inline-flex items-center rounded-xl bg-gray-100 text-gray-800 text-xs font-bold">
                  QR 저장
                </a>
              )}
            </div>
            {qr[l.id] && <img src={qr[l.id]} alt={`${l.label} 예약 QR 코드`} className="mt-3 w-36 h-36" />}
          </li>
        ))}
      </ul>
    </section>
  );
}
