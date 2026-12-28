(() => {
  'use strict';

  const STORAGE_KEY = 'ciclo_postural_v1';
  const DEBUG_DURATION_MS = 6000; // 0:06 por fase no preset de debug
  const DEFAULT_DURATIONS_MIN = Object.freeze({
    SITTING: 40,
    STRETCH_WATER: 5,
    STANDING: 15
  });

  const PHASE_ORDER = ['SITTING', 'STRETCH_WATER', 'STANDING'];

  const PHASES = Object.freeze({
    SITTING: {
      id: 'SITTING',
      badge: 'SENTADO',
      shortName: 'Sentado',
      title: 'Sentado',
      instruction: 'Cabeça alinhada, pés apoiados, mouse próximo.',
      completedTitle: 'Bloco Sentado concluído',
      completedSubtitle: 'Hora de levantar, ativar a circulação e hidratar.',
      iconSvg: `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="9" cy="4.5" r="2.2"></circle>
          <path d="M9 9v6.5h6.5l2 4.5"></path>
          <path d="M9 11.5h5"></path>
          <path d="M5.5 10.5v7.5h7"></path>
          <path d="M5.5 18v2.5"></path>
        </svg>
      `
    },
    STRETCH_WATER: {
      id: 'STRETCH_WATER',
      badge: 'ALONGAMENTO E ÁGUA',
      shortName: 'Alongar e água',
      title: 'Alongamento e água',
      instruction: 'Levantar, alongar, beber água, caminhar.',
      completedTitle: 'Alongamento e água concluídos',
      completedSubtitle: 'Hora de elevar a mesa e continuar o expediente em pé.',
      iconSvg: `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path>
          <path d="M9.5 14.5a3.5 3.5 0 0 0 4.5 1.5"></path>
        </svg>
      `
    },
    STANDING: {
      id: 'STANDING',
      badge: 'TRABALHANDO EM PÉ',
      shortName: 'Em pé',
      title: 'Trabalhando em pé',
      instruction: 'Mesa regulável elevada, monitor na altura dos olhos.',
      completedTitle: 'Ciclo postural completo!',
      completedSubtitle: 'Você concluiu 1 ciclo inteiro (sentado → alongar → em pé).',
      iconSvg: `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="4" r="2.2"></circle>
          <path d="M12 8.5v7"></path>
          <path d="M8.5 11.5h7"></path>
          <path d="M10 21l2-5.5 2 5.5"></path>
        </svg>
      `
    }
  });

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function getLocalDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatMMSS(ms) {
    const clamped = Math.max(0, ms);
    const totalSeconds = Math.ceil(clamped / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatDurationBadge(ms, isDebug) {
    if (isDebug) return '0:06';
    const mins = Math.round(ms / 60000);
    return `${mins}m`;
  }

  function formatClockHHMM(date) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function clampInt(val, min, max, fallback) {
    const num = Number.parseInt(val, 10);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  // ---------------------------------------------------------------------------
  // Web Audio API Insistent Loop Alarm Engine (Zero external files)
  // ---------------------------------------------------------------------------
  class AlarmEngine {
    constructor() {
      this.ctx = null;
      this.activeNodes = new Set();
      this.loopInterval = null;
      this.isAlarming = false;
      this.muted = false;
      this.volume = 0.8;
      this.vibrateEnabled = true;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      return this.ctx;
    }

    isUnlocked() {
      return Boolean(this.ctx && this.ctx.state === 'running');
    }

    async unlock() {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        // Short silent pulse to guarantee mobile/tablet autoplay unlock
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.02);
        return ctx.state === 'running';
      } catch (_err) {
        return false;
      }
    }

    setPreferences({ muted, volume, vibrateEnabled }) {
      if (typeof muted === 'boolean') this.muted = muted;
      if (typeof volume === 'number') this.volume = Math.min(1, Math.max(0, volume));
      if (typeof vibrateEnabled === 'boolean') this.vibrateEnabled = vibrateEnabled;
      if (this.muted || this.volume === 0) {
        this.silenceActiveNodes();
      }
    }

    triggerVibration() {
      if (!this.vibrateEnabled) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([220, 100, 220, 100, 300]);
        } catch (_e) {
          // Ignore vibration errors on unsupported devices
        }
      }
    }

    stopVibration() {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(0);
        } catch (_e) {
          // Ignore
        }
      }
    }

    playPulse(startOffset, freqPrimary, freqHarmonic, duration) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      if (this.muted || this.volume <= 0) return;

      const now = this.ctx.currentTime + startOffset;
      const peak = 0.55 * this.volume;
      const sustainEnd = now + Math.max(0.03, duration * 0.65);

      const masterGain = this.ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(peak, now + 0.015);
      masterGain.gain.setValueAtTime(peak * 0.9, sustainEnd);
      masterGain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
      masterGain.connect(this.ctx.destination);

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freqPrimary, now);

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freqHarmonic, now);

      const harmGain = this.ctx.createGain();
      harmGain.gain.setValueAtTime(0.4, now);

      osc1.connect(masterGain);
      osc2.connect(harmGain);
      harmGain.connect(masterGain);

      const entry = { osc1, osc2, masterGain };
      this.activeNodes.add(entry);

      osc1.onended = () => {
        this.activeNodes.delete(entry);
        try {
          osc1.disconnect();
          osc2.disconnect();
          harmGain.disconnect();
          masterGain.disconnect();
        } catch (_e) {
          // Ignore already disconnected nodes
        }
      };

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + duration + 0.02);
      osc2.stop(now + duration + 0.02);
    }

    playMotif() {
      if (!this.ctx || this.ctx.state !== 'running') return;
      if (this.muted || this.volume <= 0) return;
      // Insistent, crisp 3-tone ergonomic chime pattern
      this.playPulse(0.00, 784, 1568, 0.17); // G5 + G6
      this.playPulse(0.20, 988, 1976, 0.17); // B5 + B6
      this.playPulse(0.42, 784, 1568, 0.30); // G5 + G6 sustained
    }

    fireBeat() {
      if (!this.isAlarming) return;
      this.triggerVibration();
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'running') {
        this.playMotif();
      } else {
        ctx.resume().then(() => {
          if (this.isAlarming && ctx.state === 'running') {
            this.playMotif();
          }
        }).catch(() => {});
      }
    }

    startLoop() {
      this.stop();
      this.isAlarming = true;
      this.fireBeat();
      this.loopInterval = window.setInterval(() => {
        this.fireBeat();
      }, 1350);
    }

    silenceActiveNodes() {
      const ctx = this.ctx;
      const now = ctx ? ctx.currentTime : 0;
      for (const entry of this.activeNodes) {
        try {
          entry.masterGain.gain.cancelScheduledValues(now);
          entry.masterGain.gain.setValueAtTime(0.0001, now);
          entry.osc1.stop(now + 0.005);
          entry.osc2.stop(now + 0.005);
        } catch (_e) {
          // Node may already be stopped
        }
      }
      this.activeNodes.clear();
    }

    stop() {
      this.isAlarming = false;
      if (this.loopInterval !== null) {
        window.clearInterval(this.loopInterval);
        this.loopInterval = null;
      }
      this.silenceActiveNodes();
      this.stopVibration();
    }

    async playTest() {
      await this.unlock();
      if (this.muted || this.volume <= 0) {
        return false;
      }
      this.silenceActiveNodes();
      this.playMotif();
      this.triggerVibration();
      return true;
    }
  }

  // ---------------------------------------------------------------------------
  // State Management + LocalStorage Persistence
  // ---------------------------------------------------------------------------
  function createDefaultState() {
    return {
      status: 'IDLE', // IDLE | RUNNING | PAUSED | AWAITING_CONFIRMATION | DAY_ENDED
      phase: 'SITTING', // SITTING | STRETCH_WATER | STANDING
      targetEndTime: null,
      pausedRemainingMs: null,
      cycleCountedForCurrentCompletion: false,
      cyclesToday: 0,
      cyclesDate: getLocalDateKey(),
      durationsMin: { ...DEFAULT_DURATIONS_MIN },
      debugMode: false,
      muted: false,
      volume: 0.8,
      wakeLockEnabled: false,
      visualAlertEnabled: true,
      notificationsEnabled: false,
      ntfyEnabled: false,
      ntfyTopic: '',
      ntfyIntervalSec: 20
    };
  }

  function loadState() {
    const fallback = createDefaultState();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;

      const validStatus = ['IDLE', 'RUNNING', 'PAUSED', 'AWAITING_CONFIRMATION', 'DAY_ENDED'].includes(parsed.status)
        ? parsed.status
        : 'IDLE';
      const validPhase = PHASE_ORDER.includes(parsed.phase) ? parsed.phase : 'SITTING';

      const durationsMin = {
        SITTING: clampInt(parsed.durationsMin?.SITTING, 1, 180, DEFAULT_DURATIONS_MIN.SITTING),
        STRETCH_WATER: clampInt(parsed.durationsMin?.STRETCH_WATER, 1, 60, DEFAULT_DURATIONS_MIN.STRETCH_WATER),
        STANDING: clampInt(parsed.durationsMin?.STANDING, 1, 120, DEFAULT_DURATIONS_MIN.STANDING)
      };

      const today = getLocalDateKey();
      const sameDay = parsed.cyclesDate === today;

      return {
        status: validStatus,
        phase: validPhase,
        targetEndTime: typeof parsed.targetEndTime === 'number' && Number.isFinite(parsed.targetEndTime)
          ? parsed.targetEndTime
          : null,
        pausedRemainingMs: typeof parsed.pausedRemainingMs === 'number' && Number.isFinite(parsed.pausedRemainingMs)
          ? Math.max(0, parsed.pausedRemainingMs)
          : null,
        cycleCountedForCurrentCompletion: Boolean(parsed.cycleCountedForCurrentCompletion),
        cyclesToday: sameDay ? Math.max(0, Number.parseInt(parsed.cyclesToday, 10) || 0) : 0,
        cyclesDate: today,
        durationsMin,
        debugMode: Boolean(parsed.debugMode),
        muted: Boolean(parsed.muted),
        volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.min(1, Math.max(0, parsed.volume))
          : 0.8,
        wakeLockEnabled: Boolean(parsed.wakeLockEnabled),
        visualAlertEnabled: parsed.visualAlertEnabled !== undefined ? Boolean(parsed.visualAlertEnabled) : true,
        notificationsEnabled: Boolean(parsed.notificationsEnabled),
        ntfyEnabled: Boolean(parsed.ntfyEnabled),
        ntfyTopic: typeof parsed.ntfyTopic === 'string' ? parsed.ntfyTopic.trim() : '',
        ntfyIntervalSec: clampInt(parsed.ntfyIntervalSec, 15, 60, 20)
      };
    } catch (_err) {
      return fallback;
    }
  }

  const state = loadState();
  const alarm = new AlarmEngine();
  alarm.setPreferences({
    muted: state.muted,
    volume: state.volume,
    vibrateEnabled: state.visualAlertEnabled
  });

  let wakeLockSentinel = null;
  let toastTimeout = null;
  let visualTestTimeout = null;
  let titleFlashInterval = null;
  let titleFlashToggle = false;
  let alertNotifInterval = null;
  let alertNotifCount = 0;
  let lastNtfyError = false;
  let tickInterval = null;

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota errors in restricted browsing modes
    }
  }

  function getPhaseDurationMs(phaseId) {
    if (state.debugMode) return DEBUG_DURATION_MS;
    const mins = state.durationsMin[phaseId] || DEFAULT_DURATIONS_MIN[phaseId];
    return mins * 60 * 1000;
  }

  function getNextPhase(phaseId) {
    const idx = PHASE_ORDER.indexOf(phaseId);
    return PHASE_ORDER[(idx + 1) % PHASE_ORDER.length];
  }

  function getRemainingMs() {
    if (state.status === 'RUNNING' && state.targetEndTime) {
      return Math.max(0, state.targetEndTime - Date.now());
    }
    if (state.status === 'PAUSED' && typeof state.pausedRemainingMs === 'number') {
      return Math.max(0, state.pausedRemainingMs);
    }
    if (state.status === 'AWAITING_CONFIRMATION') {
      return 0;
    }
    return getPhaseDurationMs(state.phase);
  }

  function checkDailyRollover() {
    const today = getLocalDateKey();
    if (state.cyclesDate !== today) {
      state.cyclesDate = today;
      state.cyclesToday = 0;
      saveState();
      renderCycles();
    }
  }

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const dom = {
    body: document.body,
    workdayClock: document.getElementById('workday-clock'),
    debugBanner: document.getElementById('debug-banner'),
    cyclesToday: document.getElementById('cycles-today'),
    btnMute: document.getElementById('btn-mute'),
    iconSoundOn: document.querySelector('.icon-sound-on'),
    iconSoundOff: document.querySelector('.icon-sound-off'),
    muteLabel: document.getElementById('mute-label'),
    btnTestSound: document.getElementById('btn-test-sound'),
    btnSettings: document.getElementById('btn-settings'),

    audioUnlockBanner: document.getElementById('audio-unlock-banner'),
    btnReunlockAudio: document.getElementById('btn-reunlock-audio'),

    dialTicks: document.getElementById('dial-ticks'),
    dialProgress: document.getElementById('dial-progress'),
    phaseBadge: document.getElementById('phase-badge'),
    timerDisplay: document.getElementById('timer-display'),
    timerSubstatus: document.getElementById('timer-substatus'),

    stepItems: {
      SITTING: document.getElementById('step-SITTING'),
      STRETCH_WATER: document.getElementById('step-STRETCH_WATER'),
      STANDING: document.getElementById('step-STANDING')
    },
    stepDurations: {
      SITTING: document.getElementById('step-dur-SITTING'),
      STRETCH_WATER: document.getElementById('step-dur-STRETCH_WATER'),
      STANDING: document.getElementById('step-dur-STANDING')
    },

    postureIcon: document.getElementById('posture-icon'),
    postureTitle: document.getElementById('posture-title'),
    postureInstruction: document.getElementById('posture-instruction'),

    btnStartAudio: document.getElementById('btn-start-audio'),
    btnStartLabel: document.getElementById('btn-start-label'),
    activeControls: document.getElementById('active-controls'),
    btnPauseResume: document.getElementById('btn-pause-resume'),
    btnPauseResumeLabel: document.getElementById('btn-pause-resume-label'),
    btnResetPhase: document.getElementById('btn-reset-phase'),
    btnSkipPhase: document.getElementById('btn-skip-phase'),

    toggleWakeLock: document.getElementById('toggle-wakelock'),
    wakeLockStatus: document.getElementById('wakelock-status'),

    // Blocking Phase-End Modal
    phaseModal: document.getElementById('phase-modal'),
    alarmIndicatorText: document.getElementById('alarm-indicator-text'),
    phaseModalTitle: document.getElementById('phase-modal-title'),
    phaseModalSubtitle: document.getElementById('phase-modal-subtitle'),
    phaseModalNextLabel: document.getElementById('phase-modal-next-label'),
    phaseModalNextText: document.getElementById('phase-modal-next-text'),
    modalPushStatus: document.getElementById('modal-push-status'),
    btnModalPrimary: document.getElementById('btn-modal-primary'),
    btnModalSecondary: document.getElementById('btn-modal-secondary'),

    // Skip Confirmation Modal
    skipModal: document.getElementById('skip-modal'),
    skipModalDesc: document.getElementById('skip-modal-desc'),
    btnSkipCancel: document.getElementById('btn-skip-cancel'),
    btnSkipConfirm: document.getElementById('btn-skip-confirm'),

    // Settings Modal
    settingsModal: document.getElementById('settings-modal'),
    btnCloseSettings: document.getElementById('btn-close-settings'),
    btnSaveSettings: document.getElementById('btn-save-settings'),
    toggleDebug: document.getElementById('toggle-debug'),
    durationsGroup: document.getElementById('durations-group'),
    inputDurSitting: document.getElementById('input-dur-sitting'),
    inputDurStretch: document.getElementById('input-dur-stretch'),
    inputDurStanding: document.getElementById('input-dur-standing'),
    btnRestoreDefaults: document.getElementById('btn-restore-defaults'),
    inputVolume: document.getElementById('input-volume'),
    volumeValue: document.getElementById('volume-value'),
    btnSettingsTestSound: document.getElementById('btn-settings-test-sound'),
    toggleSettingsMute: document.getElementById('toggle-settings-mute'),
    toggleVisualAlert: document.getElementById('toggle-visual-alert'),
    toggleNotifications: document.getElementById('toggle-notifications'),
    notificationsStatus: document.getElementById('notifications-status'),
    toggleNtfy: document.getElementById('toggle-ntfy'),
    ntfyConfigFields: document.getElementById('ntfy-config-fields'),
    inputNtfyTopic: document.getElementById('input-ntfy-topic'),
    btnGenerateNtfy: document.getElementById('btn-generate-ntfy'),
    selectNtfyInterval: document.getElementById('select-ntfy-interval'),
    btnTestNtfy: document.getElementById('btn-test-ntfy'),
    settingsCyclesCount: document.getElementById('settings-cycles-count'),
    btnResetCycles: document.getElementById('btn-reset-cycles'),

    testVisualFlash: document.getElementById('test-visual-flash'),
    toast: document.getElementById('toast')
  };

  // Dial SVG Geometry
  const DIAL_RADIUS = 148;
  const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;
  dom.dialProgress.style.strokeDasharray = `${DIAL_CIRCUMFERENCE}`;

  function buildDialTicks() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 60; i++) {
      const angle = (i / 60) * Math.PI * 2;
      const isMajor = i % 5 === 0;
      const rOuter = 171;
      const rInner = isMajor ? 161 : 165.5;
      const x1 = 180 + rInner * Math.cos(angle);
      const y1 = 180 + rInner * Math.sin(angle);
      const x2 = 180 + rOuter * Math.cos(angle);
      const y2 = 180 + rOuter * Math.sin(angle);

      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', x1.toFixed(1));
      line.setAttribute('y1', y1.toFixed(1));
      line.setAttribute('x2', x2.toFixed(1));
      line.setAttribute('y2', y2.toFixed(1));
      if (isMajor) line.classList.add('major');
      frag.appendChild(line);
    }
    dom.dialTicks.appendChild(frag);
  }

  // ---------------------------------------------------------------------------
  // Toast & Visual Test Preview Helpers
  // ---------------------------------------------------------------------------
  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    if (toastTimeout) window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
      dom.toast.hidden = true;
    }, 2800);
  }

  function triggerVisualTestPreview() {
    if (!state.visualAlertEnabled) return;
    if (visualTestTimeout) {
      window.clearTimeout(visualTestTimeout);
      visualTestTimeout = null;
    }
    // Restart CSS animations cleanly
    dom.body.classList.remove('is-testing-alert');
    dom.testVisualFlash.hidden = true;
    void dom.testVisualFlash.offsetWidth;
    dom.body.classList.add('is-testing-alert');
    dom.testVisualFlash.hidden = false;

    visualTestTimeout = window.setTimeout(() => {
      dom.body.classList.remove('is-testing-alert');
      dom.testVisualFlash.hidden = true;
      visualTestTimeout = null;
    }, 980);
  }

  // ---------------------------------------------------------------------------
  // Wake Lock API
  // ---------------------------------------------------------------------------
  function isWakeLockSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  function updateWakeLockUI() {
    if (!isWakeLockSupported()) {
      dom.toggleWakeLock.checked = false;
      dom.toggleWakeLock.disabled = true;
      dom.wakeLockStatus.textContent = 'Não suportado neste navegador';
      dom.wakeLockStatus.classList.remove('is-active');
      return;
    }

    dom.toggleWakeLock.disabled = false;
    dom.toggleWakeLock.checked = state.wakeLockEnabled;

    if (!state.wakeLockEnabled) {
      dom.wakeLockStatus.textContent = 'Desativado';
      dom.wakeLockStatus.classList.remove('is-active');
    } else if (wakeLockSentinel) {
      dom.wakeLockStatus.textContent = 'Tela ativa na mesa (Wake Lock ligado)';
      dom.wakeLockStatus.classList.add('is-active');
    } else {
      dom.wakeLockStatus.textContent = 'Ativando ao manter a aba em foco...';
      dom.wakeLockStatus.classList.remove('is-active');
    }
  }

  async function syncWakeLock() {
    if (!isWakeLockSupported()) {
      updateWakeLockUI();
      return;
    }

    if (state.wakeLockEnabled && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        try {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
          wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
            updateWakeLockUI();
          });
        } catch (_err) {
          wakeLockSentinel = null;
        }
      }
    } else if (!state.wakeLockEnabled && wakeLockSentinel) {
      try {
        await wakeLockSentinel.release();
      } catch (_err) {
        // Ignore release error
      }
      wakeLockSentinel = null;
    }

    updateWakeLockUI();
  }

  // ---------------------------------------------------------------------------
  // Browser Notifications (Visual Support Only)
  // ---------------------------------------------------------------------------
  function isNotificationSupported() {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  function updateNotificationsUI() {
    if (!isNotificationSupported()) {
      dom.toggleNotifications.checked = false;
      dom.toggleNotifications.disabled = true;
      dom.notificationsStatus.textContent = 'Não suportado neste navegador.';
      return;
    }

    const perm = Notification.permission;
    dom.toggleNotifications.disabled = false;

    if (perm === 'denied') {
      state.notificationsEnabled = false;
      dom.toggleNotifications.checked = false;
      dom.notificationsStatus.textContent = 'Permissão bloqueada nas configurações do navegador.';
    } else if (state.notificationsEnabled && perm === 'granted') {
      dom.toggleNotifications.checked = true;
      dom.notificationsStatus.textContent = 'Ativadas como apoio visual ao fim de cada bloco.';
    } else {
      dom.toggleNotifications.checked = false;
      dom.notificationsStatus.textContent = 'Desativadas (opcional — apenas apoio visual).';
    }
  }

  function sendPhaseNotification(phaseId, attemptNum = 1) {
    if (!state.notificationsEnabled || !isNotificationSupported()) return;
    if (Notification.permission !== 'granted') return;

    const info = PHASES[phaseId];
    const next = PHASES[getNextPhase(phaseId)];
    const body = phaseId === 'STANDING'
      ? `Ciclo concluído (${state.cyclesToday} hoje). Confirme na aba para silenciar e reiniciar ou finalizar.`
      : `Próxima fase: ${next.title} — ${next.instruction} (confirme na aba para parar o alerta).`;

    try {
      const notif = new Notification(`Ciclo Postural: ${info.completedTitle} (#${attemptNum})`, {
        body,
        icon: './icon-192.png',
        badge: './icon-192.png',
        tag: `ciclo-postural-phase-end-${attemptNum}`,
        renotify: true
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch (_err) {
      // Ignore notification errors in restricted contexts
    }
  }

  // ---------------------------------------------------------------------------
  // Apple Watch / Mobile Continuous Push via ntfy (Zero-Backend)
  // ---------------------------------------------------------------------------
  function buildNtfyEndpoint(topicInput, { title, priority = 'urgent', tags = 'rotating_light,alarm_clock' }) {
    const raw = String(topicInput || '').trim();
    if (!raw) return null;

    let baseUrl;
    if (/^https?:\/\//i.test(raw)) {
      baseUrl = raw.replace(/\/+$/, '');
    } else {
      const cleanTopic = raw.replace(/^\/+/, '').replace(/\s+/g, '-');
      if (!cleanTopic) return null;
      baseUrl = `https://ntfy.sh/${encodeURIComponent(cleanTopic)}`;
    }

    const params = new URLSearchParams();
    if (title) params.set('title', title);
    if (priority) params.set('priority', priority);
    if (tags) params.set('tags', tags);
    return `${baseUrl}?${params.toString()}`;
  }

  function updateModalPushStatus() {
    if (!dom.modalPushStatus) return;
    const hasNtfy = state.ntfyEnabled && Boolean(state.ntfyTopic.trim());
    const hasBrowserNotif = state.notificationsEnabled && isNotificationSupported() && Notification.permission === 'granted';

    if (state.status !== 'AWAITING_CONFIRMATION' || (!hasNtfy && !hasBrowserNotif)) {
      dom.modalPushStatus.hidden = true;
      return;
    }

    const targets = [];
    if (hasNtfy) targets.push('Apple Watch (ntfy)');
    if (hasBrowserNotif) targets.push('Navegador');

    const statusSuffix = lastNtfyError && hasNtfy
      ? ' · erro ao enviar ntfy (verifique rede/tópico)'
      : ` · repetindo a cada ${state.ntfyIntervalSec}s até confirmar`;

    dom.modalPushStatus.textContent =
      `${targets.join(' + ')}: alerta #${Math.max(1, alertNotifCount)} enviado${statusSuffix}`;
    dom.modalPushStatus.hidden = false;
  }

  async function sendNtfyPush({ title, body, priority = 'urgent', tags = 'rotating_light,alarm_clock' }) {
    const endpoint = buildNtfyEndpoint(state.ntfyTopic, { title, priority, tags });
    if (!endpoint) return false;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body
      });
      return response.ok;
    } catch (_err) {
      return false;
    }
  }

  async function dispatchAlertNudge(phaseId) {
    if (state.status !== 'AWAITING_CONFIRMATION') return;

    alertNotifCount += 1;
    const attempt = alertNotifCount;
    const info = PHASES[phaseId];
    const next = PHASES[getNextPhase(phaseId)];

    // 1. Browser notification (repeating)
    sendPhaseNotification(phaseId, attempt);

    // 2. Apple Watch / Mobile urgent push via ntfy (repeating)
    if (state.ntfyEnabled && state.ntfyTopic.trim()) {
      const title = attempt === 1
        ? `Ciclo Postural: ${info.completedTitle}`
        : `Ciclo Postural (${attempt}º aviso): ${info.completedTitle}`;
      const body = phaseId === 'STANDING'
        ? `Ciclo completo (${state.cyclesToday} hoje)! Volte ao tablet/desktop e confirme para parar este alerta.`
        : `Próxima fase: ${next.title} — ${next.instruction} Confirme no tablet/desktop para parar os avisos.`;

      updateModalPushStatus();
      const ok = await sendNtfyPush({ title, body });
      lastNtfyError = !ok;
    }

    updateModalPushStatus();
  }

  function startAlertNotificationLoop() {
    stopAlertNotificationLoop();
    alertNotifCount = 0;
    lastNtfyError = false;

    const hasNtfy = state.ntfyEnabled && Boolean(state.ntfyTopic.trim());
    const hasBrowserNotif = state.notificationsEnabled && isNotificationSupported() && Notification.permission === 'granted';
    if (!hasNtfy && !hasBrowserNotif) {
      updateModalPushStatus();
      return;
    }

    // Immediate nudge #1
    dispatchAlertNudge(state.phase);

    // Continuous repeat until user clicks OK / Reiniciar ciclo / Finalizar expediente
    const intervalMs = Math.max(15, state.ntfyIntervalSec) * 1000;
    alertNotifInterval = window.setInterval(() => {
      if (state.status !== 'AWAITING_CONFIRMATION') {
        stopAlertNotificationLoop();
        return;
      }
      dispatchAlertNudge(state.phase);
    }, intervalMs);
  }

  function stopAlertNotificationLoop() {
    if (alertNotifInterval !== null) {
      window.clearInterval(alertNotifInterval);
      alertNotifInterval = null;
    }
    alertNotifCount = 0;
    lastNtfyError = false;
    if (dom.modalPushStatus) {
      dom.modalPushStatus.hidden = true;
    }
  }

  function generatePrivateNtfyTopic() {
    const suffix = String(Math.floor(100000 + Math.random() * 900000));
    return `ciclo-postural-${suffix}`;
  }

  // ---------------------------------------------------------------------------
  // Document Title & Audio Unlock Banner
  // ---------------------------------------------------------------------------
  function stopTitleFlash() {
    if (titleFlashInterval !== null) {
      window.clearInterval(titleFlashInterval);
      titleFlashInterval = null;
    }
  }

  function updateDocumentTitle(remainingMs) {
    if (state.status === 'AWAITING_CONFIRMATION') {
      if (titleFlashInterval === null) {
        const phaseName = PHASES[state.phase].shortName;
        titleFlashToggle = true;
        document.title = `🔔 ${phaseName} concluído! — Ciclo Postural`;
        titleFlashInterval = window.setInterval(() => {
          titleFlashToggle = !titleFlashToggle;
          document.title = titleFlashToggle
            ? `🔔 ${phaseName} concluído! — Ciclo Postural`
            : 'Confirme para silenciar — Ciclo Postural';
        }, 1000);
      }
      return;
    }

    stopTitleFlash();

    if (state.status === 'RUNNING') {
      document.title = `${formatMMSS(remainingMs)} · ${PHASES[state.phase].shortName} — Ciclo Postural`;
    } else if (state.status === 'PAUSED') {
      document.title = `Pausado ${formatMMSS(remainingMs)} · ${PHASES[state.phase].shortName}`;
    } else {
      document.title = 'Ciclo Postural — 40 · 5 · 15';
    }
  }

  function updateAudioUnlockBanner() {
    const needsUnlockNotice =
      (state.status === 'RUNNING' || state.status === 'PAUSED') &&
      !alarm.isUnlocked() &&
      !state.muted;
    dom.audioUnlockBanner.hidden = !needsUnlockNotice;
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function renderClock() {
    const now = new Date();
    const hour = now.getHours();
    const inWorkday = hour >= 8 && hour < 17;
    const statusLabel = inWorkday ? 'Expediente 08:00–17:00' : 'Fora do horário 08:00–17:00';
    dom.workdayClock.textContent = `${statusLabel} · ${formatClockHHMM(now)}`;
  }

  function renderCycles() {
    dom.cyclesToday.textContent = String(state.cyclesToday);
    dom.settingsCyclesCount.textContent = String(state.cyclesToday);
  }

  function renderSoundControls() {
    const isMuted = state.muted || state.volume === 0;
    dom.btnMute.setAttribute('aria-pressed', String(isMuted));
    dom.btnMute.setAttribute('aria-label', isMuted ? 'Reativar som do alarme' : 'Silenciar alarme');
    dom.iconSoundOn.hidden = isMuted;
    dom.iconSoundOff.hidden = !isMuted;
    dom.muteLabel.textContent = isMuted ? 'Mudo' : 'Som';

    const volPercent = Math.round(state.volume * 100);
    dom.inputVolume.value = String(volPercent);
    dom.volumeValue.textContent = `${volPercent}%`;
    dom.toggleSettingsMute.checked = state.muted;

    if (state.status === 'AWAITING_CONFIRMATION') {
      dom.alarmIndicatorText.textContent = isMuted
        ? 'Som silenciado (mute) — confirme para avançar'
        : alarm.isUnlocked()
          ? 'Alarme ativo em loop — confirme para silenciar'
          : 'Toque em confirmar para avançar (áudio bloqueado após recarga)';
    }
  }

  function renderStepper() {
    const currentIndex = PHASE_ORDER.indexOf(state.phase);
    for (let i = 0; i < PHASE_ORDER.length; i++) {
      const id = PHASE_ORDER[i];
      const item = dom.stepItems[id];
      const durLabel = dom.stepDurations[id];

      durLabel.textContent = formatDurationBadge(getPhaseDurationMs(id), state.debugMode);
      item.classList.remove('is-active', 'is-done');

      if (state.status === 'DAY_ENDED') {
        item.classList.add('is-done');
      } else if (i < currentIndex) {
        item.classList.add('is-done');
      } else if (i === currentIndex) {
        item.classList.add('is-active');
      }
    }
  }

  function renderTimerAndDial() {
    const totalMs = getPhaseDurationMs(state.phase);
    const remainingMs = getRemainingMs();
    const progressRatio = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
    const offset = DIAL_CIRCUMFERENCE * (1 - progressRatio);

    dom.dialProgress.style.strokeDashoffset = `${offset}`;
    dom.timerDisplay.textContent = formatMMSS(remainingMs);

    if (state.status === 'RUNNING' && state.targetEndTime) {
      const endDate = new Date(state.targetEndTime);
      dom.timerSubstatus.textContent = `Termina às ${formatClockHHMM(endDate)}`;
    } else if (state.status === 'PAUSED') {
      dom.timerSubstatus.textContent = 'Temporizador pausado';
    } else if (state.status === 'AWAITING_CONFIRMATION') {
      dom.timerSubstatus.textContent = 'Aguardando confirmação';
    } else if (state.status === 'DAY_ENDED') {
      dom.timerSubstatus.textContent = `Expediente encerrado · ${state.cyclesToday} ciclo(s) hoje`;
    } else {
      dom.timerSubstatus.textContent = 'Pronto para iniciar';
    }

    updateDocumentTitle(remainingMs);
  }

  function renderPhaseDetails() {
    const info = PHASES[state.phase];
    dom.body.dataset.phase = state.phase;
    dom.body.dataset.status = state.status;
    dom.body.dataset.visualAlert = state.visualAlertEnabled ? 'on' : 'off';
    dom.debugBanner.hidden = !state.debugMode;

    if (state.status === 'DAY_ENDED') {
      dom.phaseBadge.textContent = 'EXPEDIENTE FINALIZADO';
      dom.postureTitle.textContent = 'Expediente encerrado';
      dom.postureInstruction.textContent = `Você concluiu ${state.cyclesToday} ciclo(s) postural(is) hoje. Bom descanso!`;
      dom.postureIcon.innerHTML = PHASES.STANDING.iconSvg;
    } else {
      dom.phaseBadge.textContent = info.badge;
      dom.postureTitle.textContent = info.title;
      dom.postureInstruction.textContent = info.instruction;
      dom.postureIcon.innerHTML = info.iconSvg;
    }
  }

  function renderActionButtons() {
    const isIdleOrEnded = state.status === 'IDLE' || state.status === 'DAY_ENDED';
    dom.btnStartAudio.hidden = !isIdleOrEnded;
    dom.activeControls.hidden = isIdleOrEnded;

    if (state.status === 'DAY_ENDED') {
      dom.btnStartLabel.textContent = 'Ativar áudio e iniciar novo ciclo';
    } else {
      dom.btnStartLabel.textContent = 'Ativar áudio e iniciar';
    }

    if (state.status === 'PAUSED') {
      dom.btnPauseResumeLabel.textContent = 'Retomar';
    } else {
      dom.btnPauseResumeLabel.textContent = 'Pausar';
    }
  }

  function renderBlockingModal() {
    if (state.status !== 'AWAITING_CONFIRMATION') {
      dom.phaseModal.hidden = true;
      return;
    }

    const finished = PHASES[state.phase];
    const nextPhaseId = getNextPhase(state.phase);
    const nextPhase = PHASES[nextPhaseId];
    const nextBadge = formatDurationBadge(getPhaseDurationMs(nextPhaseId), state.debugMode);

    dom.phaseModalTitle.textContent = finished.completedTitle;
    dom.phaseModalSubtitle.textContent = finished.completedSubtitle;

    if (state.phase === 'SITTING') {
      dom.phaseModalNextLabel.textContent = 'Próxima fase · Alongamento e água';
      dom.phaseModalNextText.textContent = nextPhase.instruction;
      dom.btnModalPrimary.textContent = `OK — Iniciar alongamento (${nextBadge})`;
      dom.btnModalSecondary.hidden = true;
    } else if (state.phase === 'STRETCH_WATER') {
      dom.phaseModalNextLabel.textContent = 'Próxima fase · Trabalhando em pé';
      dom.phaseModalNextText.textContent = nextPhase.instruction;
      dom.btnModalPrimary.textContent = `OK — Iniciar em pé (${nextBadge})`;
      dom.btnModalSecondary.hidden = true;
    } else {
      // STANDING completed -> full cycle finished
      dom.phaseModalNextLabel.textContent = `Ciclos concluídos hoje: ${state.cyclesToday}`;
      dom.phaseModalNextText.textContent = `Para continuar o expediente: ${nextPhase.instruction}`;
      dom.btnModalPrimary.textContent = `Reiniciar ciclo (${nextBadge})`;
      dom.btnModalSecondary.textContent = 'Finalizar expediente';
      dom.btnModalSecondary.hidden = false;
    }

    renderSoundControls();
    updateModalPushStatus();
    dom.phaseModal.hidden = false;

    // Close auxiliary modals if they were open when timer ended
    dom.skipModal.hidden = true;
    dom.settingsModal.hidden = true;
  }

  function renderSettingsFields() {
    dom.toggleDebug.checked = state.debugMode;
    dom.inputDurSitting.value = String(state.durationsMin.SITTING);
    dom.inputDurStretch.value = String(state.durationsMin.STRETCH_WATER);
    dom.inputDurStanding.value = String(state.durationsMin.STANDING);

    const disableCustomInputs = state.debugMode;
    dom.durationsGroup.classList.toggle('is-disabled', disableCustomInputs);
    dom.inputDurSitting.disabled = disableCustomInputs;
    dom.inputDurStretch.disabled = disableCustomInputs;
    dom.inputDurStanding.disabled = disableCustomInputs;

    renderSoundControls();
    dom.toggleVisualAlert.checked = state.visualAlertEnabled;
    dom.toggleNtfy.checked = state.ntfyEnabled;
    dom.inputNtfyTopic.value = state.ntfyTopic;
    dom.selectNtfyInterval.value = String(state.ntfyIntervalSec);
    dom.ntfyConfigFields.classList.toggle('is-disabled', !state.ntfyEnabled);
    updateNotificationsUI();
    renderCycles();
  }

  function renderAll() {
    renderClock();
    renderCycles();
    renderPhaseDetails();
    renderStepper();
    renderTimerAndDial();
    renderActionButtons();
    renderSoundControls();
    renderBlockingModal();
    updateWakeLockUI();
    updateAudioUnlockBanner();
  }

  // ---------------------------------------------------------------------------
  // State Transitions
  // ---------------------------------------------------------------------------
  function startPhase(phaseId) {
    alarm.stop();
    stopAlertNotificationLoop();
    stopTitleFlash();
    checkDailyRollover();

    const durationMs = getPhaseDurationMs(phaseId);
    state.phase = phaseId;
    state.status = 'RUNNING';
    state.targetEndTime = Date.now() + durationMs;
    state.pausedRemainingMs = null;
    state.cycleCountedForCurrentCompletion = false;

    saveState();
    renderAll();
    syncWakeLock();
  }

  function enterAwaitingConfirmation() {
    if (state.status === 'AWAITING_CONFIRMATION') return;

    checkDailyRollover();
    state.status = 'AWAITING_CONFIRMATION';
    state.targetEndTime = null;
    state.pausedRemainingMs = 0;

    if (state.phase === 'STANDING' && !state.cycleCountedForCurrentCompletion) {
      state.cyclesToday += 1;
      state.cycleCountedForCurrentCompletion = true;
    }

    saveState();
    alarm.startLoop();
    startAlertNotificationLoop();
    renderAll();
  }

  function reconcileTimer() {
    checkDailyRollover();

    if (state.status === 'RUNNING' && state.targetEndTime) {
      const remaining = state.targetEndTime - Date.now();
      if (remaining <= 0) {
        enterAwaitingConfirmation();
        return;
      }
      renderTimerAndDial();
    } else if (state.status === 'AWAITING_CONFIRMATION') {
      if (!alarm.isAlarming) {
        alarm.startLoop();
      }
      if (alertNotifInterval === null && alertNotifCount === 0) {
        startAlertNotificationLoop();
      }
      renderBlockingModal();
      renderTimerAndDial();
    } else {
      renderTimerAndDial();
    }
  }

  async function handleStartFirstClick() {
    await alarm.unlock();
    const targetPhase = state.status === 'DAY_ENDED' ? 'SITTING' : state.phase;
    startPhase(targetPhase);
    showToast('Áudio ativado e ciclo iniciado');
  }

  async function handlePauseResume() {
    await alarm.unlock();
    if (state.status === 'RUNNING') {
      const remaining = getRemainingMs();
      state.status = 'PAUSED';
      state.pausedRemainingMs = remaining;
      state.targetEndTime = null;
      saveState();
      renderAll();
    } else if (state.status === 'PAUSED') {
      const remaining = typeof state.pausedRemainingMs === 'number' && state.pausedRemainingMs > 0
        ? state.pausedRemainingMs
        : getPhaseDurationMs(state.phase);
      state.status = 'RUNNING';
      state.targetEndTime = Date.now() + remaining;
      state.pausedRemainingMs = null;
      saveState();
      renderAll();
      syncWakeLock();
    }
  }

  function handleResetPhase() {
    alarm.stop();
    stopAlertNotificationLoop();
    const durationMs = getPhaseDurationMs(state.phase);
    if (state.status === 'RUNNING') {
      state.targetEndTime = Date.now() + durationMs;
      state.pausedRemainingMs = null;
    } else if (state.status === 'PAUSED') {
      state.pausedRemainingMs = durationMs;
      state.targetEndTime = null;
    }
    saveState();
    renderAll();
    showToast(`Fase ${PHASES[state.phase].shortName} resetada`);
  }

  function openSkipModal() {
    if (state.status === 'AWAITING_CONFIRMATION') return;
    const nextId = getNextPhase(state.phase);
    const extra = state.phase === 'STANDING'
      ? ' (pular não contabiliza ciclo concluído)'
      : '';
    dom.skipModalDesc.textContent =
      `Avançar de "${PHASES[state.phase].title}" diretamente para "${PHASES[nextId].title}"${extra}?`;
    dom.skipModal.hidden = false;
  }

  async function confirmSkipPhase() {
    dom.skipModal.hidden = true;
    await alarm.unlock();
    const nextId = getNextPhase(state.phase);
    startPhase(nextId);
    showToast(`Avançado para ${PHASES[nextId].title}`);
  }

  function handleModalPrimaryConfirm() {
    // Immediately stop alarm sound, continuous push notifications, vibration, and visual flash/shake
    alarm.stop();
    stopAlertNotificationLoop();
    stopTitleFlash();
    alarm.unlock().catch(() => {});

    const nextId = getNextPhase(state.phase);
    startPhase(nextId);
  }

  function handleModalEndWorkday() {
    // Immediately stop alarm sound and continuous push notifications
    alarm.stop();
    stopAlertNotificationLoop();
    stopTitleFlash();

    state.status = 'DAY_ENDED';
    state.phase = 'SITTING';
    state.targetEndTime = null;
    state.pausedRemainingMs = null;
    state.cycleCountedForCurrentCompletion = false;

    saveState();
    renderAll();
    showToast('Expediente finalizado. Até amanhã!');
  }

  // ---------------------------------------------------------------------------
  // Settings & Audio Handlers
  // ---------------------------------------------------------------------------
  function applyDurationChange() {
    const durationMs = getPhaseDurationMs(state.phase);
    if (state.status === 'RUNNING') {
      state.targetEndTime = Date.now() + durationMs;
    } else if (state.status === 'PAUSED') {
      state.pausedRemainingMs = durationMs;
    }
    saveState();
    renderAll();
  }

  function handleToggleMute() {
    state.muted = !state.muted;
    alarm.setPreferences({ muted: state.muted, volume: state.volume });
    saveState();
    renderSoundControls();
    updateAudioUnlockBanner();
    showToast(state.muted ? 'Alarme silenciado (mute)' : 'Som do alarme ativado');
  }

  async function handleTestSound() {
    triggerVisualTestPreview();
    if (state.muted || state.volume === 0) {
      showToast('Alerta visual testado (som no mudo — desative o mute para ouvir)');
      return;
    }
    const played = await alarm.playTest();
    updateAudioUnlockBanner();
    if (played) {
      showToast('Testando alarme sonoro e visual');
    }
  }

  function openSettings() {
    if (state.status === 'AWAITING_CONFIRMATION') return;
    renderSettingsFields();
    dom.settingsModal.hidden = false;
  }

  function closeSettings() {
    // Persist valid custom duration inputs
    const newSitting = clampInt(dom.inputDurSitting.value, 1, 180, state.durationsMin.SITTING);
    const newStretch = clampInt(dom.inputDurStretch.value, 1, 60, state.durationsMin.STRETCH_WATER);
    const newStanding = clampInt(dom.inputDurStanding.value, 1, 120, state.durationsMin.STANDING);

    const changed =
      newSitting !== state.durationsMin.SITTING ||
      newStretch !== state.durationsMin.STRETCH_WATER ||
      newStanding !== state.durationsMin.STANDING;

    state.durationsMin = {
      SITTING: newSitting,
      STRETCH_WATER: newStretch,
      STANDING: newStanding
    };

    state.ntfyTopic = dom.inputNtfyTopic.value.trim();
    state.ntfyIntervalSec = clampInt(dom.selectNtfyInterval.value, 15, 60, 20);

    dom.settingsModal.hidden = true;

    if (changed && !state.debugMode) {
      applyDurationChange();
      showToast(`Durações atualizadas (${newSitting}m / ${newStretch}m / ${newStanding}m)`);
    } else {
      saveState();
      renderAll();
    }
  }

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------
  function bindEvents() {
    dom.btnStartAudio.addEventListener('click', handleStartFirstClick);
    dom.btnPauseResume.addEventListener('click', handlePauseResume);
    dom.btnResetPhase.addEventListener('click', handleResetPhase);
    dom.btnSkipPhase.addEventListener('click', openSkipModal);

    dom.btnMute.addEventListener('click', handleToggleMute);
    dom.btnTestSound.addEventListener('click', handleTestSound);
    dom.btnSettings.addEventListener('click', openSettings);

    dom.btnReunlockAudio.addEventListener('click', async () => {
      await alarm.unlock();
      updateAudioUnlockBanner();
      if (alarm.isUnlocked()) {
        showToast('Áudio reativado');
      }
    });

    // Wake Lock toggle
    dom.toggleWakeLock.addEventListener('change', async () => {
      state.wakeLockEnabled = dom.toggleWakeLock.checked;
      saveState();
      await syncWakeLock();
      showToast(state.wakeLockEnabled ? 'Tela mantida acesa na mesa' : 'Wake Lock desativado');
    });

    // Blocking Phase-End Modal actions
    dom.btnModalPrimary.addEventListener('click', handleModalPrimaryConfirm);
    dom.btnModalSecondary.addEventListener('click', handleModalEndWorkday);

    // Skip Confirmation Modal actions
    dom.btnSkipCancel.addEventListener('click', () => {
      dom.skipModal.hidden = true;
    });
    dom.btnSkipConfirm.addEventListener('click', confirmSkipPhase);
    dom.skipModal.addEventListener('click', (e) => {
      if (e.target === dom.skipModal) dom.skipModal.hidden = true;
    });

    // Settings Modal actions
    dom.btnCloseSettings.addEventListener('click', closeSettings);
    dom.btnSaveSettings.addEventListener('click', closeSettings);
    dom.settingsModal.addEventListener('click', (e) => {
      if (e.target === dom.settingsModal) closeSettings();
    });

    // Escape closes non-blocking modals ONLY (never the blocking phase-end modal!)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!dom.skipModal.hidden) {
        dom.skipModal.hidden = true;
      } else if (!dom.settingsModal.hidden) {
        closeSettings();
      }
    });

    // Debug Preset Toggle (0:06 per phase without altering stored 40/5/15 defaults)
    dom.toggleDebug.addEventListener('change', () => {
      state.debugMode = dom.toggleDebug.checked;
      renderSettingsFields();
      applyDurationChange();
      showToast(
        state.debugMode
          ? 'Preset Debug ativado (0:06 por fase)'
          : `Preset Debug desativado (${state.durationsMin.SITTING}m / ${state.durationsMin.STRETCH_WATER}m / ${state.durationsMin.STANDING}m)`
      );
    });

    // Restore 40 / 5 / 15 defaults
    dom.btnRestoreDefaults.addEventListener('click', () => {
      state.durationsMin = { ...DEFAULT_DURATIONS_MIN };
      state.debugMode = false;
      renderSettingsFields();
      applyDurationChange();
      showToast('Padrão restaurado: 40m / 5m / 15m');
    });

    // Volume & Mute inside Settings
    dom.inputVolume.addEventListener('input', () => {
      const pct = clampInt(dom.inputVolume.value, 0, 100, 80);
      state.volume = pct / 100;
      if (pct > 0 && state.muted) {
        state.muted = false;
      }
      alarm.setPreferences({ muted: state.muted, volume: state.volume });
      saveState();
      renderSoundControls();
    });

    dom.toggleSettingsMute.addEventListener('change', () => {
      state.muted = dom.toggleSettingsMute.checked;
      alarm.setPreferences({ muted: state.muted, volume: state.volume });
      saveState();
      renderSoundControls();
      updateAudioUnlockBanner();
    });

    dom.btnSettingsTestSound.addEventListener('click', handleTestSound);

    // Intense visual alert toggle (screen flash, shake & vibration)
    dom.toggleVisualAlert.addEventListener('change', () => {
      state.visualAlertEnabled = dom.toggleVisualAlert.checked;
      alarm.setPreferences({ vibrateEnabled: state.visualAlertEnabled });
      saveState();
      renderPhaseDetails();
      showToast(
        state.visualAlertEnabled
          ? 'Alerta visual intenso ativado (piscar e tremer)'
          : 'Alerta visual intenso desativado'
      );
    });

    // Notifications toggle
    dom.toggleNotifications.addEventListener('change', async () => {
      if (!isNotificationSupported()) return;

      if (!dom.toggleNotifications.checked) {
        state.notificationsEnabled = false;
        saveState();
        updateNotificationsUI();
        return;
      }

      if (Notification.permission === 'granted') {
        state.notificationsEnabled = true;
        saveState();
        updateNotificationsUI();
        showToast('Notificações visuais ativadas');
        return;
      }

      if (Notification.permission === 'denied') {
        state.notificationsEnabled = false;
        saveState();
        updateNotificationsUI();
        showToast('Permissão de notificação bloqueada no navegador');
        return;
      }

      try {
        const result = await Notification.requestPermission();
        state.notificationsEnabled = result === 'granted';
        saveState();
        updateNotificationsUI();
        showToast(
          state.notificationsEnabled
            ? 'Notificações visuais ativadas'
            : 'Permissão de notificação não concedida'
        );
      } catch (_err) {
        state.notificationsEnabled = false;
        updateNotificationsUI();
      }
    });

    // Apple Watch / Mobile Continuous Push (ntfy) controls
    dom.toggleNtfy.addEventListener('change', () => {
      state.ntfyEnabled = dom.toggleNtfy.checked;
      if (state.ntfyEnabled && !state.ntfyTopic.trim()) {
        state.ntfyTopic = generatePrivateNtfyTopic();
        dom.inputNtfyTopic.value = state.ntfyTopic;
      }
      dom.ntfyConfigFields.classList.toggle('is-disabled', !state.ntfyEnabled);
      saveState();
      showToast(
        state.ntfyEnabled
          ? `ntfy ativado (${state.ntfyTopic}) · repete a cada ${state.ntfyIntervalSec}s`
          : 'Alertas no Apple Watch (ntfy) desativados'
      );
    });

    dom.inputNtfyTopic.addEventListener('input', () => {
      state.ntfyTopic = dom.inputNtfyTopic.value.trim();
      saveState();
    });

    dom.btnGenerateNtfy.addEventListener('click', () => {
      state.ntfyTopic = generatePrivateNtfyTopic();
      state.ntfyEnabled = true;
      dom.inputNtfyTopic.value = state.ntfyTopic;
      dom.toggleNtfy.checked = true;
      dom.ntfyConfigFields.classList.remove('is-disabled');
      saveState();
      showToast(`Tópico gerado: ${state.ntfyTopic}`);
    });

    dom.selectNtfyInterval.addEventListener('change', () => {
      state.ntfyIntervalSec = clampInt(dom.selectNtfyInterval.value, 15, 60, 20);
      saveState();
      showToast(`Repetição de alertas ajustada para cada ${state.ntfyIntervalSec}s`);
    });

    dom.btnTestNtfy.addEventListener('click', async () => {
      const topic = dom.inputNtfyTopic.value.trim();
      if (!topic) {
        showToast('Digite ou gere um tópico ntfy primeiro.');
        return;
      }
      state.ntfyTopic = topic;
      saveState();

      dom.btnTestNtfy.disabled = true;
      dom.btnTestNtfy.textContent = 'Enviando...';
      const ok = await sendNtfyPush({
        title: 'Ciclo Postural — Teste no Apple Watch',
        body: `Funcionando! Ao fim de cada fase, o alerta vai repetir a cada ${state.ntfyIntervalSec}s até você confirmar no tablet/desktop.`,
        priority: 'urgent',
        tags: 'white_check_mark,watch'
      });
      dom.btnTestNtfy.disabled = false;
      dom.btnTestNtfy.textContent = 'Testar no Watch';

      showToast(
        ok
          ? 'Teste enviado! Confira o alerta no iPhone / Apple Watch.'
          : 'Não foi possível enviar para o ntfy. Verifique a internet e o tópico.'
      );
    });

    // Reset daily cycle count
    dom.btnResetCycles.addEventListener('click', () => {
      state.cyclesToday = 0;
      state.cyclesDate = getLocalDateKey();
      saveState();
      renderCycles();
      showToast('Contador de ciclos de hoje zerado');
    });

    // Background resilience: immediately recalculate remaining time & re-acquire Wake Lock
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        reconcileTimer();
        renderClock();
        syncWakeLock();
      }
    });

    window.addEventListener('focus', () => {
      reconcileTimer();
      renderClock();
      syncWakeLock();
    });

    window.addEventListener('pageshow', () => {
      reconcileTimer();
      syncWakeLock();
    });

    // Opportunistically unlock audio on first user gesture after a page reload
    const unlockOnGesture = async () => {
      if (!alarm.isUnlocked() && (state.status === 'RUNNING' || state.status === 'PAUSED' || state.status === 'AWAITING_CONFIRMATION')) {
        await alarm.unlock();
        updateAudioUnlockBanner();
        if (state.status === 'AWAITING_CONFIRMATION' && alarm.isAlarming) {
          renderSoundControls();
        }
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });
  }

  // ---------------------------------------------------------------------------
  // Service Worker Registration (Relative path for GitHub Pages subpath)
  // ---------------------------------------------------------------------------
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js').catch(() => {
          // Offline caching degrades gracefully when SW registration is unavailable
        });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------
  function init() {
    buildDialTicks();
    bindEvents();
    checkDailyRollover();
    renderAll();

    // Immediately reconcile persisted RUNNING / AWAITING_CONFIRMATION state on load
    reconcileTimer();
    syncWakeLock();

    // High-accuracy tick loop anchored to Date.now()
    tickInterval = window.setInterval(() => {
      reconcileTimer();
      renderClock();
    }, 250);

    registerServiceWorker();
  }

  init();
})();
