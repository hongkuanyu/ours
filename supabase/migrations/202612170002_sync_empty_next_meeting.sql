begin;
-- Keep the existing function signature, execute grants and version checks.
create or replace function public.ours_push_record(
  p_couple_id uuid,
  p_record_key text,
  p_payload jsonb,
  p_base_version integer default 0,
  p_mutation_id uuid default gen_random_uuid(),
  p_notify boolean default false
)
returns table (status text, version integer, payload jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_current public.ours_couple_records%rowtype;
  v_previous jsonb;
  v_next integer;
begin
  if auth.uid() is null or not public.ours_is_member(p_couple_id) then raise exception 'ACCESS_DENIED'; end if;
  if p_record_key !~ '^ours-[a-z0-9-]+-v[0-9]+$' or char_length(p_record_key) > 80 then raise exception 'INVALID_RECORD_KEY'; end if;
  -- The RPC decoder maps a JSON null argument to SQL NULL. A cleared date
  -- is a real sync value, so persist it as the JSON literal null.
  if p_record_key = 'ours-next-meeting-v1' and p_payload is null then
    p_payload := 'null'::jsonb;
  end if;
  perform 1 from public.ours_couples where id = p_couple_id for update;

  if exists (select 1 from public.ours_sync_mutations where couple_id = p_couple_id and mutation_id = p_mutation_id) then
    select * into v_current from public.ours_couple_records where couple_id = p_couple_id and record_key = p_record_key;
    return query select 'ok'::text, v_current.version, v_current.payload, v_current.updated_at;
    return;
  end if;

  select * into v_current from public.ours_couple_records where couple_id = p_couple_id and record_key = p_record_key for update;
  if found then
    if p_base_version <> v_current.version then
      return query select 'conflict'::text, v_current.version, v_current.payload, v_current.updated_at;
      return;
    end if;
    v_previous := v_current.payload;
    v_next := v_current.version + 1;
    update public.ours_couple_records
      set payload = p_payload, version = v_next, updated_by = auth.uid(), updated_at = now()
      where couple_id = p_couple_id and record_key = p_record_key;
  else
    if p_base_version <> 0 then
      return query select 'conflict'::text, 0, null::jsonb, null::timestamptz;
      return;
    end if;
    v_next := 1;
    insert into public.ours_couple_records(couple_id, record_key, payload, version, updated_by)
    values (p_couple_id, p_record_key, p_payload, v_next, auth.uid());
  end if;

  insert into public.ours_sync_mutations(couple_id, mutation_id, user_id, record_key)
  values (p_couple_id, p_mutation_id, auth.uid(), p_record_key);

  if p_notify then
    begin
      perform public.ours_capture_record_activity(p_couple_id,p_record_key,v_previous,p_payload,p_mutation_id);
    exception when others then
      null;
    end;
  end if;

  return query select 'ok'::text, v_next, p_payload, now();
end;
$$;
commit;
