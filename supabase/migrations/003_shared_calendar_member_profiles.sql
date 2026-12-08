create or replace function public.get_shared_calendar_member_profiles(p_calendar_id uuid)
returns table (user_id uuid, display_name text) as $$
    select
        scm.user_id,
        coalesce(
            nullif(trim(p.full_name), ''),
            'Miembro ' || left(scm.user_id::text, 6)
        )
    from public.shared_calendar_members scm
    left join public.profiles p on p.id = scm.user_id
    where scm.calendar_id = p_calendar_id
      and public.is_shared_calendar_member(p_calendar_id)
    order by scm.joined_at, scm.user_id;
$$ language sql security definer set search_path = public, pg_temp;

revoke all on function public.get_shared_calendar_member_profiles(uuid) from public, anon;
grant execute on function public.get_shared_calendar_member_profiles(uuid) to authenticated;
