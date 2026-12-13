// Central data store.
//
//   • Sign-in with Supabase (email + password). Each user only ever loads
//     their own rows — the database's Row Level Security guarantees it.
//   • The cloud database is the real home of the data.
//   • Every change is first saved on the phone (data + an "outbox" entry,
//     in one atomic write), shown on screen, then uploaded. Without
//     internet the outbox waits and uploads automatically when back online.
//   • Uploads are idempotent (same ids), so retries never duplicate.
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createInitialData, withAllFields } from '../lib/defaults';
import { newId, nowISO } from '../lib/ids';
import {
  deleteLoan as deleteLoanOp,
  deleteRepayment as deleteRepaymentOp,
  saveLoan as saveLoanOp,
  saveRepayment as saveRepaymentOp,
  type LoanInput,
  type RepaymentInput,
} from '../lib/loans';
import { moveCategory as moveCategoryOp, removeCategory as removeCategoryOp, saveCategory as saveCategoryOp, type CategoryInput } from '../lib/categories';
import { deletePlanned as deletePlannedOp, markPlannedPaid as markPlannedPaidOp, savePlanned as savePlannedOp, type PlannedInput } from '../lib/planned';
import { deleteEntry as deleteEntryOp, ensureCashUpi, updateEntry as updateEntryOp, type EntryEdit } from '../lib/entries';
import { today } from '../lib/dates';
import { supabase } from '../lib/supabase';
import type { FinanceData, ISODate, Transaction, TxnSource, TxnType } from '../lib/types';
import { importPhoneData, loadFromCloud, SyncRejected, uploadChanges } from './cloud';
import { deviceCache, requestPersistentStorage } from './local-db';
import { countRows, diffData, isEmpty, mergeChanges, overlay, type ChangeSet } from './sync';

export type Status = 'loading' | 'signed_out' | 'recovery' | 'ready' | 'error';

/** 'phone' = cloud database not connected yet: everything is saved on this phone. */
export type Mode = 'cloud' | 'phone';
export const MODE: Mode = supabase ? 'cloud' : 'phone';
export const PHONE_USER = 'phone';
export type SyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'error';

export interface NewTransaction {
  /** Generated once per form, so saving twice never creates a duplicate. */
  id?: string;
  type: TxnType;
  amount_paise: number;
  occurred_on: ISODate;
  account_id: string;
  category_id: string | null;
  description: string | null;
  notes: string | null;
  source: TxnSource;
}

interface Store {
  mode: Mode;
  status: Status;
  email: string | null;
  data: FinanceData;
  error: string | null;
  sync: { state: SyncState; pending: number; message: string | null };
  reload: () => Promise<void>;
  syncNow: () => Promise<void>;
  signOut: () => Promise<void>;
  finishRecovery: () => void;
  addTransaction: (t: NewTransaction) => Promise<Transaction>;
  saveLoan: (input: LoanInput) => Promise<void>;
  deleteLoan: (loanId: string) => Promise<void>;
  saveRepayment: (input: RepaymentInput) => Promise<void>;
  deleteRepayment: (txnId: string) => Promise<void>;
  savePlanned: (input: PlannedInput) => Promise<void>;
  deletePlanned: (id: string) => Promise<void>;
  markPlannedPaid: (id: string, pay: { account_id: string; occurred_on: ISODate; amount_paise: number }) => Promise<void>;
  saveCategory: (input: CategoryInput) => Promise<void>;
  removeCategory: (id: string) => Promise<void>;
  moveCategory: (id: string, dir: -1 | 1) => Promise<void>;
  updateEntry: (e: EntryEdit) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
}

const EMPTY: FinanceData = withAllFields({});

const Ctx = createContext<Store | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [data, setData] = useState<FinanceData>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [freshFor, setFreshFor] = useState<string | null>(null);
  const [sync, setSync] = useState<Store['sync']>({ state: 'synced', pending: 0, message: null });

  const uidRef = useRef<string | null>(null);
  const dataRef = useRef<FinanceData>(EMPTY);
  const outboxRef = useRef<ChangeSet[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const flushing = useRef(false);
  const retryTimer = useRef<number | undefined>(undefined);

  /** Run storage updates strictly one after another. */
  const enqueue = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(fn);
    queue.current = run.catch(() => {});
    return run;
  }, []);

  const show = useCallback((d: FinanceData) => {
    dataRef.current = d;
    setData(d);
  }, []);

  const pendingRows = () => countRows(mergeChanges(outboxRef.current));

  // ------------------------------------------------------------------
  // Upload queued changes
  // ------------------------------------------------------------------
  const flush = useCallback(async (): Promise<void> => {
    const uid = uidRef.current;
    if (!supabase || !uid || flushing.current) return;
    if (outboxRef.current.length === 0) {
      setSync({ state: 'synced', pending: 0, message: null });
      return;
    }
    if (!navigator.onLine) {
      setSync({ state: 'offline', pending: pendingRows(), message: null });
      return;
    }
    flushing.current = true;
    const n = outboxRef.current.length;
    const batch = mergeChanges(outboxRef.current.slice(0, n));
    setSync({ state: 'syncing', pending: pendingRows(), message: null });
    let again = false;
    try {
      await uploadChanges(supabase, batch);
      await enqueue(async () => {
        outboxRef.current = outboxRef.current.slice(n);
        await deviceCache.saveOutbox(uid, outboxRef.current);
      });
      again = outboxRef.current.length > 0;
      setSync({ state: again ? 'pending' : 'synced', pending: pendingRows(), message: null });
    } catch (e) {
      if (e instanceof SyncRejected) {
        // The database refused these changes (a rule was broken). Drop them
        // and show the true state from the cloud, so nothing wrong is kept.
        await enqueue(async () => {
          outboxRef.current = outboxRef.current.slice(n);
          await deviceCache.saveOutbox(uid, outboxRef.current);
        });
        setSync({ state: 'error', pending: pendingRows(), message: e.message });
        try {
          const fresh = overlay(await loadFromCloud(supabase), mergeChanges(outboxRef.current));
          await enqueue(async () => {
            show(fresh);
            await deviceCache.saveData(uid, fresh);
          });
        } catch {
          /* will refresh next time */
        }
      } else {
        setSync({ state: 'offline', pending: pendingRows(), message: null });
        window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => void flush(), 15_000);
      }
    } finally {
      flushing.current = false;
    }
    if (again) void flush();
  }, [enqueue, show]);

  // ------------------------------------------------------------------
  // Load the signed-in user's data
  // ------------------------------------------------------------------
  const loadUser = useCallback(
    async (uid: string) => {
      setError(null);
      uidRef.current = uid;
      // 1) Show this user's phone copy straight away (works offline).
      const [cached, outbox] = await Promise.all([deviceCache.loadData(uid).catch(() => undefined), deviceCache.loadOutbox(uid).catch(() => [])]);
      if (uidRef.current !== uid) return;
      outboxRef.current = outbox;
      if (cached) {
        show(withAllFields(cached));
        setStatus('ready');
      } else {
        setStatus('loading');
      }
      // 2) Fetch the latest from the cloud and keep any not-yet-uploaded changes on top.
      try {
        // Records saved on this phone before the cloud was connected move into
        // a brand-new cloud account automatically (once). A backup copy stays.
        const phone = await deviceCache.loadData(PHONE_USER).catch(() => undefined);
        if (phone && (await importPhoneData(supabase!, phone))) await deviceCache.markPhoneImported(phone);
        const server = await loadFromCloud(supabase!);
        if (uidRef.current !== uid) return;
        const merged = withAllFields(overlay(server, mergeChanges(outboxRef.current)));
        await enqueue(async () => {
          show(merged);
          await deviceCache.saveData(uid, merged);
        });
        setStatus('ready');
        setFreshFor(uid);
        void requestPersistentStorage();
        void flush();
      } catch (e) {
        if (cached) {
          setSync({ state: 'offline', pending: pendingRows(), message: null });
        } else {
          setError(e instanceof Error ? e.message : String(e));
          setStatus('error');
        }
      }
    },
    [enqueue, flush, show],
  );

  // Phone mode: no cloud configured — load (or create) the data saved on this phone.
  useEffect(() => {
    if (supabase) return;
    (async () => {
      try {
        const saved = await deviceCache.loadData(PHONE_USER);
        let d = saved ? withAllFields(saved) : createInitialData();
        if (!saved) await deviceCache.saveData(PHONE_USER, d);
        uidRef.current = PHONE_USER;
        show(d);
        setStatus('ready');
        setFreshFor(PHONE_USER);
        void requestPersistentStorage();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus('error');
      }
    })();
  }, [show]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data: s }) => {
      setSession(s.session);
      if (!s.session) setStatus('signed_out');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setStatus('recovery');
      if (!s) {
        uidRef.current = null;
        outboxRef.current = [];
        show(EMPTY);
        setStatus('signed_out');
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [show]);

  const userId = session?.user.id;
  useEffect(() => {
    if (userId && status !== 'recovery') void loadUser(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, loadUser]);

  useEffect(() => {
    const on = () => void flush();
    window.addEventListener('online', on);
    document.addEventListener('visibilitychange', on);
    return () => {
      window.removeEventListener('online', on);
      document.removeEventListener('visibilitychange', on);
    };
  }, [flush]);

  // ------------------------------------------------------------------
  // Changes
  // ------------------------------------------------------------------
  /** Apply a change: save on the phone first, show it, then upload. */
  const commit = useCallback(
    (change: (d: FinanceData) => FinanceData): Promise<void> =>
      enqueue(async () => {
        const uid = uidRef.current;
        if (!uid) throw new Error('Not signed in');
        const prev = dataRef.current;
        const next = change(prev); // validation errors stop here — nothing saved
        const cs = diffData(prev, next);
        if (isEmpty(cs)) return;
        if (MODE === 'phone') {
          await deviceCache.saveData(uid, next);
          show(next);
          return;
        }
        const outbox = [...outboxRef.current, cs];
        await deviceCache.save(uid, next, outbox);
        outboxRef.current = outbox;
        show(next);
        setSync((s) => ({ ...s, state: 'pending', pending: pendingRows() }));
      }).then(() => void flush()),
    [enqueue, flush, show],
  );

  const addTransaction = useCallback(
    async (input: NewTransaction): Promise<Transaction> => {
      const { id, ...rest } = input;
      const row: Transaction = {
        id: id ?? newId(), person_id: null, loan_id: null, settlement_id: null, to_account_id: null,
        created_at: nowISO(), deleted_at: null, ...rest,
      };
      await commit((d) => (d.transactions.some((t) => t.id === row.id) ? d : { ...d, transactions: [row, ...d.transactions] }));
      return row;
    },
    [commit],
  );
  const saveLoan = useCallback((i: LoanInput) => commit((d) => saveLoanOp(d, i)), [commit]);
  const deleteLoan = useCallback((id: string) => commit((d) => deleteLoanOp(d, id)), [commit]);
  const saveRepayment = useCallback((i: RepaymentInput) => commit((d) => saveRepaymentOp(d, i)), [commit]);
  const deleteRepayment = useCallback((id: string) => commit((d) => deleteRepaymentOp(d, id)), [commit]);
  const savePlanned = useCallback((i: PlannedInput) => commit((d) => savePlannedOp(d, i)), [commit]);
  const deletePlanned = useCallback((id: string) => commit((d) => deletePlannedOp(d, id)), [commit]);
  const markPlannedPaid = useCallback(
    (id: string, pay: { account_id: string; occurred_on: ISODate; amount_paise: number }) => commit((d) => markPlannedPaidOp(d, id, pay)),
    [commit],
  );
  const saveCategory = useCallback((i: CategoryInput) => commit((d) => saveCategoryOp(d, i)), [commit]);
  const removeCategory = useCallback((id: string) => commit((d) => removeCategoryOp(d, id)), [commit]);
  const updateEntry = useCallback((e: EntryEdit) => commit((d) => updateEntryOp(d, e)), [commit]);
  const deleteEntry = useCallback((id: string) => commit((d) => deleteEntryOp(d, id)), [commit]);
  // Once the latest data is in, make sure Cash and UPI accounts exist.
  useEffect(() => {
    if (!freshFor || freshFor !== uidRef.current) return;
    setFreshFor(null);
    void commit((d) => ensureCashUpi(d, today())).catch(() => undefined);
  }, [freshFor, commit]);
  const moveCategory = useCallback((id: string, dir: -1 | 1) => commit((d) => moveCategoryOp(d, id, dir)), [commit]);

  const reload = useCallback(async () => {
    if (uidRef.current) await loadUser(uidRef.current);
  }, [loadUser]);

  const signOut = useCallback(async () => {
    await flush();
    const uid = uidRef.current;
    if (uid) await deviceCache.clearUser(uid).catch(() => {});
    await supabase?.auth.signOut();
  }, [flush]);

  const finishRecovery = useCallback(() => {
    setStatus('loading');
    if (uidRef.current || userId) void loadUser((uidRef.current ?? userId)!);
  }, [loadUser, userId]);

  const value = useMemo<Store>(
    () => ({
      mode: MODE, status, email: session?.user.email ?? null, data, error, sync,
      reload, syncNow: flush, signOut, finishRecovery,
      addTransaction, saveLoan, deleteLoan, saveRepayment, deleteRepayment,
      savePlanned, deletePlanned, markPlannedPaid, saveCategory, removeCategory, moveCategory, updateEntry, deleteEntry,
    }),
    [status, session, data, error, sync, reload, flush, signOut, finishRecovery, addTransaction, saveLoan, deleteLoan, saveRepayment, deleteRepayment,
      savePlanned, deletePlanned, markPlannedPaid, saveCategory, removeCategory, moveCategory, updateEntry, deleteEntry],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFinance(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useFinance outside provider');
  return v;
}
