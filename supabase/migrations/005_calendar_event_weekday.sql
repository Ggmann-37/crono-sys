alter table public.calendar_events
    add column if not exists day_of_week smallint;

update public.calendar_events
set day_of_week = extract(dow from start_date)::smallint
where recurrence = 'weekly' and day_of_week is null;

alter table public.calendar_events
    drop constraint if exists calendar_events_day_of_week_check;

alter table public.calendar_events
    add constraint calendar_events_day_of_week_check
    check (day_of_week between 0 and 6);
