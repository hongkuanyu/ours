begin;
-- One server timestamp per active member, independent of edits and partner activity.
alter table public.ours_couple_members
  add column if not exists last_sync_at timestamptz;

create or replace function public.ours_pair_status(
  p_couple_id uuid, p_synced boolean default false
)
returns table (
  my_role text, my_last_sync_at timestamptz,
  partner_joined_at timestamptz, partner_last_sync_at timestamptz
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not public.ours_is_member(p_couple_id) then
    raise exception 'ACCESS_DENIED';
  end if;

  if p_synced then
    update public.ours_couple_members m
       set last_sync_at = clock_timestamp()
     where m.couple_id = p_couple_id and m.user_id = v_user and m.status = 'active';
  end if;

  return query
  select me.role, me.last_sync_at, partner.joined_at, partner.last_sync_at
  from public.ours_couple_members me
  left join public.ours_couple_members partner
    on partner.couple_id = me.couple_id and partner.user_id <> v_user
   and partner.status = 'active'
  where me.couple_id = p_couple_id and me.user_id = v_user and me.status = 'active';
end;
$$;

revoke all on function public.ours_pair_status(uuid, boolean) from public, anon;
grant execute on function public.ours_pair_status(uuid, boolean) to authenticated;
commit;
