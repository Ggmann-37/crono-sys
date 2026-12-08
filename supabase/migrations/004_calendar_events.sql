create table if not exists public.calendar_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    calendar_id uuid references public.shared_calendars(id) on delete cascade,
    created_by uuid not null references auth.users(id) on delete cascade,
    title text not null,
    start_date date not null,
    recurrence text not null default 'once' check (recurrence in ('once', 'weekly', 'yearly')),
    start_time time not null,
    end_time time not null,
    notes text,
    created_at timestamptz default now() not null,
    check (num_nonnulls(user_id, calendar_id) = 1),
    check (end_time > start_time)
);

create index if not exists idx_calendar_events_user_date
    on public.calendar_events(user_id, start_date);
create index if not exists idx_calendar_events_shared_date
    on public.calendar_events(calendar_id, start_date);

alter table public.calendar_events enable row level security;

drop policy if exists "Usuarios y miembros pueden ver eventos" on public.calendar_events;
create policy "Usuarios y miembros pueden ver eventos"
    on public.calendar_events for select
    using (
        (user_id = auth.uid() and calendar_id is null)
        or (calendar_id is not null and public.is_shared_calendar_member(calendar_id))
    );

drop policy if exists "Usuarios y miembros pueden crear eventos" on public.calendar_events;
create policy "Usuarios y miembros pueden crear eventos"
    on public.calendar_events for insert
    with check (
        created_by = auth.uid()
        and (
            (user_id = auth.uid() and calendar_id is null)
            or (user_id is null and calendar_id is not null and public.is_shared_calendar_member(calendar_id))
        )
    );

drop policy if exists "Usuarios y miembros pueden actualizar eventos" on public.calendar_events;
create policy "Usuarios y miembros pueden actualizar eventos"
    on public.calendar_events for update
    using (
        (user_id = auth.uid() and calendar_id is null)
        or (calendar_id is not null and public.is_shared_calendar_member(calendar_id))
    )
    with check (
        created_by = auth.uid()
        and (
            (user_id = auth.uid() and calendar_id is null)
            or (user_id is null and calendar_id is not null and public.is_shared_calendar_member(calendar_id))
        )
    );

drop policy if exists "Usuarios y miembros pueden borrar eventos" on public.calendar_events;
create policy "Usuarios y miembros pueden borrar eventos"
    on public.calendar_events for delete
    using (
        (user_id = auth.uid() and calendar_id is null)
        or (calendar_id is not null and public.is_shared_calendar_member(calendar_id))
    );

drop trigger if exists shared_calendar_events_notify on public.calendar_events;
create trigger shared_calendar_events_notify
    after insert or update or delete on public.calendar_events
    for each row execute function public.touch_shared_calendar_after_change();
