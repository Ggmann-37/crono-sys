alter table public.calendar_events
    add column if not exists excluded_dates date[] not null default '{}';
