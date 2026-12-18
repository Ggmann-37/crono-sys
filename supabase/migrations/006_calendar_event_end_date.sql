alter table public.calendar_events
    add column if not exists end_date date;

alter table public.calendar_events
    drop constraint if exists calendar_events_end_date_check;

alter table public.calendar_events
    add constraint calendar_events_end_date_check
    check (end_date is null or end_date >= start_date);
