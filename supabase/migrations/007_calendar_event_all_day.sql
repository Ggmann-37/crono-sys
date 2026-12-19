alter table public.calendar_events
    add column if not exists all_day boolean not null default false;

alter table public.calendar_events
    alter column start_time drop not null,
    alter column end_time drop not null;

alter table public.calendar_events
    add constraint calendar_events_time_check
    check (
        (all_day and start_time is null and end_time is null)
        or (
            not all_day
            and start_time is not null
            and end_time is not null
            and end_time > start_time
        )
    );

alter table public.calendar_events
    add constraint calendar_events_all_day_check
    check (not all_day or (recurrence = 'once' and end_date is not null));
