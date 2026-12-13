import {
  Baby,
  Bike,
  Car,
  Coffee,
  Droplet,
  Dumbbell,
  Gamepad2,
  HandHeart,
  Landmark,
  PawPrint,
  PiggyBank,
  Pill,
  Plane,
  Scissors,
  Shirt,
  ShoppingCart,
  Smartphone,
  Sprout,
  Ticket,
  Tv,
  Wallet,
  Wifi,
  Wrench,
  Zap,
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
  coffee: ['#8a6a4a', '#f4eee6'],
  phone: ['#4f7fa8', '#e9f1f8'],
  wifi: ['#5b6fb3', '#eceffa'],
  car: ['#3f8f88', '#e3f4f1'],
  bike: ['#3f8f88', '#e3f4f1'],
  plane: ['#4f7fa8', '#e9f1f8'],
  baby: ['#b36a8f', '#f8ebf2'],
  fitness: ['#2e8a66', '#e3f3ea'],
  clothes: ['#a35c86', '#f8ebf2'],
  medicine: ['#c25a4e', '#fbecea'],
  electricity: ['#a08a2e', '#f8f3dc'],
  water: ['#4f7fa8', '#e9f1f8'],
  tv: ['#8b78b8', '#f1eef8'],
  games: ['#8b78b8', '#f1eef8'],
  pet: ['#8a6a4a', '#f4eee6'],
  charity: ['#b8607a', '#f9ebef'],
  repair: ['#6f7f78', '#edf1ef'],
  savings: ['#2e8a66', '#e3f3ea'],
  wallet: ['#5e8a3a', '#ebf4e2'],
  tax: ['#7a6a4f', '#f3eee4'],
  ticket: ['#b8607a', '#f9ebef'],
  salon: ['#a35c86', '#f8ebf2'],
  groceries: ['#5e8a3a', '#ebf4e2'],
  farming: ['#5e8a3a', '#ebf4e2'],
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
  coffee: Coffee,
  phone: Smartphone,
  wifi: Wifi,
  car: Car,
  bike: Bike,
  plane: Plane,
  baby: Baby,
  fitness: Dumbbell,
  clothes: Shirt,
  medicine: Pill,
  electricity: Zap,
  water: Droplet,
  tv: Tv,
  games: Gamepad2,
  pet: PawPrint,
  charity: HandHeart,
  repair: Wrench,
  savings: PiggyBank,
  wallet: Wallet,
  tax: Landmark,
  ticket: Ticket,
  salon: Scissors,
  groceries: ShoppingCart,
  farming: Sprout,
};

/** Every icon the category editor offers. */
export const ICON_KEYS = Object.keys(ICONS);

export function IconByKey({ name, size = 40 }: { name: string; size?: number }) {
  return <CategoryIcon cat={{ icon: name } as Category} size={size} />;
}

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
