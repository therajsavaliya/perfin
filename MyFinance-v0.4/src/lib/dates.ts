// Calendar-date helpers. Dates are plain "YYYY-MM-DD" strings in the
// phone's local time zone, so "today" is always today in India.

import type { ISODate } from './types';

export function toISODate(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function today(): ISODate {
  return toISODate(new Date());
}

export function parseISODate(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: ISODate, n: number): ISODate {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function monthStart(s: ISODate): ISODate {
  return s.slice(0, 8) + '01';
}

export function monthEnd(s: ISODate): ISODate {
  const d = parseISODate(monthStart(s));
  d.setMonth(d.getMonth() + 1, 0);
  return toISODate(d);
}

export function addMonths(s: ISODate, n: number): ISODate {
  const d = parseISODate(monthStart(s));
  d.setMonth(d.getMonth() + n);
  return toISODate(d);
}

export function daysInMonth(s: ISODate): number {
  return Number(monthEnd(s).slice(8, 10));
}

export function isBetween(s: ISODate, from: ISODate, to: ISODate): boolean {
  return s >= from && s <= to;
}

export function daysBetween(from: ISODate, to: ISODate): number {
  const ms = parseISODate(to).getTime() - parseISODate(from).getTime();
  return Math.round(ms / 86_400_000);
}
