# Instrucciones de Configuración de Supabase para Crono-SYS

Este proyecto está diseñado para conectarse a tu proyecto de Supabase con seguridad a nivel de filas (**Row Level Security - RLS**), garantizando que ningún usuario pueda ver o modificar el horario ni las tareas de otro usuario.

---

## Paso 1: Abrir el editor SQL en Supabase

1. Entra a tu panel de control de Supabase: [https://supabase.com/dashboard](https://supabase.com/dashboard)
2. Selecciona tu proyecto (`hplvbifzybthoclneumn`).
3. En el menú lateral izquierdo, haz clic en el icono **SQL Editor** (o pulsa la combinación de teclas para buscar "SQL").
4. Haz clic en **+ New Query** (Nueva consulta).

---

## Paso 2: Ejecutar el script SQL

1. Abre el archivo [`supabase/schema.sql`](./schema.sql).
2. Copia todo su contenido y pégalo en el editor SQL de Supabase.
3. Haz clic en el botón verde **Run** (Ejecutar) en la esquina inferior derecha.

El script creará automáticamente:
- **`profiles`**: Tabla para los datos de los usuarios registrados.
- **`schedules`**: Tabla para guardar los horarios importados desde Excel.
- **`tasks`**: Tabla para las tareas y tiempos de estudio organizados.
- **`schedule_blocks`**: Tabla para los bloques interactivos visibles en el calendario estilo Outlook/Teams.
- **Calendarios compartidos**: Tablas con RLS y funciones seguras para crear y unirse a calendarios.
- **Políticas RLS**: Cada tabla tendrá `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` y políticas estrictas vinculadas a `auth.uid() = user_id`.
- **Triggers**: Creación automática del perfil al registrar un nuevo usuario con Supabase Auth.

La columna `tasks.week_start` guarda el lunes de la semana a la que pertenece cada tarea. Si la base de datos ya estaba configurada, ejecuta en el editor SQL las migraciones [`001_create_shared_calendar_rpc.sql`](./migrations/001_create_shared_calendar_rpc.sql), [`002_sync_shared_calendar_changes.sql`](./migrations/002_sync_shared_calendar_changes.sql), [`003_shared_calendar_member_profiles.sql`](./migrations/003_shared_calendar_member_profiles.sql), [`004_calendar_events.sql`](./migrations/004_calendar_events.sql), [`005_calendar_event_weekday.sql`](./migrations/005_calendar_event_weekday.sql), [`006_calendar_event_end_date.sql`](./migrations/006_calendar_event_end_date.sql), [`007_calendar_event_all_day.sql`](./migrations/007_calendar_event_all_day.sql) y [`008_calendar_event_excluded_dates.sql`](./migrations/008_calendar_event_excluded_dates.sql). La segunda habilita la actualización automática del calendario compartido cuando otro miembro añade, cambia o elimina tareas o bloques. La tercera permite mostrar el nombre de quien añadió cada tarea, únicamente a los miembros de ese calendario. La cuarta crea el almacenamiento seguro de eventos puntuales, semanales y anuales. La quinta añade el día de la semana explícito para las repeticiones semanales y conserva el día de los eventos existentes. La sexta añade una fecha opcional para limitar hasta cuándo se repite un evento. La séptima permite guardar pausas de varios días sin horario, como vacaciones. La octava permite pausar fechas concretas de un evento recurrente sin cancelar las demás repeticiones. No es necesario volver a ejecutar el esquema completo.

---

## Paso 3: Configuración de Autenticación en Supabase

1. En el panel de Supabase, ve a **Authentication** -> **Providers**.
2. Asegúrate de que **Email** esté activado (`Enabled`).
3. Activa **Confirm email** en **Authentication -> Providers -> Email**.
4. En **Authentication -> URL Configuration**, configura la URL del sitio (`https://<tu-dominio>/`) y añade esa misma URL a **Redirect URLs**. El enlace de confirmación debe abrir Crono-SYS para iniciar la sesión confirmada.

---

## Credenciales Configura das en Crono-SYS

- **URL del Proyecto**: `https://hplvbifzybthoclneumn.supabase.co`
- **Clave Pública (Publishable Key)**: `sb_publishable_FEyFH-AVquoJFfYoO40UBw_GaryX6C4`

Ya están integradas en `js/supabase-client.js`. En cuanto ejecutes el SQL, la sincronización en la nube funcionará en tiempo real.
