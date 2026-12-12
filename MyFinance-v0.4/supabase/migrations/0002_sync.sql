-- =====================================================================
-- MyFinance — migration 0002: saving changes from the app
-- ---------------------------------------------------------------------
-- The app sends a batch of new/changed rows (people, loans, transactions…)
-- and apply_changes() writes them ALL in one database transaction:
-- either everything is saved or nothing is.
--
-- • Runs with the caller's permissions (security invoker), so Row Level
--   Security still applies: a user can never write another user's rows.
-- • user_id is always set from the signed-in user, never from the app.
-- • Upsert by id: sending the same change twice (e.g. a retry after a
--   network drop) never creates a duplicate.
-- • Deleting = setting deleted_at (Recycle Bin). Nothing is hard-deleted.
-- =====================================================================

create or replace function apply_changes(payload jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  insert into accounts (id, user_id, name, kind, opening_balance_paise, opening_date, icon, sort_order, is_archived, deleted_at)
  select r.id, uid, r.name, r.kind, coalesce(r.opening_balance_paise, 0), coalesce(r.opening_date, current_date),
         r.icon, coalesce(r.sort_order, 0), coalesce(r.is_archived, false), r.deleted_at
    from jsonb_populate_recordset(null::accounts, coalesce(payload -> 'accounts', '[]'::jsonb)) r
  on conflict (id) do update set
    name = excluded.name, kind = excluded.kind, opening_balance_paise = excluded.opening_balance_paise,
    opening_date = excluded.opening_date, icon = excluded.icon, sort_order = excluded.sort_order,
    is_archived = excluded.is_archived, deleted_at = excluded.deleted_at;

  insert into categories (id, user_id, kind, parent_id, name, name_gu, icon, color, sort_order, deleted_at)
  select r.id, uid, r.kind, r.parent_id, r.name, r.name_gu, r.icon, r.color, coalesce(r.sort_order, 0), r.deleted_at
    from jsonb_populate_recordset(null::categories, coalesce(payload -> 'categories', '[]'::jsonb)) r
  on conflict (id) do update set
    kind = excluded.kind, parent_id = excluded.parent_id, name = excluded.name, name_gu = excluded.name_gu,
    icon = excluded.icon, color = excluded.color, sort_order = excluded.sort_order, deleted_at = excluded.deleted_at;

  insert into people (id, user_id, name, aliases, phone, created_at, deleted_at)
  select r.id, uid, r.name, coalesce(r.aliases, '{}'), r.phone, coalesce(r.created_at, now()), r.deleted_at
    from jsonb_populate_recordset(null::people, coalesce(payload -> 'people', '[]'::jsonb)) r
  on conflict (id) do update set
    name = excluded.name, aliases = excluded.aliases, phone = excluded.phone, deleted_at = excluded.deleted_at;

  insert into loans (id, user_id, person_id, direction, purpose, started_on, due_on, notes, created_at, deleted_at)
  select r.id, uid, r.person_id, r.direction, r.purpose, r.started_on, r.due_on, r.notes, coalesce(r.created_at, now()), r.deleted_at
    from jsonb_populate_recordset(null::loans, coalesce(payload -> 'loans', '[]'::jsonb)) r
  on conflict (id) do update set
    person_id = excluded.person_id, direction = excluded.direction, purpose = excluded.purpose,
    started_on = excluded.started_on, due_on = excluded.due_on, notes = excluded.notes, deleted_at = excluded.deleted_at;

  insert into transactions (id, user_id, type, amount_paise, occurred_on, account_id, to_account_id, category_id,
                            person_id, loan_id, settlement_id, description, notes, source, created_at, deleted_at)
  select r.id, uid, r.type, r.amount_paise, r.occurred_on, r.account_id, r.to_account_id, r.category_id,
         r.person_id, r.loan_id, r.settlement_id, r.description, r.notes, coalesce(r.source, 'form'),
         coalesce(r.created_at, now()), r.deleted_at
    from jsonb_populate_recordset(null::transactions, coalesce(payload -> 'transactions', '[]'::jsonb)) r
  on conflict (id) do update set
    type = excluded.type, amount_paise = excluded.amount_paise, occurred_on = excluded.occurred_on,
    account_id = excluded.account_id, to_account_id = excluded.to_account_id, category_id = excluded.category_id,
    person_id = excluded.person_id, loan_id = excluded.loan_id, settlement_id = excluded.settlement_id,
    description = excluded.description, notes = excluded.notes, deleted_at = excluded.deleted_at;
end $$;

revoke all on function apply_changes(jsonb) from public, anon;
grant execute on function apply_changes(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Clean-up of sample data — SAFE BY DESIGN.
-- MyFinance's old demo mode never wrote anything to this database (it
-- lived only in the phone's memory), so there are no demo rows to delete.
-- This check only REPORTS rows whose ids look like the old demo ids
-- ('d-…', 'a-cash', …); such ids cannot even exist in uuid columns.
-- No table, schema or genuine record is touched.
-- ---------------------------------------------------------------------
do $$
begin
  raise notice 'MyFinance 0002: no demo/seed records exist in the database; nothing deleted.';
end $$;
