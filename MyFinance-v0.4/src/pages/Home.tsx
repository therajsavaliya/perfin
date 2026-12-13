import { ArrowDownLeft, ArrowUpRight, CalendarClock, CalendarPlus, ClipboardList, Leaf, Plus, Settings as SettingsIcon } from 'lucide-react';
import { Link } from 'react-router';
import { DailyBars, Donut, ProgressBar } from '../components/charts';
import { Card, catName, EmptyState, Money, monthName, TxnRow } from '../components/common';
import { categoryTone } from '../components/icons';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { addDays, daysBetween, today } from '../lib/dates';
import { openPlans, plannedTotal } from '../lib/planned';
import { dashboardSummary } from '../lib/finance';
import { formatPaise } from '../lib/money';

export function Home({ onQuickAdd }: { onQuickAdd: () => void }) {
  const { t, lang } = useI18n();
  const { data } = useFinance();
  const ref = today();
  const s = dashboardSummary(data, ref);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodAfternoon') : t('goodEvening');
  const hasData = data.transactions.length > 0;
  const monthLabel = monthName(ref, lang);
  const plans = openPlans(data, ref);
  const planned30 = plannedTotal(data, ref, addDays(ref, 30));

  const topCats = s.categories.slice(0, 5);
  const restAmount = s.categories.slice(5).reduce((x, c) => x + c.amount, 0);
  const slices = [
    ...topCats.map((c) => {
      const cat = data.categories.find((k) => k.id === c.categoryId);
      return { value: c.amount, color: categoryTone(cat)[0], label: catName(cat, lang), cat };
    }),
    ...(restAmount > 0 ? [{ value: restAmount, color: 'var(--faint)', label: lang === 'gu' ? 'બાકીના' : 'Others', cat: undefined }] : []),
  ];

  return (
    <div className="page home">
      <header className="top">
        <div>
          <p className="top-kicker">{greeting}</p>
          <h1 className="top-title">{data.profile?.display_name || t('appName')}</h1>
        </div>
        <Link to="/settings" className="icon-btn round" aria-label={t('settings')}>
          <SettingsIcon size={20} strokeWidth={1.8} />
        </Link>
      </header>

      <section className="hero">
        <p className="hero-label">{t('spentThisMonth')} · {monthLabel}</p>
        <p className="hero-amount num">{formatPaise(s.month.expense)}</p>
        <div className="hero-month">
          <div>
            <span className="dot in" />
            <span>{t('income')}</span>
            <b className="num">{formatPaise(s.month.income)}</b>
          </div>
          <div>
            <span className="dot out" />
            <span>{t('todaySpent')}</span>
            <b className="num">{formatPaise(s.todayExpense)}</b>
          </div>
          <div>
            <span className="dot net" />
            <span>{t('netFlow')}</span>
            <b className={`num ${s.month.net < 0 ? 'neg' : ''}`}>{formatPaise(s.month.net, { showPlus: true })}</b>
          </div>
        </div>
      </section>

      {!hasData ? (
        <Card>
          <EmptyState
            icon={<Leaf size={30} strokeWidth={1.5} />}
            title={t('emptyTitle')}
            body={t('emptyBody')}
            action={
              <button className="btn btn-primary" onClick={onQuickAdd}>
                <Plus size={18} /> {t('addFirst')}
              </button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="tiles">
            <Link to="/planned" className="tile">
              <p className="tile-label">
                <ClipboardList size={14} /> {t('plannedNext30')}
              </p>
              <p className="tile-value num">{formatPaise(planned30)}</p>
            </Link>
            <Link to="/loans" className="tile">
              <p className="tile-label">
                <ArrowDownLeft size={14} /> {t('youOwe')}
              </p>
              <p className="tile-value num">{formatPaise(s.borrowedOutstanding)}</p>
            </Link>
            <Link to="/loans" className="tile">
              <p className="tile-label">
                <ArrowUpRight size={14} /> {t('owedToYou')}
              </p>
              <p className="tile-value num">{formatPaise(s.lentOutstanding)}</p>
            </Link>
          </div>

          <Card title={t('spendingThisMonth')} action={<span className="card-meta num">{formatPaise(s.month.expense)}</span>}>
            {s.month.expense > 0 ? <DailyBars days={s.daily} /> : <p className="muted">{t('noSpendingYet')}</p>}
          </Card>

          {slices.length > 0 && (
            <Card title={t('byCategory')}>
              <div className="split">
                <Donut
                  slices={slices}
                  center={
                    <>
                      <span className="donut-k">{monthLabel}</span>
                      <span className="donut-v num">{formatPaise(s.month.expense)}</span>
                    </>
                  }
                />
                <ul className="legend">
                  {slices.map((sl) => (
                    <li key={sl.label}>
                      <span className="legend-dot" style={{ background: sl.color }} />
                      <span className="legend-name">{sl.label}</span>
                      <span className="legend-val num">{Math.round((sl.value * 100) / s.month.expense)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          )}

          <Card title={t('budgets')}>
            {s.budgets.length === 0 ? (
              <p className="muted">{t('noBudgets')}</p>
            ) : (
              <ul className="budget-list">
                {s.budgets.map((b) => {
                  const cat = data.categories.find((c) => c.id === b.budget.category_id);
                  const name = cat ? catName(cat, lang) : lang === 'gu' ? 'કુલ ખર્ચ' : 'All spending';
                  return (
                    <li key={b.budget.id}>
                      <div className="budget-row">
                        <span>{name}</span>
                        <span className={`num ${b.remaining < 0 ? 'neg' : 'muted'}`}>
                          {b.remaining >= 0 ? t('left', { amount: formatPaise(b.remaining) }) : t('over', { amount: formatPaise(-b.remaining) })}
                        </span>
                      </div>
                      <ProgressBar percent={b.percent} pace={b.pacePercent} />
                      <div className="budget-foot num">
                        {formatPaise(b.spent)} / {formatPaise(b.budget.amount_paise)}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title={t('plannedTitle')}
            action={
              <Link to="/planned" className="card-link">
                {plans.length ? t('seeAll') : t('addPlan')}
              </Link>
            }
          >
            {plans.length === 0 ? (
              <Link to="/planned?add=1" className="plan-empty">
                <CalendarPlus size={18} /> {t('noPlans')}
              </Link>
            ) : (
              <ul className="upcoming">
                {plans.slice(0, 3).map(({ plan, daysToDue }) => {
                  const when = daysToDue < 0 ? t('daysOverdue', { n: -daysToDue }) : daysToDue === 0 ? t('dueToday') : daysToDue === 1 ? t('dueTomorrow') : t('dueIn', { n: daysToDue });
                  return (
                    <li key={plan.id}>
                      <span className="up-icon plan">
                        <ClipboardList size={18} strokeWidth={1.8} />
                      </span>
                      <div className="txn-main">
                        <div className="txn-title">{plan.title}</div>
                        <div className={`txn-sub ${daysToDue < 0 ? 'neg' : ''}`}>{when}</div>
                      </div>
                      <Money paise={plan.amount_paise} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title={t('upcoming')}>
            {s.upcoming.length === 0 ? (
              <p className="muted">{t('noUpcoming')}</p>
            ) : (
              <ul className="upcoming">
                {s.upcoming.map((r) => {
                  const d = daysBetween(ref, r.next_due_on);
                  const when = d < 0 ? t('overdue') : d === 0 ? t('dueToday') : d === 1 ? t('dueTomorrow') : t('dueIn', { n: d });
                  return (
                    <li key={r.id}>
                      <span className="up-icon">
                        <CalendarClock size={18} strokeWidth={1.8} />
                      </span>
                      <div className="txn-main">
                        <div className="txn-title">{r.name}</div>
                        <div className={`txn-sub ${d < 0 ? 'neg' : ''}`}>{when}</div>
                      </div>
                      <Money paise={r.amount_paise} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title={t('recent')} action={<Link to="/activity" className="card-link">{t('seeAll')}</Link>}>
            <ul className="txn-list">
              {s.recent.map((tx) => (
                <TxnRow key={tx.id} txn={tx} data={data} />
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
