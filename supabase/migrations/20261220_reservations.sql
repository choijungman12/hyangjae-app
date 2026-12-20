-- 오픈 멤버 사전예약 저장소
-- Supabase → SQL Editor 에 붙여 넣어 한 번 실행합니다.
--
-- 이 테이블은 서버 함수(/api/reservations)가 service role 키로만 읽고 씁니다.
-- RLS 를 켜고 정책을 하나도 만들지 않아서, 브라우저용 anon 키로는
-- 읽기·쓰기가 모두 막힙니다. (전화번호가 들어 있으므로 공개하지 않습니다.)

create extension if not exists pgcrypto;

create table if not exists public.reservations (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  offer_id         text not null,
  created_at       timestamptz not null default now(),

  name             text not null,
  phone            text not null,
  channel          text not null default 'direct',

  product_id       text not null,
  kits             jsonb not null default '[]'::jsonb,
  tshirt_upgrades  int  not null default 0,
  adults           int  not null default 1,
  kids             int  not null default 0,
  visit_date       date not null,
  visit_time       text not null,

  amount           int  not null,
  pay_method       text not null check (pay_method in ('card','transfer')),
  status           text not null default 'pending'
                   check (status in ('pending','paid','confirmed','visited','cancelled')),
  payment_key      text,
  paid_at          timestamptz,
  cancelled_at     timestamptz,
  cancel_reason    text,
  refund_amount    int,

  memo             text,
  consent_marketing boolean not null default false,
  message_log      jsonb not null default '[]'::jsonb
);

create index if not exists reservations_offer_idx   on public.reservations (offer_id, created_at desc);
create index if not exists reservations_channel_idx on public.reservations (offer_id, channel);

alter table public.reservations enable row level security;
-- 정책 없음 = anon/authenticated 키로는 접근 불가. service role 만 접근.
