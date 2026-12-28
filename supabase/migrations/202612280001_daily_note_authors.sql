-- Daily notes share one versioned array. A role shown by the UI is not
-- authority to change another member's writing. Keep writers off the wire.
create table if not exists public.ours_note_authors (
  couple_id uuid not null references public.ours_couples(id) on delete cascade,
  note_id text not null,
  author_id uuid references auth.users(id) on delete set null,
  primary key (couple_id,note_id)
);
alter table public.ours_note_authors enable row level security;
revoke all on public.ours_note_authors from public, anon, authenticated;

create or replace function public.ours_guard_daily_notes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  prior jsonb := '[]'::jsonb;
  edited record;
  writer uuid;
  withdrawn jsonb;
begin
  if new.record_key <> 'ours-daily-notes-v1' then return new; end if;
  select role into actor_role from public.ours_couple_members
    where couple_id = new.couple_id and user_id = actor and status = 'active';
  if actor_role is null or new.updated_by is distinct from actor then raise exception 'ACCESS_DENIED'; end if;
  if tg_op = 'UPDATE' then prior := old.payload; end if;
  if jsonb_typeof(new.payload) is distinct from 'array' or jsonb_typeof(prior) is distinct from 'array' then
    raise exception 'OURS_NOTE_FORMAT';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.payload) as n(value)
    where jsonb_typeof(n.value->'id') is distinct from 'string'
       or length(btrim(n.value->>'id')) not between 1 and 160
  ) or (select count(distinct n->>'id') from jsonb_array_elements(new.payload) n) <> jsonb_array_length(new.payload)
  then raise exception 'OURS_NOTE_FORMAT'; end if;

  -- Under the existing couple/record lock, attribute old signed notes once.
  -- Unattributed or ambiguous historical records stay readable but immutable.
  insert into public.ours_note_authors(couple_id,note_id,author_id)
    select new.couple_id, n->>'id',
      (select case when count(*) = 1 then (array_agg(m.user_id))[1] else null end
         from public.ours_couple_members m
        where m.couple_id = new.couple_id and m.role = n->>'by')
    from jsonb_array_elements(prior) n
    where n->>'id' is not null
    on conflict (couple_id,note_id) do nothing;

  -- Return only rejected IDs already present in this submitter's payload.
  -- This lets an old ZIP keep the text locally without blocking newer notes.
  select jsonb_agg(n->>'id') into withdrawn
    from jsonb_array_elements(new.payload) n
    join public.ours_note_authors w on w.couple_id=new.couple_id and w.note_id=n->>'id'
    where not exists (select 1 from jsonb_array_elements(prior) o where o->>'id'=n->>'id');
  if withdrawn is not null then
    raise exception 'OURS_NOTE_WITHDRAWN:%',withdrawn;
  end if;

  for edited in
    select coalesce(a.value->>'id',b.value->>'id') as id, a.value as was, b.value as now_value
      from jsonb_array_elements(prior) a
      full join jsonb_array_elements(new.payload) b on a.value->>'id' = b.value->>'id'
      where a.value is distinct from b.value
  loop
    if edited.was is null then
      if coalesce(edited.now_value->>'by','local') not in (actor_role,'local') then
        raise exception 'OURS_NOTE_AUTHOR';
      end if;
      insert into public.ours_note_authors(couple_id,note_id,author_id)
        values(new.couple_id,edited.id,case when edited.now_value->>'by'=actor_role then actor end);
    else
      select author_id into writer from public.ours_note_authors
        where couple_id=new.couple_id and note_id=edited.id;
      if writer is distinct from actor or (edited.now_value is not null and (
            edited.now_value->'by' is distinct from edited.was->'by'
         or edited.now_value->'createdAt' is distinct from edited.was->'createdAt'
         or edited.now_value->'replyTo' is distinct from edited.was->'replyTo'
      )) then raise exception 'OURS_NOTE_AUTHOR'; end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.ours_guard_daily_notes() from public, anon, authenticated;
drop trigger if exists ours_daily_note_writers on public.ours_couple_records;
create trigger ours_daily_note_writers before insert or update of payload on public.ours_couple_records
  for each row when (new.record_key = 'ours-daily-notes-v1')
  execute function public.ours_guard_daily_notes();
