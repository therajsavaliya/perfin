-- =====================================================================
-- MyFinance — database foundation (migration 0001)
-- ---------------------------------------------------------------------
-- Money is ALWAYS stored as whole paise in BIGINT columns (₹1 = 100 paise).
-- No floating point is ever used for money.
--
-- Every table carries user_id and is protected by Row Level Security,
-- so each signed-in user can only ever see and change their own rows.
-- Child rows reference parents through (user_id, id) composite keys, so
-- a record can never point at another user's account, person or loan.
-- =====================================================================

-- gen_random_uuid() is built into PostgreSQL 13+, no extension needed.

-- ---------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------
create type account_kind as enum ('cash', 'bank', 'upi', 'wallet', 'custom');
create type category_kind as enum ('income', 'expense');
create type loan_direction as enum ('borrowed', 'lent');

-- Every money movement is one of these. Accounting treatment:
--   income            money in,  income increases
--   expense           money out, expense increases
--   transfer          account → account, NOT income or expense
--   borrow            money in,  liability increases          (needs loan)
--   borrow_repayment  money out, liability decreases          (needs loan)
--   lend              money out, receivable increases         (needs loan)
--   lend_collection   money in,  receivable decreases         (needs loan)
--   settlement        no money moves; reduces one loan by agreement
--   adjustment_in     reconciliation correction, money in,  NOT income
--   adjustment_out    reconciliation correction, money out, NOT expense
create type txn_type as enum (
  'income', 'expense', 'transfer',
  'borrow', 'borrow_repayment', 'lend', 'lend_collection',
  'settlement', 'adjustment_in', 'adjustment_out'
);
create type txn_source as enum ('quick', 'form', 'voice', 'recurring', 'import', 'assistant');
create type recur_frequency as enum ('daily', 'weekly', 'monthly', 'yearly', 'every_n_days');

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- profiles — one row per user
-- ---------------------------------------------------------------------
create table profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text,
  language      text not null default 'en' check (language in ('en', 'gu')),
  default_expense_account_id uuid,
  default_income_account_id  uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- accounts — cash, bank, UPI, wallets …
-- ---------------------------------------------------------------------
create table accounts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 60),
  kind          account_kind not null default 'custom',
  -- Opening balance is NOT income. May be negative (e.g. overdraft).
  opening_balance_paise bigint not null default 0,
  opening_date  date not null default current_date,
  icon          text,
  sort_order    int not null default 0,
  is_archived   boolean not null default false,
  last_reconciled_on date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (user_id, id)
);
create unique index accounts_unique_name on accounts (user_id, lower(name)) where deleted_at is null;

alter table profiles
  add constraint profiles_default_expense_account_fk
    foreign key (id, default_expense_account_id) references accounts (user_id, id) on delete set null (default_expense_account_id),
  add constraint profiles_default_income_account_fk
    foreign key (id, default_income_account_id) references accounts (user_id, id) on delete set null (default_income_account_id);

-- ---------------------------------------------------------------------
-- categories — income & expense, with optional sub-categories
-- ---------------------------------------------------------------------
create table categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        category_kind not null,
  parent_id   uuid,
  name        text not null check (length(trim(name)) between 1 and 60),
  name_gu     text,
  icon        text,
  color       text,
  is_default  boolean not null default false,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (user_id, id),
  foreign key (user_id, parent_id) references categories (user_id, id)
);
create unique index categories_unique_name
  on categories (user_id, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;

-- ---------------------------------------------------------------------
-- people — anyone I borrow from or lend to
-- ---------------------------------------------------------------------
create table people (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  aliases     text[] not null default '{}',   -- e.g. {'ભાઈ','bhai'} for voice matching
  phone       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (user_id, id)
);
create unique index people_unique_name on people (user_id, lower(name)) where deleted_at is null;

-- ---------------------------------------------------------------------
-- loans — a container for one borrowing or lending relationship.
-- The money itself lives in transactions (borrow / lend / repayments /
-- collections / settlement rows) so there is a single source of truth.
-- ---------------------------------------------------------------------
create table loans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id   uuid not null,
  direction   loan_direction not null,
  purpose     text,
  started_on  date not null default current_date,
  due_on      date,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (user_id, id),
  foreign key (user_id, person_id) references people (user_id, id)
);
create index loans_person on loans (user_id, person_id);

-- ---------------------------------------------------------------------
-- settlements — an agreed offset between what I owe a person and what
-- they owe me. Never automatic. Creates two 'settlement' transactions.
-- ---------------------------------------------------------------------
create table settlements (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id    uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  settled_on   date not null default current_date,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (user_id, id),
  foreign key (user_id, person_id) references people (user_id, id)
);

-- ---------------------------------------------------------------------
-- recurring_rules — rent, recharge, subscriptions …
-- ---------------------------------------------------------------------
create table recurring_rules (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null,
  type          txn_type not null check (type in ('income', 'expense')),
  amount_paise  bigint not null check (amount_paise > 0),
  account_id    uuid,
  category_id   uuid,
  frequency     recur_frequency not null,
  interval_n    int not null default 1 check (interval_n between 1 and 365),
  start_on      date not null,
  end_on        date,
  next_due_on   date not null,
  remind_days_before int not null default 1 check (remind_days_before between 0 and 30),
  is_active     boolean not null default true,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (user_id, id),
  foreign key (user_id, account_id) references accounts (user_id, id),
  foreign key (user_id, category_id) references categories (user_id, id)
);

-- ---------------------------------------------------------------------
-- transactions — every money event
-- id is generated on the phone, so a transaction saved offline and then
-- synced twice can never be stored twice (duplicate prevention).
-- ---------------------------------------------------------------------
create table transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type          txn_type not null,
  amount_paise  bigint not null check (amount_paise > 0 and amount_paise <= 100000000000), -- max ₹100 crore
  occurred_on   date not null default current_date,
  account_id    uuid,          -- money leaves/enters this account
  to_account_id uuid,          -- transfers only
  category_id   uuid,
  person_id     uuid,
  loan_id       uuid,
  settlement_id uuid,
  recurring_rule_id uuid,
  recurring_due_on  date,
  description   text,
  notes         text,
  source        txn_source not null default 'form',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (user_id, id),
  foreign key (user_id, account_id)    references accounts (user_id, id),
  foreign key (user_id, to_account_id) references accounts (user_id, id),
  foreign key (user_id, category_id)   references categories (user_id, id),
  foreign key (user_id, person_id)     references people (user_id, id),
  foreign key (user_id, loan_id)       references loans (user_id, id),
  foreign key (user_id, settlement_id) references settlements (user_id, id),
  foreign key (user_id, recurring_rule_id) references recurring_rules (user_id, id),

  -- Shape rules: each type must carry exactly the links it needs.
  constraint txn_shape check (
    case type
      when 'income'  then account_id is not null and to_account_id is null and loan_id is null and settlement_id is null
      when 'expense' then account_id is not null and to_account_id is null and loan_id is null and settlement_id is null
      when 'transfer' then account_id is not null and to_account_id is not null and account_id <> to_account_id
                           and loan_id is null and category_id is null and settlement_id is null
      when 'borrow'           then account_id is not null and loan_id is not null and person_id is not null and to_account_id is null and settlement_id is null
      when 'borrow_repayment' then account_id is not null and loan_id is not null and person_id is not null and to_account_id is null and settlement_id is null
      when 'lend'             then account_id is not null and loan_id is not null and person_id is not null and to_account_id is null and settlement_id is null
      when 'lend_collection'  then account_id is not null and loan_id is not null and person_id is not null and to_account_id is null and settlement_id is null
      when 'settlement'       then account_id is null and to_account_id is null and loan_id is not null and settlement_id is not null and person_id is not null
      when 'adjustment_in'    then account_id is not null and to_account_id is null and loan_id is null and category_id is null
      when 'adjustment_out'   then account_id is not null and to_account_id is null and loan_id is null and category_id is null
    end
  ),
  constraint txn_recurring_pair check ((recurring_rule_id is null) = (recurring_due_on is null))
);
create index transactions_user_date on transactions (user_id, occurred_on desc) where deleted_at is null;
create index transactions_account   on transactions (user_id, account_id) where deleted_at is null;
create index transactions_category  on transactions (user_id, category_id) where deleted_at is null;
create index transactions_person    on transactions (user_id, person_id) where deleted_at is null;
create index transactions_loan      on transactions (user_id, loan_id) where deleted_at is null;
create index transactions_text      on transactions using gin (to_tsvector('simple', coalesce(description, '') || ' ' || coalesce(notes, '')));
-- A recurring rule can create at most one transaction per due date.
create unique index transactions_recurring_once on transactions (recurring_rule_id, recurring_due_on)
  where recurring_rule_id is not null and deleted_at is null;

-- ---------------------------------------------------------------------
-- budgets — monthly limits, overall (category null) or per category
-- ---------------------------------------------------------------------
create table budgets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id   uuid,
  month         date not null check (extract(day from month) = 1),
  amount_paise  bigint not null check (amount_paise > 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  foreign key (user_id, category_id) references categories (user_id, id)
);
create unique index budgets_unique on budgets
  (user_id, month, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid)) where deleted_at is null;

-- ---------------------------------------------------------------------
-- financial_goals + goal_contributions
-- Putting money towards a goal is an allocation, NOT an expense.
-- ---------------------------------------------------------------------
create table financial_goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null,
  target_paise  bigint not null check (target_paise > 0),
  target_date   date,
  icon          text,
  completed_at  timestamptz,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (user_id, id)
);

create table goal_contributions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id       uuid not null,
  amount_paise  bigint not null check (amount_paise <> 0),  -- negative = withdrawn from goal
  contributed_on date not null default current_date,
  notes         text,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  foreign key (user_id, goal_id) references financial_goals (user_id, id)
);

-- ---------------------------------------------------------------------
-- attachments — receipts stored in Supabase Storage (private bucket)
-- ---------------------------------------------------------------------
create table attachments (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  transaction_id uuid not null,
  storage_path   text not null unique,
  file_name      text not null,
  mime_type      text,
  size_bytes     bigint,
  created_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  foreign key (user_id, transaction_id) references transactions (user_id, id)
);

-- ---------------------------------------------------------------------
-- notification_preferences
-- ---------------------------------------------------------------------
create table notification_preferences (
  user_id            uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  reminders_enabled  boolean not null default true,
  remind_hour        int not null default 9 check (remind_hour between 0 and 23),
  push_subscription  jsonb,
  updated_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- audit_logs — append-only history of every change
-- ---------------------------------------------------------------------
create table audit_logs (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  table_name  text not null,
  record_id   uuid,
  action      text not null check (action in ('insert', 'update', 'delete')),
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_user on audit_logs (user_id, created_at desc);

create or replace function write_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb;
begin
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into audit_logs (user_id, table_name, record_id, action, old_data, new_data)
  values (
    coalesce((rec ->> 'user_id')::uuid, (rec ->> 'id')::uuid),
    tg_table_name,
    (rec ->> 'id')::uuid,
    lower(tg_op),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

-- ---------------------------------------------------------------------
-- Triggers: updated_at + audit on every financial table
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','accounts','categories','people','loans','settlements',
                           'recurring_rules','transactions','budgets','financial_goals']
  loop
    execute format('create trigger %I_updated_at before update on %I for each row execute function set_updated_at()', t, t);
  end loop;
  foreach t in array array['accounts','categories','people','loans','settlements','recurring_rules',
                           'transactions','budgets','financial_goals','goal_contributions','attachments']
  loop
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function write_audit_log()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security — every user sees only their own data
-- ---------------------------------------------------------------------
alter table profiles enable row level security;
create policy "own profile" on profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['accounts','categories','people','loans','settlements','recurring_rules',
                           'transactions','budgets','financial_goals','goal_contributions','attachments',
                           'notification_preferences']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Audit log: readable by its owner, never editable from the app.
alter table audit_logs enable row level security;
create policy "read own audit" on audit_logs for select to authenticated using (user_id = auth.uid());

-- Hard deletes are not allowed from the app — only soft delete (Recycle Bin).
revoke delete on accounts, categories, people, loans, settlements, recurring_rules,
  transactions, budgets, financial_goals, goal_contributions, attachments from authenticated, anon;
revoke all on audit_logs from anon;
revoke insert, update, delete on audit_logs from authenticated;

-- ---------------------------------------------------------------------
-- Views (security_invoker => RLS of the caller applies)
-- ---------------------------------------------------------------------

-- Signed effect of each transaction on each account it touches.
create view account_movements with (security_invoker = true) as
  select t.user_id, t.id as transaction_id, t.account_id, t.occurred_on, t.type,
         case
           when t.type in ('income', 'borrow', 'lend_collection', 'adjustment_in') then t.amount_paise
           when t.type in ('expense', 'lend', 'borrow_repayment', 'adjustment_out', 'transfer') then -t.amount_paise
         end as delta_paise
    from transactions t
   where t.deleted_at is null and t.account_id is not null
  union all
  select t.user_id, t.id, t.to_account_id, t.occurred_on, t.type, t.amount_paise
    from transactions t
   where t.deleted_at is null and t.type = 'transfer';

create view account_balances with (security_invoker = true) as
  select a.user_id, a.id as account_id, a.name, a.kind, a.opening_balance_paise,
         a.opening_balance_paise + coalesce(sum(m.delta_paise), 0) as balance_paise
    from accounts a
    left join account_movements m on m.account_id = a.id
   where a.deleted_at is null
   group by a.user_id, a.id;

-- Outstanding per loan: principal − repayments/collections − settlements.
create view loan_balances with (security_invoker = true) as
  select l.user_id, l.id as loan_id, l.person_id, l.direction, l.due_on, l.started_on, l.purpose,
         coalesce(sum(t.amount_paise) filter (where t.type in ('borrow', 'lend')), 0) as principal_paise,
         coalesce(sum(t.amount_paise) filter (where t.type in ('borrow_repayment', 'lend_collection')), 0) as repaid_paise,
         coalesce(sum(t.amount_paise) filter (where t.type = 'settlement'), 0) as settled_paise,
         coalesce(sum(t.amount_paise) filter (where t.type in ('borrow', 'lend')), 0)
       - coalesce(sum(t.amount_paise) filter (where t.type in ('borrow_repayment', 'lend_collection', 'settlement')), 0)
           as outstanding_paise
    from loans l
    left join transactions t on t.loan_id = l.id and t.deleted_at is null
   where l.deleted_at is null
   group by l.user_id, l.id;

create view person_balances with (security_invoker = true) as
  select p.user_id, p.id as person_id, p.name,
         coalesce(sum(lb.principal_paise)   filter (where lb.direction = 'borrowed'), 0) as total_borrowed_paise,
         coalesce(sum(lb.principal_paise)   filter (where lb.direction = 'lent'), 0)     as total_lent_paise,
         coalesce(sum(lb.outstanding_paise) filter (where lb.direction = 'borrowed'), 0) as i_owe_paise,
         coalesce(sum(lb.outstanding_paise) filter (where lb.direction = 'lent'), 0)     as they_owe_paise,
         coalesce(sum(lb.outstanding_paise) filter (where lb.direction = 'lent'), 0)
       - coalesce(sum(lb.outstanding_paise) filter (where lb.direction = 'borrowed'), 0) as net_paise
    from people p
    left join loan_balances lb on lb.person_id = p.id
   where p.deleted_at is null
   group by p.user_id, p.id;

-- A loan can never be repaid/settled beyond what is outstanding.
create or replace function check_loan_not_overpaid() returns trigger
language plpgsql as $$
declare
  outstanding bigint;
  loan_dir loan_direction;
begin
  if new.loan_id is null or new.deleted_at is not null then
    return new;
  end if;
  select direction into loan_dir from loans where id = new.loan_id;
  if new.person_id is distinct from (select person_id from loans where id = new.loan_id) then
    raise exception 'Transaction person does not match the loan person';
  end if;
  if(new.type in ('borrow', 'borrow_repayment') and loan_dir <> 'borrowed')
     or (new.type in ('lend', 'lend_collection') and loan_dir <> 'lent') then
    raise exception 'Transaction type % does not match a % loan', new.type, loan_dir;
  end if;
  -- Recompute including this row, excluding any previous version of it.
  select coalesce(sum(case when type in ('borrow', 'lend') then amount_paise else -amount_paise end), 0)
    into outstanding
    from transactions
   where loan_id = new.loan_id and deleted_at is null and id <> new.id;
  outstanding := outstanding + case when new.type in ('borrow', 'lend') then new.amount_paise else -new.amount_paise end;
  if outstanding < 0 then
    raise exception 'This would repay more than is outstanding on the loan (over by % paise)', -outstanding;
  end if;
  return new;
end $$;

create constraint trigger transactions_loan_guard
  after insert or update on transactions
  deferrable initially deferred
  for each row execute function check_loan_not_overpaid();

-- ---------------------------------------------------------------------
-- bootstrap_user() — called once after first sign-in. Safe to call again.
-- Creates the profile, a Cash account and the default categories.
-- ---------------------------------------------------------------------
create or replace function bootstrap_user() returns void
language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  cash_id uuid;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  insert into profiles (id) values (uid) on conflict (id) do nothing;
  insert into notification_preferences (user_id) values (uid) on conflict (user_id) do nothing;

  if not exists (select 1 from accounts where user_id = uid) then
    insert into accounts (user_id, name, kind, icon, sort_order)
    values (uid, 'Cash', 'cash', 'wallet', 0) returning id into cash_id;
    update profiles set default_expense_account_id = cash_id, default_income_account_id = cash_id where id = uid;
  end if;

  if not exists (select 1 from categories where user_id = uid) then
    insert into categories (user_id, kind, name, name_gu, icon, is_default, sort_order) values
      (uid, 'expense', 'Food',          'ખોરાક',      'food',          true, 1),
      (uid, 'expense', 'Petrol',        'પેટ્રોલ',     'fuel',          true, 2),
      (uid, 'expense', 'Travel',        'મુસાફરી',    'travel',        true, 3),
      (uid, 'expense', 'Shopping',      'ખરીદી',      'shopping',      true, 4),
      (uid, 'expense', 'Rent',          'ભાડું',       'home',          true, 5),
      (uid, 'expense', 'Education',     'શિક્ષણ',      'education',     true, 6),
      (uid, 'expense', 'Bills',         'બિલ',        'bills',         true, 7),
      (uid, 'expense', 'Entertainment', 'મનોરંજન',    'entertainment', true, 8),
      (uid, 'expense', 'Healthcare',    'આરોગ્ય',     'health',        true, 9),
      (uid, 'expense', 'Personal',      'વ્યક્તિગત',   'personal',      true, 10),
      (uid, 'expense', 'Other',         'અન્ય',       'other',         true, 99),
      (uid, 'income',  'Salary',        'પગાર',       'salary',        true, 1),
      (uid, 'income',  'Freelancing',   'ફ્રીલાન્સિંગ', 'freelance',     true, 2),
      (uid, 'income',  'Business',      'વ્યવસાય',    'business',      true, 3),
      (uid, 'income',  'Gift',          'ભેટ',        'gift',          true, 4),
      (uid, 'income',  'Interest',      'વ્યાજ',      'interest',      true, 5),
      (uid, 'income',  'Other',         'અન્ય',       'other',         true, 99);
  end if;
end $$;

grant execute on function bootstrap_user() to authenticated;
