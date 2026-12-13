// Editing income/expense categories. Removing a category hides it from
// the pickers but keeps it in history, so old transactions still show
// their category name and no totals change.
import { newId } from './ids';
import type { Category, CategoryKind, FinanceData } from './types';

export type CategoryErrorCode = 'name' | 'duplicate' | 'not_found' | 'last';
export class CategoryError extends Error {
  code: CategoryErrorCode;
  constructor(code: CategoryErrorCode) {
    super(code);
    this.code = code;
  }
}

export interface CategoryInput {
  /** omit for a new category */
  id?: string;
  kind: CategoryKind;
  name: string;
  name_gu: string | null;
  icon: string;
}

const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');

export function liveCategories(data: FinanceData, kind: CategoryKind): Category[] {
  return data.categories.filter((c) => c.kind === kind && !c.parent_id && !c.deleted_at).sort((a, b) => a.sort_order - b.sort_order);
}

export function saveCategory(data: FinanceData, input: CategoryInput): FinanceData {
  const name = clean(input.name);
  if (!name || name.length > 60) throw new CategoryError('name');
  const name_gu = input.name_gu ? clean(input.name_gu) || null : null;
  const clash = data.categories.some(
    (c) => !c.deleted_at && c.kind === input.kind && !c.parent_id && c.id !== input.id && c.name.toLowerCase() === name.toLowerCase(),
  );
  if (clash) throw new CategoryError('duplicate');
  if (input.id) {
    if (!data.categories.some((c) => c.id === input.id && !c.deleted_at)) throw new CategoryError('not_found');
    return { ...data, categories: data.categories.map((c) => (c.id === input.id ? { ...c, name, name_gu, icon: input.icon } : c)) };
  }
  const live = liveCategories(data, input.kind);
  // New categories go just before "Other" (which stays last).
  const maxOrder = live.filter((c) => c.sort_order < 99).reduce((m, c) => Math.max(m, c.sort_order), 0);
  const cat: Category = {
    id: newId(), kind: input.kind, parent_id: null, name, name_gu, icon: input.icon, color: null,
    sort_order: Math.min(maxOrder + 1, 98), deleted_at: null,
  };
  return { ...data, categories: [...data.categories, cat] };
}

export function removeCategory(data: FinanceData, id: string, now = new Date().toISOString()): FinanceData {
  const cat = data.categories.find((c) => c.id === id && !c.deleted_at);
  if (!cat) throw new CategoryError('not_found');
  if (liveCategories(data, cat.kind).length <= 1) throw new CategoryError('last');
  return { ...data, categories: data.categories.map((c) => (c.id === id ? { ...c, deleted_at: now } : c)) };
}

/** Move a category one place up (-1) or down (+1) in the picker. */
export function moveCategory(data: FinanceData, id: string, dir: -1 | 1): FinanceData {
  const cat = data.categories.find((c) => c.id === id);
  if (!cat) throw new CategoryError('not_found');
  const list = liveCategories(data, cat.kind);
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return data;
  const order = list.map((c) => c.id);
  [order[i], order[j]] = [order[j], order[i]];
  const pos = new Map(order.map((cid, k) => [cid, k + 1]));
  return {
    ...data,
    categories: data.categories.map((c) => (pos.has(c.id) && pos.get(c.id) !== c.sort_order ? { ...c, sort_order: pos.get(c.id)! } : c)),
  };
}
