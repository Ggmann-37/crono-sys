/**
 * Crono-SYS - Cliente de Supabase & Gestión de Estado
 * Integra Supabase Auth y base de datos PostgreSQL con RLS (Row Level Security)
 * Incluye fallback automático a almacenamiento local (LocalStorage)
 */

const SUPABASE_CONFIG = {
  url: 'https://hplvbifzybthoclneumn.supabase.co',
  anonKey: 'sb_publishable_FEyFH-AVquoJFfYoO40UBw_GaryX6C4'
};

const SupabaseService = {
  client: null,
  currentUser: null,
  sharedCalendarChannel: null,
  isInitialized: false,

  /**
   * Inicializa el cliente oficial de Supabase
   */
  init() {
    try {
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        this.client = window.supabase.createClient(
          SUPABASE_CONFIG.url,
          SUPABASE_CONFIG.anonKey,
          {
            auth: {
              persistSession: true,
              autoRefreshToken: true
            }
          }
        );
        this.isInitialized = true;
        console.log('Crono-SYS: Supabase Client inicializado correctamente.');
      } else {
        console.warn('Crono-SYS: Librería de Supabase no disponible en window.');
      }
    } catch (err) {
      console.error('Error al inicializar Supabase:', err);
    }
  },

  /**
   * Obtiene la sesión actual
   */
  async getSession() {
    if (!this.client) return null;
    try {
      const { data, error } = await this.client.auth.getSession();
      if (error) throw error;
      this.currentUser = data.session ? data.session.user : null;
      return data.session;
    } catch (err) {
      console.warn('No se pudo recuperar la sesión de Supabase:', err.message);
      return null;
    }
  },

  /**
   * Registro con correo y contraseña
   */
  async signUp(email, password, fullName = '', captchaToken = null) {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          calendar_tour_completed: false
        },
        captchaToken
      }
    });
    if (error) throw error;
    this.currentUser = data.session ? data.user : null;
    return data;
  },

  async completeCalendarTour() {
    if (!this.client || !this.currentUser) {
      throw new Error('No hay una sesión activa para guardar el tutorial');
    }

    const { data, error } = await this.client.auth.updateUser({
      data: {
        ...this.currentUser.user_metadata,
        calendar_tour_completed: true
      }
    });
    if (error) throw error;
    this.currentUser = data.user;
  },

  /**
   * Reenvía el correo de confirmación para un registro pendiente
   */
  async resendConfirmation(email) {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { error } = await this.client.auth.resend({
      type: 'signup',
      email
    });
    if (error) throw error;
  },

  /**
   * Inicio de sesión con correo y contraseña
   */
  async signIn(email, password, captchaToken = null) {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken }
    });
    if (error) throw error;
    this.currentUser = data.user;
    return data;
  },

  getOAuthRedirectUrl() {
    const currentUrl = new URL(
      window.self !== window.top ? window.top.location.href : window.location.href
    );
    const pwaPath = currentUrl.pathname.match(/^(.*\/)pwa-app(?:\.html)?\/?$/);
    if (pwaPath) {
      currentUrl.pathname = `${pwaPath[1]}pwa-app`;
      currentUrl.search = '';
      currentUrl.hash = '';
    } else {
      currentUrl.search = '';
    }
    return currentUrl.toString();
  },

  redirectToOAuth(data) {
    if (!data.url) throw new Error('Supabase no devolvió la URL de autenticación');
    const targetWindow = window.self !== window.top ? window.top : window;
    targetWindow.location.href = data.url;
  },

  /**
   * Inicio de sesión o registro mediante el proveedor Google
   */
  async signInWithGoogle() {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: this.getOAuthRedirectUrl(),
        skipBrowserRedirect: true,
        queryParams: {
          prompt: 'select_account'
        }
      }
    });
    if (error) throw error;
    this.redirectToOAuth(data);
  },

  /**
   * Inicio de sesión o registro mediante el proveedor GitHub
   */
  async signInWithGitHub() {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo: this.getOAuthRedirectUrl(),
        skipBrowserRedirect: true
      }
    });
    if (error) throw error;
    this.redirectToOAuth(data);
  },

  /**
   * Cierre de sesión
   */
  async signOut() {
    if (!this.client) return;
    await this.stopWatchingSharedCalendar();
    const { error } = await this.client.auth.signOut();
    this.currentUser = null;
    if (error) throw error;
  },

  /**
   * Actualiza la contraseña del usuario actual
   */
  async updatePassword(newPassword) {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return data;
  },

  /**
   * Actualiza el correo electrónico del usuario actual
   */
  async updateEmail(newEmail) {
    if (!this.client) throw new Error('Cliente Supabase no disponible');
    const { data, error } = await this.client.auth.updateUser({ email: newEmail });
    if (error) throw error;
    return data;
  },

  /**
   * Elimina la cuenta y todos sus datos en Supabase y localmente
   */
  async deleteAccount() {
    if (this.currentUser && this.client) {
      const userId = this.currentUser.id;
      try {
        await this.client.from('shared_calendar_members').delete().eq('user_id', userId);
        await this.client.from('shared_calendars').delete().eq('owner_id', userId);
        await this.client.from('tasks').delete().eq('user_id', userId);
        await this.client.from('schedule_blocks').delete().eq('user_id', userId);
        await this.client.from('schedules').delete().eq('user_id', userId);
        await this.client.from('profiles').delete().eq('id', userId);
      } catch (e) {
        console.warn('Error al limpiar registros de usuario:', e);
      }
      await this.signOut();
    }
    // Limpieza de datos locales
    localStorage.removeItem('cronosys_schedule');
    localStorage.removeItem('cronosys_tasks');
    localStorage.removeItem('cronosys_calendar_events');
  },

  /**
   * Escucha cambios en el estado de autenticación
   */
  onAuthStateChange(callback) {
    if (!this.client) return;
    this.client.auth.onAuthStateChange((event, session) => {
      this.currentUser = session ? session.user : null;
      callback(event, session);
    });
  },

  // ==========================================
  // OPERACIONES DE HORARIO (SCHEDULES) CON RLS
  // ==========================================

  /**
   * Guarda un nuevo horario importado y sus bloques en Supabase
   * Si no está logueado, guarda en localStorage
   */
  async saveSchedule(title, fileName, blocks) {
    // Modo local / Fallback
    if (!this.currentUser || !this.client) {
      const localSchedule = {
        id: 'local-schedule-' + Date.now(),
        title: title || 'Mi Horario Semanal',
        fileName: fileName,
        blocks: blocks,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem('cronosys_schedule', JSON.stringify(localSchedule));
      return { success: true, schedule: localSchedule, isLocal: true };
    }

    try {
      const userId = this.currentUser.id;

      // 1. Desactivar horarios anteriores
      await this.client
        .from('schedules')
        .update({ is_active: false })
        .eq('user_id', userId);

      // 2. Insertar nuevo horario activo
      const { data: scheduleData, error: schedError } = await this.client
        .from('schedules')
        .insert({
          user_id: userId,
          title: title || 'Horario Importado',
          file_name: fileName,
          is_active: true
        })
        .select()
        .single();

      if (schedError) throw schedError;

      const scheduleId = scheduleData.id;

      // 3. Preparar bloques para inserción
      const blocksToInsert = blocks.map(b => ({
        schedule_id: scheduleId,
        user_id: userId,
        day_of_week: b.day,
        start_time: b.startTime + ':00',
        end_time: b.endTime + ':00',
        title: b.title,
        block_type: b.type || 'base',
        color: b.color || '#2563eb',
        notes: b.notes || null
      }));

      // Insertar bloques en lotes
      if (blocksToInsert.length > 0) {
        const { error: blockError } = await this.client
          .from('schedule_blocks')
          .insert(blocksToInsert);

        if (blockError) throw blockError;
      }

      return { success: true, schedule: scheduleData, isLocal: false };
    } catch (err) {
      console.warn('Error al guardar en Supabase, usando almacenamiento local:', err);
      // Fallback a localStorage
      const localSchedule = {
        id: 'local-schedule-' + Date.now(),
        title: title,
        fileName: fileName,
        blocks: blocks,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem('cronosys_schedule', JSON.stringify(localSchedule));
      return { success: true, schedule: localSchedule, isLocal: true, error: err.message };
    }
  },

  /**
   * Carga el horario activo del usuario (de Supabase o de LocalStorage)
   */
  async loadActiveSchedule() {
    if (!this.currentUser || !this.client) {
      const raw = localStorage.getItem('cronosys_schedule');
      if (raw) {
        try {
          return { success: true, data: JSON.parse(raw), isLocal: true };
        } catch (e) {
          return { success: false, data: null };
        }
      }
      return { success: false, data: null };
    }

    try {
      const userId = this.currentUser.id;

      // 1. Obtener horario activo
      const { data: schedules, error: schedErr } = await this.client
        .from('schedules')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1);

      if (schedErr) throw schedErr;
      if (!schedules || schedules.length === 0) {
        return { success: true, data: null, isLocal: false };
      }

      const activeSchedule = schedules[0];

      // 2. Obtener bloques asociados
      const { data: blocks, error: blockErr } = await this.client
        .from('schedule_blocks')
        .select('*')
        .eq('schedule_id', activeSchedule.id)
        .order('start_time', { ascending: true });

      if (blockErr) throw blockErr;

      // Mapear bloques al formato de la aplicación
      const formattedBlocks = (blocks || []).map(b => ({
        id: b.id,
        day: b.day_of_week,
        startTime: b.start_time.substring(0, 5),
        endTime: b.end_time.substring(0, 5),
        title: b.title,
        type: b.block_type,
        color: b.color,
        notes: b.notes,
        taskId: b.task_id
      }));

      return {
        success: true,
        data: {
          id: activeSchedule.id,
          title: activeSchedule.title,
          fileName: activeSchedule.file_name,
          blocks: formattedBlocks
        },
        isLocal: false
      };
    } catch (err) {
      console.warn('Error al cargar de Supabase, consultando local:', err);
      const raw = localStorage.getItem('cronosys_schedule');
      return {
        success: true,
        data: raw ? JSON.parse(raw) : null,
        isLocal: true,
        error: err.message
      };
    }
  },

  getLocalCalendarEvents() {
    try {
      return JSON.parse(localStorage.getItem('cronosys_calendar_events') || '[]');
    } catch (error) {
      console.warn('No se pudieron leer los eventos locales:', error);
      return [];
    }
  },

  formatCalendarEvent(row, creatorName = null) {
    const [year, month, dayOfMonth] = row.start_date.split('-').map(Number);
    const date = new Date(year, month - 1, dayOfMonth);
    const days = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    return {
      id: row.id,
      title: row.title,
      startDate: row.start_date,
      endDate: row.end_date || null,
      recurrence: row.recurrence,
      dayOfWeek: row.day_of_week === null || row.day_of_week === undefined
        ? date.getDay()
        : row.day_of_week,
      day: days[row.day_of_week === null || row.day_of_week === undefined
        ? date.getDay()
        : row.day_of_week],
      startTime: row.start_time ? row.start_time.substring(0, 5) : null,
      endTime: row.end_time ? row.end_time.substring(0, 5) : null,
      allDay: Boolean(row.all_day),
      excludedDates: row.excluded_dates || [],
      notes: row.notes,
      type: 'event',
      createdBy: row.created_by || null,
      creatorName
    };
  },

  async loadCalendarEvents() {
    if (!this.currentUser || !this.client) {
      return { success: true, events: this.getLocalCalendarEvents(), isLocal: true };
    }
    try {
      const { data, error } = await this.client
        .from('calendar_events')
        .select('*')
        .eq('user_id', this.currentUser.id)
        .order('start_date', { ascending: true });
      if (error) throw error;
      return {
        success: true,
        events: (data || []).map(row => this.formatCalendarEvent(row)),
        isLocal: false
      };
    } catch (error) {
      console.error('No se pudieron cargar los eventos del horario:', error);
      return { success: false, events: [], error: error.message };
    }
  },

  async saveCalendarEvent(event, calendarId = null) {
    if (!this.currentUser || !this.client) {
      if (calendarId) throw new Error('Debes iniciar sesión para editar un calendario compartido');
      const events = this.getLocalCalendarEvents();
      events.push(event);
      localStorage.setItem('cronosys_calendar_events', JSON.stringify(events));
      return { success: true, event, isLocal: true };
    }

    const userId = this.currentUser.id;
    const { data, error } = await this.client
      .from('calendar_events')
      .insert({
        id: event.id,
        user_id: calendarId ? null : userId,
        calendar_id: calendarId,
        created_by: userId,
        title: event.title,
        start_date: event.startDate,
        end_date: event.endDate || null,
        recurrence: event.recurrence,
        day_of_week: event.recurrence === 'weekly' ? event.dayOfWeek : null,
        start_time: event.startTime ? `${event.startTime}:00` : null,
        end_time: event.endTime ? `${event.endTime}:00` : null,
        all_day: Boolean(event.allDay),
        notes: event.notes || null
      })
      .select()
      .single();

    if (error) throw error;
    return { success: true, event: this.formatCalendarEvent(data), isLocal: false };
  },

  async deleteCalendarEvent(eventId, calendarId = null) {
    if (!this.currentUser || !this.client) {
      if (calendarId) throw new Error('Debes iniciar sesión para editar un calendario compartido');
      const events = this.getLocalCalendarEvents().filter(event => event.id !== eventId);
      localStorage.setItem('cronosys_calendar_events', JSON.stringify(events));
      return { success: true, isLocal: true };
    }

    let query = this.client.from('calendar_events').delete().eq('id', eventId);
    query = calendarId
      ? query.eq('calendar_id', calendarId)
      : query.eq('user_id', this.currentUser.id);
    const { error } = await query;
    if (error) throw error;
    return { success: true, isLocal: false };
  },

  async updateCalendarEventExcludedDates(eventId, excludedDates, calendarId = null) {
    if (!this.currentUser || !this.client) {
      if (calendarId) throw new Error('Debes iniciar sesión para editar un calendario compartido');
      const events = this.getLocalCalendarEvents();
      const event = events.find(item => item.id === eventId);
      if (!event) throw new Error('No se encontró el evento');
      event.excludedDates = excludedDates;
      localStorage.setItem('cronosys_calendar_events', JSON.stringify(events));
      return { success: true, isLocal: true };
    }

    let query = this.client
      .from('calendar_events')
      .update({ excluded_dates: excludedDates })
      .eq('id', eventId);
    query = calendarId
      ? query.eq('calendar_id', calendarId)
      : query.eq('user_id', this.currentUser.id);
    const { error } = await query.select('id').single();
    if (error) throw error;
    return { success: true, isLocal: false };
  },

  // ==========================================
  // OPERACIONES DE TAREAS Y ESTUDIO CON RLS
  // ==========================================

  /**
   * Guarda o actualiza una tarea en Supabase / Local
   */
  async saveTask(task) {
    if (!this.currentUser || !this.client) {
      const tasks = this.getLocalTasks();
      const index = tasks.findIndex(t => t.id === task.id);
      if (index >= 0) {
        tasks[index] = task;
      } else {
        tasks.push(task);
      }
      localStorage.setItem('cronosys_tasks', JSON.stringify(tasks));
      return { success: true, task, isLocal: true };
    }

    try {
      const userId = this.currentUser.id;
      const { data, error } = await this.client
        .from('tasks')
        .upsert({
          id: task.id.includes('local') ? undefined : task.id,
          user_id: userId,
          title: task.title,
          category: task.category,
          duration_minutes: task.durationMinutes,
          preferred_days: task.preferredDays,
          time_preference: task.timePreference,
          custom_start_time: task.customStart ? task.customStart + ':00' : null,
          custom_end_time: task.customEnd ? task.customEnd + ':00' : null,
          max_session_minutes: task.maxSessionMinutes,
          rest_between_minutes: task.restBetweenMinutes,
          priority: task.priority,
          status: task.status || 'scheduled',
          week_start: task.weekStart
        })
        .select()
        .single();

      if (error) throw error;
      return { success: true, task: data, isLocal: false };
    } catch (err) {
      console.warn('Fallo en Supabase saveTask, guardando en local:', err);
      const tasks = this.getLocalTasks();
      tasks.push(task);
      localStorage.setItem('cronosys_tasks', JSON.stringify(tasks));
      return { success: true, task, isLocal: true, error: err.message };
    }
  },

  /**
   * Carga la lista de tareas del usuario
   */
  async loadTasks() {
    if (!this.currentUser || !this.client) {
      return { success: true, tasks: this.getLocalTasks(), isLocal: true };
    }

    try {
      const { data, error } = await this.client
        .from('tasks')
        .select('*')
        .eq('user_id', this.currentUser.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formatted = (data || []).map(t => ({
        id: t.id,
        title: t.title,
        category: t.category,
        durationMinutes: t.duration_minutes,
        preferredDays: t.preferred_days,
        timePreference: t.time_preference,
        customStart: t.custom_start_time ? t.custom_start_time.substring(0, 5) : null,
        customEnd: t.custom_end_time ? t.custom_end_time.substring(0, 5) : null,
        maxSessionMinutes: t.max_session_minutes,
        restBetweenMinutes: t.rest_between_minutes,
        priority: t.priority,
        status: t.status,
        weekStart: t.week_start
      }));

      return { success: true, tasks: formatted, isLocal: false };
    } catch (err) {
      console.warn('Error al cargar tareas de Supabase:', err);
      return { success: true, tasks: this.getLocalTasks(), isLocal: true };
    }
  },

  /**
   * Elimina una tarea
   */
  async deleteTask(taskId) {
    if (!this.currentUser || !this.client) {
      let tasks = this.getLocalTasks();
      tasks = tasks.filter(t => t.id !== taskId);
      localStorage.setItem('cronosys_tasks', JSON.stringify(tasks));
      return { success: true };
    }

    try {
      const { error } = await this.client
        .from('tasks')
        .delete()
        .eq('id', taskId)
        .eq('user_id', this.currentUser.id);

      if (error) throw error;
      return { success: true };
    } catch (err) {
      console.error('Error al borrar tarea en Supabase:', err);
      return { success: false, error: err.message };
    }
  },

  /**
   * Utilidad para leer tareas de LocalStorage
   */
  getLocalTasks() {
    const raw = localStorage.getItem('cronosys_tasks');
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch (e) {
      return [];
    }
  },

  // ==========================================
  // CALENDARIOS COMPARTIDOS (CÓDIGO ÚNICO + RLS)
  // ==========================================

  /**
   * Genera un código alfanumérico corto y único (ej. CRONO-7K9P)
   */
  generateJoinCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `CRONO-${suffix}`;
  },

  /**
   * Carga todos los calendarios compartidos en los que participa el usuario
   */
  async loadSharedCalendars() {
    if (!this.currentUser || !this.client) {
      return { success: true, calendars: [] };
    }

    try {
      const userId = this.currentUser.id;
      const { data: calendars, error } = await this.client
        .from('shared_calendars')
        .select('id, owner_id, title, file_name, join_code, created_at')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const list = (calendars || []).map(cal => ({
        id: cal.id,
        ownerId: cal.owner_id,
        title: cal.title,
        fileName: cal.file_name,
        joinCode: cal.join_code,
        isOwner: cal.owner_id === userId,
        createdAt: cal.created_at
      }));

      return { success: true, calendars: list };
    } catch (err) {
      console.warn('Error al cargar calendarios compartidos:', err);
      return { success: false, calendars: [], error: err.message };
    }
  },

  /**
   * Crea un nuevo calendario compartido con código único y registra al creador como owner
   */
  async createSharedCalendar(title, initialBaseBlocks = [], fileName = null) {
    if (!this.currentUser || !this.client) {
      throw new Error('Debes iniciar sesión para crear un calendario compartido');
    }

    let createdCalendar = null;

    // Reintentar hasta encontrar un join_code único si hubiera colisión
    for (let attempt = 0; attempt < 5; attempt++) {
      const joinCode = this.generateJoinCode();
      const { data, error } = await this.client.rpc('create_shared_calendar', {
        p_title: title.trim(),
        p_file_name: fileName,
        p_join_code: joinCode
      });

      if (!error) {
        createdCalendar = Array.isArray(data) ? data[0] : data;
        if (!createdCalendar) {
          throw new Error('Supabase no devolvió el calendario creado');
        }
        break;
      }
      // 23505 = unique_violation en PostgreSQL
      if (error.code !== '23505') {
        throw error;
      }
    }

    if (!createdCalendar) {
      throw new Error('No se pudo generar un código único. Inténtalo de nuevo.');
    }

    // Si se desea copiar el horario base actual al crearlo
    if (Array.isArray(initialBaseBlocks) && initialBaseBlocks.length > 0) {
      await this.saveSharedCalendarBaseBlocks(createdCalendar.id, initialBaseBlocks, fileName);
    }

    return {
      id: createdCalendar.id,
      ownerId: createdCalendar.owner_id,
      title: createdCalendar.title,
      fileName: createdCalendar.file_name,
      joinCode: createdCalendar.join_code,
      isOwner: true,
      createdAt: createdCalendar.created_at
    };
  },

  /**
   * Une al usuario actual a un calendario compartido usando su código único
   */
  async joinSharedCalendarByCode(code) {
    if (!this.currentUser || !this.client) {
      throw new Error('Debes iniciar sesión para unirte a un calendario compartido');
    }

    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Introduce un código de unión válido');
    }

    const { data, error } = await this.client
      .rpc('join_shared_calendar', { p_code: cleanCode });

    if (error) throw error;

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      throw new Error('Código de calendario no válido o no encontrado');
    }

    return {
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      fileName: row.file_name,
      joinCode: row.join_code,
      isOwner: row.owner_id === this.currentUser.id
    };
  },

  async watchSharedCalendar(calendarId, onChange) {
    if (!this.client) {
      throw new Error('Cliente Supabase no disponible');
    }

    await this.stopWatchingSharedCalendar();

    this.sharedCalendarChannel = this.client
      .channel(`shared-calendar-${calendarId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'shared_calendars',
        filter: `id=eq.${calendarId}`
      }, onChange)
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Error en la sincronización del calendario compartido:', error || status);
        }
      });
  },

  async stopWatchingSharedCalendar() {
    const channel = this.sharedCalendarChannel;
    this.sharedCalendarChannel = null;
    if (!channel || !this.client) return;

    const status = await this.client.removeChannel(channel);
    if (status !== 'ok') {
      console.error('No se pudo cerrar el canal del calendario compartido:', status);
    }
  },

  /**
   * Elimina un calendario compartido (si es propietario) o sale de él (si es miembro)
   */
  async leaveOrDeleteSharedCalendar(calendarId, isOwner) {
    if (!this.currentUser || !this.client) {
      throw new Error('Debes iniciar sesión');
    }

    if (isOwner) {
      const { error } = await this.client
        .from('shared_calendars')
        .delete()
        .eq('id', calendarId)
        .eq('owner_id', this.currentUser.id);
      if (error) throw error;
    } else {
      const { error } = await this.client
        .from('shared_calendar_members')
        .delete()
        .eq('calendar_id', calendarId)
        .eq('user_id', this.currentUser.id);
      if (error) throw error;
    }
  },

  /**
   * Carga los bloques base y tareas de un calendario compartido
   */
  async loadSharedCalendarData(calendarId) {
    if (!this.currentUser || !this.client) {
      return { success: false, baseBlocks: [], tasks: [], events: [] };
    }

    try {
      const [blocksRes, tasksRes, eventsRes, membersRes] = await Promise.all([
        this.client
          .from('shared_calendar_blocks')
          .select('*')
          .eq('calendar_id', calendarId)
          .order('start_time', { ascending: true }),
        this.client
          .from('shared_calendar_tasks')
          .select('*')
          .eq('calendar_id', calendarId)
          .order('created_at', { ascending: false }),
        this.client
          .from('calendar_events')
          .select('*')
          .eq('calendar_id', calendarId)
          .order('start_date', { ascending: true }),
        this.client.rpc('get_shared_calendar_member_profiles', {
          p_calendar_id: calendarId
        })
      ]);

      if (blocksRes.error) throw blocksRes.error;
      if (tasksRes.error) throw tasksRes.error;
      if (eventsRes.error) throw eventsRes.error;
      if (membersRes.error) {
        console.warn('No se pudieron cargar los nombres de los miembros compartidos:', membersRes.error);
      }
      const memberNames = new Map((membersRes.data || []).map(member => [
        member.user_id,
        member.display_name
      ]));

      const baseBlocks = (blocksRes.data || [])
        .filter(b => b.block_type === 'base')
        .map(b => ({
          id: b.id,
          day: b.day_of_week,
          startTime: b.start_time.substring(0, 5),
          endTime: b.end_time.substring(0, 5),
          title: b.title,
          type: b.block_type,
          color: b.color,
          notes: b.notes,
          createdBy: b.created_by || null,
          creatorName: b.created_by
            ? memberNames.get(b.created_by) || `Miembro ${b.created_by.slice(0, 6)}`
            : null
        }));

      const tasks = (tasksRes.data || []).map(t => ({
        id: t.id,
        title: t.title,
        createdBy: t.created_by,
        creatorName: memberNames.get(t.created_by) || `Miembro ${t.created_by.slice(0, 6)}`,
        category: t.category,
        durationMinutes: t.duration_minutes,
        preferredDays: t.preferred_days,
        timePreference: t.time_preference,
        customStart: t.custom_start_time ? t.custom_start_time.substring(0, 5) : null,
        customEnd: t.custom_end_time ? t.custom_end_time.substring(0, 5) : null,
        maxSessionMinutes: t.max_session_minutes,
        restBetweenMinutes: t.rest_between_minutes,
        priority: t.priority,
        status: t.status,
        weekStart: t.week_start
      }));
      const events = (eventsRes.data || []).map(event =>
        this.formatCalendarEvent(
          event,
          memberNames.get(event.created_by) || `Miembro ${event.created_by.slice(0, 6)}`
        )
      );

      return { success: true, baseBlocks, tasks, events };
    } catch (err) {
      console.error('Error al cargar datos del calendario compartido:', err);
      return { success: false, baseBlocks: [], tasks: [], events: [], error: err.message };
    }
  },

  /**
   * Reemplaza los bloques base (Excel) de un calendario compartido
   */
  async saveSharedCalendarBaseBlocks(calendarId, blocks, fileName = null) {
    if (!this.currentUser || !this.client) return { success: false };

    const userId = this.currentUser.id;
    await this.client
      .from('shared_calendar_blocks')
      .delete()
      .eq('calendar_id', calendarId)
      .eq('block_type', 'base');

    if (fileName) {
      await this.client
        .from('shared_calendars')
        .update({ file_name: fileName, updated_at: new Date().toISOString() })
        .eq('id', calendarId);
    }

    const toInsert = blocks.map(b => ({
      calendar_id: calendarId,
      created_by: userId,
      day_of_week: b.day,
      start_time: b.startTime + ':00',
      end_time: b.endTime + ':00',
      title: b.title,
      block_type: 'base',
      color: b.color || '#2563eb',
      notes: b.notes || null
    }));

    if (toInsert.length > 0) {
      const { error } = await this.client
        .from('shared_calendar_blocks')
        .insert(toInsert);
      if (error) throw error;
    }

    return { success: true };
  },

  /**
   * Guarda una tarea en un calendario compartido
   */
  async saveSharedCalendarTask(calendarId, task) {
    if (!this.currentUser || !this.client) return { success: false };

    const { data, error } = await this.client
      .from('shared_calendar_tasks')
      .insert({
        calendar_id: calendarId,
        created_by: this.currentUser.id,
        title: task.title,
        category: task.category,
        duration_minutes: task.durationMinutes,
        preferred_days: task.preferredDays,
        time_preference: task.timePreference,
        custom_start_time: task.customStart ? task.customStart + ':00' : null,
        custom_end_time: task.customEnd ? task.customEnd + ':00' : null,
        max_session_minutes: task.maxSessionMinutes,
        rest_between_minutes: task.restBetweenMinutes,
        priority: task.priority,
        status: task.status || 'scheduled',
        week_start: task.weekStart
      })
      .select()
      .single();

    if (error) throw error;
    return { success: true, task: data };
  },

  /**
   * Elimina una tarea de un calendario compartido
   */
  async deleteSharedCalendarTask(calendarId, taskId) {
    if (!this.currentUser || !this.client) return { success: false };
    const { error } = await this.client
      .from('shared_calendar_tasks')
      .delete()
      .eq('id', taskId)
      .eq('calendar_id', calendarId);
    if (error) throw error;
    return { success: true };
  },

  /**
   * Elimina un bloque específico de un calendario compartido
   */
  async deleteSharedCalendarBlock(calendarId, blockId) {
    if (!this.currentUser || !this.client) return { success: false };
    const { error } = await this.client
      .from('shared_calendar_blocks')
      .delete()
      .eq('id', blockId)
      .eq('calendar_id', calendarId);
    if (error) throw error;
    return { success: true };
  }
};

window.SupabaseService = SupabaseService;
