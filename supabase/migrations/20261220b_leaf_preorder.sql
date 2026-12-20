-- 3월 고추냉이 첫 잎 예약 — 같은 테이블에 주문 종류를 나눠 저장
-- 20261220_reservations.sql 다음에 실행합니다.

alter table public.reservations
  add column if not exists order_type text not null default 'visit'
    check (order_type in ('visit','leaf')),
  add column if not exists leaf_packs int not null default 0,
  add column if not exists delivery   text check (delivery in ('pickup','courier')),
  add column if not exists address    text;

create index if not exists reservations_type_idx on public.reservations (offer_id, order_type, status);
