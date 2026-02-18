(function () {
  'use strict';

  // ═══════════════════════════════════════════════════
  //  CONFIGURATION
  // ═══════════════════════════════════════════════════

  const LEVELS = [
    { target: 5,  interval: 4000, traceRate: 0.8,  difficulty: 1 },
    { target: 7,  interval: 3500, traceRate: 1.0,  difficulty: 2 },
    { target: 9,  interval: 3000, traceRate: 1.3,  difficulty: 3 },
    { target: 11, interval: 2600, traceRate: 1.6,  difficulty: 4 },
    { target: 13, interval: 2300, traceRate: 1.9,  difficulty: 5 },
    { target: 15, interval: 2000, traceRate: 2.2,  difficulty: 6 },
    { target: 17, interval: 1800, traceRate: 2.5,  difficulty: 7 },
  ];

  const TRACE_MAX = 100;
  const TRACE_DECAY = 0.4;
  const TRACE_SOLVE_BONUS = 4;
  const TRACE_ERROR_PENALTY = 6;
  const TRACE_LEVEL_BONUS = 12;
  const BASE_SCORE = 50;
  const LEVEL_CLEAR_BONUS = 100;
  const LOCK_CLEAR_MS = 450;
  const MAX_INPUT_LEN = 7;

  const SYS_MESSAGES = [
    'Scanning network topology...',
    'Security protocols cycling...',
    'Encryption layer rotating...',
    'Anomaly detected.',
    'Watchdog process active.',
    'Firewall adapting...',
    'Monitoring data streams...',
    'Checksum verification...',
    'Kernel integrity check...',
    'Intrusion signature updated.',
    'Hash collision detected.',
    'Process isolation active.',
    'Packet analysis running...',
    'Entropy pool refreshing...',
  ];

  const BOOT_LINES = [
    { text: '> TRACE:0 SYSTEM v3.7.1',              delay: 0,    cls: '' },
    { text: '> Loading security modules...',         delay: 250,  cls: '' },
    { text: '>   crypto.ko ............. OK',        delay: 400,  cls: '' },
    { text: '>   trace_monitor.ko ...... OK',        delay: 280,  cls: '' },
    { text: '>   firewall.ko ........... OK',        delay: 280,  cls: '' },
    { text: '> Establishing secure connection...',   delay: 500,  cls: '' },
    { text: '> Connected to mainframe @ 10.0.13.37', delay: 700, cls: '' },
    { text: '',                                      delay: 200,  cls: '' },
    { text: '⚠  WARNING: INTRUSION DETECTED',       delay: 450,  cls: 'warn' },
    { text: '>  TRACE PROTOCOL: ACTIVE',             delay: 300,  cls: 'warn' },
    { text: '',                                      delay: 200,  cls: '' },
    { text: 'Solve the locks. Stay at zero.',        delay: 350,  cls: 'em' },
    { text: 'Hesitation will be detected.',          delay: 350,  cls: 'em' },
  ];

  // ═══════════════════════════════════════════════════
  //  STATE
  // ═══════════════════════════════════════════════════

  let state = resetState();

  function resetState() {
    return {
      phase: 'boot',
      level: 0,
      score: 0,
      trace: 0,
      locks: [],
      locksCleared: 0,
      totalCleared: 0,
      nextId: 1,
      input: '',
    };
  }

  const timers = { lockGen: null, traceTick: null, sysMsg: null };

  // ═══════════════════════════════════════════════════
  //  AUDIO (Web Audio API — no files needed)
  // ═══════════════════════════════════════════════════

  const sfx = {
    ctx: null,

    init() {
      try {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (_) { /* silence */ }
    },

    _tone(freq, dur, delay, vol, type) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.start(t);
      osc.stop(t + dur);
    },

    tap()     { this._tone(700, 0.025, 0, 0.04, 'square'); },
    correct() { this._tone(660, 0.08, 0, 0.07, 'square'); this._tone(880, 0.12, 0.07, 0.07, 'square'); },
    wrong()   { this._tone(180, 0.18, 0, 0.09, 'sawtooth'); },
    newLock() { this._tone(440, 0.04, 0, 0.04, 'sine'); },
    levelUp() { this._tone(523, 0.1, 0, 0.08, 'square'); this._tone(659, 0.1, 0.1, 0.08, 'square'); this._tone(784, 0.16, 0.2, 0.08, 'square'); },
    gameOver(){ this._tone(280, 0.3, 0, 0.1, 'sawtooth'); this._tone(200, 0.35, 0.25, 0.1, 'sawtooth'); this._tone(140, 0.5, 0.55, 0.1, 'sawtooth'); },
  };

  // ═══════════════════════════════════════════════════
  //  DOM
  // ═══════════════════════════════════════════════════

  const $ = (s) => document.querySelector(s);
  const dom = {};

  function cacheDom() {
    dom.boot       = $('#boot');
    dom.bootLog    = $('#boot-log');
    dom.bootStart  = $('#boot-start');
    dom.game       = $('#game');
    dom.hud        = $('#hud');
    dom.traceFill  = $('#trace-fill');
    dom.traceVal   = $('#trace-val');
    dom.levelLbl   = $('#level-lbl');
    dom.clearedLbl = $('#cleared-lbl');
    dom.scoreLbl   = $('#score-lbl');
    dom.locksArea  = $('#locks-area');
    dom.locksList  = $('#locks-list');
    dom.sysMsg     = $('#sys-msg');
    dom.inputRow   = $('#input-row');
    dom.inputVal   = $('#input-val');
    dom.submitBtn  = $('#submit-btn');
    dom.keypad     = $('#keypad');
    dom.gameover   = $('#gameover');
    dom.goStats    = $('#go-stats');
    dom.goRestart  = $('#go-restart');
    dom.dangerOv   = $('#danger-overlay');
    dom.flashOv    = $('#flash-overlay');
  }

  // ═══════════════════════════════════════════════════
  //  SCREEN MANAGEMENT
  // ═══════════════════════════════════════════════════

  function showScreen(id) {
    document.querySelectorAll('.screen-layer').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(id);
    if (target) target.classList.add('active');
  }

  // ═══════════════════════════════════════════════════
  //  BOOT SEQUENCE
  // ═══════════════════════════════════════════════════

  function runBoot() {
    state.phase = 'boot';
    showScreen('boot');
    dom.bootLog.innerHTML = '';
    dom.bootStart.classList.add('hidden');

    let cumDelay = 300;
    BOOT_LINES.forEach((line) => {
      cumDelay += line.delay;
      const d = cumDelay;
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = 'boot-line' + (line.cls ? ' ' + line.cls : '');
        el.textContent = line.text;
        dom.bootLog.appendChild(el);
        dom.bootLog.scrollTop = dom.bootLog.scrollHeight;
      }, d);
    });

    cumDelay += 700;
    setTimeout(() => {
      dom.bootStart.classList.remove('hidden');
      dom.bootStart.addEventListener('touchstart', onBootTouch, { once: true, passive: false });
      dom.bootStart.addEventListener('click', onBootClick, { once: true });
      document.addEventListener('keydown', onBootKey);
    }, cumDelay);
  }

  let _bootHandled = false;

  function fireBoot() {
    if (_bootHandled) return;
    _bootHandled = true;
    document.removeEventListener('keydown', onBootKey);
    sfx.init();
    startGame();
  }

  function onBootTouch(e) {
    e.preventDefault();
    dom.bootStart.removeEventListener('click', onBootClick);
    fireBoot();
  }

  function onBootClick() {
    dom.bootStart.removeEventListener('touchstart', onBootTouch);
    fireBoot();
  }

  function onBootKey(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      dom.bootStart.removeEventListener('touchstart', onBootTouch);
      dom.bootStart.removeEventListener('click', onBootClick);
      fireBoot();
    }
  }

  // ═══════════════════════════════════════════════════
  //  GAME FLOW
  // ═══════════════════════════════════════════════════

  function startGame() {
    state = resetState();
    state.phase = 'playing';
    dom.locksList.innerHTML = '';
    showScreen('game');
    renderHud();
    renderInput();
    startLevel();
  }

  function levelConfig() {
    const i = Math.min(state.level, LEVELS.length - 1);
    return LEVELS[i];
  }

  function startLevel() {
    state.locksCleared = 0;
    renderHud();
    showLevelMsg(state.level + 1, () => {
      if (state.phase !== 'playing') return;
      generateLock();
      timers.lockGen = setInterval(generateLock, levelConfig().interval);
      timers.traceTick = setInterval(traceTick, 1000);
      scheduleSysMsg();
    });
  }

  function showLevelMsg(num, cb) {
    const msg = dom.sysMsg;
    msg.textContent = '\u2550\u2550\u2550 LAYER ' + num + ' \u2014 INITIATING \u2550\u2550\u2550';
    msg.classList.add('visible', 'level-msg');
    setTimeout(() => {
      msg.classList.remove('visible', 'level-msg');
      if (cb) cb();
    }, 1200);
  }

  function stopTimers() {
    clearInterval(timers.lockGen);
    clearInterval(timers.traceTick);
    clearTimeout(timers.sysMsg);
    timers.lockGen = null;
    timers.traceTick = null;
    timers.sysMsg = null;
  }

  function advanceLevel() {
    stopTimers();
    state.level++;
    state.trace = Math.max(0, state.trace - TRACE_LEVEL_BONUS);
    state.score += LEVEL_CLEAR_BONUS * (state.level);
    sfx.levelUp();
    flashScreen('rgba(0,255,65,0.12)');

    clearAllLocksDOM(() => {
      state.locks = [];
      renderHud();
      setTimeout(() => {
        if (state.phase === 'playing') startLevel();
      }, 800);
    });
  }

  function triggerGameOver() {
    state.phase = 'gameover';
    stopTimers();
    sfx.gameOver();

    dom.goStats.innerHTML =
      'LAYER REACHED: <span>' + (state.level + 1) + '</span><br>' +
      'LOCKS CLEARED: <span>' + state.totalCleared + '</span><br>' +
      'FINAL SCORE:   <span>' + state.score + '</span>';

    setTimeout(() => {
      showScreen('gameover');
      _restartHandled = false;
      dom.goRestart.addEventListener('touchstart', onRestartTouch, { once: true, passive: false });
      dom.goRestart.addEventListener('click', onRestartClick, { once: true });
      document.addEventListener('keydown', onRestartKey);
    }, 600);
  }

  let _restartHandled = false;

  function fireRestart() {
    if (_restartHandled) return;
    _restartHandled = true;
    document.removeEventListener('keydown', onRestartKey);
    startGame();
  }

  function onRestartTouch(e) {
    e.preventDefault();
    dom.goRestart.removeEventListener('click', onRestartClick);
    fireRestart();
  }

  function onRestartClick() {
    dom.goRestart.removeEventListener('touchstart', onRestartTouch);
    fireRestart();
  }

  function onRestartKey(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      dom.goRestart.removeEventListener('touchstart', onRestartTouch);
      dom.goRestart.removeEventListener('click', onRestartClick);
      fireRestart();
    }
  }

  // ═══════════════════════════════════════════════════
  //  LOCK MANAGEMENT
  // ═══════════════════════════════════════════════════

  function generateLock() {
    if (state.phase !== 'playing') return;
    const cfg = levelConfig();
    const { expr, answer } = generateMath(cfg.difficulty);
    const lock = { id: state.nextId++, expr, answer, born: Date.now() };
    state.locks.push(lock);
    addLockDOM(lock);
    sfx.newLock();
  }

  function solveLock(lock) {
    const elapsed = (Date.now() - lock.born) / 1000;
    const speedMult = Math.max(1, 2.2 - elapsed / 5);
    const levelMult = 1 + state.level * 0.25;
    const pts = Math.round(BASE_SCORE * levelMult * speedMult);

    state.locks = state.locks.filter(l => l.id !== lock.id);
    state.locksCleared++;
    state.totalCleared++;
    state.score += pts;
    state.trace = Math.max(0, state.trace - TRACE_SOLVE_BONUS);

    removeLockDOM(lock.id, pts);
    sfx.correct();
    flashScreen('rgba(0,255,65,0.08)');
    renderHud();

    if (state.locksCleared >= levelConfig().target) {
      advanceLevel();
    }
  }

  // ═══════════════════════════════════════════════════
  //  MATH GENERATION
  // ═══════════════════════════════════════════════════

  function r(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  const mathGen = {
    simpleAdd()  { const a = r(1, 10), b = r(1, 10); return { expr: a + ' + ' + b, answer: a + b }; },
    simpleSub()  { const a = r(4, 15), b = r(1, a); return { expr: a + ' \u2212 ' + b, answer: a - b }; },
    medAdd()     { const a = r(10, 50), b = r(10, 50); return { expr: a + ' + ' + b, answer: a + b }; },
    medSub()     { const a = r(20, 60), b = r(1, a); return { expr: a + ' \u2212 ' + b, answer: a - b }; },
    simpleMul()  { const a = r(2, 9), b = r(2, 9); return { expr: a + ' \u00d7 ' + b, answer: a * b }; },
    hardMul()    { const a = r(3, 12), b = r(3, 12); return { expr: a + ' \u00d7 ' + b, answer: a * b }; },
    bigAdd()     { const a = r(20, 99), b = r(20, 99); return { expr: a + ' + ' + b, answer: a + b }; },
    bigSub()     { const a = r(30, 120), b = r(10, a); return { expr: a + ' \u2212 ' + b, answer: a - b }; },
    mulAdd()     { const a = r(2, 9), b = r(2, 9), c = r(1, 20); return { expr: a + ' \u00d7 ' + b + ' + ' + c, answer: a * b + c }; },
    mulSub()     { const a = r(2, 9), b = r(2, 9); const p = a * b; const c = r(1, p); return { expr: a + ' \u00d7 ' + b + ' \u2212 ' + c, answer: p - c }; },
    parenMul()   { const a = r(2, 8), b = r(2, 8), c = r(2, 6); return { expr: '(' + a + ' + ' + b + ') \u00d7 ' + c, answer: (a + b) * c }; },
    parenSub()   { const a = r(5, 15), b = r(1, a - 1), c = r(2, 5); return { expr: '(' + a + ' \u2212 ' + b + ') \u00d7 ' + c, answer: (a - b) * c }; },
    sqPlus()     { const a = r(2, 9), b = r(1, 20); return { expr: a + '\u00b2 + ' + b, answer: a * a + b }; },
    dblMul()     { const a = r(2, 6), b = r(2, 6), c = r(2, 6), d = r(2, 6); return { expr: a + ' \u00d7 ' + b + ' + ' + c + ' \u00d7 ' + d, answer: a * b + c * d }; },
  };

  const difficultyPool = {
    1: ['simpleAdd', 'simpleSub'],
    2: ['medAdd', 'medSub', 'simpleMul'],
    3: ['simpleMul', 'hardMul', 'bigAdd', 'bigSub'],
    4: ['hardMul', 'mulAdd', 'mulSub', 'bigSub'],
    5: ['parenMul', 'sqPlus', 'mulAdd', 'mulSub'],
    6: ['parenMul', 'parenSub', 'dblMul', 'sqPlus'],
    7: ['parenMul', 'parenSub', 'dblMul', 'sqPlus', 'mulAdd'],
  };

  function generateMath(difficulty) {
    const pool = difficultyPool[Math.min(difficulty, 7)];
    return mathGen[pick(pool)]();
  }

  // ═══════════════════════════════════════════════════
  //  TRACE SYSTEM
  // ═══════════════════════════════════════════════════

  function traceTick() {
    if (state.phase !== 'playing') return;
    const cfg = levelConfig();
    const activeLocks = state.locks.length;
    const delta = activeLocks * cfg.traceRate - TRACE_DECAY;
    state.trace = Math.min(TRACE_MAX, Math.max(0, state.trace + delta));
    renderTrace();
    updateDanger();

    if (state.trace >= TRACE_MAX) {
      triggerGameOver();
    }
  }

  // ═══════════════════════════════════════════════════
  //  INPUT HANDLING
  // ═══════════════════════════════════════════════════

  function inputDigit(d) {
    if (state.phase !== 'playing') return;
    if (state.input.replace('-', '').length >= MAX_INPUT_LEN) return;
    state.input += d;
    sfx.tap();
    renderInput();
  }

  function inputBackspace() {
    if (state.input.length === 0) return;
    state.input = state.input.slice(0, -1);
    sfx.tap();
    renderInput();
  }

  function inputNegate() {
    if (state.input === '' || state.input === '0') return;
    state.input = state.input.startsWith('-') ? state.input.slice(1) : '-' + state.input;
    sfx.tap();
    renderInput();
  }

  function inputSubmit() {
    if (state.phase !== 'playing') return;
    if (state.input === '' || state.input === '-') return;

    const value = parseInt(state.input, 10);
    state.input = '';
    renderInput();

    if (isNaN(value)) return;

    const match = state.locks.find(l => l.answer === value);
    if (match) {
      solveLock(match);
    } else {
      state.trace = Math.min(TRACE_MAX, state.trace + TRACE_ERROR_PENALTY);
      sfx.wrong();
      flashInput();
      renderTrace();
      updateDanger();
      if (state.trace >= TRACE_MAX) triggerGameOver();
    }
  }

  // Keyboard support
  function onKeyDown(e) {
    if (state.phase !== 'playing') return;
    if (e.key >= '0' && e.key <= '9') { inputDigit(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { inputBackspace(); e.preventDefault(); }
    else if (e.key === '-') { inputNegate(); e.preventDefault(); }
    else if (e.key === 'Enter') { inputSubmit(); e.preventDefault(); }
  }

  // Keypad support — unified handler for all .key buttons
  let _lastTouch = 0;

  function handleKey(btn) {
    if (btn.id === 'submit-btn') {
      inputSubmit();
      return;
    }
    const val = btn.dataset.val;
    if (!val) return;
    if (val === 'del') inputBackspace();
    else if (val === 'neg') inputNegate();
    else inputDigit(val);
  }

  function onKeypadTouch(e) {
    const btn = e.target.closest('.key');
    if (!btn) return;
    e.preventDefault();
    _lastTouch = Date.now();
    btn.classList.add('pressed');
    setTimeout(() => btn.classList.remove('pressed'), 120);
    handleKey(btn);
  }

  function onKeypadClick(e) {
    if (Date.now() - _lastTouch < 500) return;
    const btn = e.target.closest('.key');
    if (!btn) return;
    handleKey(btn);
  }

  // ═══════════════════════════════════════════════════
  //  SYSTEM MESSAGES
  // ═══════════════════════════════════════════════════

  function scheduleSysMsg() {
    const delay = r(6000, 14000);
    timers.sysMsg = setTimeout(() => {
      if (state.phase !== 'playing') return;
      showSysMsg(pick(SYS_MESSAGES));
      scheduleSysMsg();
    }, delay);
  }

  function showSysMsg(text) {
    const el = dom.sysMsg;
    el.textContent = '\u26a1 ' + text;
    el.classList.add('visible');
    el.classList.remove('level-msg');
    setTimeout(() => el.classList.remove('visible'), 2500);
  }

  // ═══════════════════════════════════════════════════
  //  RENDERING
  // ═══════════════════════════════════════════════════

  function renderHud() {
    const cfg = levelConfig();
    dom.levelLbl.textContent = 'LAYER ' + (state.level + 1);
    dom.clearedLbl.textContent = state.locksCleared + ' / ' + cfg.target;
    dom.scoreLbl.textContent = state.score;
    renderTrace();
  }

  function renderTrace() {
    const t = Math.round(state.trace);
    const pct = Math.min(100, (state.trace / TRACE_MAX) * 100);
    dom.traceFill.style.width = pct + '%';
    dom.traceVal.textContent = t;

    let color;
    if (t < 30)      color = '#00ff41';
    else if (t < 55) color = '#ffdd00';
    else if (t < 78) color = '#ff8800';
    else              color = '#ff0040';

    dom.traceFill.style.backgroundColor = color;
    dom.traceVal.style.color = color;
    dom.traceVal.style.textShadow = '0 0 6px ' + color;
  }

  function renderInput() {
    dom.inputVal.textContent = state.input;
  }

  // Lock DOM helpers

  function addLockDOM(lock) {
    const el = document.createElement('div');
    el.className = 'lock';
    el.dataset.id = lock.id;
    el.innerHTML =
      '<span class="lock-marker">\u25b8</span>' +
      '<span class="lock-id">#' + String(lock.id).padStart(2, '0') + '</span>' +
      '<span class="lock-expr">' + lock.expr + '</span>';
    dom.locksList.appendChild(el);
    refreshOldest();
    autoScroll();
  }

  function removeLockDOM(id, pts) {
    const el = dom.locksList.querySelector('[data-id="' + id + '"]');
    if (!el) return;
    el.classList.add('clearing');
    el.innerHTML =
      '<span class="lock-marker">\u2713</span>' +
      '<span class="lock-status">CLEARED +' + pts + '</span>';
    setTimeout(() => {
      el.remove();
      refreshOldest();
    }, LOCK_CLEAR_MS);
  }

  function clearAllLocksDOM(cb) {
    const els = Array.from(dom.locksList.querySelectorAll('.lock:not(.clearing)'));
    els.forEach((el, i) => {
      setTimeout(() => {
        el.classList.add('clearing');
        el.innerHTML = '<span class="lock-marker">\u2713</span><span class="lock-status">CLEARED</span>';
        setTimeout(() => el.remove(), LOCK_CLEAR_MS);
      }, i * 80);
    });
    setTimeout(cb, els.length * 80 + LOCK_CLEAR_MS + 100);
  }

  function refreshOldest() {
    dom.locksList.querySelectorAll('.lock.oldest').forEach(el => el.classList.remove('oldest'));
    const first = dom.locksList.querySelector('.lock:not(.clearing)');
    if (first) first.classList.add('oldest');
  }

  function autoScroll() {
    const area = dom.locksArea;
    if (area.scrollHeight - area.scrollTop - area.clientHeight < 80) {
      area.scrollTop = area.scrollHeight;
    }
  }

  // ═══════════════════════════════════════════════════
  //  VISUAL EFFECTS
  // ═══════════════════════════════════════════════════

  function updateDanger() {
    const t = state.trace;
    if (t > 65) {
      dom.dangerOv.style.opacity = ((t - 65) / 35) * 1;
    } else {
      dom.dangerOv.style.opacity = 0;
    }
  }

  function flashScreen(color) {
    const el = dom.flashOv;
    el.style.background = color;
    el.style.opacity = 1;
    setTimeout(() => { el.style.opacity = 0; }, 60);
  }

  function flashInput() {
    dom.inputRow.classList.add('error');
    setTimeout(() => dom.inputRow.classList.remove('error'), 350);
  }

  // ═══════════════════════════════════════════════════
  //  VISIBILITY CHANGE (tab away penalty)
  // ═══════════════════════════════════════════════════

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.phase === 'playing') {
      generateLock();
      showSysMsg('Connection interrupted — lock generated.');
    }
  });

  // ═══════════════════════════════════════════════════
  //  INITIALIZATION
  // ═══════════════════════════════════════════════════

  function init() {
    cacheDom();

    // touchstart for mobile: fires instantly, prevents double-tap zoom
    dom.keypad.addEventListener('touchstart', onKeypadTouch, { passive: false });
    // click fallback for desktop mouse
    dom.keypad.addEventListener('click', onKeypadClick);

    document.addEventListener('keydown', onKeyDown);

    runBoot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
