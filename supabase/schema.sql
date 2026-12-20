-- ==============================================================
-- CRONO-SYS - DATABASE SCHEMA & ROW LEVEL SECURITY (RLS)
-- Compatible con Supabase PostgreSQL
-- ==============================================================

-- 1. Habilitar extensión UUID
create extension if not exists "uuid-ossp";

-- 2. TABLA DE PERFILES (Vinculada a auth.users de Supabase)
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text,
    full_name text,
    avatar_url text,
    created_at timestamptz default now() not null,
    updated_at timestamptz default now() not null
);

-- 3. TABLA DE HORARIOS (Almacena cada versión o horario importado)
create table if not exists public.schedules (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null default 'Horario Base Semanal',
    file_name text,
    is_active boolean default true not null,
    metadata jsonb default '{}'::jsonb,
    created_at timestamptz default now() not null,
    updated_at timestamptz default now() not null
);

-- 4. TABLA DE TAREAS Y TIEMPOS DE ESTUDIO
create table if not exists public.tasks (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    schedule_id uuid references public.schedules(id) on delete set null,
    title text not null,
    category text default 'estudio' check (category in ('estudio', 'tarea', 'trabajo', 'personal')),
    duration_minutes integer not null default 60 check (duration_minutes > 0),
    preferred_days text[] default array['lunes','martes','miercoles','jueves','viernes'],
    time_preference text default 'any' check (time_preference in ('any', 'morning', 'afternoon', 'evening', 'custom')),
    custom_start_time time,
    custom_end_time time,
    max_session_minutes integer default 60 check (max_session_minutes > 0),
    rest_between_minutes integer default 15 check (rest_between_minutes >= 0),
    priority text default 'medium' check (priority in ('low', 'medium', 'high')),
    status text default 'pending' check (status in ('pending', 'scheduled', 'completed')),
    created_at timestamptz default now() not null,
    updated_at timestamptz default now() not null
);

alter table public.tasks
    add column if not exists week_start date;

-- 5. TABLA DE BLOQUES DEL CALENDARIO (Horario Outlook / Teams)
-- Contiene tanto las horas base del Excel como las tareas y descansos auto-organizados
create table if not exists public.schedule_blocks (
    id uuid primary key default gen_random_uuid(),
    schedule_id uuid not null references public.schedules(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    task_id uuid references public.tasks(id) on delete set null,
    day_of_week text not null check (day_of_week in ('lunes','martes','miercoles','jueves','viernes','sabado','domingo')),
    start_time time not null,
    end_time time not null,
    title text not null,
    block_type text not null default 'base' check (block_type in ('base', 'study', 'task', 'break')),
    color text default '#0284c7',
    notes text,
    created_at timestamptz default now() not null
);

-- Índices de alto rendimiento
create index if not exists idx_schedules_user on public.schedules(user_id);
create index if not exists idx_blocks_schedule on public.schedule_blocks(schedule_id);
create index if not exists idx_blocks_user_day on public.schedule_blocks(user_id, day_of_week);
create index if not exists idx_tasks_user on public.tasks(user_id);

-- ==============================================================
-- 6. POLÍTICAS DE SEGURIDAD ROW LEVEL SECURITY (RLS)
-- Asegura que CADA USUARIO SOLO PUEDA VER Y MODIFICAR SUS DATOS
-- ==============================================================

alter table public.profiles enable row level security;
alter table public.schedules enable row level security;
alter table public.schedule_blocks enable row level security;
alter table public.tasks enable row level security;

-- Políticas para Profiles
create policy "Usuarios pueden ver su propio perfil"
    on public.profiles for select
    using (auth.uid() = id);

create policy "Usuarios pueden insertar su propio perfil"
    on public.profiles for insert
    with check (auth.uid() = id);

create policy "Usuarios pueden actualizar su propio perfil"
    on public.profiles for update
    using (auth.uid() = id);

-- Políticas para Schedules
create policy "Usuarios pueden ver sus propios horarios"
    on public.schedules for select
    using (auth.uid() = user_id);

create policy "Usuarios pueden crear sus propios horarios"
    on public.schedules for insert
    with check (auth.uid() = user_id);

create policy "Usuarios pueden actualizar sus propios horarios"
    on public.schedules for update
    using (auth.uid() = user_id);

create policy "Usuarios pueden borrar sus propios horarios"
    on public.schedules for delete
    using (auth.uid() = user_id);

-- Políticas para Schedule Blocks
create policy "Usuarios pueden ver sus propios bloques de calendario"
    on public.schedule_blocks for select
    using (auth.uid() = user_id);

create policy "Usuarios pueden crear sus propios bloques"
    on public.schedule_blocks for insert
    with check (auth.uid() = user_id);

create policy "Usuarios pueden actualizar sus propios bloques"
    on public.schedule_blocks for update
    using (auth.uid() = user_id);

create policy "Usuarios pueden borrar sus propios bloques"
    on public.schedule_blocks for delete
    using (auth.uid() = user_id);

-- Políticas para Tasks
create policy "Usuarios pueden ver sus propias tareas"
    on public.tasks for select
    using (auth.uid() = user_id);

create policy "Usuarios pueden crear sus propias tareas"
    on public.tasks for insert
    with check (auth.uid() = user_id);

create policy "Usuarios pueden actualizar sus propias tareas"
    on public.tasks for update
    using (auth.uid() = user_id);

create policy "Usuarios pueden borrar sus propias tareas"
    on public.tasks for delete
    using (auth.uid() = user_id);

-- ==============================================================
-- 7. TRIGGER AUTOMÁTICO PARA NUEVOS USUARIOS DE AUTH
-- ==============================================================
create or replace function public.handle_new_user()
returns trigger as $$
begin
    insert into public.profiles (id, email, full_name, avatar_url)
    values (
        new.id,
        new.email,
        coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
        coalesce(new.raw_user_meta_data->>'avatar_url', '')
    )
    on conflict (id) do nothing;
    return new;
end;
$$ language plpgsql security definer;

-- Trigger tras registro en Supabase Auth
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();


-- ==============================================================
-- 8. CALENDARIOS COMPARTIDOS (CÓDIGO DE UNIÓN ÚNICO Y RLS)
-- ==============================================================

create table if not exists public.shared_calendars (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    file_name text,
    join_code text not null unique,
    created_at timestamptz default now() not null,
    updated_at timestamptz default now() not null
);

create table if not exists public.shared_calendar_members (
    id uuid primary key default gen_random_uuid(),
    calendar_id uuid not null references public.shared_calendars(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
    joined_at timestamptz default now() not null,
    unique (calendar_id, user_id)
);

create table if not exists public.shared_calendar_tasks (
    id uuid primary key default gen_random_uuid(),
    calendar_id uuid not null references public.shared_calendars(id) on delete cascade,
    created_by uuid not null references auth.users(id) on delete cascade,
    title text not null,
    category text default 'estudio' check (category in ('estudio', 'tarea', 'trabajo', 'personal')),
    duration_minutes integer not null default 60 check (duration_minutes > 0),
    preferred_days text[] default array['lunes','martes','miercoles','jueves','viernes'],
    time_preference text default 'any' check (time_preference in ('any', 'morning', 'afternoon', 'evening', 'custom')),
    custom_start_time time,
    custom_end_time time,
    max_session_minutes integer default 60 check (max_session_minutes > 0),
    rest_between_minutes integer default 15 check (rest_between_minutes >= 0),
    priority text default 'medium' check (priority in ('low', 'medium', 'high')),
    status text default 'scheduled' check (status in ('pending', 'scheduled', 'completed')),
    week_start date,
    created_at timestamptz default now() not null
);

create table if not exists public.shared_calendar_blocks (
    id uuid primary key default gen_random_uuid(),
    calendar_id uuid not null references public.shared_calendars(id) on delete cascade,
    created_by uuid not null references auth.users(id) on delete cascade,
    task_id uuid references public.shared_calendar_tasks(id) on delete set null,
    day_of_week text not null check (day_of_week in ('lunes','martes','miercoles','jueves','viernes','sabado','domingo')),
    start_time time not null,
    end_time time not null,
    title text not null,
    block_type text not null default 'base' check (block_type in ('base', 'study', 'task', 'break')),
    color text default '#0284c7',
    notes text,
    created_at timestamptz default now() not null
);

-- Eventos del horario base: pueden ser personales o pertenecer a un calendario compartido.
create table if not exists public.calendar_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    calendar_id uuid references public.shared_calendars(id) on delete cascade,
    created_by uuid not null references auth.users(id) on delete cascade,
    title text not null,
    start_date date not null,
    end_date date,
    all_day boolean not null default false,
    recurrence text not null default 'once' check (recurrence in ('once', 'weekly', 'yearly')),
    day_of_week smallint check (day_of_week between 0 and 6),
    start_time time,
    end_time time,
    notes text,
    excluded_dates date[] not null default '{}',
    created_at timestamptz default now() not null,
    check (num_nonnulls(user_id, calendar_id) = 1),
    check (end_date is null or end_date >= start_date),
    check (
        (all_day and start_time is null and end_time is null)
        or (
            not all_day
            and start_time is not null
            and end_time is not null
            and end_time > start_time
        )
    ),
    check (not all_day or (recurrence = 'once' and end_date is not null))
);

create index if not exists idx_shared_calendars_owner on public.shared_calendars(owner_id);
create index if not exists idx_shared_calendars_code on public.shared_calendars(join_code);
create index if not exists idx_shared_members_user on public.shared_calendar_members(user_id);
create index if not exists idx_shared_members_cal on public.shared_calendar_members(calendar_id);
create index if not exists idx_shared_blocks_cal on public.shared_calendar_blocks(calendar_id);
create index if not exists idx_shared_tasks_cal on public.shared_calendar_tasks(calendar_id);
create index if not exists idx_calendar_events_user_date on public.calendar_events(user_id, start_date);
create index if not exists idx_calendar_events_shared_date on public.calendar_events(calendar_id, start_date);

-- Función auxiliar para evitar recursión en RLS
create or replace function public.is_shared_calendar_member(p_calendar_id uuid)
returns boolean as $$
begin
    return exists (
        select 1
        from public.shared_calendars sc
        where sc.id = p_calendar_id
          and sc.owner_id = auth.uid()
    ) or exists (
        select 1
        from public.shared_calendar_members scm
        where scm.calendar_id = p_calendar_id
          and scm.user_id = auth.uid()
    );
end;
$$ language plpgsql security definer set search_path = public;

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

-- RPC segura para unirse mediante código único sin exponer el resto de calendarios
create or replace function public.join_shared_calendar(p_code text)
returns table (
    id uuid,
    title text,
    file_name text,
    join_code text,
    owner_id uuid,
    role text
) as $$
declare
    v_cal public.shared_calendars%rowtype;
    v_uid uuid := auth.uid();
    v_role text;
begin
    if v_uid is null then
        raise exception 'Debes iniciar sesión para unirte a un calendario compartido';
    end if;

    select * into v_cal
    from public.shared_calendars sc
    where upper(trim(sc.join_code)) = upper(trim(p_code))
    limit 1;

    if not found then
        raise exception 'Código de calendario no válido o no encontrado';
    end if;

    if v_cal.owner_id = v_uid then
        v_role := 'owner';
    else
        v_role := 'editor';
    end if;

    insert into public.shared_calendar_members (calendar_id, user_id, role)
    values (v_cal.id, v_uid, v_role)
    on conflict (calendar_id, user_id) do nothing;

    return query
    select v_cal.id, v_cal.title, v_cal.file_name, v_cal.join_code, v_cal.owner_id, v_role;
end;
$$ language plpgsql security definer set search_path = public;

grant execute on function public.join_shared_calendar(text) to authenticated;

-- RPC segura para crear un calendario y registrar a su propietario de forma atómica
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

-- Habilitar RLS en tablas compartidas
alter table public.shared_calendars enable row level security;
alter table public.shared_calendar_members enable row level security;
alter table public.shared_calendar_tasks enable row level security;
alter table public.shared_calendar_blocks enable row level security;
alter table public.calendar_events enable row level security;

-- Políticas para shared_calendars
drop policy if exists "Miembros pueden ver calendarios compartidos" on public.shared_calendars;
create policy "Miembros pueden ver calendarios compartidos"
    on public.shared_calendars for select
    using (public.is_shared_calendar_member(id));

drop policy if exists "Usuarios pueden crear calendarios compartidos" on public.shared_calendars;
create policy "Usuarios pueden crear calendarios compartidos"
    on public.shared_calendars for insert
    with check (auth.uid() = owner_id);

drop policy if exists "Propietarios pueden actualizar calendarios compartidos" on public.shared_calendars;
create policy "Propietarios pueden actualizar calendarios compartidos"
    on public.shared_calendars for update
    using (auth.uid() = owner_id);

drop policy if exists "Propietarios pueden borrar calendarios compartidos" on public.shared_calendars;
create policy "Propietarios pueden borrar calendarios compartidos"
    on public.shared_calendars for delete
    using (auth.uid() = owner_id);

-- Políticas para shared_calendar_members
drop policy if exists "Miembros pueden ver integrantes del calendario" on public.shared_calendar_members;
create policy "Miembros pueden ver integrantes del calendario"
    on public.shared_calendar_members for select
    using (public.is_shared_calendar_member(calendar_id));

drop policy if exists "Propietarios o miembros pueden añadirse" on public.shared_calendar_members;
create policy "Propietarios o miembros pueden añadirse"
    on public.shared_calendar_members for insert
    with check (
        auth.uid() = user_id
        or exists (
            select 1 from public.shared_calendars sc
            where sc.id = calendar_id and sc.owner_id = auth.uid()
        )
    );

drop policy if exists "Miembros pueden salir o propietario eliminar" on public.shared_calendar_members;
create policy "Miembros pueden salir o propietario eliminar"
    on public.shared_calendar_members for delete
    using (
        auth.uid() = user_id
        or exists (
            select 1 from public.shared_calendars sc
            where sc.id = calendar_id and sc.owner_id = auth.uid()
        )
    );

-- Políticas para shared_calendar_tasks
drop policy if exists "Miembros pueden ver tareas compartidas" on public.shared_calendar_tasks;
create policy "Miembros pueden ver tareas compartidas"
    on public.shared_calendar_tasks for select
    using (public.is_shared_calendar_member(calendar_id));

drop policy if exists "Miembros pueden crear tareas compartidas" on public.shared_calendar_tasks;
create policy "Miembros pueden crear tareas compartidas"
    on public.shared_calendar_tasks for insert
    with check (public.is_shared_calendar_member(calendar_id) and auth.uid() = created_by);

drop policy if exists "Miembros pueden actualizar tareas compartidas" on public.shared_calendar_tasks;
create policy "Miembros pueden actualizar tareas compartidas"
    on public.shared_calendar_tasks for update
    using (public.is_shared_calendar_member(calendar_id));

drop policy if exists "Miembros pueden borrar tareas compartidas" on public.shared_calendar_tasks;
create policy "Miembros pueden borrar tareas compartidas"
    on public.shared_calendar_tasks for delete
    using (public.is_shared_calendar_member(calendar_id));

-- Políticas para shared_calendar_blocks
drop policy if exists "Miembros pueden ver bloques compartidos" on public.shared_calendar_blocks;
create policy "Miembros pueden ver bloques compartidos"
    on public.shared_calendar_blocks for select
    using (public.is_shared_calendar_member(calendar_id));

drop policy if exists "Miembros pueden crear bloques compartidos" on public.shared_calendar_blocks;
create policy "Miembros pueden crear bloques compartidos"
    on public.shared_calendar_blocks for insert
    with check (public.is_shared_calendar_member(calendar_id) and auth.uid() = created_by);

drop policy if exists "Miembros pueden actualizar bloques compartidos" on public.shared_calendar_blocks;
create policy "Miembros pueden actualizar bloques compartidos"
    on public.shared_calendar_blocks for update
    using (public.is_shared_calendar_member(calendar_id));

drop policy if exists "Miembros pueden borrar bloques compartidos" on public.shared_calendar_blocks;
create policy "Miembros pueden borrar bloques compartidos"
    on public.shared_calendar_blocks for delete
    using (public.is_shared_calendar_member(calendar_id));

-- Políticas de eventos personales y compartidos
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

-- Notifica a los miembros cuando cambian tareas o bloques compartidos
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

drop trigger if exists shared_calendar_events_notify on public.calendar_events;
create trigger shared_calendar_events_notify
    after insert or update or delete on public.calendar_events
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
