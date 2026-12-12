import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Bus,
  Clapperboard,
  Ellipsis,
  Fuel,
  Gift,
  HandCoins,
  HeartPulse,
  House,
  Laptop,
  Percent,
  ReceiptText,
  Scale,
  ShoppingBag,
  Sparkles,
  Store,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import type { Category, Transaction } from '../lib/types';

/** Soft pastel tone for each category — [ink, background]. */
const TONES: Record<string, [string, string]> = {
  food: ['#b36a3c', '#fbeee4'],
  fuel: ['#4f7fa8', '#e9f1f8'],
  travel: ['#3f8f88', '#e3f4f1'],
  shopping: ['#a35c86', '#f8ebf2'],
  home: ['#7a6a4f', '#f3eee4'],
  education: ['#5b6fb3', '#eceffa'],
  bills: ['#8b78b8', '#f1eef8'],
  entertainment: ['#b8607a', '#f9ebef'],
  health: ['#c25a4e', '#fbecea'],
  personal: ['#a08a2e', '#f8f3dc'],
  other: ['#6f7f78', '#edf1ef'],
  salary: ['#2e8a66', '#e3f3ea'],
  freelance: ['#2f7f8a', '#e2f2f4'],
  business: ['#5e8a3a', '#ebf4e2'],
  gift: ['#b36a8f', '#f8ebf2'],
  interest: ['#3d8a5f', '#e5f3ea'],
};

const ICONS: Record<string, LucideIcon> = {
  food: UtensilsCrossed,
  fuel: Fuel,
  travel: Bus,
  shopping: ShoppingBag,
  home: House,
  education: BookOpen,
  bills: ReceiptText,
  entertainment: Clapperboard,
  health: HeartPulse,
  personal: Sparkles,
  other: Ellipsis,
  salary: Briefcase,
  freelance: Laptop,
  business: Store,
  gift: Gift,
  interest: Percent,
};

export function categoryTone(cat: Category | undefined | null): [string, string] {
  return TONES[cat?.icon ?? 'other'] ?? TONES.other;
}

export function CategoryIcon({ cat, size = 40 }: { cat: Category | undefined | null; size?: number }) {
  const Icon = ICONS[cat?.icon ?? 'other'] ?? Ellipsis;
  const [ink, bg] = categoryTone(cat);
  return (
    <span className="cat-icon" style={{ width: size, height: size, color: ink, background: bg }}>
      <Icon size={Math.round(size * 0.46)} strokeWidth={1.8} />
    </span>
  );
}

/** Icon for a transaction that has no category (transfers, loans…). */
export function TxnIcon({ txn, size = 40 }: { txn: Transaction; size?: number }) {
  const map: Partial<Record<Transaction['type'], [LucideIcon, string, string]>> = {
    transfer: [ArrowLeftRight, '#4f7fa8', '#e9f1f8'],
    borrow: [ArrowDownLeft, '#b9852c', '#fbf3e2'],
    borrow_repayment: [ArrowUpRight, '#b9852c', '#fbf3e2'],
    lend: [ArrowUpRight, '#8b78b8', '#f1eef8'],
    lend_collection: [ArrowDownLeft, '#8b78b8', '#f1eef8'],
    settlement: [HandCoins, '#6f7f78', '#edf1ef'],
    adjustment_in: [Scale, '#6f7f78', '#edf1ef'],
    adjustment_out: [Scale, '#6f7f78', '#edf1ef'],
  };
  const [Icon, ink, bg] = map[txn.type] ?? [Ellipsis, '#6f7f78', '#edf1ef'];
  return (
    <span className="cat-icon" style={{ width: size, height: size, color: ink, background: bg }}>
      <Icon size={Math.round(size * 0.46)} strokeWidth={1.8} />
    </span>
  );
}
