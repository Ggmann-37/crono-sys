create or replace function public.touch_shared_calendar_after_change()
returns trigger as $$
declare
    v_calendar_id uuid;
begin
    if tg_op = 'DELETE' then
        v_calendar_id := old.calendar_id;
    else
        v_calendar_id := new.calendar_id;
    end if;

    update public.shared_calendars
    set updated_at = clock_timestamp()
    where id = v_calendar_id;

    if tg_op = 'UPDATE' and old.calendar_id is distinct from new.calendar_id then
        update public.shared_calendars
        set updated_at = clock_timestamp()
        where id = old.calendar_id;
    end if;

    if tg_op = 'DELETE' then
        return old;
    end if;
    return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function public.touch_shared_calendar_after_change() from public, anon, authenticated;

drop trigger if exists shared_calendar_tasks_notify on public.shared_calendar_tasks;
create trigger shared_calendar_tasks_notify
    after insert or update or delete on public.shared_calendar_tasks
    for each row execute function public.touch_shared_calendar_after_change();

drop trigger if exists shared_calendar_blocks_notify on public.shared_calendar_blocks;
create trigger shared_calendar_blocks_notify
    after insert or update or delete on public.shared_calendar_blocks
    for each row execute function public.touch_shared_calendar_after_change();

do $$
begin
    if not exists (
        select 1 from pg_publication where pubname = 'supabase_realtime'
    ) then
        raise exception 'La publicación supabase_realtime no existe';
    end if;

    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'shared_calendars'
    ) then
        alter publication supabase_realtime add table public.shared_calendars;
    end if;
end;
$$;
