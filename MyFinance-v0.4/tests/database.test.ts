// Runs the real migration inside an in-memory PostgreSQL (PGlite) with a
// small stand-in for Supabase's auth schema, then checks the rules:
// row-level security, shape constraints, loan over-payment guard and views.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
let db: PGlite;

const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role authenticated;
  create role anon;
  grant usage on schema public to authenticated, anon;
  grant usage on schema auth to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;
  alter default privileges in schema public grant all on sequences to authenticated, anon;
  alter default privileges in schema public grant all on functions to authenticated, anon;
`;

async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role;');
  }
}

async function asTx(uid: string, statements: string) {
  await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    await db.exec(`begin; ${statements}; commit;`);
  } catch (e) {
    await db.exec('rollback;').catch(() => {});
    throw e;
  } finally {
    await db.exec('reset role;');
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(readFileSync('supabase/migrations/0001_foundation.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/0002_sync.sql', 'utf8'));
  await db.exec(`insert into auth.users values ('${U1}'), ('${U2}');`);
  await as(U1, 'select bootstrap_user()');
  await as(U2, 'select bootstrap_user()');
}, 60_000);

const cashOf = async (uid: string) =>
  (await as<{ id: string }>(uid, `select id from accounts where name = 'Cash'`))[0].id;
const catOf = async (uid: string, name: string) =>
  (await as<{ id: string }>(uid, `select id from categories where name = $1 and kind = 'expense'`, [name]))[0].id;

describe('database', () => {
  it('bootstrap creates profile, Cash account and categories (idempotent)', async () => {
    await as(U1, 'select bootstrap_user()');
    const accounts = await as(U1, 'select * from accounts');
    const cats = await as<{ name_gu: string }>(U1, `select * from categories`);
    expect(accounts).toHaveLength(1);
    expect(cats).toHaveLength(17);
    expect(cats.some((c) => c.name_gu === 'પેટ્રોલ')).toBe(true);
  });

  it('stores Gujarati text exactly', async () => {
    const cash = await cashOf(U1);
    const text = 'આજે ભાઈને પૈસા આપ્યા. Petrol ભરાવ્યું.';
    await as(U1, `insert into transactions (type, amount_paise, account_id, description) values ('expense', 100, $1, $2)`, [cash, text]);
    const [row] = await as<{ description: string }>(U1, `select description from transactions where description = $1`, [text]);
    expect(row.description).toBe(text);
  });

  it('row-level security hides other users data', async () => {
    const u1Txns = await as(U1, 'select * from transactions');
    const u2Txns = await as(U2, 'select * from transactions');
    expect(u1Txns.length).toBeGreaterThan(0);
    expect(u2Txns).toHaveLength(0);
    const u2Accounts = await as(U2, 'select * from accounts');
    expect(u2Accounts).toHaveLength(1);
  });

  it('cannot write rows for another user or point at their account', async () => {
    const u1Cash = await cashOf(U1);
    await expect(
      as(U2, `insert into transactions (user_id, type, amount_paise, account_id) values ($1, 'expense', 100, $2)`, [U1, u1Cash]),
    ).rejects.toThrow();
    await expect(
      as(U2, `insert into transactions (type, amount_paise, account_id) values ('expense', 100, $1)`, [u1Cash]),
    ).rejects.toThrow();
  });

  it('rejects zero/negative amounts and malformed transactions', async () => {
    const cash = await cashOf(U1);
    await expect(as(U1, `insert into transactions (type, amount_paise, account_id) values ('expense', 0, $1)`, [cash])).rejects.toThrow();
    await expect(as(U1, `insert into transactions (type, amount_paise, account_id) values ('expense', -5, $1)`, [cash])).rejects.toThrow();
    await expect(as(U1, `insert into transactions (type, amount_paise) values ('expense', 100)`)).rejects.toThrow(); // no account
    await expect(as(U1, `insert into transactions (type, amount_paise, account_id, to_account_id) values ('transfer', 100, $1, $1)`, [cash])).rejects.toThrow();
  });

  it('same id twice is rejected (offline duplicate prevention)', async () => {
    const cash = await cashOf(U1);
    const id = 'aaaaaaaa-0000-0000-0000-000000000001';
    await as(U1, `insert into transactions (id, type, amount_paise, account_id) values ($1, 'expense', 100, $2)`, [id, cash]);
    await expect(as(U1, `insert into transactions (id, type, amount_paise, account_id) values ($1, 'expense', 100, $2)`, [id, cash])).rejects.toThrow();
  });

  it('balances, loans and the borrow/spend/repay example', async () => {
    const cash = (await as<{ id: string }>(U2, `select id from accounts`))[0].id;
    const petrol = await catOf(U2, 'Petrol');
    const [person] = await as<{ id: string }>(U2, `insert into people (name, aliases) values ('Brother', '{ભાઈ}') returning id`);
    const [loan] = await as<{ id: string }>(U2, `insert into loans (person_id, direction) values ($1, 'borrowed') returning id`, [person.id]);
    await asTx(U2, `insert into transactions (type, amount_paise, account_id, person_id, loan_id) values ('borrow', 500000, '${cash}', '${person.id}', '${loan.id}')`);
    await as(U2, `insert into transactions (type, amount_paise, account_id, category_id) values ('expense', 200000, $1, $2)`, [cash, petrol]);
    await asTx(U2, `insert into transactions (type, amount_paise, account_id, person_id, loan_id) values ('borrow_repayment', 100000, '${cash}', '${person.id}', '${loan.id}')`);

    const [bal] = await as<{ balance_paise: string }>(U2, `select balance_paise from account_balances`);
    expect(Number(bal.balance_paise)).toBe(200000);
    const [lb] = await as<{ outstanding_paise: string }>(U2, `select outstanding_paise from loan_balances`);
    expect(Number(lb.outstanding_paise)).toBe(400000);
    const [exp] = await as<{ s: string }>(U2, `select sum(amount_paise) s from transactions where type = 'expense'`);
    expect(Number(exp.s)).toBe(200000);
    const [pb] = await as<{ i_owe_paise: string; net_paise: string }>(U2, `select * from person_balances`);
    expect(Number(pb.i_owe_paise)).toBe(400000);
    expect(Number(pb.net_paise)).toBe(-400000);

    // Over-repaying is blocked
    await expect(
      asTx(U2, `insert into transactions (type, amount_paise, account_id, person_id, loan_id) values ('borrow_repayment', 400001, '${cash}', '${person.id}', '${loan.id}')`),
    ).rejects.toThrow(/more than is outstanding/);
    // Wrong direction is blocked
    await expect(
      asTx(U2, `insert into transactions (type, amount_paise, account_id, person_id, loan_id) values ('lend_collection', 100, '${cash}', '${person.id}', '${loan.id}')`),
    ).rejects.toThrow(/does not match/);
  });

  it('transfers are not income/expense and keep total unchanged', async () => {
    const cash = await cashOf(U1);
    const [bank] = await as<{ id: string }>(U1, `insert into accounts (name, kind, opening_balance_paise) values ('SBI', 'bank', 1000000) returning id`);
    const before = await as<{ s: string }>(U1, `select sum(balance_paise) s from account_balances`);
    await as(U1, `insert into transactions (type, amount_paise, account_id, to_account_id) values ('transfer', 300000, $1, $2)`, [bank.id, cash]);
    const after = await as<{ s: string }>(U1, `select sum(balance_paise) s from account_balances`);
    expect(after[0].s).toBe(before[0].s);
    const [b] = await as<{ balance_paise: string }>(U1, `select balance_paise from account_balances where account_id = $1`, [bank.id]);
    expect(Number(b.balance_paise)).toBe(700000);
  });

  it('hard delete is blocked; soft delete removes from balances; audit log records it', async () => {
    const cash = await cashOf(U1);
    const [t] = await as<{ id: string }>(U1, `insert into transactions (type, amount_paise, account_id) values ('expense', 12345, $1) returning id`, [cash]);
    await expect(as(U1, `delete from transactions where id = $1`, [t.id])).rejects.toThrow();
    await as(U1, `update transactions set deleted_at = now() where id = $1`, [t.id]);
    const logs = await as(U1, `select action from audit_logs where record_id = $1 order by id`, [t.id]);
    expect(logs.map((l) => l.action)).toEqual(['insert', 'update']);
    await expect(as(U1, `delete from audit_logs`)).rejects.toThrow();
    const u2logs = await as(U2, `select * from audit_logs where record_id = $1`, [t.id]);
    expect(u2logs).toHaveLength(0);
  });

  it('a brand-new user starts completely empty (₹0, no transactions)', async () => {
    const U3 = '33333333-3333-3333-3333-333333333333';
    await db.exec(`insert into auth.users values ('${U3}')`);
    await as(U3, 'select bootstrap_user()');
    const [bal] = await as<{ s: string }>(U3, `select coalesce(sum(balance_paise),0) s from account_balances`);
    expect(Number(bal.s)).toBe(0);
    expect(await as(U3, 'select * from transactions')).toHaveLength(0);
    expect(await as(U3, 'select * from loans')).toHaveLength(0);
    expect(await as(U3, 'select * from people')).toHaveLength(0);
  });
});

describe('apply_changes (cloud save from the app)', () => {
  const U4 = '44444444-4444-4444-4444-444444444444';
  const U5 = '55555555-5555-5555-5555-555555555555';
  const P = 'aaaaaaaa-0000-4000-8000-000000000001';
  const L = 'aaaaaaaa-0000-4000-8000-000000000002';
  const T1 = 'aaaaaaaa-0000-4000-8000-000000000003';
  const T2 = 'aaaaaaaa-0000-4000-8000-000000000004';
  let cash = '';
  const apply = (uid: string, payload: unknown) => as(uid, 'select apply_changes($1::jsonb)', [JSON.stringify(payload)]);

  beforeAll(async () => {
    await db.exec(`insert into auth.users values ('${U4}'), ('${U5}')`);
    await as(U4, 'select bootstrap_user()');
    await as(U5, 'select bootstrap_user()');
    cash = await cashOf(U4);
  });

  const batch = () => ({
    people: [{ id: P, name: 'Amit', aliases: [], phone: null, created_at: '2026-12-01T00:00:00Z', deleted_at: null }],
    loans: [{ id: L, person_id: P, direction: 'borrowed', purpose: 'Laptop', started_on: '2026-12-01', due_on: null, notes: null, created_at: '2026-12-01T00:00:00Z', deleted_at: null }],
    transactions: [
      { id: T1, type: 'borrow', amount_paise: 1000000, occurred_on: '2026-12-01', account_id: cash, to_account_id: null, category_id: null, person_id: P, loan_id: L, settlement_id: null, description: null, notes: null, source: 'form', created_at: '2026-12-01T00:00:00Z', deleted_at: null },
      { id: T2, type: 'borrow_repayment', amount_paise: 300000, occurred_on: '2026-12-03', account_id: cash, to_account_id: null, category_id: null, person_id: P, loan_id: L, settlement_id: null, description: null, notes: 'પહેલો હપ્તો', source: 'form', created_at: '2026-12-03T00:00:00Z', deleted_at: null },
    ],
  });

  it('saves person, loan and transactions together', async () => {
    await apply(U4, batch());
    const [lb] = await as<{ outstanding_paise: string }>(U4, `select outstanding_paise from loan_balances where loan_id = $1`, [L]);
    expect(Number(lb.outstanding_paise)).toBe(700000);
    const [t] = await as<{ notes: string; user_id: string }>(U4, `select notes, user_id from transactions where id = $1`, [T2]);
    expect(t.notes).toBe('પહેલો હપ્તો');
    expect(t.user_id).toBe(U4);
  });

  it('sending the same batch again creates no duplicates', async () => {
    await apply(U4, batch());
    expect(await as(U4, `select * from transactions where loan_id = $1`, [L])).toHaveLength(2);
    expect(await as(U4, `select * from people where name = 'Amit'`)).toHaveLength(1);
  });

  it('edits and soft-deletes are applied, and recalculate', async () => {
    const b = batch();
    await apply(U4, { transactions: [{ ...b.transactions[1], amount_paise: 500000 }] });
    let [lb] = await as<{ outstanding_paise: string }>(U4, `select outstanding_paise from loan_balances where loan_id = $1`, [L]);
    expect(Number(lb.outstanding_paise)).toBe(500000);
    await apply(U4, { transactions: [{ ...b.transactions[1], deleted_at: '2026-12-10T00:00:00Z' }] });
    [lb] = await as<{ outstanding_paise: string }>(U4, `select outstanding_paise from loan_balances where loan_id = $1`, [L]);
    expect(Number(lb.outstanding_paise)).toBe(1000000);
  });

  it('the whole batch is rejected if any part breaks a rule (over-repayment)', async () => {
    const b = batch();
    const T3 = 'aaaaaaaa-0000-4000-8000-000000000009';
    await expect(
      apply(U4, {
        people: [{ ...b.people[0], name: 'Amit Changed' }],
        transactions: [{ ...b.transactions[1], id: T3, amount_paise: 2000000 }],
      }),
    ).rejects.toThrow(/more than is outstanding/);
    expect(await as(U4, `select * from people where name = 'Amit Changed'`)).toHaveLength(0); // nothing half-saved
  });

  it("another user can neither see nor overwrite these rows", async () => {
    expect(await as(U5, `select * from transactions where id = $1`, [T1])).toHaveLength(0);
    const u5cash = await cashOf(U5);
    const b = batch();
    await expect(apply(U5, { transactions: [{ ...b.transactions[0], account_id: u5cash, person_id: null, loan_id: null, type: 'expense', amount_paise: 1 }] })).rejects.toThrow();
    const [t] = await as<{ amount_paise: string }>(U4, `select amount_paise from transactions where id = $1`, [T1]);
    expect(Number(t.amount_paise)).toBe(1000000);
  });

  it('not signed in → refused', async () => {
    await expect(as('', 'select apply_changes($1::jsonb)', ['{}'])).rejects.toThrow();
  });
});

