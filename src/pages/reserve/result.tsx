import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/PageHeader';
import { useCustomImage } from '@/hooks/useCustomImage';
import { confirmCardPayment, type Reservation } from '@/lib/reservations';
import { DoneView } from './page';

/** 토스페이먼츠 결제창 successUrl — 서버에서 금액을 대조한 뒤 승인 */
export function ReserveSuccess() {
  const [params] = useSearchParams();
  const maru = useCustomImage('mascot-maru', '/brand/maru.jpg');
  const [row, setRow] = useState<Reservation | null>(null);
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // 개발 모드 이중 실행 방지
    started.current = true;
    const paymentKey = params.get('paymentKey') ?? '';
    const orderId = params.get('orderId') ?? '';
    const amount = Number(params.get('amount'));
    if (!paymentKey || !orderId || !Number.isFinite(amount)) {
      setError('결제 정보가 없어요.');
      return;
    }
    confirmCardPayment(paymentKey, orderId, amount)
      .then(setRow)
      .catch(e => setError(e instanceof Error ? e.message : '결제 승인에 실패했어요.'));
  }, [params]);

  if (row) return <DoneView reservation={row} bankAccount={null} mock={false} maru={maru} />;

  return (
    <div className="min-h-screen mesh-bg pb-safe">
      <PageHeader title="결제 확인" backTo="/reserve" />
      <section className="px-4 pt-8">
        <div className="glass-card p-6 text-center">
          {error ? (
            <>
              <p className="text-lg font-black text-gray-900 dark:text-gray-50">결제를 마치지 못했어요</p>
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{error}</p>
              <p className="mt-2 text-xs text-gray-500">카드에서 돈이 빠져나갔다면 010-4929-0070으로 알려 주세요.</p>
              <Link to="/reserve" className="mt-4 inline-flex min-h-[44px] items-center px-5 rounded-xl bg-gray-900 text-white text-sm font-bold">
                예약 화면으로
              </Link>
            </>
          ) : (
            <p className="text-base font-bold text-gray-700 dark:text-gray-200" aria-live="polite">결제를 확인하고 있어요…</p>
          )}
        </div>
      </section>
    </div>
  );
}

/** 토스페이먼츠 결제창 failUrl */
export function ReserveFail() {
  const [params] = useSearchParams();
  const message = params.get('message') ?? '결제가 취소됐어요.';
  return (
    <div className="min-h-screen mesh-bg pb-safe">
      <PageHeader title="결제 취소" backTo="/reserve" />
      <section className="px-4 pt-8">
        <div className="glass-card p-6 text-center">
          <p className="text-lg font-black text-gray-900 dark:text-gray-50">결제가 끝나지 않았어요</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{message}</p>
          <p className="mt-2 text-xs text-gray-500">예약은 결제 대기로 남아 있어요. 다시 예약하시거나 전화 주세요.</p>
          <Link to="/reserve" className="mt-4 inline-flex min-h-[44px] items-center px-5 rounded-xl bg-gray-900 text-white text-sm font-bold">
            예약 화면으로
          </Link>
        </div>
      </section>
    </div>
  );
}

export default ReserveSuccess;
