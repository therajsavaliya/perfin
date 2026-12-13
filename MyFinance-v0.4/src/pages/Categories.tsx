// Edit income & expense categories: rename, Gujarati name, icon, add,
// reorder, remove (old transactions keep their category).
import { ArrowLeft, ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Card, catName, Sheet, useToast } from '../components/common';
import { CategoryIcon, ICON_KEYS, IconByKey } from '../components/icons';
import { ConfirmSheet } from '../components/LoanForms';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { CategoryError, liveCategories } from '../lib/categories';
import type { Category, CategoryKind } from '../lib/types';

export function Categories() {
  const { t, lang } = useI18n();
  const { data, moveCategory, removeCategory } = useFinance();
  const toast = useToast();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [editing, setEditing] = useState<{ cat?: Category } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = liveCategories(data, kind);

  return (
    <div className="page">
      <header className="top">
        <Link to="/settings" className="icon-btn round" aria-label="Back">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="top-title">{t('categoriesTitle')}</h1>
        <span style={{ width: 40 }} />
      </header>
      <p className="note">{t('categoriesIntro')}</p>
      <div className="segmented">
        {(['expense', 'income'] as CategoryKind[]).map((k) => (
          <button key={k} className={kind === k ? `on ${k}` : ''} aria-selected={kind === k} onClick={() => setKind(k)}>
            {k === 'expense' ? t('expense') : t('incomeOne')}
          </button>
        ))}
      </div>
      <button className="btn btn-primary btn-block" onClick={() => setEditing({})}>
        <Plus size={18} /> {t('addCategory')}
      </button>
      {error && <p className="form-error">{error}</p>}
      <Card>
        <ul className="cat-edit-list">
          {list.map((c, i) => (
            <li key={c.id}>
              <CategoryIcon cat={c} size={38} />
              <div className="txn-main">
                <div className="txn-title">{catName(c, lang)}</div>
                {lang === 'gu' ? <div className="txn-sub">{c.name}</div> : c.name_gu && <div className="txn-sub">{c.name_gu}</div>}
              </div>
              <button className="icon-btn small-btn" aria-label={t('moveUp')} disabled={i === 0} onClick={() => void moveCategory(c.id, -1)}>
                <ChevronUp size={18} />
              </button>
              <button className="icon-btn small-btn" aria-label={t('moveDown')} disabled={i === list.length - 1} onClick={() => void moveCategory(c.id, 1)}>
                <ChevronDown size={18} />
              </button>
              <button className="icon-btn small-btn" aria-label={t('edit')} onClick={() => setEditing({ cat: c })}>
                <Pencil size={16} />
              </button>
              <button className="icon-btn small-btn" aria-label={t('removeCategory')} onClick={() => { setError(null); setRemoving(c); }}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <CategorySheet editing={editing} kind={kind} onClose={() => setEditing(null)} onSaved={() => toast(t('saved'))} />
      <ConfirmSheet
        open={removing !== null}
        onClose={() => setRemoving(null)}
        message={t('confirmRemoveCategory', { name: removing ? catName(removing, lang) : '' })}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await removeCategory(removing.id);
            toast(t('deleted'));
          } catch (e) {
            setError(e instanceof CategoryError && e.code === 'last' ? t('errCatLast') : t('errSave'));
          }
        }}
      />
    </div>
  );
}

function CategorySheet({ editing, kind, onClose, onSaved }: { editing: { cat?: Category } | null; kind: CategoryKind; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={editing !== null} onClose={onClose} title={editing?.cat ? t('editCategory') : t('newCategory')}>
      {editing && <CategoryForm cat={editing.cat} kind={editing.cat?.kind ?? kind} onDone={() => { onSaved(); onClose(); }} />}
    </Sheet>
  );
}

function CategoryForm({ cat, kind, onDone }: { cat?: Category; kind: CategoryKind; onDone: () => void }) {
  const { t } = useI18n();
  const { saveCategory } = useFinance();
  const [name, setName] = useState(cat?.name ?? '');
  const [nameGu, setNameGu] = useState(cat?.name_gu ?? '');
  const [icon, setIcon] = useState(cat?.icon ?? 'other');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      await saveCategory({ id: cat?.id, kind, name, name_gu: nameGu || null, icon });
      onDone();
    } catch (err) {
      const code = err instanceof CategoryError ? err.code : null;
      setError(code === 'name' ? t('errCatName') : code === 'duplicate' ? t('errCatDup') : t('errSave'));
      setSaving(false);
    }
  }

  return (
    <form className="qa" onSubmit={submit} noValidate>
      <div className="cat-preview">
        <IconByKey name={icon} size={52} />
      </div>
      <label className="field">
        <span>{t('catNameEn')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Mobile recharge" />
      </label>
      <label className="field">
        <span>{t('catNameGu')}</span>
        <input value={nameGu} onChange={(e) => setNameGu(e.target.value)} maxLength={60} lang="gu" placeholder="દા.ત. મોબાઇલ રિચાર્જ" />
      </label>
      <div className="field-label">{t('icon')}</div>
      <div className="icon-grid" role="radiogroup" aria-label={t('icon')}>
        {ICON_KEYS.map((k) => (
          <button type="button" key={k} role="radio" aria-checked={icon === k} className={`icon-pick ${icon === k ? 'on' : ''}`} onClick={() => setIcon(k)}>
            <IconByKey name={k} size={38} />
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="qa-footer">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
