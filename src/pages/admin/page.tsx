import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';

// ! 🔴 EDIT:ADMIN_PW ─ 관리자 비밀번호 변경 (운영 배포 전 반드시 변경)
const ADMIN_PASSWORD = 'hjangjae2027';
const ADMIN_KEY = 'hyangjae_admin_auth';

export function useAdminAuth() {
  const isAuth = () => localStorage.getItem(ADMIN_KEY) === 'true';
  const login = () => localStorage.setItem(ADMIN_KEY, 'true');
  const logout = () => localStorage.removeItem(ADMIN_KEY);
  return { isAuth, login, logout };
}

/* ── 더미 통계 (운영 현황) ── */
const STATS = [
  { label: '총 회원', value: '127명', sub: '이번주 +8', icon: 'ri-group-line', grad: 'from-blue-500 to-indigo-600' },
  { label: '이번달 문의', value: '43건', sub: '전월 대비 +12%', icon: 'ri-chat-check-line', grad: 'from-wasabi-500 to-emeraldgreen-700' },
  { label: '이번달 매출', value: '214만원', sub: '목표 대비 79%', icon: 'ri-money-dollar-circle-line', grad: 'from-purple-500 to-pink-600' },
  { label: '미확인 문의', value: '5건', sub: '즉시 처리 필요', icon: 'ri-chat-3-line', grad: 'from-orange-500 to-red-500' },
];

/* ── 사업자 전용 · 시설·수확 지표 (과거에는 홈에 노출됨 → 사업자 페이지로 이동) ── */
const FACILITY_METRICS = [
  {
    label: '수경 온실 면적',
    value: '560㎡',
    sub: '고추냉이 전용 · 환경제어 수경 재배',
    icon: 'ri-home-gear-line',
    grad: 'from-blue-400 to-indigo-500',
    linkLabel: '사업자 대시보드',
    linkTo: '/admin/business',
  },
  {
    label: '고추냉이 1차 정식',
    value: '10,000주',
    sub: '2026. 11 정식 예정 · 근경 수확 정식 후 약 18개월',
    icon: 'ri-plant-line',
    grad: 'from-emerald-400 to-teal-500',
    linkLabel: '작목반장 시세',
    linkTo: '/admin/business',
  },
  {
    label: '연 매출 목표',
    value: '₩4억',
    sub: 'ROI 22% · BEP 3개월 · 초기 투자 15억',
    icon: 'ri-money-dollar-circle-line',
    grad: 'from-purple-400 to-pink-500',
    linkLabel: '재무 시뮬레이션',
    linkTo: '/admin/business',
  },
];

/* ── 최근 문의 (납품 상담 · 견학 · 치유농업 협력) ── */
const RECENT_INQUIRIES = [
  { id: 'Q2040', name: '김민준', type: '에메랄드그린 1.5m 80주',   date: '2026-10-20', status: 'contacted', amount: 3200000 },
  { id: 'Q2039', name: '박지영', type: '치유농업 협력 논의',        date: '2026-10-19', status: 'pending',   amount: 0 },
  { id: 'Q2038', name: '이서현', type: '라디키오·루꼴라 정기 납품', date: '2026-10-18', status: 'done',      amount: 1800000 },
  { id: 'Q2037', name: '정도현', type: '수경재배 설비 견학 12명',   date: '2026-10-17', status: 'contacted', amount: 0 },
  { id: 'Q2036', name: '최수아', type: '생근경 소량 구매',          date: '2026-10-16', status: 'done',      amount: 120000 },
];

const STATUS_META = {
  contacted: { label: '연락완료', color: 'bg-blue-100 text-blue-700' },
  pending:   { label: '접수',   color: 'bg-amber-100 text-amber-700' },
  done:      { label: '성사',   color: 'bg-wasabi-100 text-wasabi-700' },
  closed:    { label: '종료',   color: 'bg-gray-100 text-gray-600' },
};

const QUICK_LINKS = [
  { label: '사전예약·채널', icon: 'ri-calendar-check-line', to: '/admin/reservations', color: 'from-wasabi-500 to-emeraldgreen-700' },
  { label: '회원 관리', icon: 'ri-group-line', to: '/admin/members', color: 'from-blue-400 to-indigo-500' },
  { label: '문의·납품 관리', icon: 'ri-chat-check-line', to: '/admin/inquiries', color: 'from-wasabi-400 to-emeraldgreen-600' },
  { label: '출하 단가', icon: 'ri-price-tag-3-line', to: '/admin/products', color: 'from-purple-400 to-pink-500' },
  { label: '콘텐츠/이미지', icon: 'ri-image-edit-line', to: '/admin/content', color: 'from-orange-400 to-red-500' },
  { label: '사업자 대시보드', icon: 'ri-bar-chart-box-line', to: '/admin/business', color: 'from-emerald-500 to-teal-600' },
  { label: '수익성 분석', icon: 'ri-funds-line', to: '/profit-analysis', color: 'from-purple-500 to-pink-600' },
  { label: '시설 설비', icon: 'ri-building-line', to: '/facility-design', color: 'from-blue-500 to-indigo-600' },
  { label: 'KAMIS 시세', icon: 'ri-line-chart-line', to: '/price-trends', color: 'from-cyan-500 to-blue-600' },
  { label: 'IoT 센서', icon: 'ri-cpu-line', to: '/smart-farm-data', color: 'from-green-500 to-emerald-600' },
  { label: '장비 제어', icon: 'ri-remote-control-line', to: '/device-control', color: 'from-slate-500 to-gray-600' },
  { label: '재배 달력', icon: 'ri-calendar-check-line', to: '/cultivation-calendar', color: 'from-lime-500 to-green-600' },
  { label: '작물 가이드', icon: 'ri-seedling-line', to: '/growing-guide', color: 'from-emerald-400 to-teal-500' },
];

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { isAuth, login, logout } = useAdminAuth();
  const [authed, setAuthed] = useState(false);
  const [pw, setPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [showLogout, setShowLogout] = useState(false);

  // 🧪 테스트 모드: 비밀번호 없이 자동 로그인 (운영 시 아래 블록 삭제)
  useEffect(() => {
    if (!isAuth()) { login(); }
    setAuthed(true);
  }, []);

  const handleLogin = () => {
    if (pw === ADMIN_PASSWORD) {
      login(); setAuthed(true); setPwError('');
    } else {
      setPwError('비밀번호가 올바르지 않습니다.');
    }
  };

  const handleLogout = () => { logout(); setAuthed(false); setShowLogout(false); };

  /* ── 로그인 화면 ── */
  if (!authed) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex flex-col items-center justify-center px-6">
        <div className="w-full max-w-xs">
          <div className="text-center mb-8">
            <div className="w-20 h-20 mx-auto bg-gradient-to-br from-emerald-400 to-teal-500 rounded-3xl flex items-center justify-center shadow-2xl mb-4">
              <i className="ri-shield-keyhole-line text-4xl text-white" />
            </div>
            <h2 className="text-xl font-black text-white mb-1">관리자 로그인</h2>
            <p className="text-sm text-gray-400">향재원 관리자 전용 페이지입니다</p>
          </div>

          <div className="bg-white/10 backdrop-blur-xl rounded-3xl p-6 border border-white/10 space-y-4">
            <div>
              <label className="block text-xs font-black text-gray-300 mb-2">관리자 비밀번호</label>
              <div className="relative">
                <input
                  type="password"
                  value={pw}
                  onChange={e => setPw(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  placeholder="비밀번호 입력"
                  className="w-full px-4 py-3.5 bg-white/10 border border-white/20 rounded-2xl text-white placeholder-gray-500 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
                />
                <i className="ri-lock-line absolute right-4 top-1/2 -translate-y-1/2 text-gray-400" />
              </div>
            </div>
            {pwError && <p className="text-xs text-red-400 font-bold text-center">{pwError}</p>}
            <button
              onClick={handleLogin}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white py-3.5 rounded-2xl font-black text-sm shadow-xl hover:shadow-2xl transition-all"
            >
              관리자 입장
            </button>
            <Link to="/" className="block text-center text-xs text-gray-500 hover:text-gray-300 transition-colors">
              ← 앱으로 돌아가기
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* ── 대시보드 ── */
  return (
    <div className="min-h-screen bg-gray-50 pb-8">
      {/* 관리자 헤더 */}
      <header className="bg-gradient-to-r from-gray-900 to-gray-800 shadow-xl sticky top-0 z-50">
        <div className="px-4 py-3.5 flex items-center gap-3">
          <Link to="/" className="w-9 h-9 flex items-center justify-center hover:bg-white/10 rounded-xl transition-all">
            <i className="ri-home-line text-white text-lg" />
          </Link>
          <div className="flex-1">
            <p className="text-white font-black text-sm">향재원 관리자</p>
            <p className="text-gray-400 text-[10px]">Admin Dashboard</p>
          </div>
          <button
            onClick={() => setShowLogout(true)}
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white font-bold transition-colors"
          >
            <i className="ri-logout-box-line" />
            로그아웃
          </button>
        </div>
      </header>

      <div className="px-4 pt-5 space-y-5">
        {/* 통계 카드 */}
        <div className="grid grid-cols-2 gap-3">
          {STATS.map(stat => (
            <div key={stat.label} className={`relative bg-gradient-to-br ${stat.grad} rounded-2xl p-4 text-white shadow-lg overflow-hidden`}>
              <div className="absolute top-0 right-0 w-16 h-16 bg-white/10 rounded-full blur-xl" />
              <div className="relative z-10">
                <div className="w-8 h-8 bg-white/20 rounded-xl flex items-center justify-center mb-2.5">
                  <i className={`${stat.icon} text-sm`} />
                </div>
                <p className="text-lg font-black">{stat.value}</p>
                <p className="text-[10px] text-white/70 mt-0.5">{stat.label}</p>
                <p className="text-[10px] text-white/60 mt-0.5">{stat.sub}</p>
              </div>
            </div>
          ))}
        </div>

        {/* 사업자 전용 · 시설·수확 지표 */}
        <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
              <i className="ri-line-chart-line text-emerald-500" aria-hidden="true" />
              사업자 전용 · 시설·수확 지표
            </h3>
            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
              사업자 전용
            </span>
          </div>
          <p className="text-[11px] text-gray-500 leading-relaxed mb-3">
            과거 홈 화면에 노출되던 면적·작물·재무 지표가 사업자 전용 페이지로 이전되었습니다. 상세 분석은 각 링크에서 확인하세요.
          </p>
          <div className="space-y-2">
            {FACILITY_METRICS.map(metric => (
              <Link
                key={metric.label}
                to={metric.linkTo}
                className="flex items-center gap-3 p-3 rounded-2xl bg-gray-50 hover:bg-gray-100 transition-all border border-gray-100"
              >
                <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${metric.grad} flex items-center justify-center shadow-md flex-shrink-0`}>
                  <i className={`${metric.icon} text-lg text-white`} aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2">
                    <p className="text-sm font-black text-gray-900" translate="no">{metric.value}</p>
                    <p className="text-[11px] text-gray-600 font-bold">{metric.label}</p>
                  </div>
                  <p className="text-[10px] text-gray-500 mt-0.5 leading-tight truncate">{metric.sub}</p>
                </div>
                <div className="flex items-center gap-1 text-[10px] text-emerald-700 font-black flex-shrink-0">
                  {metric.linkLabel}
                  <i className="ri-arrow-right-s-line text-sm" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* 빠른 메뉴 */}
        <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-4">
          <h3 className="text-sm font-black text-gray-900 mb-3 flex items-center gap-2">
            <i className="ri-apps-line text-gray-500" />관리 메뉴
          </h3>
          <div className="grid grid-cols-4 gap-2.5">
            {QUICK_LINKS.map(link => (
              <Link
                key={link.label}
                to={link.to}
                className="flex flex-col items-center gap-1 p-2.5 rounded-2xl hover:bg-gray-50 active:scale-95 transition-all"
              >
                <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${link.color} flex items-center justify-center shadow-md`}>
                  <i className={`${link.icon} text-white text-lg`} />
                </div>
                <span className="text-[9px] font-black text-gray-700 text-center leading-tight">{link.label}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* 최근 문의 */}
        <div className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-gray-100 flex items-center justify-between">
            <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
              <i className="ri-chat-check-line text-wasabi-500" aria-hidden="true" />최근 문의
            </h3>
            <Link to="/admin/inquiries" className="text-xs font-black text-wasabi-600 flex items-center gap-0.5">
              전체 <i className="ri-arrow-right-s-line" />
            </Link>
          </div>
          <div className="divide-y divide-gray-100">
            {RECENT_INQUIRIES.map(b => {
              const s = STATUS_META[b.status as keyof typeof STATUS_META];
              return (
                <div key={b.id} className="px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors">
                  <div className="w-8 h-8 bg-gray-100 rounded-xl flex items-center justify-center flex-shrink-0">
                    <span className="text-[10px] font-black text-gray-500">{b.id.slice(-3)}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-gray-900 truncate">{b.name} · {b.type}</p>
                    <p className="text-[10px] text-gray-400">{b.date}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xs font-black text-gray-800" translate="no">
                      {b.amount > 0 ? `${b.amount.toLocaleString()}원` : '—'}
                    </p>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${s.color}`}>{s.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 공지 */}
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 rounded-2xl p-4 border border-amber-100 flex items-start gap-3">
          <i className="ri-information-line text-amber-500 text-lg flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-black text-amber-900 mb-1">시스템 안내</p>
            <p className="text-[11px] text-amber-700 leading-relaxed">
              이 관리자 페이지는 프로토타입입니다. 실제 운영 시 서버 연동이 필요합니다.
              현재 데이터는 로컬 스토리지에 저장됩니다.
            </p>
          </div>
        </div>
      </div>

      {/* 로그아웃 확인 모달 */}
      {showLogout && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center px-6" onClick={() => setShowLogout(false)}>
          <div className="bg-white rounded-3xl p-6 w-full max-w-xs shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="text-center mb-4">
              <i className="ri-logout-box-line text-3xl text-red-500 mb-2 block" />
              <p className="text-base font-black text-gray-900">관리자 로그아웃</p>
              <p className="text-xs text-gray-500 mt-1">로그아웃 하시겠습니까?</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setShowLogout(false)} className="flex-1 py-3 rounded-xl border-2 border-gray-200 text-sm font-black text-gray-600">취소</button>
              <button onClick={handleLogout} className="flex-1 py-3 rounded-xl bg-red-500 text-sm font-black text-white shadow-lg">로그아웃</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
