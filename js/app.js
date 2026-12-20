/**
 * Crono-SYS - Orquestador Principal de la Aplicación
 * Conecta ExcelParser (SheetJS), SmartScheduler, CalendarView y SupabaseService
 * Incluye Fase Previa (Landing estilo Outlook) y Panel Login/Signup dividido (estilo GitHub)
 */

const App = {
  sharedCalendarRefreshTimer: null,
  state: {
    scheduleId: null,
    fileName: null,
    baseBlocks: [],    // Bloques del Excel (Horario Base)
    calendarEvents: [], // Eventos puntuales y recurrentes del horario base
    taskBlocks: [],    // Bloques asignados a tareas/estudio
    breakBlocks: [],   // Bloques de descanso calculados
    tasks: [],         // Tareas registradas
    selectedBlock: null,
    currentView: 'landing', // 'landing', 'auth', 'app'
    authMode: 'signup',     // 'signup' o 'login'
    isPreviewMode: false,   // Si es true, no guarda en la nube
    productTourPending: false,
    pendingConfirmationEmail: '',
    sharedCalendars: [],
    activeSharedCalendar: null // null = calendario personal, objeto = calendario compartido
  },

  openEventModal() {
    const dateInput = document.getElementById('eventDate');
    const today = new Date();
    const eventKind = document.getElementById('eventKind');
    const startPreset = document.getElementById('eventStartPreset');
    const recurrenceEndMode = document.getElementById('eventRecurrenceEndMode');
    const endDateInput = document.getElementById('eventEndDate');
    if (dateInput) {
      dateInput.value = CalendarView.formatDate(today);
    }
    if (startPreset) startPreset.value = 'today';
    if (recurrenceEndMode) recurrenceEndMode.value = 'never';
    if (endDateInput) endDateInput.value = '';
    if (eventKind) eventKind.value = 'event';
    document.getElementById('eventRecurrence').value = 'once';
    document.getElementById('eventWeekday').value = String(today.getDay());
    this.updateEventKindVisibility();
    this.openModal('eventModal');
  },

  updateEventKindVisibility() {
    const isPause = document.getElementById('eventKind')?.value === 'pause';
    const recurrenceGroup = document.getElementById('eventRecurrenceGroup');
    const weekdayGroup = document.getElementById('eventWeekdayGroup');
    const timeRow = document.getElementById('eventTimeRow');
    const startTimeInput = document.getElementById('eventStartTime');
    const endTimeInput = document.getElementById('eventEndTime');
    if (recurrenceGroup) recurrenceGroup.hidden = isPause;
    if (weekdayGroup) weekdayGroup.hidden = isPause || document.getElementById('eventRecurrence').value !== 'weekly';
    if (timeRow) timeRow.hidden = isPause;
    if (startTimeInput) startTimeInput.required = !isPause;
    if (endTimeInput) endTimeInput.required = !isPause;
    this.updateEventWeekdayVisibility();
  },

  updateEventWeekdayVisibility() {
    const recurrence = document.getElementById('eventRecurrence').value;
    const isPause = document.getElementById('eventKind')?.value === 'pause';
    document.getElementById('eventWeekdayGroup').hidden = isPause || recurrence !== 'weekly';
    const endGroup = document.getElementById('eventRecurrenceEndGroup');
    if (endGroup) endGroup.hidden = isPause || recurrence === 'once';
    this.updateEventEndDateVisibility();
  },

  updateEventEndDateVisibility() {
    const isPause = document.getElementById('eventKind')?.value === 'pause';
    const isCustom = isPause || (
      document.getElementById('eventRecurrence')?.value !== 'once'
      && document.getElementById('eventRecurrenceEndMode')?.value === 'custom'
    );
    const endDateGroup = document.getElementById('eventEndDateGroup');
    const endDateInput = document.getElementById('eventEndDate');
    const startDateInput = document.getElementById('eventDate');
    const label = document.getElementById('eventEndDateLabel');
    const help = document.getElementById('eventEndDateHelp');
    if (endDateGroup) endDateGroup.hidden = !isCustom;
    if (endDateInput) {
      endDateInput.required = isCustom;
      endDateInput.min = startDateInput?.value || '';
    }
    if (label) label.textContent = isPause ? 'Fecha de fin *' : 'Repetir hasta *';
    if (help) help.textContent = isPause
      ? 'La pausa cubrirá todos los días, incluidas las fechas de inicio y fin.'
      : 'La última repetición se incluirá en esta fecha.';
  },

  updateEventStartDateFromPreset() {
    const preset = document.getElementById('eventStartPreset')?.value;
    const dateInput = document.getElementById('eventDate');
    if (!dateInput || preset === 'custom') return;

    const date = new Date();
    if (preset === 'tomorrow') date.setDate(date.getDate() + 1);
    dateInput.value = CalendarView.formatDate(date);
    this.updateEventWeekdayFromDate();
  },

  updateEventWeekdayFromDate() {
    const dateValue = document.getElementById('eventDate')?.value;
    if (!dateValue) return;
    const [year, month, dayOfMonth] = dateValue.split('-').map(Number);
    document.getElementById('eventWeekday').value = String(new Date(year, month - 1, dayOfMonth).getDay());
    this.updateEventEndDateVisibility();
  },

  async handleEventFormSubmit(e) {
    e.preventDefault();

    const title = document.getElementById('eventTitle').value.trim();
    const startDate = document.getElementById('eventDate').value;
    const isPause = document.getElementById('eventKind').value === 'pause';
    const recurrence = isPause ? 'once' : document.getElementById('eventRecurrence').value;
    const endDate = isPause || (
      recurrence !== 'once'
      && document.getElementById('eventRecurrenceEndMode').value === 'custom'
    )
      ? document.getElementById('eventEndDate').value
      : null;
    const selectedWeekday = Number(document.getElementById('eventWeekday').value);
    const startTime = isPause ? null : document.getElementById('eventStartTime').value;
    const endTime = isPause ? null : document.getElementById('eventEndTime').value;
    const notes = document.getElementById('eventNotes').value.trim();

    if (!title || !startDate || (!isPause && (!startTime || !endTime))) {
      this.showToast(isPause
        ? 'Completa el título y la fecha de inicio de la pausa'
        : 'Completa el título, la fecha y las horas del evento', 'error');
      return;
    }
    if (!['once', 'weekly', 'yearly'].includes(recurrence)) {
      this.showToast('Selecciona una repetición válida', 'error');
      return;
    }
    if (endDate && endDate < startDate) {
      this.showToast('La fecha final debe ser igual o posterior a la fecha de inicio', 'error');
      return;
    }
    if (isPause && !endDate) {
      this.showToast('Selecciona la fecha de fin de la pausa', 'error');
      return;
    }
    if (recurrence === 'weekly' && (!Number.isInteger(selectedWeekday) || selectedWeekday < 0 || selectedWeekday > 6)) {
      this.showToast('Selecciona un día de la semana válido', 'error');
      return;
    }
    if (!isPause && SmartScheduler.timeToMinutes(endTime) <= SmartScheduler.timeToMinutes(startTime)) {
      this.showToast('La hora de fin debe ser posterior a la hora de inicio', 'error');
      return;
    }

    const [year, month, dayOfMonth] = startDate.split('-').map(Number);
    const date = new Date(year, month - 1, dayOfMonth);
    const days = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const event = {
      id: crypto.randomUUID(),
      title,
      startDate,
      endDate,
      recurrence,
      dayOfWeek: recurrence === 'weekly' ? selectedWeekday : date.getDay(),
      day: days[recurrence === 'weekly' ? selectedWeekday : date.getDay()],
      startTime,
      endTime,
      allDay: isPause,
      notes,
      type: 'event',
      createdBy: this.state.activeSharedCalendar ? SupabaseService.currentUser?.id : null,
      creatorName: this.state.activeSharedCalendar
        ? (
          SupabaseService.currentUser?.user_metadata?.full_name ||
          SupabaseService.currentUser?.email?.split('@')[0] ||
          `Miembro ${SupabaseService.currentUser?.id?.slice(0, 6)}`
        )
        : null
    };

    try {
      if (!this.state.isPreviewMode) {
        await SupabaseService.saveCalendarEvent(event, this.state.activeSharedCalendar?.id || null);
      }
      this.state.calendarEvents.push(event);
      this.updateCalendar();
      this.updateStats();
      document.getElementById('eventForm').reset();
      this.closeModal('eventModal');
      this.showToast('Evento guardado en el horario base', 'success');
    } catch (error) {
      console.error('No se pudo guardar el evento:', error);
      this.showToast(`No se pudo guardar el evento: ${error.message}`, 'error');
    }
  },

  startProductTourIfNeeded(force = false) {
    if (this.state.productTourPending || ProductTour.root) return;
    const user = SupabaseService.currentUser;
    if (!force && (
      this.state.isPreviewMode ||
      !user ||
      user.user_metadata?.calendar_tour_completed === true
    )) return;

    this.state.productTourPending = true;
    ProductTour.start(async () => {
      try {
        if (!this.state.isPreviewMode && SupabaseService.currentUser) {
          await SupabaseService.completeCalendarTour();
        }
      } catch (error) {
        console.error('No se pudo guardar la finalización del tutorial:', error);
        this.showToast('No se pudo guardar el tutorial como completado. Puedes volver a intentarlo desde Ayuda.', 'error');
      } finally {
        this.state.productTourPending = false;
      }
    });
  },

  turnstile: {
    siteKey: '0x4AAAAAAGKBPrSRb8JwpJkV',
    widgetId: null,
    token: null,
    readyPromise: null
  },
  chatbotScript: null,

  /**
   * Inicialización de la aplicación
   */
  async init() {
    console.log('Iniciando Crono-SYS...');

    // 1. Inicializar Supabase
    SupabaseService.init();
    this.initTurnstile();
    this.capturePendingJoinCode();

    // 2. Inicializar Calendario estilo Outlook/Teams
    const calendarContainer = document.getElementById('calendarMainContainer');
    CalendarView.init(calendarContainer);
    CalendarView.onWeekChange = () => {
      this.updateCalendarWeekLabel();
      this.reorganizeAllTasks(false);
    };
    this.updateCalendarWeekLabel();

    // 3. Vincular Eventos de la Interfaz
    this.bindEvents();
    this.configureDownloadLinks();

    // 4. Configurar Detector Responsivo en Segundo Plano (Móvil / Ordenador)
    this.initResponsiveDetector();

    // 5. Configurar Estado de Autenticación
    this.setupAuth();

    // 6. Comprobar sesión existente
    const session = await SupabaseService.getSession();
    const confirmedEmail = session?.user?.email_confirmed_at || session?.user?.confirmed_at;
    if (session && session.user && confirmedEmail) {
      this.clearPendingEmailConfirmation();
      // Si el usuario ya está autenticado, va directamente a la app
      await this.loadInitialData();
      this.showView('app', { preview: false });
    } else if (this.restorePendingEmailConfirmation()) {
      this.showView('auth', { mode: 'signup' });
    } else {
      // Si no, muestra la fase previa (Landing Hero)
      this.showView('landing');
    }

    // 7. Actualizar estadísticas iniciales
    this.updateStats();
  },

  /**
   * Detector responsivo en segundo plano que identifica si es móvil u ordenador
   * y adapta los estilos, calendario y controles dinámicamente
   */
  initResponsiveDetector() {
    const updateDeviceClass = () => {
      const isMobile = window.matchMedia('(max-width: 768px)').matches || 
                       ('ontouchstart' in window && window.innerWidth <= 1024);
      if (isMobile) {
        document.body.classList.add('is-mobile-device');
        document.body.classList.remove('is-desktop-device');
      } else {
        document.body.classList.add('is-desktop-device');
        document.body.classList.remove('is-mobile-device');
      }
    };

    updateDeviceClass();
    window.addEventListener('resize', updateDeviceClass, { passive: true });
    window.addEventListener('orientationchange', updateDeviceClass, { passive: true });
  },

  detectOperatingSystem() {
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    const userAgent = navigator.userAgent || '';
    const device = `${platform} ${userAgent}`;

    if (/android/i.test(device)) return 'android';
    if (/windows/i.test(device)) return 'windows';
    if (/iphone|ipad|ipod/i.test(device)) return 'ios';
    if (/macintosh|mac os/i.test(device)) return 'macos';
    if (/linux/i.test(device)) return 'linux';
    return 'unknown';
  },

  configureDownloadLinks() {
    const platform = this.detectOperatingSystem();
    const platformLabels = {
      android: 'Android',
      windows: 'Windows',
      ios: 'iOS',
      macos: 'macOS',
      linux: 'Linux',
      unknown: 'desconocido'
    };
    const status = document.getElementById('downloadPlatformStatus');
    const windowsLink = document.getElementById('downloadWindows');
    const androidLink = document.getElementById('downloadAndroid');

    [
      { link: windowsLink, supportedPlatform: 'windows' },
      { link: androidLink, supportedPlatform: 'android' }
    ].forEach(({ link, supportedPlatform }) => {
      if (!link) return;
      const isSupported = platform === supportedPlatform;
      if (isSupported) {
        link.href = link.dataset.downloadUrl;
        link.removeAttribute('aria-disabled');
        link.removeAttribute('tabindex');
      } else {
        link.removeAttribute('href');
        link.setAttribute('aria-disabled', 'true');
        link.setAttribute('tabindex', '-1');
      }
    });

    if (!status) return;
    if (platform === 'windows') {
      status.textContent = 'Sistema detectado: Windows. El instalador para Windows está disponible.';
    } else if (platform === 'android') {
      status.textContent = 'Sistema detectado: Android. El instalador APK está disponible.';
    } else if (platform === 'unknown') {
      status.textContent = 'No se pudo detectar tu sistema operativo. Las descargas están desactivadas.';
    } else {
      status.textContent = `Sistema detectado: ${platformLabels[platform]}. No hay un instalador compatible para este sistema.`;
    }
  },

  // ==========================================
  // GESTIÓN DE VISTAS (LANDING, AUTH, APP)
  // ==========================================

  /**
   * Cambia de pantalla entre Landing (fase previa), Auth (GitHub style) y App
   */
  showView(viewName, options = {}) {
    if (this.state.pendingConfirmationEmail && viewName !== 'auth') {
      this.showView('auth', { mode: 'signup' });
      return;
    }

    if (new URLSearchParams(window.location.search).has('pwa-app')) {
      document.getElementById('btnNavDownload')?.remove();
      document.getElementById('viewDownload')?.remove();
      document.getElementById('btnAppDownload')?.remove();
    }

    const viewLanding = document.getElementById('viewLanding');
    const viewDownload = document.getElementById('viewDownload');
    const viewAuth = document.getElementById('viewAuth');
    const viewApp = document.getElementById('viewApp');

    if (viewLanding) viewLanding.classList.add('view-hidden');
    if (viewDownload) viewDownload.classList.add('view-hidden');
    if (viewAuth) viewAuth.classList.add('view-hidden');
    if (viewApp) viewApp.classList.add('view-hidden');

    this.state.currentView = viewName;

    if (viewName === 'landing') {
      if (viewLanding) viewLanding.classList.remove('view-hidden');
      window.scrollTo(0, 0);
    } else if (viewName === 'download') {
      if (viewDownload) viewDownload.classList.remove('view-hidden');
      window.scrollTo(0, 0);
    } else if (viewName === 'auth') {
      if (viewAuth) viewAuth.classList.remove('view-hidden');
      this.setAuthMode(options.mode || 'signup');
      window.scrollTo(0, 0);
      const emailInput = document.getElementById('authEmailInput');
      if (emailInput) setTimeout(() => emailInput.focus(), 100);
    } else if (viewName === 'app') {
      if (viewApp) viewApp.classList.remove('view-hidden');
      this.state.isPreviewMode = !!options.preview;
      const appDownloadButton = document.getElementById('btnAppDownload');
      if (appDownloadButton) {
        appDownloadButton.hidden = this.state.isPreviewMode || window.self !== window.top;
      }

      const previewBanner = document.getElementById('previewModeBanner');
      const statSecurity = document.getElementById('statSecurityText');
      const authText = document.getElementById('authStatusText');

      if (this.state.isPreviewMode) {
        if (previewBanner) previewBanner.style.display = 'flex';
        if (statSecurity) statSecurity.textContent = 'Modo Vista Previa';
        if (authText) authText.textContent = 'Vista Previa';
      } else {
        if (previewBanner) previewBanner.style.display = 'none';
        if (statSecurity) {
          statSecurity.textContent = SupabaseService.currentUser ? 'Ha iniciado sesión' : 'No ha iniciado sesión';
        }
        if (authText) {
          authText.textContent = SupabaseService.currentUser ? SupabaseService.currentUser.email.split('@')[0] : 'Modo Local';
        }
      }

      // Re-dibujar el calendario para recalcular dimensiones correctamente
      setTimeout(() => {
        this.updateCalendar();
        CalendarView.setupAutoScroll();
        this.startProductTourIfNeeded();
      }, 50);

      window.scrollTo(0, 0);
    }
    this.updateChatbotVisibility();
  },

  updateChatbotVisibility() {
    const user = SupabaseService.currentUser;
    const isAuthenticated = Boolean(
      user && (user.email_confirmed_at || user.confirmed_at)
    );
    const shouldShowChatbot = Boolean(
      isAuthenticated && this.state.currentView === 'app' && !this.state.isPreviewMode
    );
    document.body.classList.toggle('chatbot-visible', shouldShowChatbot);

    if (!shouldShowChatbot || this.chatbotScript) return;

    const script = document.createElement('script');
    script.src = 'https://cdn.jotfor.ms/agent/embedjs/01a235eb268870008aaf7ef0f6208eb7dee4/embed.js';
    script.async = true;
    script.addEventListener('error', () => {
      this.chatbotScript = null;
      console.error('No se pudo cargar el chatbot de Jotform.');
    });
    this.chatbotScript = script;
    document.body.appendChild(script);
  },

  /**
   * Alterna entre modo 'signup' y 'login' en la pantalla dividida (Captura 2)
   */
  setAuthMode(mode) {
    this.state.authMode = mode;

    const leftHeadline = document.getElementById('authLeftHeadline');
    const cardHeadline = document.getElementById('authCardHeadline');
    const groupConfirm = document.getElementById('groupConfirmPassword');
    const inputConfirm = document.getElementById('authConfirmPasswordInput');
    const passwordHelper = document.getElementById('authPasswordHelper');
    const submitBtn = document.getElementById('btnAuthFormSubmit');
    const googleButtonText = document.getElementById('authGoogleButtonText');
    const githubButtonText = document.getElementById('authGitHubButtonText');
    const promptText = document.getElementById('authSwitchPromptText');
    const actionLink = document.getElementById('authSwitchActionLink');
    const mismatchError = document.getElementById('passwordMismatchError');
    const confirmationPanel = document.getElementById('authEmailConfirmation');
    const authForm = document.getElementById('authMainForm');
    const authBackLink = document.getElementById('btnAuthBackToLanding');

    if (this.state.pendingConfirmationEmail) {
      this.showEmailConfirmation(this.state.pendingConfirmationEmail);
      return;
    }

    if (mismatchError) mismatchError.style.display = 'none';
    if (confirmationPanel) confirmationPanel.classList.add('view-hidden');
    if (authForm) authForm.classList.remove('view-hidden');
    const switchBar = document.querySelector('.auth-top-switch-bar');
    if (switchBar) switchBar.classList.remove('view-hidden');
    if (authBackLink) authBackLink.classList.remove('view-hidden');
    this.resetTurnstile();

    if (mode === 'signup') {
      if (leftHeadline) leftHeadline.textContent = 'Crea tu cuenta gratuita';
      if (cardHeadline) cardHeadline.textContent = 'Crear cuenta en Crono-SYS';
      if (groupConfirm) groupConfirm.style.display = 'block';
      if (inputConfirm) inputConfirm.setAttribute('required', 'required');
      if (passwordHelper) passwordHelper.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      if (submitBtn) submitBtn.textContent = 'Crear Cuenta';
      if (googleButtonText) googleButtonText.textContent = 'Registrarse con Google';
      if (githubButtonText) githubButtonText.textContent = 'Registrarse con GitHub';
      if (promptText) promptText.textContent = '¿Ya tienes una cuenta?';
      if (actionLink) actionLink.innerHTML = 'Iniciar sesión &rarr;';
    } else {
      if (leftHeadline) leftHeadline.textContent = 'Bienvenido de nuevo a Crono-SYS';
      if (cardHeadline) cardHeadline.textContent = 'Iniciar sesión en Crono-SYS';
      if (groupConfirm) groupConfirm.style.display = 'none';
      if (inputConfirm) inputConfirm.removeAttribute('required');
      if (passwordHelper) passwordHelper.textContent = '';
      if (submitBtn) submitBtn.textContent = 'Iniciar Sesión';
      if (googleButtonText) googleButtonText.textContent = 'Iniciar sesión con Google';
      if (githubButtonText) githubButtonText.textContent = 'Iniciar sesión con GitHub';
      if (promptText) promptText.textContent = '¿No tienes una cuenta?';
      if (actionLink) actionLink.innerHTML = 'Regístrate gratis &rarr;';
    }
  },

  showEmailConfirmation(email) {
    this.state.pendingConfirmationEmail = email;
    sessionStorage.setItem('cronosys_pending_confirmation_email', email);

    const authForm = document.getElementById('authMainForm');
    const confirmationPanel = document.getElementById('authEmailConfirmation');
    const confirmationEmail = document.getElementById('authConfirmationEmail');
    const switchBar = document.querySelector('.auth-top-switch-bar');
    const cardHeadline = document.getElementById('authCardHeadline');
    const authBackLink = document.getElementById('btnAuthBackToLanding');

    if (authForm) authForm.classList.add('view-hidden');
    if (confirmationPanel) confirmationPanel.classList.remove('view-hidden');
    if (confirmationEmail) confirmationEmail.textContent = email;
    if (switchBar) switchBar.classList.add('view-hidden');
    if (authBackLink) authBackLink.classList.add('view-hidden');
    if (cardHeadline) cardHeadline.textContent = 'Verificación pendiente';

    this.resetTurnstile();
  },

  restorePendingEmailConfirmation() {
    const email = sessionStorage.getItem('cronosys_pending_confirmation_email');
    if (!email) return false;
    this.state.pendingConfirmationEmail = email;
    return true;
  },

  clearPendingEmailConfirmation() {
    this.state.pendingConfirmationEmail = '';
    sessionStorage.removeItem('cronosys_pending_confirmation_email');
  },

  // ==========================================
  // VINCULACIÓN DE EVENTOS
  // ==========================================

  bindEvents() {
    // --- NAVEGACIÓN DESDE LA LANDING (CAPTURA 1) ---
    const btnHeroLogin = document.getElementById('btnHeroLogin');
    const btnNavLogin = document.getElementById('btnNavLogin');
    if (btnHeroLogin) btnHeroLogin.addEventListener('click', () => this.showView('auth', { mode: 'login' }));
    if (btnNavLogin) btnNavLogin.addEventListener('click', () => this.showView('auth', { mode: 'login' }));

    const btnNavDownload = document.getElementById('btnNavDownload');
    if (btnNavDownload) btnNavDownload.addEventListener('click', () => this.showView('download'));

    const btnAppDownload = document.getElementById('btnAppDownload');
    if (btnAppDownload) btnAppDownload.addEventListener('click', () => this.showView('download'));

    ['downloadWindows', 'downloadAndroid'].forEach((id) => {
      const link = document.getElementById(id);
      if (link) {
        link.addEventListener('click', (event) => {
          if (link.getAttribute('aria-disabled') === 'true') event.preventDefault();
        });
      }
    });

    const btnBackToLanding = document.getElementById('btnBackToLanding');
    if (btnBackToLanding) {
      btnBackToLanding.addEventListener('click', (e) => {
        e.preventDefault();
        const user = SupabaseService.currentUser;
        const isAuthenticated = Boolean(
          user && (user.email_confirmed_at || user.confirmed_at)
        );
        this.showView(isAuthenticated ? 'app' : 'landing', { preview: false });
      });
    }

    const downloadAnimationToggle = document.getElementById('btnToggleDownloadAnimation');
    if (downloadAnimationToggle) {
      downloadAnimationToggle.addEventListener('click', () => {
        const downloadPage = document.getElementById('viewDownload');
        if (!downloadPage) return;
        const isPaused = downloadPage.classList.toggle('is-animation-paused');
        downloadAnimationToggle.setAttribute('aria-pressed', String(isPaused));
        const toggleIcon = document.getElementById('downloadAnimationToggleIcon');
        const toggleText = document.getElementById('downloadAnimationToggleText');
        if (toggleIcon) toggleIcon.textContent = isPaused ? '▶' : 'Ⅱ';
        if (toggleText) toggleText.textContent = isPaused ? 'Reanudar animación' : 'Pausar animación';
      });
    }

    const btnHeroSignup = document.getElementById('btnHeroSignup');
    const btnNavSignup = document.getElementById('btnNavSignup');
    if (btnHeroSignup) btnHeroSignup.addEventListener('click', () => this.showView('auth', { mode: 'signup' }));
    if (btnNavSignup) btnNavSignup.addEventListener('click', () => this.showView('auth', { mode: 'signup' }));

    // "Probar gratis" -> Preview interactiva que NO guarda
    const btnHeroPreview = document.getElementById('btnHeroPreview');
    const btnNavPreview = document.getElementById('btnNavPreview');
    if (btnHeroPreview) btnHeroPreview.addEventListener('click', () => this.showView('app', { preview: true }));
    if (btnNavPreview) btnNavPreview.addEventListener('click', () => this.showView('app', { preview: true }));

    const btnLandingTemplate = document.getElementById('btnLandingDownloadTemplate');
    if (btnLandingTemplate) {
      btnLandingTemplate.addEventListener('click', (e) => {
        e.preventDefault();
        ExcelParser.downloadTemplate();
      });
    }

    const landingLogo = document.getElementById('landingLogoLink');
    if (landingLogo) {
      landingLogo.addEventListener('click', (e) => {
        e.preventDefault();
        this.showView('landing');
      });
    }

    // --- NAVEGACIÓN DESDE EL PANEL DE LOGIN / SIGNUP (CAPTURA 2) ---
    const switchLink = document.getElementById('authSwitchActionLink');
    if (switchLink) {
      switchLink.addEventListener('click', (e) => {
        e.preventDefault();
        this.setAuthMode(this.state.authMode === 'signup' ? 'login' : 'signup');
      });
    }

    const btnAuthBack = document.getElementById('btnAuthBackToLanding');
    if (btnAuthBack) {
      btnAuthBack.addEventListener('click', (e) => {
        e.preventDefault();
        this.showView('landing');
      });
    }

    const authBrandHome = document.getElementById('authBrandHomeLink');
    if (authBrandHome) {
      authBrandHome.addEventListener('click', (e) => {
        e.preventDefault();
        this.showView('landing');
      });
    }

    // Envío del formulario principal de Auth (Login / Signup)
    const authForm = document.getElementById('authMainForm');
    if (authForm) {
      authForm.addEventListener('submit', (e) => this.handleMainAuthSubmit(e));
    }

    const googleButton = document.getElementById('btnAuthGoogle');
    if (googleButton) {
      googleButton.addEventListener('click', async () => {
        if (this.state.pendingConfirmationEmail) {
          this.showToast('Verifica tu correo antes de iniciar sesión', 'error');
          return;
        }

        googleButton.disabled = true;
        try {
          await SupabaseService.signInWithGoogle();
        } catch (err) {
          googleButton.disabled = false;
          this.showToast(err.message, 'error');
        }
      });
    }

    const githubButton = document.getElementById('btnAuthGitHub');
    if (githubButton) {
      githubButton.addEventListener('click', async () => {
        if (this.state.pendingConfirmationEmail) {
          this.showToast('Verifica tu correo antes de iniciar sesión', 'error');
          return;
        }

        githubButton.disabled = true;
        try {
          await SupabaseService.signInWithGitHub();
        } catch (err) {
          githubButton.disabled = false;
          this.showToast(err.message, 'error');
        }
      });
    }

    const resendConfirmation = document.getElementById('btnResendConfirmation');
    if (resendConfirmation) {
      resendConfirmation.addEventListener('click', async () => {
        const email = this.state.pendingConfirmationEmail;
        if (!email) return;

        resendConfirmation.disabled = true;
        resendConfirmation.textContent = 'Enviando...';
        try {
          await SupabaseService.resendConfirmation(email);
          this.showToast('Correo de verificación reenviado', 'success');
        } catch (err) {
          this.showToast(err.message, 'error');
        } finally {
          resendConfirmation.disabled = false;
          resendConfirmation.textContent = 'Reenviar correo';
        }
      });
    }

    // --- NAVEGACIÓN DESDE EL BANNER DE VISTA PREVIA ---
    const btnExitPreview = document.getElementById('btnExitPreviewMode');
    if (btnExitPreview) {
      btnExitPreview.addEventListener('click', () => this.showView('landing'));
    }

    const btnSavePreview = document.getElementById('btnSaveFromPreview');
    if (btnSavePreview) {
      btnSavePreview.addEventListener('click', () => this.showView('auth', { mode: 'signup' }));
    }

    // --- ACCIONES DENTRO DEL HORARIO Y TAREAS ---
    const btnModalDownload = document.getElementById('btnModalDownloadTemplate');
    if (btnModalDownload) {
      btnModalDownload.addEventListener('click', () => ExcelParser.downloadTemplate());
    }

    const btnOpenUpload = document.getElementById('btnOpenUploadModal');
    if (btnOpenUpload) {
      btnOpenUpload.addEventListener('click', () => this.openModal('uploadModal'));
    }

    const btnOpenTask = document.getElementById('btnOpenTaskModal');
    if (btnOpenTask) {
      btnOpenTask.addEventListener('click', () => {
        this.closeAddMenu();
        this.openModal('taskModal');
      });
    }

    const addMenuToggle = document.getElementById('btnOpenAddMenu');
    const addMenu = document.getElementById('addMenu');
    if (addMenuToggle && addMenu) {
      addMenuToggle.addEventListener('click', () => {
        const isOpen = !addMenu.hidden;
        addMenu.hidden = isOpen;
        addMenuToggle.setAttribute('aria-expanded', String(!isOpen));
      });
      document.addEventListener('click', (event) => {
        if (!addMenu.contains(event.target) && !addMenuToggle.contains(event.target)) {
          this.closeAddMenu();
        }
      });
      addMenuToggle.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' && addMenu.hidden) {
          event.preventDefault();
          addMenu.hidden = false;
          addMenuToggle.setAttribute('aria-expanded', 'true');
          addMenu.querySelector('[role="menuitem"]')?.focus();
        }
      });
    }

    const btnStartProductTour = document.getElementById('btnStartProductTour');
    if (btnStartProductTour) {
      btnStartProductTour.addEventListener('click', () => this.startProductTourIfNeeded(true));
    }

    const btnQuickAdd = document.getElementById('btnQuickAddTask');
    if (btnQuickAdd) {
      btnQuickAdd.addEventListener('click', () => this.openModal('taskModal'));
    }

    const btnEmptyAdd = document.getElementById('btnEmptyStateAdd');
    if (btnEmptyAdd) {
      btnEmptyAdd.addEventListener('click', () => this.openModal('taskModal'));
    }

    // --- PANEL DE USUARIO ESTILO OUTLOOK (CAPTURA 3) ---
    const btnProfileAvatar = document.getElementById('btnMsProfileAvatar');
    const msFlyout = document.getElementById('msAccountFlyout');

    if (btnProfileAvatar && msFlyout) {
      btnProfileAvatar.addEventListener('click', (e) => {
        e.stopPropagation();
        msFlyout.classList.toggle('active');
      });

      // Cerrar al hacer clic fuera
      document.addEventListener('click', (e) => {
        if (!msFlyout.contains(e.target) && e.target !== btnProfileAvatar) {
          msFlyout.classList.remove('active');
        }
      });
    }

    // Cerrar sesión desde el panel Outlook
    const btnFlyoutSignOut = document.getElementById('btnFlyoutSignOut');
    if (btnFlyoutSignOut) {
      btnFlyoutSignOut.addEventListener('click', async () => {
        try {
          await SupabaseService.signOut();
          if (msFlyout) msFlyout.classList.remove('active');
          this.showToast('Sesión cerrada', 'info');
          this.showView('landing');
        } catch (err) {
          this.showToast(err.message, 'error');
        }
      });
    }

    // Iniciar sesión con otra cuenta
    const btnSwitchAccount = document.getElementById('btnFlyoutSwitchAccount');
    if (btnSwitchAccount) {
      btnSwitchAccount.addEventListener('click', async () => {
        try {
          await SupabaseService.signOut();
          if (msFlyout) msFlyout.classList.remove('active');
          this.showView('auth', { mode: 'login' });
        } catch (err) {
          this.showToast(err.message, 'error');
        }
      });
    }

    // Abrir modal de Cambiar Contraseña
    const btnOpenPassword = document.getElementById('btnOpenChangePassword');
    if (btnOpenPassword) {
      btnOpenPassword.addEventListener('click', (e) => {
        e.preventDefault();
        if (msFlyout) msFlyout.classList.remove('active');
        this.openModal('modalChangePassword');
      });
    }

    // Abrir modal de Cambiar Email
    const btnOpenEmail = document.getElementById('btnOpenChangeEmail');
    if (btnOpenEmail) {
      btnOpenEmail.addEventListener('click', (e) => {
        e.preventDefault();
        if (msFlyout) msFlyout.classList.remove('active');
        this.openModal('modalChangeEmail');
      });
    }

    // Abrir modal de Eliminar Cuenta
    const btnOpenDeleteAcc = document.getElementById('btnOpenDeleteAccount');
    if (btnOpenDeleteAcc) {
      btnOpenDeleteAcc.addEventListener('click', (e) => {
        e.preventDefault();
        if (msFlyout) msFlyout.classList.remove('active');
        this.openModal('modalDeleteAccount');
      });
    }

    // Formulario de Cambiar Contraseña
    const formPassword = document.getElementById('formChangePassword');
    if (formPassword) {
      formPassword.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p1 = document.getElementById('inputNewPassword').value;
        const p2 = document.getElementById('inputConfirmNewPassword').value;
        const err = document.getElementById('changePasswordError');

        if (p1 !== p2) {
          if (err) err.style.display = 'block';
          this.showToast('Las contraseñas no coinciden', 'error');
          return;
        }

        if (err) err.style.display = 'none';

        try {
          this.showToast('Actualizando contraseña...', 'info');
          await SupabaseService.updatePassword(p1);
          this.closeModal('modalChangePassword');
          formPassword.reset();
          this.showToast('Contraseña actualizada con éxito', 'success');
        } catch (error) {
          this.showToast(error.message, 'error');
        }
      });
    }

    // Formulario de Cambiar Email
    const formEmail = document.getElementById('formChangeEmail');
    if (formEmail) {
      formEmail.addEventListener('submit', async (e) => {
        e.preventDefault();
        const newEmail = document.getElementById('inputNewEmail').value.trim();
        if (!newEmail) return;

        try {
          this.showToast('Enviando solicitud...', 'info');
          await SupabaseService.updateEmail(newEmail);
          this.closeModal('modalChangeEmail');
          formEmail.reset();
          this.showToast('Correo actualizado. Revisa tu bandeja de entrada si requiere confirmación.', 'success');
        } catch (error) {
          this.showToast(error.message, 'error');
        }
      });
    }

    // Confirmación de Eliminar Cuenta
    const btnConfirmDelete = document.getElementById('btnConfirmDeleteAccount');
    if (btnConfirmDelete) {
      btnConfirmDelete.addEventListener('click', async () => {
        try {
          this.showToast('Eliminando cuenta y datos...', 'info');
          await SupabaseService.deleteAccount();
          this.state.baseBlocks = [];
          this.state.calendarEvents = [];
          this.state.taskBlocks = [];
          this.state.breakBlocks = [];
          this.state.tasks = [];
          this.closeModal('modalDeleteAccount');
          this.showToast('Tu cuenta y datos han sido eliminados', 'info');
          this.showView('landing');
        } catch (error) {
          this.showToast(error.message, 'error');
        }
      });
    }

    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.getAttribute('data-close');
        this.closeModal(modalId);
      });
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          overlay.classList.remove('active');
        }
      });
    });

    this.setupDropzone();

    const taskForm = document.getElementById('taskForm');
    if (taskForm) {
      taskForm.addEventListener('submit', (e) => this.handleTaskFormSubmit(e));
    }

    const btnOpenEventModal = document.getElementById('btnOpenEventModal');
    if (btnOpenEventModal) {
      btnOpenEventModal.addEventListener('click', () => {
        this.closeAddMenu();
        this.openEventModal();
      });
    }

    const eventForm = document.getElementById('eventForm');
    if (eventForm) {
      eventForm.addEventListener('submit', (e) => this.handleEventFormSubmit(e));
    }
    const eventOccurrencePauseForm = document.getElementById('eventOccurrencePauseForm');
    if (eventOccurrencePauseForm) {
      eventOccurrencePauseForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.updateEventOccurrencePause(
          document.getElementById('eventOccurrencePauseDate').value,
          true
        );
      });
    }
    const eventOccurrencePauseList = document.getElementById('eventOccurrencePauseList');
    if (eventOccurrencePauseList) {
      eventOccurrencePauseList.addEventListener('click', (e) => {
        const button = e.target.closest('[data-remove-event-pause]');
        if (button) this.updateEventOccurrencePause(button.dataset.removeEventPause, false);
      });
    }
    const eventDate = document.getElementById('eventDate');
    const eventKind = document.getElementById('eventKind');
    const eventRecurrence = document.getElementById('eventRecurrence');
    const eventWeekday = document.getElementById('eventWeekday');
    if (eventDate && eventWeekday) {
      eventDate.addEventListener('change', () => {
        const preset = document.getElementById('eventStartPreset');
        if (preset) preset.value = 'custom';
        this.updateEventWeekdayFromDate();
      });
    }
    const eventStartPreset = document.getElementById('eventStartPreset');
    if (eventStartPreset) {
      eventStartPreset.addEventListener('change', () => this.updateEventStartDateFromPreset());
    }
    if (eventRecurrence) {
      eventRecurrence.addEventListener('change', () => this.updateEventWeekdayVisibility());
    }
    if (eventKind) {
      eventKind.addEventListener('change', () => this.updateEventKindVisibility());
    }
    const eventRecurrenceEndMode = document.getElementById('eventRecurrenceEndMode');
    if (eventRecurrenceEndMode) {
      eventRecurrenceEndMode.addEventListener('change', () => this.updateEventEndDateVisibility());
    }

    ['taskDurationHours', 'taskDurationMinutes', 'taskStartTime'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.addEventListener('input', () => this.updateTaskEndTimePreview());
    });
    this.populateTaskDayOptions();
    this.updateTaskEndTimePreview();

    const btnViewAll = document.getElementById('btnViewAllWeek');
    const btnViewWork = document.getElementById('btnViewWorkdays');

    if (btnViewAll && btnViewWork) {
      btnViewAll.addEventListener('click', () => {
        btnViewAll.classList.add('active');
        btnViewWork.classList.remove('active');
        CalendarView.toggleWorkdaysOnly(false);
      });

      btnViewWork.addEventListener('click', () => {
        btnViewWork.classList.add('active');
        btnViewAll.classList.remove('active');
        CalendarView.toggleWorkdaysOnly(true);
      });
    }

    const btnPreviousWeek = document.getElementById('btnPreviousWeek');
    const btnNextWeek = document.getElementById('btnNextWeek');
    const btnCurrentWeek = document.getElementById('btnCurrentWeek');
    if (btnPreviousWeek) btnPreviousWeek.addEventListener('click', () => CalendarView.changeWeek(-1));
    if (btnNextWeek) btnNextWeek.addEventListener('click', () => CalendarView.changeWeek(1));
    if (btnCurrentWeek) btnCurrentWeek.addEventListener('click', () => CalendarView.goToCurrentWeek());

    const btnOptimize = document.getElementById('btnAutoOptimizeAll');
    if (btnOptimize) {
      btnOptimize.addEventListener('click', () => this.reorganizeAllTasks());
    }

    const btnClear = document.getElementById('btnClearCalendar');
    if (btnClear) {
      btnClear.addEventListener('click', () => this.clearScheduledTasks());
    }

    const btnDeleteBlock = document.getElementById('btnDeleteBlock');
    if (btnDeleteBlock) {
      btnDeleteBlock.addEventListener('click', () => this.deleteSelectedBlock());
    }

    // --- CALENDARIOS COMPARTIDOS ---
    const btnOpenShared = document.getElementById('btnOpenSharedCalendarsModal');
    if (btnOpenShared) {
      btnOpenShared.addEventListener('click', () => this.openSharedCalendarsModal());
    }

    const calendarSelector = document.getElementById('calendarSelector');
    if (calendarSelector) {
      calendarSelector.addEventListener('change', (e) => {
        this.switchCalendar(e.target.value);
      });
    }

    const activeJoinBadge = document.getElementById('activeJoinCodeBadge');
    if (activeJoinBadge) {
      activeJoinBadge.addEventListener('click', () => {
        if (this.state.activeSharedCalendar?.joinCode) {
          this.copyTextToClipboard(
            this.state.activeSharedCalendar.joinCode,
            `Código copiado: ${this.state.activeSharedCalendar.joinCode}`
          );
        }
      });
    }

    const formCreateShared = document.getElementById('formCreateSharedCalendar');
    if (formCreateShared) {
      formCreateShared.addEventListener('submit', (e) => this.handleCreateSharedCalendar(e));
    }

    const formJoinShared = document.getElementById('formJoinSharedCalendar');
    if (formJoinShared) {
      formJoinShared.addEventListener('submit', (e) => this.handleJoinSharedCalendar(e));
    }

    // Botón de Cerrar Sesión
    const btnSignOut = document.getElementById('btnSignOut');
    if (btnSignOut) {
      btnSignOut.addEventListener('click', async () => {
        try {
          await SupabaseService.signOut();
          this.closeModal('authModal');
          this.showToast('Sesión cerrada correctamente', 'info');
          this.showView('landing');
        } catch (err) {
          this.showToast(err.message, 'error');
        }
      });
    }
  },

  // ==========================================
  // MANEJO DEL FORMULARIO PRINCIPAL DE AUTH
  // ==========================================

  initTurnstile() {
    this.turnstile.readyPromise = new Promise((resolve) => {
      const waitForTurnstile = () => {
        if (window.turnstile && typeof window.turnstile.render === 'function') {
          resolve();
          return;
        }
        window.setTimeout(waitForTurnstile, 100);
      };
      waitForTurnstile();
    });
  },

  async renderTurnstile() {
    const container = document.getElementById('turnstileWidget');
    if (!container) return;

    await this.turnstile.readyPromise;
    if (this.turnstile.widgetId !== null) return;

    this.turnstile.widgetId = window.turnstile.render(container, {
      sitekey: this.turnstile.siteKey,
      action: 'authenticate',
      execution: 'render',
      appearance: 'always',
      theme: 'light',
      size: 'normal',
      callback: (token) => {
        this.turnstile.token = token;
        this.setTurnstileError('');
        const submitBtn = document.getElementById('btnAuthFormSubmit');
        if (submitBtn) submitBtn.disabled = false;
      },
      'expired-callback': () => {
        this.turnstile.token = null;
        this.setTurnstileError('La verificación ha caducado. Completa el desafío de nuevo.');
        const submitBtn = document.getElementById('btnAuthFormSubmit');
        if (submitBtn) submitBtn.disabled = true;
      },
      'error-callback': () => {
        this.turnstile.token = null;
        this.setTurnstileError('No se pudo cargar la verificación. Recarga la página e inténtalo de nuevo.');
        const submitBtn = document.getElementById('btnAuthFormSubmit');
        if (submitBtn) submitBtn.disabled = true;
      }
    });
  },

  resetTurnstile() {
    this.turnstile.token = null;
    this.setTurnstileError('');
    const submitBtn = document.getElementById('btnAuthFormSubmit');
    if (submitBtn) submitBtn.disabled = true;
    if (this.turnstile.widgetId !== null && window.turnstile) {
      window.turnstile.reset(this.turnstile.widgetId);
    } else {
      this.renderTurnstile().catch((error) => {
        console.error('No se pudo inicializar Turnstile:', error);
      });
    }
  },

  setTurnstileError(message) {
    const errorElement = document.getElementById('turnstileError');
    if (errorElement) errorElement.textContent = message;
  },

  async handleMainAuthSubmit(e) {
    e.preventDefault();

    if (this.state.pendingConfirmationEmail) {
      this.showEmailConfirmation(this.state.pendingConfirmationEmail);
      this.showToast('Verifica tu correo antes de iniciar sesión', 'error');
      return;
    }

    const emailInput = document.getElementById('authEmailInput');
    const passwordInput = document.getElementById('authPasswordInput');
    const confirmInput = document.getElementById('authConfirmPasswordInput');
    const mismatchError = document.getElementById('passwordMismatchError');

    const email = emailInput ? emailInput.value.trim() : '';
    const password = passwordInput ? passwordInput.value : '';

    if (!email || !password) {
      this.showToast('Por favor completa todos los campos requeridos', 'error');
      return;
    }

    if (!this.turnstile.token) {
      this.setTurnstileError('Completa la verificación de seguridad para continuar.');
      this.showToast('Completa la verificación de seguridad', 'error');
      return;
    }

    // Modo SIGNUP: Validar que las contraseñas coincidan obligatoriamente
    if (this.state.authMode === 'signup') {
      const confirmPassword = confirmInput ? confirmInput.value : '';

      if (password !== confirmPassword) {
        if (mismatchError) mismatchError.style.display = 'block';
        if (confirmInput) confirmInput.focus();
        this.showToast('Las contraseñas no coinciden', 'error');
        return;
      }

      if (mismatchError) mismatchError.style.display = 'none';

      try {
        this.showToast('Creando tu cuenta...', 'info');
        const result = await SupabaseService.signUp(email, password, '', this.turnstile.token);
        const user = result?.user || null;
        const isConfirmed = !!(
          result?.session &&
          user &&
          (user.email_confirmed_at || user.confirmed_at)
        );

        if (!isConfirmed) {
          this.showToast('Revisa tu correo para confirmar la cuenta', 'info');
          this.showEmailConfirmation(email);
          return;
        }

        this.showToast('Cuenta creada con éxito', 'success');
        await this.loadInitialData();
        this.showView('app', { preview: false });
      } catch (err) {
        this.showToast(err.message, 'error');
        this.resetTurnstile();
      }
    } else {
      // Modo LOGIN
      try {
        this.showToast('Iniciando sesión...', 'info');
        await SupabaseService.signIn(email, password, this.turnstile.token);
        this.showToast('Sesión iniciada correctamente', 'success');

        await this.loadInitialData();
        this.showView('app', { preview: false });
      } catch (err) {
        this.showToast(err.message, 'error');
        this.resetTurnstile();
      }
    }
  },

  /**
   * Configura la zona de arrastrar y soltar archivos Excel
   */
  setupDropzone() {
    const dropzone = document.getElementById('dropzoneExcel');
    const fileInput = document.getElementById('excelFileInput');
    const btnSelect = document.getElementById('btnSelectExcelFile');

    if (!dropzone || !fileInput) return;

    if (btnSelect) {
      btnSelect.addEventListener('click', () => fileInput.click());
    }

    dropzone.addEventListener('click', (e) => {
      if (e.target !== btnSelect) fileInput.click();
    });

    ['dragenter', 'dragover'].forEach(eventName => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach(eventName => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files && files.length > 0) {
        this.processExcelFile(files[0]);
      }
    });

    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files.length > 0) {
        this.processExcelFile(fileInput.files[0]);
        fileInput.value = ''; // Reset
      }
    });
  },

  /**
   * Procesa el archivo Excel cargado y valida estrictamente el formato
   */
  async processExcelFile(file) {
    this.showToast('Analizando archivo Excel con SheetJS...', 'info');

    const result = await ExcelParser.parseExcelFile(file);

    // Requisito estricto: si no cumple el formato, dar mensaje "formato no valido"
    if (!result.valid) {
      this.showToast(result.error || 'formato no valido', 'error');
      return;
    }

    // Formato válido: guardar bloques base en memoria
    this.state.fileName = result.fileName;
    this.state.baseBlocks = result.blocks;

    // Solo guardar de forma permanente si NO estamos en vista previa
    if (!this.state.isPreviewMode) {
      if (this.state.activeSharedCalendar) {
        await SupabaseService.saveSharedCalendarBaseBlocks(
          this.state.activeSharedCalendar.id,
          result.blocks,
          result.fileName
        );
        this.state.activeSharedCalendar.fileName = result.fileName;
      } else {
        const saveRes = await SupabaseService.saveSchedule(
          'Horario Base Semanal',
          result.fileName,
          result.blocks
        );

        if (saveRes.schedule && saveRes.schedule.id) {
          this.state.scheduleId = saveRes.schedule.id;
        }
      }
    }

    // Actualizar nombre de archivo en la interfaz
    const badge = document.getElementById('scheduleFileBadge');
    if (badge) {
      badge.textContent = result.fileName;
      badge.style.background = '#dcfce7';
      badge.style.color = '#15803d';
    }

    // Reorganizar las tareas existentes si las hubiera con el nuevo horario base
    if (this.state.tasks.length > 0) {
      this.reorganizeAllTasks(false);
    } else {
      this.updateCalendar();
    }

    this.closeModal('uploadModal');
    this.showToast(`Horario importado con éxito (${result.blocks.length} bloques).`, 'success');
  },

  /**
   * Maneja el formulario para añadir una nueva tarea / estudio
   */
  async handleTaskFormSubmit(e) {
    e.preventDefault();

    const title = document.getElementById('taskTitle').value.trim();
    if (!title) {
      this.showToast('Por favor introduce un título', 'error');
      return;
    }

    const category = document.getElementById('taskCategory').value;
    const priority = document.getElementById('taskPriority').value;
    const hours = parseInt(document.getElementById('taskDurationHours').value, 10) || 0;
    const minutes = parseInt(document.getElementById('taskDurationMinutes').value, 10) || 0;
    const totalMinutes = hours * 60 + minutes;

    if (totalMinutes <= 0) {
      this.showToast('El tiempo total debe ser mayor a 0 minutos', 'error');
      return;
    }

    const day = document.getElementById('taskDay').value;
    const customStart = document.getElementById('taskStartTime').value;
    if (!day || !customStart) {
      this.showToast('Elige el día y la hora exactos de la tarea', 'error');
      return;
    }

    const startMinutes = SmartScheduler.timeToMinutes(customStart);
    const endMinutes = startMinutes + totalMinutes;
    if (endMinutes >= 24 * 60) {
      this.showToast('La tarea terminaría al día siguiente. Elige una hora o duración que termine antes de medianoche.', 'error');
      return;
    }

    const newTask = {
      id: crypto.randomUUID(),
      scheduleId: this.state.scheduleId,
      createdBy: this.state.activeSharedCalendar ? SupabaseService.currentUser?.id : null,
      creatorName: this.state.activeSharedCalendar
        ? (
          SupabaseService.currentUser?.user_metadata?.full_name ||
          SupabaseService.currentUser?.email?.split('@')[0] ||
          `Miembro ${SupabaseService.currentUser?.id?.slice(0, 6)}`
        )
        : null,
      title: title,
      category: category,
      priority: priority,
      durationMinutes: totalMinutes,
      maxSessionMinutes: totalMinutes,
      restBetweenMinutes: 0,
      timePreference: 'custom',
      customStart: customStart,
      customEnd: SmartScheduler.minutesToTime(endMinutes),
      preferredDays: [day],
      weekStart: CalendarView.getWeekStartDate(),
      status: 'scheduled',
      createdAt: new Date().toISOString()
    };

    const currentOccupied = [
      ...this.state.baseBlocks,
      ...this.getCalendarEventOccurrences(),
      ...this.state.taskBlocks,
      ...this.state.breakBlocks
    ];

    const scheduleRes = SmartScheduler.scheduleTask(newTask, currentOccupied);

    if (scheduleRes.placedBlocks.length === 0) {
      this.showToast(scheduleRes.message, 'error');
      return;
    }

    if (newTask.createdBy) {
      scheduleRes.placedBlocks.forEach(block => {
        block.createdBy = newTask.createdBy;
        block.creatorName = newTask.creatorName;
      });
    }

    this.state.tasks.push(newTask);
    this.state.taskBlocks.push(...scheduleRes.placedBlocks);
    this.state.breakBlocks.push(...scheduleRes.breakBlocks);

    // Solo guardar en Supabase/Local si NO es preview
    if (!this.state.isPreviewMode) {
      if (this.state.activeSharedCalendar) {
        const saved = await SupabaseService.saveSharedCalendarTask(this.state.activeSharedCalendar.id, newTask);
        if (saved?.task?.id) {
          const oldId = newTask.id;
          newTask.id = saved.task.id;
          this.state.taskBlocks.forEach(b => { if (b.taskId === oldId) b.taskId = newTask.id; });
          this.state.breakBlocks.forEach(b => { if (b.taskId === oldId) b.taskId = newTask.id; });
        }
      } else {
        await SupabaseService.saveTask(newTask);
      }
    }

    this.updateCalendar();
    this.renderTaskCards();
    this.updateStats();

    document.getElementById('taskTitle').value = '';
    this.closeModal('taskModal');

    if (scheduleRes.success) {
      this.showToast(scheduleRes.message, 'success');
    } else {
      this.showToast(scheduleRes.message, 'info');
    }
  },

  openNewTaskModalWithSlot(day, hour) {
    this.populateTaskDayOptions();
    document.getElementById('taskDay').value = day;
    document.getElementById('taskStartTime').value = `${String(hour).padStart(2, '0')}:00`;
    this.updateTaskEndTimePreview();
    this.openModal('taskModal');
  },

  populateTaskDayOptions() {
    const select = document.getElementById('taskDay');
    if (!select) return;

    const previousDay = select.value;
    const weekStart = CalendarView.getWeekStartDate();
    const [year, month, dayOfMonth] = weekStart.split('-').map(Number);
    const startDate = new Date(year, month - 1, dayOfMonth);
    const days = SmartScheduler.DAYS_ORDER;
    const labels = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

    select.replaceChildren(...days.map((day, index) => {
      const date = new Date(startDate);
      date.setDate(startDate.getDate() + index);
      const dateLabel = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(date);
      const option = document.createElement('option');
      option.value = day;
      option.textContent = `${labels[index][0].toUpperCase()}${labels[index].slice(1)} ${dateLabel}`;
      return option;
    }));

    const today = new Date();
    const todayOffset = Math.floor((
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
    ) / 86400000);
    select.value = days.includes(previousDay)
      ? previousDay
      : (todayOffset >= 0 && todayOffset < days.length ? days[todayOffset] : days[0]);
  },

  updateTaskEndTimePreview() {
    const startInput = document.getElementById('taskStartTime');
    const hoursInput = document.getElementById('taskDurationHours');
    const minutesInput = document.getElementById('taskDurationMinutes');
    const preview = document.getElementById('taskEndTimePreview');
    if (!startInput || !hoursInput || !minutesInput || !preview) return;

    const hours = Number.parseInt(hoursInput.value, 10) || 0;
    const minutes = Number.parseInt(minutesInput.value, 10) || 0;
    if (!startInput.value || hours * 60 + minutes <= 0) {
      preview.textContent = '--:--';
      return;
    }

    const endMinutes = SmartScheduler.timeToMinutes(startInput.value) + hours * 60 + minutes;
    preview.textContent = endMinutes >= 24 * 60
      ? 'Día siguiente'
      : SmartScheduler.minutesToTime(endMinutes);
  },

  getCalendarEventOccurrences() {
    const days = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const occurrences = [];
    for (let offset = 0; offset < 7; offset++) {
      const date = new Date(CalendarView.weekStart);
      date.setDate(date.getDate() + offset);
      const dateKey = CalendarView.formatDate(date);
      const day = days[date.getDay()];
      this.state.calendarEvents.forEach(event => {
        if (!event.startDate || dateKey < event.startDate) return;
        if (event.allDay) {
          if (event.endDate && dateKey <= event.endDate) {
            occurrences.push({ ...event, day, date: dateKey });
          }
          return;
        }
        const occurs = event.recurrence === 'once'
          ? dateKey === event.startDate
          : event.recurrence === 'weekly'
            ? day === event.day
            : event.recurrence === 'yearly'
              ? dateKey.slice(5) === event.startDate.slice(5)
              : false;
        if (occurs && (!event.endDate || dateKey <= event.endDate)) {
          occurrences.push({ ...event, day, date: dateKey });
        }
      });
    }
    return occurrences;
  },

  reorganizeAllTasks(showToastFeedback = true) {
    if (this.state.tasks.length === 0) {
      if (showToastFeedback) this.showToast('No hay tareas registradas para organizar', 'info');
      return;
    }

    const result = SmartScheduler.reorganizeAll(
      this.state.tasks,
      [...this.state.baseBlocks, ...this.getCalendarEventOccurrences()],
      CalendarView.getWeekStartDate()
    );
    const attributionByTask = new Map(this.state.tasks.map(task => [
      task.id,
      { createdBy: task.createdBy, creatorName: task.creatorName }
    ]));
    this.state.taskBlocks = result.taskBlocks.map(block => {
      const attribution = attributionByTask.get(block.taskId);
      return attribution?.createdBy ? { ...block, ...attribution } : block;
    });
    this.state.breakBlocks = result.breakBlocks;

    this.updateCalendar();
    this.updateStats();

    if (showToastFeedback) {
      const conflicts = result.report.filter(task => !task.success);
      if (conflicts.length > 0) {
        this.showToast(`${conflicts.length} tarea(s) no caben en la hora elegida porque coinciden con otra actividad. No se han cambiado de hora.`, 'error');
      } else {
        this.showToast('Horarios comprobados. Se han respetado las horas que elegiste.', 'success');
      }
    }
  },

  clearScheduledTasks() {
    if (this.state.taskBlocks.length === 0 && this.state.tasks.length === 0) {
      this.showToast('El calendario ya está limpio', 'info');
      return;
    }

    if (confirm('¿Deseas vaciar las tareas y descansos programados? El horario base de Excel se mantendrá.')) {
      this.state.taskBlocks = [];
      this.state.breakBlocks = [];
      this.state.tasks = [];
      if (!this.state.isPreviewMode) {
        localStorage.removeItem('cronosys_tasks');
      }

      this.updateCalendar();
      this.renderTaskCards();
      this.updateStats();
      this.showToast('Tareas y descansos eliminados', 'info');
    }
  },

  showBlockDetailModal(block) {
    this.state.selectedBlock = block;

    const titleEl = document.getElementById('detailBlockTitle');
    const dayEl = document.getElementById('detailBlockDay');
    const timeEl = document.getElementById('detailBlockTime');
    const typeEl = document.getElementById('detailBlockType');
    const notesEl = document.getElementById('detailBlockNotes');
    const notesWrap = document.getElementById('detailBlockNotesWrap');
    const occurrenceDateParts = block.occurrenceDate?.split('-').map(Number);
    const occurrenceDate = occurrenceDateParts
      ? new Date(occurrenceDateParts[0], occurrenceDateParts[1] - 1, occurrenceDateParts[2])
      : null;

    if (titleEl) titleEl.textContent = block.title;
    if (dayEl) dayEl.textContent = block.allDay && block.endDate
      ? `${block.startDate} – ${block.endDate}`
      : block.occurrenceDate
        ? new Intl.DateTimeFormat('es-ES', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        }).format(occurrenceDate)
        : block.day;
    if (timeEl) timeEl.textContent = block.allDay
      ? 'Todo el día'
      : `${block.startTime} - ${block.endTime}`;

    const typeLabels = {
      base: '🏢 Horario Base (Excel)',
      event: `📅 Evento del horario base · ${
        block.allDay
          ? 'pausa / vacaciones'
          : block.recurrence === 'weekly'
          ? 'semanal'
          : block.recurrence === 'yearly'
            ? 'anual'
            : 'un día'
      }`,
      study: '📚 Tiempo de Estudio',
      task: '💼 Tarea Programada',
      break: '☕ Descanso / Pausa'
    };

    if (typeEl) typeEl.textContent = typeLabels[block.type] || block.type;

    if (notesEl && notesWrap) {
      if (block.notes) {
        notesWrap.style.display = 'block';
        notesEl.textContent = block.notes;
      } else {
        notesWrap.style.display = 'none';
      }
    }

    const pauseGroup = document.getElementById('eventOccurrencePauseGroup');
    if (pauseGroup) {
      const canPauseOccurrence = block.type === 'event'
        && !block.allDay
        && ['weekly', 'yearly'].includes(block.recurrence);
      pauseGroup.hidden = !canPauseOccurrence;
      if (canPauseOccurrence) {
        const dateInput = document.getElementById('eventOccurrencePauseDate');
        if (dateInput) {
          dateInput.value = block.occurrenceDate || '';
          dateInput.min = block.startDate || '';
          dateInput.max = block.endDate || '';
        }
        this.renderEventOccurrencePauses(block);
      }
    }

    this.openModal('blockDetailModal');
  },

  renderEventOccurrencePauses(event) {
    const list = document.getElementById('eventOccurrencePauseList');
    if (!list) return;
    const dates = [...(event.excludedDates || [])].sort();
    if (dates.length === 0) {
      list.textContent = 'Todavía no hay pausas para este evento.';
      return;
    }
    list.innerHTML = dates.map(date => `
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-top: 0.5rem;">
        <span>${this.escapeHtml(date)}</span>
        <button type="button" class="btn btn-secondary" data-remove-event-pause="${this.escapeHtml(date)}">Quitar pausa</button>
      </div>
    `).join('');
  },

  async updateEventOccurrencePause(date, paused) {
    const selectedBlock = this.state.selectedBlock;
    if (!selectedBlock || selectedBlock.type !== 'event') return;

    const event = this.state.calendarEvents.find(item => item.id === selectedBlock.id);
    if (!event) {
      this.showToast('No se encontró el evento que quieres actualizar', 'error');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.showToast('Selecciona una fecha válida para la pausa', 'error');
      return;
    }
    if (paused) {
      const [year, month, dayOfMonth] = date.split('-').map(Number);
      const selectedDate = new Date(year, month - 1, dayOfMonth);
      if (
        selectedDate.getFullYear() !== year
        || selectedDate.getMonth() !== month - 1
        || selectedDate.getDate() !== dayOfMonth
      ) {
        this.showToast('Selecciona una fecha válida para la pausa', 'error');
        return;
      }
      const isOccurrence = event.recurrence === 'weekly'
        ? selectedDate.getDay() === event.dayOfWeek
        : event.recurrence === 'yearly'
          ? date.slice(5) === event.startDate.slice(5)
          : false;
      if (
        !isOccurrence
        || date < event.startDate
        || (event.endDate && date > event.endDate)
      ) {
        this.showToast('La fecha debe coincidir con una repetición de este evento', 'error');
        return;
      }
    }

    const excludedDates = new Set(event.excludedDates || []);
    if (paused) excludedDates.add(date);
    else excludedDates.delete(date);
    const nextDates = [...excludedDates].sort();

    try {
      if (!this.state.isPreviewMode) {
        await SupabaseService.updateCalendarEventExcludedDates(
          event.id,
          nextDates,
          this.state.activeSharedCalendar?.id || null
        );
      }
      this.state.calendarEvents = this.state.calendarEvents.map(item =>
        item.id === event.id ? { ...item, excludedDates: nextDates } : item
      );
      const updatedEvent = this.state.calendarEvents.find(item => item.id === event.id);
      this.state.selectedBlock = {
        ...selectedBlock,
        ...updatedEvent,
        occurrenceDate: selectedBlock.occurrenceDate
      };
      this.renderEventOccurrencePauses(this.state.selectedBlock);
      this.updateCalendar();
      this.showToast(paused ? 'Pausa añadida a esta fecha' : 'Pausa quitada', 'success');
    } catch (error) {
      console.error('No se pudo actualizar la pausa del evento:', error);
      this.showToast(`No se pudo actualizar la pausa: ${error.message}`, 'error');
    }
  },

  async deleteSelectedBlock() {
    const block = this.state.selectedBlock;
    if (!block) return;

    if (block.type === 'event') {
      try {
        if (!this.state.isPreviewMode) {
          await SupabaseService.deleteCalendarEvent(block.id, this.state.activeSharedCalendar?.id || null);
        }
      } catch (error) {
        console.error('No se pudo eliminar el evento:', error);
        this.showToast(`No se pudo eliminar el evento: ${error.message}`, 'error');
        return;
      }
      this.state.calendarEvents = this.state.calendarEvents.filter(event => event.id !== block.id);
    } else if (block.type === 'base') {
      this.state.baseBlocks = this.state.baseBlocks.filter(b => b.id !== block.id);
      if (!this.state.isPreviewMode && this.state.activeSharedCalendar && block.id && !String(block.id).startsWith('base-')) {
        try {
          await SupabaseService.deleteSharedCalendarBlock(this.state.activeSharedCalendar.id, block.id);
        } catch (err) {
          console.warn('No se pudo eliminar bloque compartido:', err);
        }
      }
    } else if (block.type === 'study' || block.type === 'task') {
      this.state.taskBlocks = this.state.taskBlocks.filter(b => b.id !== block.id);
    } else if (block.type === 'break') {
      this.state.breakBlocks = this.state.breakBlocks.filter(b => b.id !== block.id);
    }

    this.closeModal('blockDetailModal');
    this.updateCalendar();
    this.updateStats();
    this.showToast(`Bloque "${block.title}" eliminado`, 'info');
  },

  updateCalendar() {
    const all = [
      ...this.state.baseBlocks,
      ...this.state.calendarEvents,
      ...this.state.taskBlocks,
      ...this.state.breakBlocks
    ];
    CalendarView.setBlocks(all);
  },

  updateCalendarWeekLabel() {
    const label = document.getElementById('calendarWeekLabel');
    if (!label || !CalendarView.weekStart) return;
    const end = new Date(CalendarView.weekStart);
    end.setDate(end.getDate() + 6);
    const format = date => new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short'
    }).format(date);
    label.textContent = `${format(CalendarView.weekStart)} - ${format(end)}`;
  },

  renderTaskCards() {
    const container = document.getElementById('taskCardsGrid');
    if (!container) return;

    if (this.state.tasks.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
          </div>
          <div class="empty-state-title">No hay tareas o estudios añadidos aún</div>
          <p class="empty-state-desc">
            Sube tu horario en Excel y añade sesiones de estudio o tareas. Tú eliges el día y la hora exactos de cada una.
          </p>
          <button class="btn btn-primary" id="btnEmptyStateAddCard">
            Crear Primera Tarea
          </button>
        </div>
      `;

      const btn = document.getElementById('btnEmptyStateAddCard');
      if (btn) btn.addEventListener('click', () => this.openModal('taskModal'));
      return;
    }

    let html = '';
    this.state.tasks.forEach(task => {
      const hours = Math.floor(task.durationMinutes / 60);
      const mins = task.durationMinutes % 60;
      const durationStr = `${hours > 0 ? hours + 'h ' : ''}${mins > 0 ? mins + 'm' : ''}`.trim();

      const taskDay = task.preferredDays?.[0];
      const taskDate = task.weekStart && taskDay
        ? SmartScheduler.getDateForDay(task.weekStart, taskDay)
        : null;
      const scheduleLabel = taskDate
        ? new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${taskDate}T00:00:00`))
        : (taskDay || 'Día sin definir');
      const isScheduled = this.state.taskBlocks.some(block => block.taskId === task.id);
      const isCurrentWeek = task.weekStart === CalendarView.getWeekStartDate();
      const statusLabel = !isCurrentWeek ? 'Otra semana' : (isScheduled ? 'Programada' : 'Conflicto de horario');
      const statusColor = !isCurrentWeek ? '#64748b' : (isScheduled ? '#16a34a' : '#dc2626');

      html += `
        <div class="task-item-card" data-id="${task.id}">
          <div class="task-item-header">
            <span class="task-item-title">${task.title}</span>
            <span class="task-category-pill ${task.category || 'estudio'}">${task.category || 'Estudio'}</span>
          </div>

          <div class="task-item-details">
            <div class="task-meta-row">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
              <span>Duración: <strong>${durationStr}</strong></span>
            </div>

            <div class="task-meta-row">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
              </svg>
              <span>Día y hora: <strong>${scheduleLabel}${task.customStart && task.customEnd ? ` · ${task.customStart} - ${task.customEnd}` : ''}</strong></span>
            </div>

            <div class="task-meta-row">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 8h1a4 4 0 0 1 0 8h-1"></path>
                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path>
              </svg>
            </div>
          </div>

          <div class="task-item-actions">
            <span style="font-size: 0.75rem; color: ${statusColor}; font-weight: 700;">● ${statusLabel}</span>
            <button class="btn btn-secondary btn-delete-task" data-task-id="${task.id}" style="padding: 0.3rem 0.6rem; font-size: 0.75rem; color: #dc2626;">
              Eliminar
            </button>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;

    container.querySelectorAll('.btn-delete-task').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const taskId = btn.getAttribute('data-task-id');
        this.deleteTask(taskId);
      });
    });
  },

  async deleteTask(taskId) {
    this.state.tasks = this.state.tasks.filter(t => t.id !== taskId);
    this.state.taskBlocks = this.state.taskBlocks.filter(b => b.taskId !== taskId);
    this.state.breakBlocks = this.state.breakBlocks.filter(b => b.taskId !== taskId);

    if (!this.state.isPreviewMode) {
      if (this.state.activeSharedCalendar) {
        await SupabaseService.deleteSharedCalendarTask(this.state.activeSharedCalendar.id, taskId);
      } else {
        await SupabaseService.deleteTask(taskId);
      }
    }

    this.updateCalendar();
    this.renderTaskCards();
    this.updateStats();
    this.showToast('Tarea eliminada del planificador', 'info');
  },

  updateStats() {
    const statBase = document.getElementById('statBaseCount');
    if (statBase) {
      statBase.textContent = `${this.state.baseBlocks.length + this.state.calendarEvents.length} bloques`;
    }

    let totalStudyMin = 0;
    this.state.taskBlocks.forEach(b => {
      const s = CalendarView.timeToMinutes(b.startTime);
      let e = CalendarView.timeToMinutes(b.endTime);
      if (e <= s) e = 1440;
      totalStudyMin += (e - s);
    });

    const statStudy = document.getElementById('statStudyHours');
    if (statStudy) {
      const h = Math.floor(totalStudyMin / 60);
      const m = totalStudyMin % 60;
      statStudy.textContent = `${h}h ${m.toString().padStart(2, '0')}m`;
    }

    const statBreaks = document.getElementById('statBreaksCount');
    if (statBreaks) {
      statBreaks.textContent = `${this.state.breakBlocks.length} pausas`;
    }
  },

  async loadInitialData() {
    if (!this.state.isPreviewMode && SupabaseService.currentUser) {
      const sharedRes = await SupabaseService.loadSharedCalendars();
      this.state.sharedCalendars = sharedRes.success ? sharedRes.calendars : [];
      this.renderCalendarSelector();
      await this.processPendingJoinCode();
    } else {
      this.state.sharedCalendars = [];
      this.state.activeSharedCalendar = null;
      this.renderCalendarSelector();
    }

    if (this.state.activeSharedCalendar) {
      await this.loadActiveSharedCalendarData();
      await this.watchActiveSharedCalendar();
    } else {
      await this.watchActiveSharedCalendar();
      await this.loadPersonalCalendarData();
    }
  },

  async loadPersonalCalendarData() {
    this.state.baseBlocks = [];
    this.state.calendarEvents = [];
    this.state.taskBlocks = [];
    this.state.breakBlocks = [];
    this.state.tasks = [];

    const schedRes = await SupabaseService.loadActiveSchedule();
    if (schedRes.success && schedRes.data) {
      this.state.scheduleId = schedRes.data.id;
      this.state.fileName = schedRes.data.fileName || 'Horario Activo';
      this.state.baseBlocks = (schedRes.data.blocks || []).filter(b => b.type === 'base');
    } else {
      this.state.fileName = null;
    }

    const eventsRes = await SupabaseService.loadCalendarEvents();
    this.state.calendarEvents = eventsRes.success ? eventsRes.events : [];
    this.updateScheduleBadgeUI();

    const taskRes = await SupabaseService.loadTasks();
    if (taskRes.success && taskRes.tasks) {
      this.state.tasks = taskRes.tasks.map(task => ({
        ...task,
        weekStart: task.weekStart || CalendarView.getWeekStartDate()
      }));
      if (this.state.tasks.length > 0) {
        this.reorganizeAllTasks(false);
      }
    }

    this.updateCalendar();
    this.renderTaskCards();
    this.updateStats();
  },

  async loadActiveSharedCalendarData() {
    const cal = this.state.activeSharedCalendar;
    if (!cal) return;

    this.state.baseBlocks = [];
    this.state.calendarEvents = [];
    this.state.taskBlocks = [];
    this.state.breakBlocks = [];
    this.state.tasks = [];
    this.state.fileName = cal.fileName || null;

    const res = await SupabaseService.loadSharedCalendarData(cal.id);
    if (res.success) {
      this.state.baseBlocks = res.baseBlocks || [];
      this.state.calendarEvents = res.events || [];
      this.state.tasks = (res.tasks || []).map(task => ({
        ...task,
        weekStart: task.weekStart || CalendarView.getWeekStartDate()
      }));
      if (this.state.tasks.length > 0) {
        this.reorganizeAllTasks(false);
      }
    }

    this.updateScheduleBadgeUI();
    this.updateCalendar();
    this.renderTaskCards();
    this.updateStats();
  },

  async watchActiveSharedCalendar() {
    if (this.sharedCalendarRefreshTimer) {
      clearTimeout(this.sharedCalendarRefreshTimer);
      this.sharedCalendarRefreshTimer = null;
    }

    const calendarId = this.state.activeSharedCalendar?.id;
    if (!calendarId) {
      await SupabaseService.stopWatchingSharedCalendar();
      return;
    }

    await SupabaseService.watchSharedCalendar(calendarId, () => {
      if (this.sharedCalendarRefreshTimer) {
        clearTimeout(this.sharedCalendarRefreshTimer);
      }

      this.sharedCalendarRefreshTimer = setTimeout(() => {
        this.sharedCalendarRefreshTimer = null;
        if (this.state.activeSharedCalendar?.id !== calendarId) return;
        this.loadActiveSharedCalendarData().catch(err => {
          console.error('No se pudo sincronizar el calendario compartido:', err);
          this.showToast('No se pudo actualizar el calendario compartido', 'error');
        });
      }, 200);
    });
  },

  updateScheduleBadgeUI() {
    const badge = document.getElementById('scheduleFileBadge');
    const joinBadge = document.getElementById('activeJoinCodeBadge');
    const calTitle = document.getElementById('calendarTitle');

    if (this.state.activeSharedCalendar) {
      if (calTitle) calTitle.textContent = this.state.activeSharedCalendar.title;
      if (joinBadge) {
        joinBadge.style.display = 'inline-flex';
        joinBadge.textContent = `Código: ${this.state.activeSharedCalendar.joinCode}`;
      }
      if (badge) {
        badge.textContent = this.state.fileName || 'Calendario compartido';
        badge.style.background = '#e0f2fe';
        badge.style.color = '#0369a1';
      }
    } else {
      if (calTitle) calTitle.textContent = 'Horario Semanal';
      if (joinBadge) joinBadge.style.display = 'none';
      if (badge) {
        if (this.state.fileName) {
          badge.textContent = this.state.fileName;
          badge.style.background = '#dcfce7';
          badge.style.color = '#15803d';
        } else {
          badge.textContent = 'Sin archivo cargado';
          badge.style.background = '';
          badge.style.color = '';
        }
      }
    }
  },

  // ==========================================
  // CALENDARIOS COMPARTIDOS (UI Y CÓDIGO ÚNICO)
  // ==========================================

  capturePendingJoinCode() {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join');
    if (joinCode && joinCode.trim()) {
      sessionStorage.setItem('cronosys_pending_join_code', joinCode.trim().toUpperCase());
      params.delete('join');
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  },

  async processPendingJoinCode() {
    const pendingCode = sessionStorage.getItem('cronosys_pending_join_code');
    if (!pendingCode || !SupabaseService.currentUser) return;
    sessionStorage.removeItem('cronosys_pending_join_code');

    try {
      const joined = await SupabaseService.joinSharedCalendarByCode(pendingCode);
      const sharedRes = await SupabaseService.loadSharedCalendars();
      this.state.sharedCalendars = sharedRes.success ? sharedRes.calendars : [];
      this.state.activeSharedCalendar = this.state.sharedCalendars.find(c => c.id === joined.id) || joined;
      this.renderCalendarSelector();
      this.showToast(`Te has unido a "${joined.title}"`, 'success');
    } catch (err) {
      this.showToast(err.message || 'No se pudo unir al calendario compartido', 'error');
    }
  },

  renderCalendarSelector() {
    const selector = document.getElementById('calendarSelector');
    if (!selector) return;

    selector.innerHTML = '<option value="personal">📅 Mi Horario Personal</option>';
    this.state.sharedCalendars.forEach(cal => {
      const opt = document.createElement('option');
      opt.value = cal.id;
      opt.textContent = `👥 ${cal.title} (${cal.joinCode})`;
      selector.appendChild(opt);
    });

    selector.value = this.state.activeSharedCalendar ? this.state.activeSharedCalendar.id : 'personal';
  },

  async switchCalendar(targetValue) {
    if (targetValue === 'personal') {
      this.state.activeSharedCalendar = null;
      await this.loadPersonalCalendarData();
    } else {
      const found = this.state.sharedCalendars.find(c => c.id === targetValue);
      if (!found) return;
      this.state.activeSharedCalendar = found;
      await this.loadActiveSharedCalendarData();
    }
    await this.watchActiveSharedCalendar();
    this.renderCalendarSelector();
  },

  openSharedCalendarsModal() {
    const authNotice = document.getElementById('sharedAuthNotice');
    const isLogged = Boolean(SupabaseService.currentUser && !this.state.isPreviewMode);
    if (authNotice) {
      authNotice.style.display = isLogged ? 'none' : 'block';
    }
    this.renderSharedCalendarsList();
    this.openModal('sharedCalendarsModal');
  },

  renderSharedCalendarsList() {
    const listEl = document.getElementById('sharedCalendarsList');
    if (!listEl) return;

    if (!this.state.sharedCalendars || this.state.sharedCalendars.length === 0) {
      listEl.innerHTML = '<div class="shared-empty-msg">No tienes calendarios compartidos todavía.</div>';
      return;
    }

    listEl.innerHTML = '';
    this.state.sharedCalendars.forEach(cal => {
      const isActive = this.state.activeSharedCalendar?.id === cal.id;
      const item = document.createElement('div');
      item.className = `shared-cal-item${isActive ? ' is-active' : ''}`;

      item.innerHTML = `
        <div class="shared-cal-info">
          <div class="shared-cal-title">
            <span>${this.escapeHtml(cal.title)}</span>
            <span class="shared-role-tag">${cal.isOwner ? 'Propietario' : 'Miembro'}</span>
          </div>
          <div class="shared-cal-code-row">
            <span>Código:</span>
            <span class="shared-cal-code-pill">${this.escapeHtml(cal.joinCode)}</span>
          </div>
        </div>
        <div class="shared-cal-actions">
          <button type="button" class="btn btn-secondary btn-xs btn-copy-code">Copiar código</button>
          <button type="button" class="btn btn-secondary btn-xs btn-copy-link">Copiar enlace</button>
          <button type="button" class="btn btn-primary btn-xs btn-open-shared">${isActive ? 'Abierto' : 'Abrir'}</button>
          <button type="button" class="btn btn-secondary btn-xs btn-remove-shared" style="color: #dc2626;">${cal.isOwner ? 'Eliminar' : 'Salir'}</button>
        </div>
      `;

      item.querySelector('.btn-copy-code').addEventListener('click', () => {
        this.copyTextToClipboard(cal.joinCode, `Código copiado: ${cal.joinCode}`);
      });

      item.querySelector('.btn-copy-link').addEventListener('click', () => {
        const joinUrl = this.buildSharedJoinLink(cal.joinCode);
        this.copyTextToClipboard(joinUrl, 'Enlace de invitación copiado');
      });

      item.querySelector('.btn-open-shared').addEventListener('click', async () => {
        await this.switchCalendar(cal.id);
        this.closeModal('sharedCalendarsModal');
        this.showToast(`Mostrando calendario "${cal.title}"`, 'info');
      });

      item.querySelector('.btn-remove-shared').addEventListener('click', async () => {
        const confirmMsg = cal.isOwner
          ? `¿Eliminar el calendario compartido "${cal.title}" para todos los miembros?`
          : `¿Salir del calendario compartido "${cal.title}"?`;
        if (!confirm(confirmMsg)) return;

        try {
          await SupabaseService.leaveOrDeleteSharedCalendar(cal.id, cal.isOwner);
          this.state.sharedCalendars = this.state.sharedCalendars.filter(c => c.id !== cal.id);
          if (this.state.activeSharedCalendar?.id === cal.id) {
            this.state.activeSharedCalendar = null;
            await this.watchActiveSharedCalendar();
            await this.loadPersonalCalendarData();
          }
          this.renderCalendarSelector();
          this.renderSharedCalendarsList();
          this.showToast(cal.isOwner ? 'Calendario eliminado' : 'Has salido del calendario', 'info');
        } catch (err) {
          this.showToast(err.message || 'Error al actualizar calendario', 'error');
        }
      });

      listEl.appendChild(item);
    });
  },

  async handleCreateSharedCalendar(e) {
    e.preventDefault();
    if (!SupabaseService.currentUser || this.state.isPreviewMode) {
      this.showToast('Inicia sesión para crear un calendario compartido', 'error');
      return;
    }

    const titleInput = document.getElementById('inputSharedCalendarTitle');
    const copyCheck = document.getElementById('checkboxCopyCurrentBase');
    const title = titleInput ? titleInput.value.trim() : '';
    if (!title) return;

    try {
      const initialBlocks = (copyCheck && copyCheck.checked) ? this.state.baseBlocks : [];
      const initialFile = (copyCheck && copyCheck.checked) ? this.state.fileName : null;
      const created = await SupabaseService.createSharedCalendar(title, initialBlocks, initialFile);

      this.state.sharedCalendars.unshift(created);
      this.state.activeSharedCalendar = created;
      this.renderCalendarSelector();
      this.renderSharedCalendarsList();
      await this.loadActiveSharedCalendarData();
      await this.watchActiveSharedCalendar();

      if (titleInput) titleInput.value = '';
      if (copyCheck) copyCheck.checked = false;
      this.showToast(`Calendario "${created.title}" creado. Código: ${created.joinCode}`, 'success');
    } catch (err) {
      this.showToast(err.message || 'No se pudo crear el calendario compartido', 'error');
    }
  },

  async handleJoinSharedCalendar(e) {
    e.preventDefault();
    if (!SupabaseService.currentUser || this.state.isPreviewMode) {
      this.showToast('Inicia sesión para unirte a un calendario compartido', 'error');
      return;
    }

    const codeInput = document.getElementById('inputJoinCalendarCode');
    const code = codeInput ? codeInput.value.trim().toUpperCase() : '';
    if (!code) return;

    try {
      const joined = await SupabaseService.joinSharedCalendarByCode(code);
      const sharedRes = await SupabaseService.loadSharedCalendars();
      this.state.sharedCalendars = sharedRes.success ? sharedRes.calendars : [];
      this.state.activeSharedCalendar = this.state.sharedCalendars.find(c => c.id === joined.id) || joined;

      this.renderCalendarSelector();
      this.renderSharedCalendarsList();
      await this.loadActiveSharedCalendarData();
      await this.watchActiveSharedCalendar();

      if (codeInput) codeInput.value = '';
      this.closeModal('sharedCalendarsModal');
      this.showToast(`Te has unido a "${joined.title}"`, 'success');
    } catch (err) {
      this.showToast(err.message || 'Código no válido o error al unirse', 'error');
    }
  },

  buildSharedJoinLink(joinCode) {
    const baseHref = window.self !== window.top ? window.top.location.href : window.location.href;
    const url = new URL(baseHref);
    url.search = `?join=${encodeURIComponent(joinCode)}`;
    url.hash = '';
    return url.toString();
  },

  async copyTextToClipboard(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      this.showToast(successMessage, 'success');
    } catch (err) {
      this.showToast(`Código: ${text}`, 'info');
    }
  },

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  // ==========================================
  // AUTENTICACIÓN
  // ==========================================

  setupAuth() {
    SupabaseService.onAuthStateChange((event, session) => {
      this.updateAuthUI(session ? session.user : null);

      if (event === 'SIGNED_IN' && session?.user) {
        const confirmedEmail = session.user.email_confirmed_at || session.user.confirmed_at;
        if (confirmedEmail) {
          this.clearPendingEmailConfirmation();
          this.loadInitialData()
            .then(() => this.showView('app', { preview: false }));
        }
      }
    });

    SupabaseService.getSession().then(session => {
      this.updateAuthUI(session ? session.user : null);
    });
  },

  updateAuthUI(user) {
    const statSecurity = document.getElementById('statSecurityText');
    const headerInitials = document.getElementById('headerAvatarInitials');
    const flyoutInitials = document.getElementById('flyoutAvatarInitials');
    const flyoutName = document.getElementById('flyoutUserName');
    const flyoutEmail = document.getElementById('flyoutUserEmail');

    if (user) {
      // Extraer iniciales inteligentes (ej. Javier García -> JG o JM)
      let initials = 'JM';
      const emailName = user.email ? user.email.split('@')[0] : 'U';
      const parts = emailName.replace(/[._-]/g, ' ').trim().split(/\s+/);
      if (parts.length >= 2) {
        initials = (parts[0][0] + parts[1][0]).toUpperCase();
      } else if (parts[0].length >= 2) {
        initials = parts[0].substring(0, 2).toUpperCase();
      }

      const displayName = user.user_metadata?.full_name || emailName.replace(/[._-]/g, ' ').toUpperCase();

      if (headerInitials) headerInitials.textContent = initials;
      if (flyoutInitials) flyoutInitials.textContent = initials;
      if (flyoutName) flyoutName.textContent = displayName;
      if (flyoutEmail) flyoutEmail.textContent = user.email;

      if (statSecurity && !this.state.isPreviewMode) statSecurity.textContent = 'Ha iniciado sesión';
    } else {
      if (headerInitials) headerInitials.textContent = 'IN';
      if (flyoutInitials) flyoutInitials.textContent = 'IN';
      if (flyoutName) flyoutName.textContent = 'MODO INVITADO';
      if (flyoutEmail) flyoutEmail.textContent = 'Sin sesión sincronizada';
      if (statSecurity && !this.state.isPreviewMode) statSecurity.textContent = 'No ha iniciado sesión';
    }

    this.updateChatbotVisibility();
  },

  // ==========================================
  // UTILIDADES DE INTERFAZ (MODALES Y TOASTS)
  // ==========================================

  openModal(modalId) {
    if (modalId === 'taskModal') {
      this.populateTaskDayOptions();
      this.updateTaskEndTimePreview();
    }
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('active');
  },

  closeAddMenu() {
    const menu = document.getElementById('addMenu');
    const toggle = document.getElementById('btnOpenAddMenu');
    if (menu) menu.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  },

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
  },

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    let iconSvg = '';
    if (type === 'error') {
      iconSvg = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="15" y1="9" x2="9" y2="15"></line>
          <line x1="9" y1="9" x2="15" y2="15"></line>
        </svg>
      `;
    } else if (type === 'success') {
      iconSvg = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
          <polyline points="22 4 12 14.01 9 11.01"></polyline>
        </svg>
      `;
    } else {
      iconSvg = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="16" x2="12" y2="12"></line>
          <line x1="12" y1="8" x2="12.01" y2="8"></line>
        </svg>
      `;
    }

    toast.innerHTML = `${iconSvg}<span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }
};

// Arrancar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
  App.init();
});

window.App = App;
