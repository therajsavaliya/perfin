// Turns a ReportData into a multi-page A4 PDF.
// Pages are laid out as normal HTML (so Gujarati text renders with the
// phone's own fonts), photographed with html2canvas and placed into a
// PDF with jsPDF. Both libraries load only when a report is made, so the
// app itself stays fast.
import { formatPaise } from './money';
import type { ReportData } from './report';
import type { FinanceData, Transaction } from './types';

export interface ReportLabels {
  title: string;
  period: string;
  generated: string;
  owner: string | null;
  summary: string;
  income: string;
  expenses: string;
  net: string;
  borrowed: string;
  repaid: string;
  lent: string;
  collected: string;
  expenseByCategory: string;
  incomeByCategory: string;
  pending: string;
  person: string;
  iOwe: string;
  theyOwe: string;
  balances: string;
  account: string;
  balance: string;
  total: string;
  transactions: string;
  date: string;
  details: string;
  type: string;
  amount: string;
  none: string;
  page: string; // "Page {n} of {total}"
  typeName: (t: Transaction['type']) => string;
  categoryName: (id: string | null) => string;
  dateText: (iso: string) => string;
}

const W = 794; // A4 at 96 dpi
const H = 1123;
const PAD = 48;
const INK = '#1d2b25';
const MUTED = '#6b7c74';
const LINE = '#e3ebe6';
const GREEN = '#2e8a66';
const RED = '#b5544a';

function el(tag: string, style: Partial<CSSStyleDeclaration>, text?: string): HTMLElement {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  if (text !== undefined) e.textContent = text;
  return e;
}

function row(cells: { text: string; width: string; align?: string; color?: string; bold?: boolean }[], opts: { head?: boolean; shade?: boolean } = {}) {
  const r = el('div', {
    display: 'flex', gap: '8px', padding: opts.head ? '6px 8px' : '5px 8px', fontSize: opts.head ? '10.5px' : '11.5px',
    fontWeight: opts.head ? '700' : '500', color: opts.head ? MUTED : INK, borderBottom: `1px solid ${LINE}`,
    background: opts.head ? '#f3f8f5' : opts.shade ? '#fafcfb' : '#ffffff', textTransform: opts.head ? 'uppercase' : 'none',
    letterSpacing: opts.head ? '0.04em' : '0',
  });
  for (const c of cells) {
    r.appendChild(
      el('div', {
        width: c.width, flex: c.width === 'auto' ? '1' : 'none', textAlign: c.align ?? 'left', color: c.color ?? 'inherit',
        fontWeight: c.bold ? '700' : 'inherit', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      }, c.text),
    );
  }
  return r;
}

function heading(text: string) {
  return el('div', { fontSize: '14px', fontWeight: '750', color: INK, margin: '18px 0 8px' }, text);
}

/** Build all content blocks in order. */
function blocks(rep: ReportData, data: FinanceData, L: ReportLabels): { el: HTMLElement; repeatHeader?: HTMLElement }[] {
  const out: { el: HTMLElement; repeatHeader?: HTMLElement }[] = [];
  const s = rep.summary;

  // Summary tiles
  out.push({ el: heading(L.summary) });
  const tiles = el('div', { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' });
  const tile = (label: string, value: string, color = INK) => {
    const t = el('div', { border: `1px solid ${LINE}`, borderRadius: '10px', padding: '10px 12px', background: '#fbfdfc' });
    t.appendChild(el('div', { fontSize: '10.5px', color: MUTED, fontWeight: '600' }, label));
    t.appendChild(el('div', { fontSize: '17px', fontWeight: '750', color, marginTop: '3px', fontVariantNumeric: 'tabular-nums' }, value));
    return t;
  };
  tiles.appendChild(tile(L.income, formatPaise(s.income), GREEN));
  tiles.appendChild(tile(L.expenses, formatPaise(s.expense), RED));
  tiles.appendChild(tile(L.net, formatPaise(s.net, { showPlus: true }), s.net < 0 ? RED : GREEN));
  tiles.appendChild(tile(L.borrowed, formatPaise(s.borrowed)));
  tiles.appendChild(tile(L.repaid, formatPaise(s.repaid)));
  tiles.appendChild(tile(`${L.lent} / ${L.collected}`, `${formatPaise(s.lent)} / ${formatPaise(s.collected)}`));
  out.push({ el: tiles });

  const catTable = (title: string, list: ReportData['expenseByCategory'], total: number, color: string) => {
    out.push({ el: heading(title) });
    if (list.length === 0) {
      out.push({ el: el('div', { fontSize: '11.5px', color: MUTED }, L.none) });
      return;
    }
    const head = row([{ text: '', width: 'auto' }, { text: '%', width: '50px', align: 'right' }, { text: L.amount, width: '120px', align: 'right' }], { head: true });
    out.push({ el: head });
    list.forEach((c, i) =>
      out.push({
        el: row([
          { text: L.categoryName(c.categoryId), width: 'auto' },
          { text: total > 0 ? `${Math.round((c.amount * 100) / total)}%` : '', width: '50px', align: 'right', color: MUTED },
          { text: formatPaise(c.amount), width: '120px', align: 'right', color, bold: true },
        ], { shade: i % 2 === 1 }),
        repeatHeader: head,
      }),
    );
  };
  catTable(L.expenseByCategory, rep.expenseByCategory, s.expense, RED);
  catTable(L.incomeByCategory, rep.incomeByCategory, s.income, GREEN);

  if (rep.loans.length) {
    out.push({ el: heading(L.pending) });
    const head = row([{ text: L.person, width: 'auto' }, { text: L.iOwe, width: '130px', align: 'right' }, { text: L.theyOwe, width: '130px', align: 'right' }], { head: true });
    out.push({ el: head });
    rep.loans.forEach((l, i) =>
      out.push({
        el: row([
          { text: data.people.find((p) => p.id === l.personId)?.name ?? '—', width: 'auto' },
          { text: l.iOwe ? formatPaise(l.iOwe) : '—', width: '130px', align: 'right', color: l.iOwe ? RED : MUTED },
          { text: l.theyOwe ? formatPaise(l.theyOwe) : '—', width: '130px', align: 'right', color: l.theyOwe ? GREEN : MUTED },
        ], { shade: i % 2 === 1 }),
        repeatHeader: head,
      }),
    );
  }

  if (rep.balances) {
    out.push({ el: heading(L.balances) });
    const head = row([{ text: L.account, width: 'auto' }, { text: L.balance, width: '140px', align: 'right' }], { head: true });
    out.push({ el: head });
    rep.balances.forEach((b, i) =>
      out.push({
        el: row([
          { text: data.accounts.find((a) => a.id === b.accountId)?.name ?? '—', width: 'auto' },
          { text: formatPaise(b.balance), width: '140px', align: 'right', bold: true },
        ], { shade: i % 2 === 1 }),
        repeatHeader: head,
      }),
    );
    out.push({ el: row([{ text: L.total, width: 'auto', bold: true }, { text: formatPaise(rep.totalBalance ?? 0), width: '140px', align: 'right', bold: true }]) });
  }

  out.push({ el: heading(`${L.transactions} (${rep.transactions.length})`) });
  if (rep.transactions.length === 0) {
    out.push({ el: el('div', { fontSize: '11.5px', color: MUTED }, L.none) });
  } else {
    const head = row([
      { text: L.date, width: '72px' }, { text: L.details, width: 'auto' }, { text: L.type, width: '110px' }, { text: L.amount, width: '110px', align: 'right' },
    ], { head: true });
    out.push({ el: head });
    rep.transactions.forEach((t, i) => {
      const person = data.people.find((p) => p.id === t.person_id)?.name;
      const acc = data.accounts.find((a) => a.id === t.account_id)?.name;
      const to = data.accounts.find((a) => a.id === t.to_account_id)?.name;
      const details = [
        t.description?.trim() || (t.category_id ? L.categoryName(t.category_id) : null) || person,
        t.type === 'transfer' ? `${acc ?? ''} → ${to ?? ''}` : acc,
        t.description && t.category_id ? L.categoryName(t.category_id) : null,
      ].filter(Boolean).join(' · ');
      const isIn = t.type === 'income' || t.type === 'borrow' || t.type === 'lend_collection' || t.type === 'adjustment_in';
      const neutral = t.type === 'transfer';
      out.push({
        el: row([
          { text: L.dateText(t.occurred_on), width: '72px', color: MUTED },
          { text: details || '—', width: 'auto' },
          { text: L.typeName(t.type), width: '110px', color: MUTED },
          {
            text: neutral ? formatPaise(t.amount_paise) : (isIn ? '+' : '−') + formatPaise(t.amount_paise),
            width: '110px', align: 'right', bold: true, color: t.type === 'income' ? GREEN : t.type === 'expense' ? RED : INK,
          },
        ], { shade: i % 2 === 1 }),
        repeatHeader: head,
      });
    });
  }
  return out;
}

function newPage(L: ReportLabels, rep: ReportData, first: boolean, logoUrl: string): { page: HTMLElement; body: HTMLElement } {
  const page = el('div', {
    width: `${W}px`, height: `${H}px`, background: '#ffffff', padding: `${PAD}px ${PAD}px 64px`, boxSizing: 'border-box',
    fontFamily: "'Manrope Variable', 'Noto Sans Gujarati', system-ui, sans-serif", color: INK, position: 'relative', overflow: 'hidden',
  });
  const header = el('div', { display: 'flex', alignItems: 'center', gap: '14px', paddingBottom: first ? '14px' : '8px', borderBottom: `2px solid ${INK}` });
  const logo = document.createElement('img');
  logo.src = logoUrl;
  Object.assign(logo.style, { width: first ? '120px' : '72px', height: first ? '76px' : '46px', objectFit: 'contain', objectPosition: 'left center' });
  header.appendChild(logo);
  const titles = el('div', { flex: '1' });
  titles.appendChild(el('div', { fontSize: first ? '22px' : '14px', fontWeight: '800', letterSpacing: '-0.02em' }, L.title));
  titles.appendChild(el('div', { fontSize: first ? '12.5px' : '10.5px', color: MUTED, marginTop: '2px' }, `${L.period}: ${L.dateText(rep.from)} – ${L.dateText(rep.to)}`));
  header.appendChild(titles);
  if (first) {
    const meta = el('div', { textAlign: 'right', fontSize: '10.5px', color: MUTED, lineHeight: '1.5' });
    if (L.owner) meta.appendChild(el('div', { fontWeight: '700', color: INK }, L.owner));
    meta.appendChild(el('div', {}, L.generated));
    header.appendChild(meta);
  }
  page.appendChild(header);
  const body = el('div', { paddingTop: '4px' });
  page.appendChild(body);
  return { page, body };
}

export async function makeReportPdf(rep: ReportData, data: FinanceData, L: ReportLabels, logoUrl: string): Promise<Blob> {
  const [{ jsPDF }, h2c] = await Promise.all([import('jspdf'), import('html2canvas-pro')]);
  const html2canvas = h2c.default;

  // Off-screen stage for laying out pages.
  const stage = el('div', { position: 'fixed', left: '-10000px', top: '0', width: `${W}px`, zIndex: '-1' });
  document.body.appendChild(stage);
  try {
    await document.fonts?.ready;
    const pages: HTMLElement[] = [];
    let cur = newPage(L, rep, true, logoUrl);
    stage.appendChild(cur.page);
    pages.push(cur.page);
    const maxBody = H - 64; // leave room for the footer
    let lastHeader: HTMLElement | undefined;

    for (const b of blocks(rep, data, L)) {
      cur.body.appendChild(b.el);
      const bottom = b.el.getBoundingClientRect().bottom - cur.page.getBoundingClientRect().top;
      if (bottom > maxBody) {
        cur.body.removeChild(b.el);
        cur = newPage(L, rep, false, logoUrl);
        stage.appendChild(cur.page);
        pages.push(cur.page);
        // Continue a table on the new page with its column titles again.
        if (b.repeatHeader && b.repeatHeader !== b.el) cur.body.appendChild(b.repeatHeader.cloneNode(true) as HTMLElement);
        cur.body.appendChild(b.el);
      }
      if (!b.repeatHeader) lastHeader = undefined;
      else lastHeader = b.repeatHeader;
    }
    void lastHeader;

    // Footers
    pages.forEach((p, i) => {
      p.appendChild(
        el('div', { position: 'absolute', left: `${PAD}px`, right: `${PAD}px`, bottom: '28px', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: MUTED, borderTop: `1px solid ${LINE}`, paddingTop: '8px' },
          undefined),
      );
      const f = p.lastChild as HTMLElement;
      f.appendChild(el('span', {}, 'MyFinance'));
      f.appendChild(el('span', {}, L.page.replace('{n}', String(i + 1)).replace('{total}', String(pages.length))));
    });

    await Promise.all([...stage.querySelectorAll('img')].map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }))));

    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true });
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, pw, ph);
    }
    return pdf.output('blob');
  } finally {
    stage.remove();
  }
}

/** Share the PDF (WhatsApp, Gmail …) where the phone supports it, else download it. */
export async function shareOrDownload(blob: Blob, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], fileName, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: fileName });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
