const ProductTour = {
  steps: [
    {
      title: '¡Bienvenido a Crono-SYS!',
      content: 'En este recorrido aprenderás a preparar tu horario, organizar tareas y moverte por el calendario. Puedes avanzar con los botones, las flechas del teclado o salir cuando quieras.'
    },
    {
      selector: '.stats-summary-bar',
      title: 'Tu resumen semanal',
      content: 'Aquí ves los bloques de tu horario base, el tiempo reservado para estudio y tareas y los descansos programados.'
    },
    {
      selector: '#btnOpenUploadModal',
      title: 'Importa tu horario base',
      content: 'Sube el Excel de tu horario habitual para que Crono-SYS conozca tus horas ocupadas. Ese horario se repetirá cada semana y podrás descargar la plantilla oficial si la necesitas.'
    },
    {
      selector: '#btnOpenTaskModal',
      title: 'Añade tareas o sesiones de estudio',
      content: 'Indica el título, categoría, duración, prioridad, días permitidos y franja horaria. El organizador buscará huecos libres y añadirá descansos según tus preferencias.'
    },
    {
      selector: '.calendar-week-navigation',
      title: 'Elige la semana que quieres planificar',
      content: 'Usa las flechas para cambiar de semana y el botón «Hoy» para volver a la actual. Las fechas aparecen en el calendario y las tareas se asignan solo a la semana seleccionada.'
    },
    {
      selector: '.pill-switch',
      title: 'Cambia los días visibles',
      content: 'Alterna entre la semana completa, de lunes a domingo, y la vista laboral, de lunes a viernes. Esto solo cambia la vista, no elimina tus días ni tareas.'
    },
    {
      selector: '#calendarMainContainer',
      title: 'Trabaja directamente en el calendario',
      content: 'Cada columna corresponde a una fecha y cada fila a una hora. Pulsa un espacio vacío para preparar una tarea para ese día; pulsa un bloque para consultar sus detalles.'
    },
    {
      selector: '#btnAutoOptimizeAll',
      title: 'Reorganiza las tareas de la semana',
      content: 'Si cambias el horario o tus preferencias, usa «Re-organizar Todo» para volver a buscar huecos y distribuir las tareas de la semana seleccionada.'
    },
    {
      selector: '#btnClearCalendar',
      title: 'Limpia el calendario cuando lo necesites',
      content: 'Esta opción elimina las tareas y descansos programados, pero conserva el horario base importado. La aplicación te pedirá confirmación antes de hacerlo.'
    },
    {
      selector: '#btnStartProductTour',
      title: 'Ya puedes empezar',
      content: 'Tus cambios se guardan en tu cuenta. Puedes volver a abrir este tutorial desde el botón de ayuda de la cabecera. ¡A organizar tu semana!'
    }
  ],
  root: null,
  activeIndex: 0,
  onFinish: null,
  previousFocus: null,
  boundHandleClick: null,
  boundHandleKeydown: null,
  boundUpdatePosition: null,

  start(onFinish) {
    if (this.root) return;
    this.onFinish = onFinish;
    this.activeIndex = 0;
    this.previousFocus = document.activeElement;
    this.root = document.createElement('div');
    this.root.className = 'product-tour-overlay';
    this.root.innerHTML = `
      <div class="product-tour-shade tour-shade-top"></div>
      <div class="product-tour-shade tour-shade-left"></div>
      <div class="product-tour-shade tour-shade-right"></div>
      <div class="product-tour-shade tour-shade-bottom"></div>
      <div class="product-tour-spotlight" aria-hidden="true"></div>
      <section class="product-tour-card" role="dialog" aria-modal="true" aria-labelledby="productTourTitle" aria-describedby="productTourContent">
        <div class="product-tour-progress">
          <span class="product-tour-step"></span>
          <div class="product-tour-progress-track" role="progressbar" aria-label="Progreso del tutorial" aria-valuemin="1" aria-valuemax="${this.steps.length}">
            <span class="product-tour-progress-value"></span>
          </div>
        </div>
        <h2 id="productTourTitle"></h2>
        <p id="productTourContent"></p>
        <div class="product-tour-actions">
          <button type="button" class="btn btn-secondary product-tour-skip">Omitir tour</button>
          <div class="product-tour-navigation">
            <button type="button" class="btn btn-secondary product-tour-previous">Anterior</button>
            <button type="button" class="btn btn-primary product-tour-next">Siguiente</button>
          </div>
        </div>
      </section>
    `;
    document.body.appendChild(this.root);
    this.boundHandleClick = this.handleClick.bind(this);
    this.boundHandleKeydown = this.handleKeydown.bind(this);
    this.boundUpdatePosition = this.updatePosition.bind(this);
    this.root.addEventListener('click', this.boundHandleClick);
    window.addEventListener('keydown', this.boundHandleKeydown);
    window.addEventListener('resize', this.boundUpdatePosition);
    window.addEventListener('scroll', this.boundUpdatePosition, true);
    this.showStep(0);
  },

  showStep(index) {
    this.activeIndex = index;
    const step = this.steps[index];
    const card = this.root.querySelector('.product-tour-card');
    const target = step.selector ? document.querySelector(step.selector) : null;
    const visibleTarget = target && target.getClientRects().length > 0 ? target : null;

    this.root.querySelector('.product-tour-step').textContent =
      `Paso ${index + 1} de ${this.steps.length}`;
    this.root.querySelector('#productTourTitle').textContent = step.title;
    this.root.querySelector('#productTourContent').textContent = step.content;
    this.root.querySelector('.product-tour-progress-value').style.width =
      `${((index + 1) / this.steps.length) * 100}%`;
    this.root.querySelector('.product-tour-progress-track')
      .setAttribute('aria-valuenow', String(index + 1));
    this.root.querySelector('.product-tour-previous').hidden = index === 0;
    this.root.querySelector('.product-tour-next').textContent =
      index === this.steps.length - 1 ? 'Terminar' : 'Siguiente';

    this.root.classList.toggle('has-spotlight', Boolean(visibleTarget));
    this.root.querySelector('.product-tour-spotlight').hidden = !visibleTarget;

    if (visibleTarget) {
      visibleTarget.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } else {
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%, -50%)';
    }

    requestAnimationFrame(() => {
      if (this.root) this.updatePosition();
      this.root?.querySelector('.product-tour-next').focus();
    });
  },

  updatePosition() {
    if (!this.root) return;
    const step = this.steps[this.activeIndex];
    const target = step.selector ? document.querySelector(step.selector) : null;
    const visibleTarget = target && target.getClientRects().length > 0 ? target : null;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const padding = 10;
    const topShade = this.root.querySelector('.tour-shade-top');
    const leftShade = this.root.querySelector('.tour-shade-left');
    const rightShade = this.root.querySelector('.tour-shade-right');
    const bottomShade = this.root.querySelector('.tour-shade-bottom');
    const spotlight = this.root.querySelector('.product-tour-spotlight');
    const card = this.root.querySelector('.product-tour-card');

    if (!visibleTarget) {
      topShade.style.cssText = 'inset: 0;';
      leftShade.style.cssText = 'display: none;';
      rightShade.style.cssText = 'display: none;';
      bottomShade.style.cssText = 'display: none;';
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%, -50%)';
      return;
    }

    const rect = visibleTarget.getBoundingClientRect();
    const left = Math.max(0, rect.left - padding);
    const top = Math.max(0, rect.top - padding);
    const right = Math.min(viewportWidth, rect.right + padding);
    const bottom = Math.min(viewportHeight, rect.bottom + padding);

    topShade.style.cssText = `left:0;top:0;width:100%;height:${top}px;`;
    leftShade.style.cssText = `left:0;top:${top}px;width:${left}px;height:${bottom - top}px;`;
    rightShade.style.cssText = `left:${right}px;top:${top}px;width:${viewportWidth - right}px;height:${bottom - top}px;`;
    bottomShade.style.cssText = `left:0;top:${bottom}px;width:100%;height:${viewportHeight - bottom}px;`;
    spotlight.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px;`;

    card.style.transform = 'none';
    const cardRect = card.getBoundingClientRect();
    const gap = 16;
    const cardTop = rect.bottom + cardRect.height + gap < viewportHeight
      ? rect.bottom + gap
      : Math.max(12, rect.top - cardRect.height - gap);
    const cardLeft = Math.min(
      Math.max(16, rect.left + rect.width / 2 - cardRect.width / 2),
      viewportWidth - cardRect.width - 16
    );
    card.style.left = `${cardLeft}px`;
    card.style.top = `${cardTop}px`;
  },

  handleClick: function(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.classList.contains('product-tour-skip')) {
      this.finish();
    } else if (button.classList.contains('product-tour-previous')) {
      this.showStep(Math.max(0, this.activeIndex - 1));
    } else if (button.classList.contains('product-tour-next')) {
      if (this.activeIndex === this.steps.length - 1) this.finish();
      else this.showStep(this.activeIndex + 1);
    }
  },

  handleKeydown(event) {
    if (!this.root) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.finish();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (this.activeIndex < this.steps.length - 1) this.showStep(this.activeIndex + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (this.activeIndex > 0) this.showStep(this.activeIndex - 1);
    } else if (event.key === 'Tab') {
      const buttons = Array.from(this.root.querySelectorAll('button:not([hidden])'));
      const firstButton = buttons[0];
      const lastButton = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === firstButton) {
        event.preventDefault();
        lastButton.focus();
      } else if (!event.shiftKey && document.activeElement === lastButton) {
        event.preventDefault();
        firstButton.focus();
      }
    }
  },

  finish() {
    if (!this.root) return;
    const root = this.root;
    this.root = null;
    root.removeEventListener('click', this.boundHandleClick);
    root.remove();
    window.removeEventListener('keydown', this.boundHandleKeydown);
    window.removeEventListener('resize', this.boundUpdatePosition);
    window.removeEventListener('scroll', this.boundUpdatePosition, true);
    if (this.previousFocus && typeof this.previousFocus.focus === 'function') {
      this.previousFocus.focus();
    }
    const onFinish = this.onFinish;
    this.onFinish = null;
    if (onFinish) onFinish();
  }
};

window.ProductTour = ProductTour;
