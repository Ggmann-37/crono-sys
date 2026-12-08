create or replace function public.create_shared_calendar(
    p_title text,
    p_file_name text,
    p_join_code text
)
returns table (
    id uuid,
    title text,
    file_name text,
    join_code text,
    owner_id uuid,
    created_at timestamptz
) as $$
declare
    v_uid uuid := auth.uid();
    v_cal public.shared_calendars%rowtype;
begin
    if v_uid is null then
        raise exception 'Debes iniciar sesión para crear un calendario compartido';
    end if;

    if nullif(trim(p_title), '') is null or nullif(trim(p_join_code), '') is null then
        raise exception 'El título y el código del calendario son obligatorios';
    end if;

    insert into public.shared_calendars (owner_id, title, file_name, join_code)
    values (v_uid, trim(p_title), p_file_name, upper(trim(p_join_code)))
    returning * into v_cal;

    insert into public.shared_calendar_members (calendar_id, user_id, role)
    values (v_cal.id, v_uid, 'owner');

    return query
    select v_cal.id, v_cal.title, v_cal.file_name, v_cal.join_code, v_cal.owner_id, v_cal.created_at;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function public.create_shared_calendar(text, text, text) from public, anon;
grant execute on function public.create_shared_calendar(text, text, text) to authenticated;
