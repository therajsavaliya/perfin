import { describe, expect, it } from 'vitest';
import { diffData, isEmpty, mergeChanges, overlay } from '../src/data/sync';
import { createInitialData } from '../src/lib/defaults';
import { newId } from '../src/lib/ids';
import { saveLoan, saveRepayment, deleteRepayment } from '../src/lib/loans';
import type { FinanceData } from '../src/lib/types';

const R = (r: number) => r * 100;

function borrowed(d: FinanceData) {
  const id = newId();
  const next = saveLoan(d, {
    id, direction: 'borrowed', personName: 'Amit', amount_paise: R(10000), started_on: '2026-12-01',
    due_on: null, purpose: null, notes: null, account_id: d.accounts[0].id,
  });
  return { id, next };
}

describe('sync change detection', () => {
  it('a new loan uploads exactly the new person, loan and principal transaction', () => {
    const d = createInitialData();
    const { next } = borrowed(d);
    const cs = diffData(d, next);
    expect(cs.people).toHaveLength(1);
    expect(cs.loans).toHaveLength(1);
    expect(cs.transactions).toHaveLength(1);
    expect(cs.accounts).toBeUndefined();
    expect(cs.categories).toBeUndefined();
  });

  it('nothing changed → nothing to upload', () => {
    const d = createInitialData();
    expect(isEmpty(diffData(d, { ...d }))).toBe(true);
  });

  it('a deletion uploads the row with deleted_at set (never a hard delete)', () => {
    const d0 = createInitialData();
    const { id, next: d1 } = borrowed(d0);
    const rid = newId();
    const d2 = saveRepayment(d1, { id: rid, loan_id: id, amount_paise: R(1000), occurred_on: '2026-12-02', account_id: d0.accounts[0].id, notes: null });
    const d3 = deleteRepayment(d2, rid);
    const cs = diffData(d2, d3);
    expect(cs.transactions).toHaveLength(1);
    expect((cs.transactions![0] as { deleted_at: string | null }).deleted_at).toBeTruthy();
  });

  it('queued offline changes merge, latest version of a row wins', () => {
    const d0 = createInitialData();
    const { id, next: d1 } = borrowed(d0);
    const rid = newId();
    const d2 = saveRepayment(d1, { id: rid, loan_id: id, amount_paise: R(1000), occurred_on: '2026-12-02', account_id: d0.accounts[0].id, notes: null });
    const d3 = saveRepayment(d2, { id: rid, loan_id: id, amount_paise: R(4000), occurred_on: '2026-12-02', account_id: d0.accounts[0].id, notes: null });
    const merged = mergeChanges([diffData(d0, d1), diffData(d1, d2), diffData(d2, d3)]);
    expect(merged.transactions).toHaveLength(2);
    const rep = merged.transactions!.find((t) => t.id === rid) as { amount_paise: number };
    expect(rep.amount_paise).toBe(R(4000));
  });

  it('not-yet-uploaded changes stay visible on top of fresh cloud data', () => {
    const cloud = createInitialData();
    const { next } = borrowed(cloud);
    const pending = diffData(cloud, next);
    const shown = overlay(cloud, pending);
    expect(shown.loans).toHaveLength(1);
    expect(shown.transactions).toHaveLength(1);
    expect(shown.people[0].name).toBe('Amit');
  });
});
