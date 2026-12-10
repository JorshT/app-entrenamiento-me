(() => {
  'use strict';

  // ================= Utilidades =================
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const view = $('#view');

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ } },
  };

  const pad = (n) => String(n).padStart(2, '0');
  const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayIso = () => toIso(new Date());
  const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return toIso(d); };
  const startOfWeek = (s) => addDays(s, -((parseIso(s).getDay() + 6) % 7));
  const diffDays = (a, b) => Math.round((parseIso(b) - parseIso(a)) / 86400000);
  const fmtDate = (s, opts = { day: 'numeric', month: 'short' }) => parseIso(s).toLocaleDateString('es', opts);
  const fmtNum = (n, d = 0) => Number(n || 0).toLocaleString('es', { maximumFractionDigits: d });
  const fmtMin = (m) => {
    m = Math.round(m || 0);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h >= 100) return `${fmtNum(h)} h`;
    return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  };
  const fmtKg = (kg) => (kg >= 10000 ? `${fmtNum(kg / 1000, 1)} t` : `${fmtNum(kg)} kg`);
  const numOrNull = (v) => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim().replace(',', '.');
    if (s === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  // ---------- Cardio ----------
  // Los ejercicios de cardio (trotadora, caminadora, escalera…) se anotan por bloques: minutos, km, ritmo
  // (min/km), nivel de la máquina e inclinación. El ritmo no se guarda: sale de minutos y km.
  const has = (v) => v !== null && v !== undefined && String(v).trim() !== '';
  const isCardioEx = (info) => !!info && info.muscle === 'cardio';
  const isCardioSet = (s) => !!s && (has(s.minutes) || has(s.distance_km) || has(s.level) || has(s.incline) || has(s.floors));
  // Escalera (escaladora): se anotan pisos en vez de km, y el ritmo es pisos por minuto.
  const isStairsEx = (info) => isCardioEx(info) && /escal|stair/i.test(info.name || '');
  const floorsRate = (s) => {
    const f = numOrNull(s.floors), m = numOrNull(s.minutes);
    return f > 0 && m > 0 ? f / m : null;
  };
  const fmtFloorsRate = (r) => (r ? `${fmtNum(r, 1)} pisos/min` : '');

  // "6:30" (o "6.30" / "6,30") -> 6,5 min/km. Un número sin separador son minutos.
  function parsePace(v) {
    if (!has(v)) return null;
    const m = String(v).trim().match(/^(\d{1,3})\s*[:.,']\s*(\d{1,2})$/);
    if (m) return Number(m[2]) < 60 ? Number(m[1]) + Number(m[2]) / 60 : null;
    const n = numOrNull(v);
    return n > 0 ? n : null;
  }
  // 6,5 -> "6:30"
  function fmtPace(p) {
    if (!p || !Number.isFinite(p)) return '';
    let mm = Math.floor(p);
    let ss = Math.round((p - mm) * 60);
    if (ss === 60) { mm += 1; ss = 0; }
    return `${mm}:${pad(ss)}`;
  }
  const paceOf = (s) => {
    const m = numOrNull(s.minutes), k = numOrNull(s.distance_km);
    return m > 0 && k > 0 ? m / k : null;
  };
  const fmtKmh = (p) => (p ? `${fmtNum(60 / p, 1)} km/h` : '');

  // "30 min · 5 km · 6:00/km · niv. 8 · incl. 2%"
  function fmtCardio(s) {
    const m = numOrNull(s.minutes), k = numOrNull(s.distance_km), lv = numOrNull(s.level), inc = numOrNull(s.incline);
    const p = paceOf(s);
    return [
      m !== null && `${fmtNum(m, 1)} min`,
      k !== null && `${fmtNum(k, 2)} km`,
      p && `${fmtPace(p)}/km`,
      has(s.floors) && `${fmtNum(s.floors)} pisos`,
      floorsRate(s) && fmtFloorsRate(floorsRate(s)),
      lv !== null && `niv. ${fmtNum(lv, 1)}`,
      inc !== null && `incl. ${fmtNum(inc, 1)}%`,
    ].filter(Boolean).join(' · ') || '–';
  }

  // Completa lo que falta del bloque según lo que escribiste (`changed`):
  // minutos + ritmo -> km; km + ritmo -> minutos; minutos + km -> ritmo.
  function linkCardio(v, changed) {
    const out = { ...v };
    const m = numOrNull(v.minutes), k = numOrNull(v.distance_km), p = parsePace(v.pace);
    if (changed === 'pace') {
      if (p && m > 0) out.distance_km = Math.round((m / p) * 100) / 100;
      else if (p && k > 0) out.minutes = Math.round(k * p * 10) / 10;
    } else if (changed === 'minutes' || changed === 'distance_km') {
      if (m > 0 && k > 0) out.pace = fmtPace(m / k);
      else if (changed === 'minutes' && m > 0 && p) out.distance_km = Math.round((m / p) * 100) / 100;
      else if (changed === 'distance_km' && k > 0 && p) out.minutes = Math.round(k * p * 10) / 10;
    }
    return out;
  }

  // Copia de una serie con todos sus campos (pesas y cardio) y el ritmo listo para mostrar.
  const copySet = (s) => ({
    reps: s.reps ?? '', weight: s.weight ?? '', rir: s.rir ?? '',
    minutes: s.minutes ?? '', distance_km: s.distance_km ?? '', level: s.level ?? '', incline: s.incline ?? '',
    floors: s.floors ?? '', pace: fmtPace(paceOf(s)), done_at: s.done_at,
  });
  const emptySet = (info) => (isStairsEx(info)
    ? { minutes: '', floors: '', level: '' }
    : isCardioEx(info)
    ? { minutes: '', distance_km: '', pace: '', level: '', incline: '' }
    : { reps: '', weight: '', rir: '' });

  // "2×8 @ 65 kg, 1×6 @ 67,5 kg"   (cardio: "30 min · 5 km · 6:00/km + 10 min · niv. 8")
  function fmtSets(sets) {
    if (sets.some(isCardioSet)) return sets.map(fmtCardio).join(' + ');
    const groups = [];
    for (const s of sets) {
      const last = groups[groups.length - 1];
      if (last && last.reps === s.reps && last.weight === s.weight) last.n += 1;
      else groups.push({ reps: s.reps, weight: s.weight, n: 1 });
    }
    return groups
      .map((g) => `${g.n}×${g.reps ?? '–'}${g.weight ? ` @ ${fmtNum(g.weight, 2)} kg` : ''}`)
      .join(', ');
  }

  // "8 × 62,5 kg"
  const fmtSet = (s) => (isCardioSet(s) ? fmtCardio(s) : `${s.reps ?? '–'}${s.weight ? ` × ${fmtNum(s.weight, 2)} kg` : ' reps'}`);

  // ---------- Comparación con la vez anterior ----------
  // Misma fórmula que src/stats.js.
  const e1rm = (w, r) => (!w || !r || r < 1 || r > 12 ? 0 : r === 1 ? w : w * (1 + r / 30));

  // Compara una serie con la de la misma posición la vez anterior: 'up' | 'same' | 'down' | 'new'.
  function compareSet(s, prev) {
    if (!prev) return 'new';
    if (isCardioSet(s) || isCardioSet(prev)) return compareCardio(s, prev);
    const w = numOrNull(s.weight) || 0, r = numOrNull(s.reps) || 0;
    const pw = numOrNull(prev.weight) || 0, pr = numOrNull(prev.reps) || 0;
    if (w === pw && r === pr) return 'same';
    if (w > pw || (w === pw && r > pr) || e1rm(w, r) > e1rm(pw, pr)) return 'up';
    return 'down';
  }

  // Cardio: más km es mejor; con la misma distancia, menos minutos (más rápido); sin km, más minutos;
  // y si todo lo demás es igual, más nivel o inclinación.
  function cardioNums(s, prev) {
    const n = (o, f) => numOrNull(o[f]) || 0;
    // "Distancia": km, o pisos en la escalera.
    return {
      k: n(s, 'distance_km') + n(s, 'floors'), pk: n(prev, 'distance_km') + n(prev, 'floors'),
      unit: has(s.floors) || has(prev.floors) ? 'pisos' : 'km', m: n(s, 'minutes'), pm: n(prev, 'minutes'),
      l: n(s, 'level'), pl: n(prev, 'level'), i: n(s, 'incline'), pi: n(prev, 'incline'),
    };
  }
  function compareCardio(s, prev) {
    const { k, pk, m, pm, l, pl, i, pi } = cardioNums(s, prev);
    if (k === pk && m === pm && l === pl && i === pi) return 'same';
    if (k !== pk && (m === pm || (k && pk))) return k > pk ? 'up' : 'down';
    if (m !== pm) return k && k === pk ? (m < pm ? 'up' : 'down') : (m > pm ? 'up' : 'down');
    if (l !== pl) return l > pl ? 'up' : 'down';
    return i > pi ? 'up' : 'down';
  }

  // "+2,5 kg" / "+2 reps" / "−1 rep"   (cardio: "+0,5 km" / "−2 min" / "+1 niv.")
  function setDelta(s, prev) {
    if (isCardioSet(s) || isCardioSet(prev)) {
      const { k, pk, m, pm, l, pl, i, pi, unit } = cardioNums(s, prev);
      const sg = (n) => (n > 0 ? '+' : '−');
      if (k !== pk && (m === pm || (k && pk))) return `${sg(k - pk)}${fmtNum(Math.abs(k - pk), 2)} ${unit}`;
      if (m !== pm) return `${sg(m - pm)}${fmtNum(Math.abs(m - pm), 1)} min`;
      if (l !== pl) return `${sg(l - pl)}${fmtNum(Math.abs(l - pl), 1)} niv.`;
      if (i !== pi) return `${sg(i - pi)}${fmtNum(Math.abs(i - pi), 1)}% incl.`;
      return 'igual';
    }
    const dw = (numOrNull(s.weight) || 0) - (numOrNull(prev.weight) || 0);
    const dr = (numOrNull(s.reps) || 0) - (numOrNull(prev.reps) || 0);
    const sign = (n) => (n > 0 ? '+' : '−');
    if (dw) return `${sign(dw)}${fmtNum(Math.abs(dw), 2)} kg`;
    if (dr) return `${sign(dr)}${Math.abs(dr)} rep${Math.abs(dr) === 1 ? '' : 's'}`;
    return 'igual';
  }

  function setsSummary(sets) {
    let best = 0, volume = 0, reps = 0;
    for (const s of sets) {
      const w = numOrNull(s.weight) || 0, r = numOrNull(s.reps) || 0;
      best = Math.max(best, e1rm(w, r));
      volume += w * r;
      reps += r;
    }
    return { best, volume, reps };
  }

  // ¿Superaste la vez anterior? Por 1RM estimado, por volumen (kg × reps) o, sin kilos, por reps totales.
  function beatLast(sets, last) {
    if (!last || !last.sets.length || !sets.length) return false;
    if (sets.some(isCardioSet) || last.sets.some(isCardioSet)) {
      // Cardio: más km en total; con los mismos km, en menos tiempo; sin km, más minutos.
      const sum = (list) => list.reduce((a, s) => ({
        km: a.km + (numOrNull(s.distance_km) || 0) + (numOrNull(s.floors) || 0), // en la escalera, pisos
        min: a.min + (numOrNull(s.minutes) || 0),
      }), { km: 0, min: 0 });
      const a = sum(sets), b = sum(last.sets);
      if (a.km || b.km) return a.km > b.km || (a.km === b.km && a.min < b.min);
      return a.min > b.min;
    }
    const a = setsSummary(sets), b = setsSummary(last.sets);
    return a.best > b.best || a.volume > b.volume || (!a.volume && !b.volume && a.reps > b.reps);
  }

  // Cuerpo que aceptan POST/PUT /sessions.
  function sessionPayload(draft) {
    return {
      date: draft.date,
      title: draft.title,
      duration_min: numOrNull(draft.duration_min),
      rpe: numOrNull(draft.rpe),
      bodyweight: numOrNull(draft.bodyweight),
      notes: draft.notes,
      in_progress: !!draft.in_progress,
      routine_id: draft.routine_id || null,
      exercises: draft.exercises.map((ex) => ({
        exercise_id: ex.exercise_id,
        rest_sec: numOrNull(ex.rest_sec),
        notes: ex.notes,
        sets: ex.sets
          .map((s) => ({
            reps: numOrNull(s.reps), weight: numOrNull(s.weight), rir: numOrNull(s.rir),
            minutes: numOrNull(s.minutes), distance_km: numOrNull(s.distance_km), level: numOrNull(s.level), incline: numOrNull(s.incline),
            floors: numOrNull(s.floors), done_at: s.done_at || null,
          }))
          .filter((s) => s.reps !== null || s.weight !== null || s.minutes !== null || s.distance_km !== null || s.floors !== null),
      })),
    };
  }

  // ---------- Sesiones en vivo olvidadas ----------
  // Tras esta inactividad (sin confirmar series) la app pregunta si olvidaste terminar.
  // A las 24 h el servidor la cierra solo (ver AUTO_CLOSE_HOURS en src/app.js).
  const STALE_MIN = 60;

  // Última actividad: la última serie confirmada; en sesiones sin hora por serie, el último guardado.
  // Misma regla que lastActivity() en src/app.js.
  function lastActivity(s) {
    const start = new Date(s.created_at).getTime();
    let last = 0;
    for (const ex of s.exercises) for (const st of ex.sets) last = Math.max(last, new Date(st.done_at || 0).getTime());
    return last ? Math.max(last, start) : Math.max(start, new Date(s.updated_at || s.created_at).getTime());
  }
  const isStale = (s) => Date.now() - lastActivity(s) >= STALE_MIN * 60000;

  // "hoy a las 19:42" / "ayer a las 19:42" / "lun 17 nov a las 19:42"
  function fmtWhen(ts) {
    const d = new Date(ts);
    const days = diffDays(toIso(d), todayIso());
    const day = days === 0 ? 'hoy' : days === 1 ? 'ayer' : d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} a las ${d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`;
  }
  function fmtAgo(ms) {
    const min = Math.round(ms / 60000);
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
  }

  // Si elegiste "Seguir entrenando", no se vuelve a preguntar hasta que haya actividad nueva.
  const staleKey = () => `entrenos:stale-ok:${token}`;
  const staleDismissed = (id, last) => store.get(staleKey()) === `${id}:${last}`;
  const dismissStale = (id, last) => store.set(staleKey(), `${id}:${last}`);

  // Dedicatoria que se muestra arriba y abajo de la página principal (Resumen).
  const APP_DEDICATION = '<p class="dedication">App de Daniela 🌹 y Jorsh</p>';

  const liveBanner = (s) => (s ? `
    <a class="live-banner" href="${L(`#/en-vivo/${s.id}`)}">
      <span><i class="dot"></i>${ro() ? 'Entrenando ahora' : 'Entrenamiento en curso'}${s.title ? ` · ${esc(s.title)}` : ''}</span>
      <strong>${ro() ? 'Ver →' : 'Continuar →'}</strong>
    </a>` : '');

  // ================= Token / acceso =================
  const TOKEN_KEY = 'entrenos:token';
  const match = location.pathname.match(/^\/t\/([A-Za-z0-9_-]{16,128})\/?$/);
  const token = match ? match[1] : null;

  if (!token) {
    const saved = store.get(TOKEN_KEY);
    if (saved) {
      location.replace(`/t/${saved}${location.hash}`);
      return;
    }
    renderLanding();
    return;
  }
  store.set(TOKEN_KEY, token);

  // reason: undefined (sin enlace) | 'invalid' | 'suspended'
  function renderLanding(reason) {
    $('#nav').hidden = true;
    view.innerHTML = `
      <div class="landing card">
        <img src="/icon.svg" alt="">
        <h1>Mis Entrenamientos</h1>
        ${{
          invalid: '<p>Este enlace no es válido o fue reemplazado por uno nuevo. Pídele tu enlace actual a quien te lo dio.</p>',
          suspended: '<p>Tu acceso está suspendido. Habla con quien te dio el enlace.</p>',
        }[reason] || '<p>Esta app no usa usuario ni contraseña: se entra con tu <strong>enlace único</strong> (termina en <code>/t/…</code>).</p>'}
        <p class="small">Abre tu enlace desde el celular o el computador y quedará recordado en ese dispositivo.
        Si administras el servidor, puedes crear uno con <code>npm run new-link</code>.</p>
      </div>`;
  }

  // ================= API =================
  // Cuando el administrador está viendo a otro usuario, las lecturas de datos van a los de esa persona
  // (en solo lectura: el servidor no expone escrituras por esa ruta).
  const READ_PATH = /^\/(exercises|sessions|stats|bodyweight)(\/|\?|$)/;
  async function api(method, path, body) {
    if (state.viewAs && READ_PATH.test(path)) {
      if (method !== 'GET') throw new Error('Estás viendo los datos de otra persona (solo lectura)');
      path = `/admin/users/${state.viewAs.id}/as${path}`;
    }
    const res = await fetch(`/api/s/${token}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* sin cuerpo */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Error ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ================= Estado global =================
  const state = {
    me: null,
    muscles: {},
    exercises: [],
    exById: new Map(),
    period: store.get('entrenos:period') || 'week',
    date: todayIso(),
    metric: 'sets',
    charts: [],
    dirty: false,
    lastHash: location.hash,
    viewAs: null, // { id, name, … } cuando el administrador ve los entrenamientos de otro usuario
    cleanup: null, // se ejecuta al cambiar de vista (p. ej. detener una actualización periódica)
  };

  // Enlace interno: en modo "ver a otro usuario" se antepone #/u/<id>.
  const L = (hash) => (state.viewAs ? `#/u/${state.viewAs.id}${hash.slice(1)}` : hash);
  const ro = () => !!state.viewAs; // solo lectura

  const MUSCLE_COLORS = {
    pecho: '#f97316', espalda: '#3b82f6', hombros: '#a855f7', trapecio: '#8b5cf6', biceps: '#ec4899',
    triceps: '#f43f5e', antebrazos: '#fb7185', abdomen: '#eab308', lumbar: '#ca8a04', gluteos: '#14b8a6',
    cuadriceps: '#22c55e', isquios: '#10b981', aductores: '#06b6d4', pantorrillas: '#0ea5e9', cardio: '#94a3b8', otro: '#64748b',
  };
  const muscleLabel = (m) => state.muscles[m] || m;

  async function loadExercises() {
    state.exercises = await api('GET', '/exercises');
    state.exById = new Map(state.exercises.map((e) => [e.id, e]));
  }

  // ================= UI: toast, modal, temporizador =================
  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = `toast${isError ? ' error' : ''}`;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 4500 : 2500);
  }

  const modal = $('#modal');
  function openModal(html) {
    modal.innerHTML = html;
    modal.showModal();
    $$('[data-close]', modal).forEach((b) => b.addEventListener('click', () => modal.close()));
    return modal;
  }
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });

  const timer = { end: 0, handle: null, total: 0 };
  const timerEl = $('#timer');
  function startTimer(seconds) {
    timer.end = Date.now() + seconds * 1000;
    timerEl.hidden = false;
    document.body.classList.add('timer-on');
    timerEl.classList.remove('done');
    clearInterval(timer.handle);
    timer.handle = setInterval(tickTimer, 250);
    tickTimer();
  }
  function tickTimer() {
    const left = Math.round((timer.end - Date.now()) / 1000);
    const v = Math.max(0, left);
    $('#timer-value').textContent = `${Math.floor(v / 60)}:${pad(v % 60)}`;
    if (left <= 0 && !timerEl.classList.contains('done')) {
      timerEl.classList.add('done');
      $('#timer-value').textContent = '¡Ya!';
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      beep();
    }
    if (left < -15) stopTimer();
  }
  function stopTimer() { clearInterval(timer.handle); timerEl.hidden = true; document.body.classList.remove('timer-on'); }
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.frequency.value = 880; g.gain.value = 0.15;
      o.start(); o.stop(ctx.currentTime + 0.35);
    } catch { /* sin audio */ }
  }
  timerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-timer]');
    if (!b) return;
    if (b.dataset.timer === 'stop') return stopTimer();
    timer.end += Number(b.dataset.timer) * 1000;
    timerEl.classList.remove('done');
    tickTimer();
  });

  // ================= Router =================
  const routes = [
    [/^#\/resumen$/, () => viewSummary()],
    [/^#\/sesiones$/, () => viewSessions()],
    [/^#\/sesion\/nueva$/, () => viewStartLive()],
    [/^#\/sesion\/(?:manual|nueva)(?:\?copia=(\d+))?$/, (m) => viewEditor(null, m[1] ? Number(m[1]) : null)],
    [/^#\/sesion\/(\d+)$/, (m) => viewEditor(Number(m[1]))],
    [/^#\/en-vivo\/(\d+)$/, (m) => viewLive(Number(m[1]))],
    [/^#\/ejercicios$/, () => viewExercises()],
    [/^#\/ejercicio\/(\d+)$/, (m) => viewExercise(Number(m[1]))],
    [/^#\/rutinas$/, () => viewRoutines()],
    [/^#\/rutina\/nueva$/, () => viewRoutineEditor(null)],
    [/^#\/rutina\/(\d+)$/, (m) => viewRoutineEditor(Number(m[1]))],
    [/^#\/ajustes$/, () => viewSettings()],
    [/^#\/usuarios$/, () => viewUsers()],
  ];

  // Lo que el administrador puede ver de otro usuario (todo en solo lectura).
  const viewAsRoutes = [
    [/^#\/resumen$/, () => viewSummary()],
    [/^#\/sesiones$/, () => viewSessions()],
    [/^#\/(?:sesion|en-vivo)\/(\d+)$/, (m) => viewSessionDetail(Number(m[1]))],
    [/^#\/ejercicios$/, () => viewExercises()],
    [/^#\/ejercicio\/(\d+)$/, (m) => viewExercise(Number(m[1]))],
  ];

  // Entra o sale del modo "ver a otro usuario": carga sus datos básicos y su catálogo de ejercicios,
  // y ajusta la barra superior y la navegación.
  async function setViewAs(id) {
    const current = state.viewAs ? state.viewAs.id : null;
    if (id === current) return;
    if (id) {
      const user = await api('GET', `/admin/users/${id}`);
      state.viewAs = user;
    } else {
      state.viewAs = null;
    }
    await loadExercises();
    const bar = $('#viewas');
    bar.hidden = !state.viewAs;
    document.body.classList.toggle('viewing-as', !!state.viewAs);
    if (state.viewAs) {
      bar.innerHTML = `<span>👁 Viendo a <strong>${esc(state.viewAs.name)}</strong> · solo lectura</span>
        <a class="btn ghost small" href="#/usuarios">Salir</a>`;
    }
    $$('#nav a').forEach((a) => {
      a.dataset.base ||= a.getAttribute('href');
      a.setAttribute('href', a.dataset.route === 'ajustes' ? a.dataset.base : L(a.dataset.base));
    });
    $('.brand').setAttribute('href', L('#/resumen'));
  }

  let skipNextHash = false;
  async function route() {
    if (skipNextHash) { skipNextHash = false; return; }
    if (state.dirty && !confirm('Tienes cambios sin guardar. ¿Salir de todos modos?')) {
      skipNextHash = true;
      location.hash = state.lastHash;
      return;
    }
    state.dirty = false;
    state.lastHash = location.hash;
    if (state.cleanup) { state.cleanup(); state.cleanup = null; }
    state.charts.forEach((c) => c.destroy());
    state.charts = [];
    state.onOnline = null;
    state.onStale = null;

    // #/u/<id>/… = el administrador viendo los entrenamientos de otro usuario.
    const fullHash = location.hash || '#/resumen';
    const asMatch = fullHash.match(/^#\/u\/(\d+)(\/.*)?$/);
    const hash = asMatch ? `#${asMatch[2] || '/resumen'}` : fullHash;
    let found;
    if (asMatch) {
      if (!state.me.is_admin) { location.replace('#/resumen'); return; }
      found = viewAsRoutes.find(([re]) => re.test(hash));
      if (!found) { location.replace(`#/u/${asMatch[1]}/resumen`); return; }
    } else {
      found = routes.find(([re]) => re.test(hash));
      if (!found) { location.replace('#/resumen'); return; }
    }
    const section = { 'en-vivo': asMatch ? 'sesiones' : 'sesion', usuarios: 'ajustes', rutinas: 'sesion', rutina: 'sesion' }[hash.split(/[/?]/)[1]]
      || (asMatch && hash.startsWith('#/sesion/') ? 'sesiones' : hash.split(/[/?]/)[1]);
    view.innerHTML = '<p class="muted">Cargando…</p>';
    window.scrollTo(0, 0);
    try {
      await setViewAs(asMatch ? Number(asMatch[1]) : null);
      $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === section));
      await found[1](hash.match(found[0]));
    } catch (err) {
      console.error(err);
      view.innerHTML = `<div class="empty"><p>No se pudo cargar: ${esc(err.message)}</p>
        <button class="btn ghost" onclick="location.reload()">Reintentar</button></div>`;
    }
  }
  window.addEventListener('hashchange', route);

  // Al abrir la app (o volver a ella desde otra), si quedó un entrenamiento abierto sin actividad
  // se abre para preguntarte si lo terminas. No interrumpe si estás editando algo.
  let staleCheckedAt = 0;
  async function checkStale() {
    if (ro() || state.dirty || modal.open || Date.now() - staleCheckedAt < 60000) return;
    staleCheckedAt = Date.now();
    const active = await api('GET', '/sessions/active').catch(() => null);
    if (!active) return;
    let s = active;
    try {
      const local = JSON.parse(store.get(liveKey(active.id)) || 'null'); // cambios aún sin subir
      if (local && local.pending && local.draft) s = local.draft;
    } catch { /* copia local corrupta */ }
    if (!isStale(s) || staleDismissed(active.id, lastActivity(s))) return;
    if (location.hash === `#/en-vivo/${active.id}`) { if (state.onStale) state.onStale(); return; }
    location.hash = `#/en-vivo/${active.id}`; // la vista en vivo hace la pregunta al abrirse
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.me) checkStale(); });
  window.addEventListener('online', () => state.onOnline && state.onOnline());
  window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ================= Vista: Resumen =================
  function delta(cur, prev, label) {
    if (!prev && !cur) return '<span class="delta">—</span>';
    if (!prev) return `<span class="delta up">nuevo vs ${label}</span>`;
    const pct = Math.round(((cur - prev) / prev) * 100);
    const cls = pct > 0 ? 'up' : pct < 0 ? 'down' : '';
    return `<span class="delta ${cls}">${pct > 0 ? '▲' : pct < 0 ? '▼' : '='} ${Math.abs(pct)}% vs ${label}</span>`;
  }

  async function viewSummary() {
    const [s, active] = await Promise.all([
      api('GET', `/stats?period=${state.period}&date=${state.date}&today=${todayIso()}`),
      api('GET', '/sessions/active').catch(() => null),
    ]);
    const prevLabel = { week: 'sem. ant.', month: 'mes ant.', year: 'año ant.' }[s.period];
    const t = s.totals;
    const goal = s.period === 'week' ? s.weeklyGoal : Math.round(s.weeklyGoal * s.weeks);
    const goalPct = goal ? Math.min(100, Math.round((t.sessions / goal) * 100)) : 0;
    const perWeekLabel = s.period === 'week' ? 'esta semana' : `promedio semanal (${fmtNum(s.weeks, 1)} sem.)`;

    view.innerHTML = `
      ${APP_DEDICATION}
      ${liveBanner(active)}
      <div class="period-bar">
        <div class="segmented" role="tablist">
          ${['week', 'month', 'year'].map((p) => `<button data-period="${p}" class="${p === s.period ? 'active' : ''}">${{ week: 'Semana', month: 'Mes', year: 'Año' }[p]}</button>`).join('')}
        </div>
        <div class="period-nav">
          <button class="btn ghost icon" data-go="${s.prevDate}" aria-label="Anterior">‹</button>
          <strong>${esc(s.label)}</strong>
          <button class="btn ghost icon" data-go="${s.nextDate}" aria-label="Siguiente">›</button>
        </div>
        ${s.isCurrent ? '' : '<button class="btn ghost small" data-go="today">Hoy</button>'}
      </div>

      <div class="stack">
        <div class="kpis">
          <div class="kpi"><div class="label">Sesiones</div>
            <div class="value">${t.sessions}<small> / ${goal}</small></div>
            <div class="progress"><span style="width:${goalPct}%"></span></div>
            ${delta(t.sessions, s.previous.sessions, prevLabel)}</div>
          <div class="kpi"><div class="label">Tiempo</div><div class="value">${fmtMin(t.minutes)}</div>
            <span class="delta">${t.sessions ? `${fmtMin(t.minutes / t.sessions)} por sesión` : '—'}</span></div>
          <div class="kpi"><div class="label">Series</div><div class="value">${fmtNum(t.sets)}</div>${delta(t.sets, s.previous.sets, prevLabel)}</div>
          <div class="kpi"><div class="label">Repeticiones</div><div class="value">${fmtNum(t.reps)}</div>${delta(t.reps, s.previous.reps, prevLabel)}</div>
          <div class="kpi"><div class="label">Volumen</div><div class="value">${fmtKg(t.volume)}</div>${delta(t.volume, s.previous.volume, prevLabel)}</div>
          <div class="kpi"><div class="label">Esfuerzo medio</div><div class="value">${t.avgRpe ?? '—'}<small>${t.avgRpe ? ' RPE' : ''}</small></div>
            <span class="delta">${t.exercises} ejercicios distintos</span></div>
          ${t.cardioMinutes || s.previous.cardioMinutes ? `<div class="kpi"><div class="label">Cardio</div><div class="value">${fmtMin(t.cardioMinutes)}</div>
            <span class="delta">${t.cardioKm ? `${fmtNum(t.cardioKm, 1)} km · ` : ''}${t.cardioFloors ? `${fmtNum(t.cardioFloors)} pisos · ` : ''}${t.cardioSessions} ${t.cardioSessions === 1 ? 'sesión' : 'sesiones'}</span>
            ${delta(t.cardioMinutes, s.previous.cardioMinutes, prevLabel)}</div>` : ''}
        </div>

        ${(s.cardio || []).length ? `<section class="card">
          <h2>Cardio <small>por tipo</small></h2>
          ${renderCardio(s.cardio)}
        </section>` : ''}

        <div class="grid-2">
          <section class="card">
            <h2>Series por grupo muscular <small>${perWeekLabel}</small></h2>
            ${renderMuscles(s)}
          </section>
          <section class="card">
            <h2>Evolución
              <span class="segmented" id="metric">
                ${[['sets', 'Series'], ['volume', 'Kg'], ['sessions', 'Sesiones'], ['minutes', 'Min'], ['cardio', 'Cardio']].map(([k, l]) => `<button data-metric="${k}" class="${k === state.metric ? 'active' : ''}">${l}</button>`).join('')}
              </span>
            </h2>
            <div class="chart-box"><canvas id="chart-evo"></canvas></div>
          </section>
        </div>

        <div class="grid-2">
          <section class="card">
            <h2>Constancia <small>${t.days} día${t.days === 1 ? '' : 's'} entrenado${t.days === 1 ? '' : 's'}</small></h2>
            ${renderHeatmap(s)}
          </section>
          <section class="card">
            <h2>Desde que empezaste</h2>
            ${renderAllTime(s.allTime)}
          </section>
        </div>

        <div class="grid-2">
          <section class="card">
            <h2>Ejercicios más trabajados</h2>
            ${renderTopExercises(s.topExercises)}
          </section>
          <section class="card">
            <h2>Récords del período <small>vs. todo lo anterior</small></h2>
            ${renderRecords(s.records)}
          </section>
        </div>

        <section class="card" id="bw-card" hidden>
          <h2>Peso corporal</h2>
          <div class="chart-box"><canvas id="chart-bw"></canvas></div>
        </section>
      </div>
      ${APP_DEDICATION}`;

    $$('[data-period]').forEach((b) => b.addEventListener('click', () => {
      state.period = b.dataset.period;
      store.set('entrenos:period', state.period);
      route();
    }));
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => {
      state.date = b.dataset.go === 'today' ? todayIso() : b.dataset.go;
      route();
    }));
    $$('[data-metric]').forEach((b) => b.addEventListener('click', () => {
      state.metric = b.dataset.metric;
      $$('[data-metric]').forEach((x) => x.classList.toggle('active', x === b));
      drawEvolution(s);
    }));

    drawEvolution(s);
    drawBodyweight();
  }

  function renderMuscles(s) {
    const weeks = s.weeks;
    const rows = s.muscles.filter((m) => m.sets || m.secondarySets);
    if (!rows.length) return '<p class="muted">Aún no hay series registradas en este período.</p>';
    const direct = (m) => m.sets / weeks;
    const indirect = (m) => (m.secondarySets * 0.5) / weeks;
    const max = Math.max(22, ...rows.map((m) => direct(m) + indirect(m)));
    const pct = (v) => `${(v / max) * 100}%`;
    const untrained = Object.keys(state.muscles)
      .filter((k) => !['cardio', 'otro'].includes(k) && !s.muscles.some((m) => m.muscle === k && m.sets))
      .map(muscleLabel);
    const low = rows
      .filter((m) => !['cardio', 'otro'].includes(m.muscle) && m.sets && m.effectivePerWeek < 10)
      .map((m) => m.label);
    return `
      <div class="muscle-list">
        ${rows.map((m) => `
          <div class="muscle-row">
            <span>${esc(m.label)}</span>
            <div class="bar" title="${fmtNum(direct(m), 1)} directas + ${fmtNum(m.secondarySets / weeks, 1)} indirectas por semana">
              <span class="zone" style="left:${pct(10)};width:${pct(10)}"></span>
              <span class="direct" style="width:${pct(direct(m))};background:${MUSCLE_COLORS[m.muscle] || ''}"></span>
              <span class="indirect" style="left:${pct(direct(m))};width:${pct(indirect(m))};background:${MUSCLE_COLORS[m.muscle] || ''}55"></span>
            </div>
            <span class="val">${fmtNum(direct(m), 1)}${m.secondarySets ? `<small>+${fmtNum(m.secondarySets / weeks, 1)} indir.</small>` : ''}
              ${s.period !== 'week' ? `<small>${m.sets} en total</small>` : ''}</span>
          </div>`).join('')}
      </div>
      <div class="legend">
        <span><i style="background:var(--accent)"></i>Series directas</span>
        <span><i style="background:color-mix(in srgb,var(--accent) 35%,transparent)"></i>Indirectas (cuentan ½)</span>
        <span><i style="background:color-mix(in srgb,var(--ok) 25%,transparent);border:1px dashed var(--ok)"></i>Rango típico 10–20/sem.</span>
      </div>
      ${low.length && !s.isCurrent ? `<p class="hint warn" style="margin-top:12px">Por debajo de 10 series efectivas/semana: ${esc(low.join(', '))}.</p>` : ''}
      ${untrained.length ? `<p class="hint" style="margin-top:12px">Sin series directas: ${esc(untrained.join(', '))}.</p>` : ''}`;
  }

  function renderHeatmap(s) {
    const today = todayIso();
    const level = (d) => {
      if (!(d in s.trainedDays)) return '';
      const n = s.trainedDays[d];
      return n > 20 ? 'l3' : n > 10 ? 'l2' : 'l1';
    };
    const cell = (d, text = '') => `<div class="d ${level(d)} ${d === today ? 'today' : ''}" title="${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}${d in s.trainedDays ? ` · ${s.trainedDays[d]} series` : ''}">${text}</div>`;
    const heads = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((h) => `<div class="h">${h}</div>`).join('');
    if (s.period === 'year') {
      let d = startOfWeek(s.from);
      let cells = '';
      while (d <= s.to) {
        cells += d < s.from ? '<div class="d out"></div>' : cell(d);
        d = addDays(d, 1);
      }
      return `<div class="heat year">${cells}</div>
        <div class="legend"><span>Menos</span><span><i style="background:var(--surface-2)"></i><i style="background:color-mix(in srgb,var(--accent) 35%,var(--surface-2))"></i><i style="background:color-mix(in srgb,var(--accent) 65%,var(--surface-2))"></i><i style="background:var(--accent)"></i></span><span>Más series</span></div>`;
    }
    let d = startOfWeek(s.from);
    let cells = '';
    while (d <= s.to) {
      cells += d < s.from ? '<div class="d out"></div>' : cell(d, Number(d.slice(8)));
      d = addDays(d, 1);
    }
    return `<div class="heat cal">${heads}${cells}</div>`;
  }

  function renderAllTime(a) {
    if (!a.sessions) return `<p class="muted">${ro() ? 'Todavía no registra sesiones.' : 'Registra tu primera sesión para ver tu historial.'}</p>`;
    const last = a.daysSinceLast === 0 ? 'hoy' : a.daysSinceLast === 1 ? 'ayer' : `hace ${a.daysSinceLast} días`;
    return `
      <p style="margin-top:0">Entrenando desde el <strong>${fmtDate(a.first, { day: 'numeric', month: 'long', year: 'numeric' })}</strong>
        · ${fmtNum(a.daysSinceFirst)} días (${fmtNum(a.daysSinceFirst / 7, 1)} semanas)</p>
      <div class="stat-line">
        <div><strong>${fmtNum(a.sessions)}</strong><span>sesiones</span></div>
        <div><strong>${fmtMin(a.minutes)}</strong><span>entrenando</span></div>
        <div><strong>${fmtNum(a.sets)}</strong><span>series</span></div>
        <div><strong>${fmtKg(a.volume)}</strong><span>levantados</span></div>
        ${a.cardioMinutes ? `<div><strong>${fmtMin(a.cardioMinutes)}</strong><span>de cardio${a.cardioKm ? ` · ${fmtNum(a.cardioKm, 1)} km` : ''}${a.cardioFloors ? ` · ${fmtNum(a.cardioFloors)} pisos` : ''}</span></div>` : ''}
        <div><strong>${a.weekStreak}</strong><span>semana${a.weekStreak === 1 ? '' : 's'} seguidas</span></div>
        <div><strong>${fmtNum(a.sessions / Math.max(1, a.daysSinceFirst / 7), 1)}</strong><span>sesiones/semana</span></div>
        <div><strong>${last}</strong><span>último entreno</span></div>
      </div>`;
  }

  function renderTopExercises(list) {
    if (!list.length) return '<p class="muted">Sin datos en este período.</p>';
    return `<div class="table-wrap"><table class="list">
      <thead><tr><th>Ejercicio</th><th class="n">Series</th><th class="n">Reps</th><th class="n">Máx.</th><th class="n">1RM est.</th></tr></thead>
      <tbody>${list.map((e) => `<tr>
        <td><a href="${L(`#/ejercicio/${e.id}`)}">${esc(e.name)}</a><br><span class="chip">${esc(muscleLabel(e.muscle))}</span></td>
        <td class="n">${e.sets}</td><td class="n">${fmtNum(e.reps)}</td>
        <td class="n">${e.bestWeight ? `${fmtNum(e.bestWeight, 2)} kg` : '—'}</td>
        <td class="n">${e.bestE1rm ? `${fmtNum(e.bestE1rm, 1)} kg` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function renderCardio(list) {
    return `<div class="table-wrap"><table class="list">
      <thead><tr><th>Tipo</th><th class="n">Tiempo</th><th class="n">Distancia</th><th class="n">Ritmo medio</th><th class="n">Mejor ritmo</th></tr></thead>
      <tbody>${list.map((c) => `<tr>
        <td><a href="${L(`#/ejercicio/${c.id}`)}">${esc(c.name)}</a><br><span class="muted small">${c.sessions} ${c.sessions === 1 ? 'sesión' : 'sesiones'}</span></td>
        <td class="n">${fmtMin(c.minutes)}</td>
        <td class="n">${[c.km && `${fmtNum(c.km, 2)} km`, c.floors && `${fmtNum(c.floors)} pisos`].filter(Boolean).join('<br>') || '—'}</td>
        <td class="n">${c.avgPace ? `${fmtPace(c.avgPace)}/km<br><span class="muted small">${fmtKmh(c.avgPace)}</span>`
          : c.avgFloorsPerMin ? fmtFloorsRate(c.avgFloorsPerMin) : '—'}</td>
        <td class="n">${c.bestPace ? `${fmtPace(c.bestPace)}/km` : c.bestFloorsPerMin ? fmtFloorsRate(c.bestFloorsPerMin) : '—'}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function renderRecords(list) {
    if (!list.length) return '<p class="muted">Ningún récord nuevo en este período. ¡A por ello!</p>';
    return `<div class="table-wrap"><table class="list">
      <thead><tr><th>Ejercicio</th><th class="n">Peso máx.</th><th class="n">1RM est.</th></tr></thead>
      <tbody>${list.map((r) => `<tr>
        <td><a href="${L(`#/ejercicio/${r.id}`)}">🏆 ${esc(r.name)}</a></td>
        <td class="n">${fmtNum(r.weight, 2)} kg<br><span class="muted small">antes ${fmtNum(r.prevWeight, 2)}</span></td>
        <td class="n">${fmtNum(r.e1rm, 1)} kg<br><span class="muted small">antes ${fmtNum(r.prevE1rm, 1)}</span></td></tr>`).join('')}</tbody></table></div>`;
  }

  function chartDefaults() {
    const cs = getComputedStyle(document.documentElement);
    return { text: cs.getPropertyValue('--muted').trim(), grid: cs.getPropertyValue('--border').trim(), accent: cs.getPropertyValue('--accent').trim() };
  }

  function makeChart(canvas, config) {
    if (!window.Chart || !canvas) return null;
    const existing = window.Chart.getChart(canvas);
    if (existing) {
      existing.destroy();
      state.charts = state.charts.filter((c) => c !== existing);
    }
    const c = new window.Chart(canvas, config);
    state.charts.push(c);
    return c;
  }

  function drawEvolution(s) {
    const { text, grid, accent } = chartDefaults();
    const labels = s.buckets.map((b) => b.label);
    let datasets;
    if (state.metric === 'sets') {
      const muscles = [...new Set(s.buckets.flatMap((b) => Object.keys(b.muscles)))];
      datasets = muscles.map((m) => ({
        label: muscleLabel(m),
        data: s.buckets.map((b) => b.muscles[m] || 0),
        backgroundColor: MUSCLE_COLORS[m] || accent,
        borderRadius: 3,
        stack: 'sets',
      }));
      if (!datasets.length) datasets = [{ label: 'Series', data: s.buckets.map(() => 0), backgroundColor: accent }];
    } else {
      const names = { volume: 'Volumen (kg)', sessions: 'Sesiones', minutes: 'Minutos', cardio: 'Cardio (min)' };
      datasets = [{ label: names[state.metric], data: s.buckets.map((b) => b[state.metric]), backgroundColor: accent, borderRadius: 4 }];
    }
    makeChart($('#chart-evo'), {
      type: 'bar',
      data: { labels, datasets },
      options: {
        maintainAspectRatio: false,
        animation: { duration: 250 },
        plugins: {
          legend: { display: state.metric === 'sets' && datasets.length > 1, position: 'bottom', labels: { color: text, boxWidth: 10, font: { size: 11 } } },
          tooltip: { mode: 'index', intersect: false },
        },
        scales: {
          x: { stacked: true, ticks: { color: text }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: text, precision: 0 }, grid: { color: grid } },
        },
      },
    });
  }

  async function drawBodyweight() {
    const data = await api('GET', '/bodyweight');
    if (data.length < 2) return;
    $('#bw-card').hidden = false;
    const { text, grid, accent } = chartDefaults();
    makeChart($('#chart-bw'), {
      type: 'line',
      data: {
        labels: data.map((d) => fmtDate(d.date, { day: 'numeric', month: 'short', year: '2-digit' })),
        datasets: [{ label: 'kg', data: data.map((d) => d.bodyweight), borderColor: accent, backgroundColor: accent, tension: 0.3, pointRadius: 3 }],
      },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: text, maxTicksLimit: 8 }, grid: { display: false } }, y: { ticks: { color: text }, grid: { color: grid } } },
      },
    });
  }

  // ================= Vista: Sesiones =================
  async function viewSessions() {
    const sessions = await api('GET', '/sessions?limit=1000');
    const filterMuscle = store.get('entrenos:filter') || '';
    const render = (muscle) => {
      const list = muscle ? sessions.filter((s) => s.muscles.includes(muscle)) : sessions;
      const groups = new Map();
      for (const s of list) {
        const w = startOfWeek(s.date);
        if (!groups.has(w)) groups.set(w, []);
        groups.get(w).push(s);
      }
      const thisWeek = startOfWeek(todayIso());
      $('#session-groups').innerHTML = list.length
        ? [...groups].map(([w, items]) => `
          <section class="week-group">
            <header>
              <strong>${w === thisWeek ? 'Esta semana' : w === addDays(thisWeek, -7) ? 'Semana pasada' : `Semana del ${fmtDate(w)} ${w.slice(0, 4) !== thisWeek.slice(0, 4) ? w.slice(0, 4) : ''}`}</strong>
              <span>${items.length} ${items.length === 1 ? 'sesión' : 'sesiones'} · ${items.reduce((a, s) => a + s.set_count, 0)} series · ${fmtMin(items.reduce((a, s) => a + (s.duration_min || 0), 0))}</span>
            </header>
            ${items.map(sessionItem).join('')}
          </section>`).join('')
        : `<div class="empty"><p>${muscle ? 'No hay sesiones con ese grupo muscular.' : ro() ? 'Todavía no registra ninguna sesión.' : 'Todavía no registras ninguna sesión.'}</p>
            ${ro() ? '' : '<a class="btn" href="#/sesion/nueva">Registrar sesión</a>'}</div>`;
    };

    view.innerHTML = `
      <div class="page-head">
        <h1>Sesiones</h1>
        <div class="row">
          <select id="filter-muscle" aria-label="Filtrar por grupo muscular" style="width:auto">
            <option value="">Todos los grupos</option>
            ${Object.entries(state.muscles).map(([k, v]) => `<option value="${k}" ${k === filterMuscle ? 'selected' : ''}>${esc(v)}</option>`).join('')}
          </select>
          ${ro() ? '' : `<a class="btn ghost" href="#/sesion/manual">Registrar pasada</a>
          <a class="btn" href="#/sesion/nueva">+ Nueva</a>`}
        </div>
      </div>
      ${liveBanner(sessions.find((s) => s.in_progress))}
      <div id="session-groups"></div>`;
    $('#filter-muscle').addEventListener('change', (e) => {
      store.set('entrenos:filter', e.target.value);
      render(e.target.value);
    });
    render(filterMuscle);
  }

  function sessionItem(s) {
    const d = parseIso(s.date);
    return `
      <a class="session-item" href="${L(`#/${s.in_progress ? 'en-vivo' : 'sesion'}/${s.id}`)}">
        <div class="date"><span>${d.toLocaleDateString('es', { weekday: 'short' })}</span><b>${d.getDate()}</b><span>${d.toLocaleDateString('es', { month: 'short' })}</span></div>
        <div style="min-width:0">
          <div class="title">${esc(s.title || 'Entrenamiento')}${s.in_progress ? ' <span class="chip live">En curso</span>' : ''}${s.auto_closed ? ' <span class="chip warn" title="Quedó abierta y la app la cerró sola">Cerrada sola</span>' : ''}</div>
          <div class="chips">${s.muscles.map((m) => `<span class="chip">${esc(muscleLabel(m))}</span>`).join('')}</div>
          ${s.notes ? `<div class="muted small" style="margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.notes)}</div>` : ''}
        </div>
        <div class="meta">${s.exercise_count} ejerc.<br>${s.set_count} series${s.duration_min ? `<br>${fmtMin(s.duration_min)}` : ''}${s.rpe ? `<br>RPE ${s.rpe}` : ''}</div>
      </a>`;
  }

  // ================= Vista: Editor de sesión =================
  const DRAFT_KEY = `entrenos:draft:${token}`;
  const lastCache = new Map();

  async function lastTime(exerciseId, excludeSessionId) {
    const key = `${exerciseId}:${excludeSessionId || ''}`;
    if (!lastCache.has(key)) {
      // Se saltan las veces sin series (p. ej. un ejercicio de rutina que quedó sin hacer).
      lastCache.set(key, api('GET', `/exercises/${exerciseId}/history?limit=5`).then((h) =>
        h.history.find((x) => x.session_id !== excludeSessionId && x.sets.length) || null
      ));
    }
    return lastCache.get(key);
  }

  async function viewEditor(id, copyFrom) {
    lastCache.clear();
    let draft;
    let restored = false;
    if (id) {
      draft = await api('GET', `/sessions/${id}`);
      if (draft.in_progress) { location.replace(`#/en-vivo/${id}`); return; }
    } else if (copyFrom) {
      const src = await api('GET', `/sessions/${copyFrom}`);
      draft = { ...src, id: undefined, date: todayIso(), notes: '', duration_min: null, rpe: null, bodyweight: null };
    } else {
      const saved = store.get(DRAFT_KEY);
      if (saved) {
        try { draft = JSON.parse(saved); restored = true; } catch { /* borrador corrupto */ }
      }
      draft ||= { date: todayIso(), title: '', duration_min: null, rpe: null, bodyweight: null, notes: '', exercises: [] };
    }
    draft.exercises = draft.exercises.map((e) => ({
      exercise_id: e.exercise_id, rest_sec: e.rest_sec, notes: e.notes || '',
      sets: e.sets.map(copySet),
    }));
    state.dirty = !!copyFrom;

    const persist = () => {
      state.dirty = true;
      if (!id) store.set(DRAFT_KEY, JSON.stringify(draft));
    };

    view.innerHTML = `
      <div class="page-head">
        <h1>${id ? 'Editar sesión' : 'Registrar sesión'}</h1>
        <div class="row">
          ${id ? `<a class="btn ghost small" href="#/sesion/manual?copia=${id}">Repetir sesión</a>` : ''}
          ${restored ? '<button class="btn ghost small" id="discard">Descartar borrador</button>' : ''}
        </div>
      </div>
      ${restored ? '<p class="hint">Se recuperó un borrador sin guardar.</p><br>' : ''}
      ${draft.auto_closed ? '<p class="hint warn">Este entrenamiento quedó abierto y la app lo cerró sola, con la duración hasta tu última serie. Revísala y agrega el esfuerzo si quieres; al guardar deja de marcarse.</p><br>' : ''}
      <form id="editor" autocomplete="off">
        <section class="card">
          <div class="fields">
            <label class="field">Fecha<input type="date" data-f="date" value="${esc(draft.date)}" required></label>
            <label class="field">Duración (min)<input inputmode="numeric" data-f="duration_min" value="${esc(draft.duration_min ?? '')}" placeholder="60"></label>
            <label class="field full">Nombre / enfoque<input data-f="title" value="${esc(draft.title)}" placeholder="Ej.: Torso, Pierna, Push…" maxlength="120"></label>
            <label class="field">Esfuerzo (RPE 1-10)<select data-f="rpe"><option value="">—</option>${[...Array(10)].map((_, i) => `<option ${Number(draft.rpe) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
            <label class="field">Peso corporal (kg)<input inputmode="decimal" data-f="bodyweight" value="${esc(draft.bodyweight ?? '')}" placeholder="opcional"></label>
            <label class="field full">Comentarios de la sesión<textarea data-f="notes" maxlength="4000" placeholder="Cómo te sentiste, sueño, molestias…">${esc(draft.notes)}</textarea></label>
          </div>
        </section>
        <h2 style="margin:20px 2px 10px">Ejercicios</h2>
        <div id="ex-list"></div>
        <div class="live-adds">
          <button type="button" class="btn ghost live-add" id="add-ex">+ Agregar ejercicio</button>
          <button type="button" class="btn ghost live-add" id="add-cardio">+ Cardio</button>
        </div>
        <div class="save-bar">
          ${id ? '<button type="button" class="btn danger" id="delete">Eliminar</button><span class="spacer"></span>' : ''}
          <a class="btn ghost" href="#/sesiones">Cancelar</a>
          <button type="submit" class="btn">Guardar sesión</button>
        </div>
      </form>`;

    const form = $('#editor');
    const exList = $('#ex-list');

    const renderExercises = () => {
      if (!draft.exercises.length) {
        exList.innerHTML = '<p class="muted card">Agrega los ejercicios que hiciste. Se sugieren las series de la última vez.</p>';
        return;
      }
      exList.innerHTML = draft.exercises.map((ex, i) => {
        const info = state.exById.get(ex.exercise_id) || { name: '¿?', muscle: 'otro', secondary: [] };
        const cardio = isCardioEx(info);
        const stairs = isStairsEx(info);
        const cin = (s, j, f, label, ph = '') => `<input inputmode="decimal" data-i="${i}" data-j="${j}" data-f="${f}" value="${esc(s[f] ?? '')}" placeholder="${ph}" aria-label="${label} bloque ${j + 1}">`;
        return `
          <div class="ex-card" data-i="${i}">
            <div class="ex-head">
              <div class="name">
                <strong>${i + 1}. ${esc(info.name)}</strong>
                <div class="chips"><span class="chip main">${esc(muscleLabel(info.muscle))}</span>${info.secondary.map((m) => `<span class="chip">${esc(muscleLabel(m))}</span>`).join('')}</div>
              </div>
              <button type="button" class="btn ghost icon" data-act="up" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn ghost icon" data-act="down" data-i="${i}" aria-label="Bajar" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn ghost icon" data-act="remove-ex" data-i="${i}" aria-label="Quitar ejercicio">✕</button>
            </div>
            <div class="ex-last" id="last-${i}"></div>
            ${stairs ? `<table class="sets cardio">
              <thead><tr><th>#</th><th>Min</th><th>Pisos</th><th>Nivel</th><th></th></tr></thead>
              <tbody>${ex.sets.map((s, j) => `
                <tr>
                  <td>${j + 1}</td>
                  <td>${cin(s, j, 'minutes', 'Minutos')}</td>
                  <td>${cin(s, j, 'floors', 'Pisos', '–')}</td>
                  <td>${cin(s, j, 'level', 'Nivel', '–')}</td>
                  <td><button type="button" class="btn ghost icon" data-act="remove-set" data-i="${i}" data-j="${j}" aria-label="Quitar bloque">−</button></td>
                </tr>`).join('')}
              </tbody>
            </table>` : cardio ? `<table class="sets cardio">
              <thead><tr><th>#</th><th>Min</th><th>Km</th><th>Ritmo</th><th>Nivel</th><th>Incl.%</th><th></th></tr></thead>
              <tbody>${ex.sets.map((s, j) => `
                <tr>
                  <td>${j + 1}</td>
                  <td>${cin(s, j, 'minutes', 'Minutos')}</td>
                  <td>${cin(s, j, 'distance_km', 'Km', '–')}</td>
                  <td>${cin(s, j, 'pace', 'Ritmo (min/km)', 'm:ss')}</td>
                  <td>${cin(s, j, 'level', 'Nivel', '–')}</td>
                  <td>${cin(s, j, 'incline', 'Inclinación', '–')}</td>
                  <td><button type="button" class="btn ghost icon" data-act="remove-set" data-i="${i}" data-j="${j}" aria-label="Quitar bloque">−</button></td>
                </tr>`).join('')}
              </tbody>
            </table>` : `<table class="sets">
              <thead><tr><th>#</th><th>Reps</th><th>Kg</th><th class="rir">RIR</th><th></th></tr></thead>
              <tbody>${ex.sets.map((s, j) => `
                <tr>
                  <td>${j + 1}</td>
                  <td><input inputmode="numeric" data-i="${i}" data-j="${j}" data-f="reps" value="${esc(s.reps ?? '')}" aria-label="Repeticiones serie ${j + 1}"></td>
                  <td><input inputmode="decimal" data-i="${i}" data-j="${j}" data-f="weight" value="${esc(s.weight ?? '')}" aria-label="Kilos serie ${j + 1}"></td>
                  <td class="rir"><input inputmode="numeric" data-i="${i}" data-j="${j}" data-f="rir" value="${esc(s.rir ?? '')}" placeholder="–" aria-label="Repeticiones en reserva serie ${j + 1}"></td>
                  <td><button type="button" class="btn ghost icon" data-act="remove-set" data-i="${i}" data-j="${j}" aria-label="Quitar serie">−</button></td>
                </tr>`).join('')}
              </tbody>
            </table>`}
            <div class="ex-foot">
              <div class="row">
                <button type="button" class="btn ghost small" data-act="add-set" data-i="${i}">+ ${cardio ? 'Bloque' : 'Serie'}</button>
                <span class="spacer"></span>
                ${cardio ? '' : `<label class="field" style="max-width:130px">Descanso (seg)<input inputmode="numeric" data-i="${i}" data-f="rest_sec" value="${esc(ex.rest_sec ?? '')}" placeholder="90"></label>
                <button type="button" class="btn ghost small" data-act="timer" data-i="${i}" title="Iniciar temporizador de descanso" style="align-self:flex-end">⏱</button>`}
              </div>
              <label class="field">Comentarios del ejercicio<input data-i="${i}" data-f="notes" value="${esc(ex.notes)}" placeholder="${cardio ? 'Programa, pulsaciones, pisos, sensaciones…' : 'Técnica, sensaciones, ajustes de máquina…'}" maxlength="2000"></label>
            </div>
          </div>`;
      }).join('');
      draft.exercises.forEach(async (ex, i) => {
        const last = await lastTime(ex.exercise_id, id);
        const el = $(`#last-${i}`);
        if (el && last) {
          el.textContent = `Última vez (${fmtDate(last.date)}): ${fmtSets(last.sets) || 'sin series'}${last.rest_sec ? ` · descanso ${last.rest_sec}s` : ''}${last.notes ? ` · “${last.notes}”` : ''}`;
          if (beatLast(ex.sets, last)) el.insertAdjacentHTML('beforeend', ' <span class="beat">🏆 Superada</span>');
        }
      });
    };
    renderExercises();

    form.addEventListener('input', (e) => {
      const el = e.target;
      const f = el.dataset.f;
      if (!f) return;
      if (el.dataset.j !== undefined) {
        const set = draft.exercises[el.dataset.i].sets[el.dataset.j];
        set[f] = el.value;
        if (['minutes', 'distance_km', 'pace'].includes(f)) {
          // Cardio: minutos, km y ritmo se completan entre sí.
          Object.assign(set, linkCardio(set, f));
          for (const inp of $$(`input[data-i="${el.dataset.i}"][data-j="${el.dataset.j}"]`, form)) {
            if (inp !== el && ['minutes', 'distance_km', 'pace'].includes(inp.dataset.f)) inp.value = set[inp.dataset.f] ?? '';
          }
        }
      } else if (el.dataset.i !== undefined) {
        draft.exercises[el.dataset.i][f] = el.value;
      } else {
        draft[f] = el.value;
      }
      persist();
    });

    form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = Number(b.dataset.i);
      const ex = draft.exercises[i];
      switch (b.dataset.act) {
        case 'add-set': {
          const last = ex.sets[ex.sets.length - 1];
          ex.sets.push(last ? { ...last, done_at: undefined } : emptySet(state.exById.get(ex.exercise_id)));
          break;
        }
        case 'remove-set':
          ex.sets.splice(Number(b.dataset.j), 1);
          break;
        case 'remove-ex':
          if (ex.sets.some((s) => s.reps || s.weight || s.minutes || s.distance_km || s.floors) && !confirm('¿Quitar este ejercicio y sus series?')) return;
          draft.exercises.splice(i, 1);
          break;
        case 'up':
          [draft.exercises[i - 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i - 1]];
          break;
        case 'down':
          [draft.exercises[i + 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i + 1]];
          break;
        case 'timer':
          startTimer(numOrNull(ex.rest_sec) || 90);
          return;
        default:
          return;
      }
      persist();
      renderExercises();
      if (b.dataset.act === 'add-set') {
        const inputs = $$(`.ex-card[data-i="${i}"] input[data-f="reps"]`);
        inputs[inputs.length - 1]?.focus();
      }
    });

    const addEditor = async (exercise) => {
      const last = await lastTime(exercise.id, id).catch(() => null);
      draft.exercises.push({
        exercise_id: exercise.id,
        rest_sec: last ? last.rest_sec : null,
        notes: '',
        sets: last && last.sets.length
          ? last.sets.map((s) => ({ ...copySet(s), done_at: undefined }))
          : [emptySet(exercise)],
      });
      persist();
      renderExercises();
      exList.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    $('#add-ex').addEventListener('click', () => pickExercise(addEditor));
    $('#add-cardio').addEventListener('click', () => pickExercise(addEditor, { cardio: true }));

    $('#discard')?.addEventListener('click', () => {
      if (!confirm('¿Descartar el borrador?')) return;
      store.del(DRAFT_KEY);
      state.dirty = false;
      route();
    });

    $('#delete')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta sesión? No se puede deshacer.')) return;
      await api('DELETE', `/sessions/${id}`);
      state.dirty = false;
      toast('Sesión eliminada');
      location.hash = '#/sesiones';
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = sessionPayload(draft);
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api(id ? 'PUT' : 'POST', id ? `/sessions/${id}` : '/sessions', payload);
        if (!id) store.del(DRAFT_KEY);
        state.dirty = false;
        toast('Sesión guardada ✔');
        location.hash = '#/sesiones';
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }

  // ================= Vista: Entrenamiento en vivo =================
  // Se anota a medida que entrenas: agregas un ejercicio, confirmas cada serie y todo se guarda solo.
  const liveKey = (id) => `entrenos:live:${token}:${id}`;

  // "4 ejercicios · Sentadilla, Prensa, Curl femoral…"
  const routineSummary = (r) => {
    const names = r.exercises.map((e) => e.name);
    const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '');
    return `${names.length} ejercicio${names.length === 1 ? '' : 's'} · ${shown}`;
  };
  const routineLast = (r) => (r.last_date
    ? `Última vez: ${fmtDate(r.last_date, { day: 'numeric', month: 'short', year: r.last_date.slice(0, 4) === todayIso().slice(0, 4) ? undefined : 'numeric' })} · ${r.times} ${r.times === 1 ? 'vez' : 'veces'}`
    : 'Aún no la haces');

  // Empieza un entrenamiento en vivo con todos los ejercicios de la rutina cargados; en cada uno
  // se ve (y se propone como objetivo) lo que hiciste la última vez.
  async function startRoutine(r) {
    const active = await api('GET', '/sessions/active');
    if (active) {
      toast('Ya tienes un entrenamiento en curso');
      location.hash = `#/en-vivo/${active.id}`;
      return;
    }
    lastCache.clear();
    const lasts = await Promise.all(r.exercises.map((e) => lastTime(e.exercise_id).catch(() => null)));
    const s = await api('POST', '/sessions', {
      date: todayIso(),
      title: r.name,
      in_progress: true,
      routine_id: r.id,
      exercises: r.exercises.map((e, i) => ({ exercise_id: e.exercise_id, rest_sec: lasts[i] ? lasts[i].rest_sec : null, notes: '', sets: [] })),
    });
    location.hash = `#/en-vivo/${s.id}`;
  }

  async function viewStartLive() {
    const [active, routines] = await Promise.all([api('GET', '/sessions/active'), api('GET', '/routines')]);
    if (active) { location.replace(`#/en-vivo/${active.id}`); return; }
    view.innerHTML = `
      <div class="page-head"><h1>Nuevo entrenamiento</h1></div>
      <div class="stack">
        <section class="card">
          <h2>Empezar una rutina ${routines.length ? '<a class="btn ghost small" href="#/rutinas">Mis rutinas</a>' : ''}</h2>
          ${routines.length ? `<div class="routine-list">${routines.map((r) => `
            <div class="routine-row">
              <div class="name">
                <strong>${esc(r.name)}</strong>
                <div class="muted small">${esc(routineSummary(r))}</div>
                <div class="muted small">${esc(routineLast(r))}</div>
              </div>
              <button type="button" class="btn small" data-start="${r.id}">Empezar</button>
            </div>`).join('')}</div>`
            : `<p class="muted" style="margin-top:0">Arma rutinas con los ejercicios que sueles hacer juntos y empiézalas con un toque:
                se cargan todos sus ejercicios con lo que hiciste la última vez.</p>
               <a class="btn ghost" href="#/rutina/nueva">+ Crear rutina</a>`}
        </section>
        <form id="start" class="card stack" autocomplete="off">
          <h2 style="margin:0">Entrenamiento libre</h2>
          <p class="muted" style="margin:0">Empieza ahora y ve anotando cada ejercicio y serie a medida que la haces.
            Verás lo que hiciste la vez anterior para superarlo. Se guarda solo.</p>
          <label class="field">Nombre / enfoque (opcional)<input name="title" placeholder="Ej.: Torso, Pierna, Push…" maxlength="120"></label>
          <button class="btn" type="submit">Empezar entrenamiento</button>
        </form>
      </div>
      <p class="muted small" style="margin-top:16px">¿Quieres registrar un entrenamiento que ya hiciste? <a href="#/sesion/manual">Registrar sesión pasada</a></p>`;
    $$('[data-start]').forEach((b) => b.addEventListener('click', async () => {
      $$('[data-start]').forEach((x) => { x.disabled = true; });
      try {
        await startRoutine(routines.find((r) => r.id === Number(b.dataset.start)));
      } catch (err) {
        toast(err.status ? err.message : 'Sin conexión. Inténtalo de nuevo.', true);
        $$('[data-start]').forEach((x) => { x.disabled = false; });
      }
    }));
    $('#start').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        const title = new FormData(e.target).get('title').trim();
        const s = await api('POST', '/sessions', { date: todayIso(), title, in_progress: true, exercises: [] });
        location.hash = `#/en-vivo/${s.id}`;
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }

  async function viewLive(id) {
    lastCache.clear();
    const server = await api('GET', `/sessions/${id}`);
    if (!server.in_progress) { location.replace(`#/sesion/${id}`); return; }
    let draft = server;
    let pendingLocal = false;
    try {
      const local = JSON.parse(store.get(liveKey(id)) || 'null');
      // Cambios que no alcanzaron a subir (sin conexión, pestaña cerrada…).
      if (local && local.pending && local.draft) { draft = local.draft; pendingLocal = true; }
    } catch { /* copia local corrupta */ }
    draft.in_progress = true;
    draft.exercises = draft.exercises.map((e) => ({
      exercise_id: e.exercise_id, rest_sec: e.rest_sec, notes: e.notes || '',
      sets: e.sets.map(copySet),
    }));

    // Última vez de cada ejercicio (objetivo a superar).
    const lasts = new Map();
    await Promise.all(draft.exercises.map(async (ex) => {
      lasts.set(ex.exercise_id, await lastTime(ex.exercise_id, id).catch(() => null));
    }));

    // Ejercicio expandido. En una rutina: el último en que anotaste series (o el primero si aún no empiezas);
    // en un entrenamiento libre, el último que agregaste.
    const lastWorked = [...draft.exercises].reverse().find((ex) => ex.sets.length);
    let open = (draft.routine_id ? lastWorked || draft.exercises[0] : draft.exercises[draft.exercises.length - 1]) || null;
    const nextVals = new WeakMap(); // lo escrito en "siguiente serie", por ejercicio

    // ---------- Autoguardado ----------
    const saver = { timer: null, current: null, again: false, closed: false };
    const setStatus = (text, cls = '') => {
      const el = $('#save-state');
      if (el) { el.textContent = text; el.className = cls; }
    };
    const flush = async () => {
      clearTimeout(saver.timer);
      if (saver.closed) return;
      if (saver.current) { saver.again = true; return saver.current; }
      saver.current = (async () => {
        try {
          await api('PUT', `/sessions/${id}`, sessionPayload(draft));
          if (!saver.again) {
            store.del(liveKey(id));
            setStatus('Guardado ✓', 'ok');
          }
        } catch (err) {
          setStatus(err.status ? `No se guardó: ${err.message}` : 'Sin conexión · se reintentará', 'warn');
        }
      })();
      await saver.current;
      saver.current = null;
      if (saver.again) { saver.again = false; await flush(); }
    };
    const save = (now = false) => {
      if (saver.closed) return;
      store.set(liveKey(id), JSON.stringify({ pending: true, draft }));
      setStatus('Guardando…');
      clearTimeout(saver.timer);
      saver.timer = setTimeout(flush, now ? 0 : 800);
    };
    const stopSaving = async () => {
      saver.closed = true;
      saver.again = false;
      clearTimeout(saver.timer);
      await saver.current;
    };
    state.onOnline = () => { if (store.get(liveKey(id))) flush(); };

    const started = new Date(draft.created_at);
    view.innerHTML = `
      <div class="live-head">
        <div class="live-title">
          <input data-f="title" value="${esc(draft.title)}" placeholder="Entrenamiento de hoy" maxlength="120" aria-label="Nombre del entrenamiento">
          <div class="muted small">Empezaste ${started.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })} · <span id="save-state">Guardado ✓</span></div>
        </div>
        <button type="button" class="btn" id="finish">Terminar</button>
      </div>
      <div id="live-list"></div>
      <div class="live-adds">
        <button type="button" class="btn ghost live-add" id="add-ex">+ Agregar ejercicio</button>
        <button type="button" class="btn ghost live-add" id="add-cardio">+ Cardio</button>
      </div>`;
    const list = $('#live-list');

    // Siguiente serie: la de la vez anterior (objetivo), sin bajar del peso que ya usaste hoy.
    const nextDefaults = (ex) => {
      const target = lasts.get(ex.exercise_id)?.sets[ex.sets.length];
      const prev = ex.sets[ex.sets.length - 1];
      const src = target || prev || {};
      if (isCardioEx(state.exById.get(ex.exercise_id))) {
        const { minutes, distance_km, level, incline, pace, floors } = copySet(src);
        return { minutes, distance_km, level, incline, pace, floors };
      }
      const weight = target && prev && (prev.weight || 0) > (target.weight || 0) ? prev.weight : src.weight;
      return { reps: src.reps ?? '', weight: weight ?? '', rir: '' };
    };
    const nextOf = (ex) => nextVals.get(ex) || nextDefaults(ex);

    // Guarda lo escrito en "siguiente serie". En cardio completa km, minutos o ritmo y actualiza esos campos
    // en pantalla (menos el que estás escribiendo).
    const setNext = (ex, f, value, typing = null) => {
      let v = { ...nextOf(ex), [f]: value };
      const info = state.exById.get(ex.exercise_id);
      if (isStairsEx(info)) {
        const rate = $('.next-set [data-kmh]', list);
        if (rate) rate.textContent = fmtFloorsRate(floorsRate(v));
      } else if (isCardioEx(info)) {
        v = linkCardio(v, f);
        for (const k of ['minutes', 'distance_km', 'pace']) {
          const inp = $(`.next-set input[data-next="${k}"]`, list);
          if (inp && inp !== typing && k !== f) inp.value = v[k] ?? '';
        }
        const kmh = $('.next-set [data-kmh]', list);
        if (kmh) kmh.textContent = fmtKmh(parsePace(v.pace));
      }
      nextVals.set(ex, v);
    };

    const cmpLabel = (s, prev) => {
      const c = compareSet(s, prev);
      if (c === 'new') return '<span></span>';
      return `<span class="cmp ${c}">${{ up: '↑', same: '=', down: '↓' }[c]} ${c === 'same' ? '' : setDelta(s, prev)}</span>`;
    };

    const stepper = (f, label, value, step, mode) => `
      <div class="stepper">
        <span>${label}</span>
        <div>
          <button type="button" class="btn ghost icon" data-act="step" data-f="${f}" data-d="-${step}" aria-label="Menos ${label}">−</button>
          <input inputmode="${mode}" data-next="${f}" value="${esc(value)}" aria-label="${label}">
          <button type="button" class="btn ghost icon" data-act="step" data-f="${f}" data-d="${step}" aria-label="Más ${label}">+</button>
        </div>
      </div>`;

    const render = () => {
      if (!draft.exercises.length) {
        list.innerHTML = `<div class="card empty" style="padding:24px 16px">
          <p style="margin:0">Agrega el ejercicio que vas a hacer y anota cada serie al terminarla.</p></div>`;
        return;
      }
      list.innerHTML = draft.exercises.map((ex, i) => {
        const info = state.exById.get(ex.exercise_id) || { name: '¿?', muscle: 'otro', secondary: [] };
        const last = lasts.get(ex.exercise_id);
        const beat = beatLast(ex.sets, last);
        if (ex !== open) {
          return `
            <button type="button" class="ex-card live-ex collapsed" data-act="open" data-i="${i}">
              <strong>${i + 1}. ${esc(info.name)}</strong>
              ${beat ? '<span class="beat">🏆</span>' : ''}
              <span class="muted small">${ex.sets.length
                ? esc(fmtSets(ex.sets))
                : `Pendiente${last ? ` · última vez: ${esc(fmtSets(last.sets))}` : ''}`}</span>
            </button>`;
        }
        const nextEx = draft.exercises[i + 1];
        const nextName = nextEx && (state.exById.get(nextEx.exercise_id) || {}).name;
        const next = nextOf(ex);
        const target = last?.sets[ex.sets.length];
        const cardio = isCardioEx(info);
        const stairs = isStairsEx(info);
        return `
          <div class="ex-card live-ex" data-i="${i}">
            <div class="ex-head">
              <div class="name">
                <strong>${i + 1}. ${esc(info.name)}</strong>
                <div class="chips"><span class="chip main">${esc(muscleLabel(info.muscle))}</span>${info.secondary.map((m) => `<span class="chip">${esc(muscleLabel(m))}</span>`).join('')}</div>
              </div>
              <button type="button" class="btn ghost icon" data-act="remove-ex" data-i="${i}" aria-label="Quitar ejercicio">✕</button>
            </div>
            <div class="ex-last">${last
              ? `Última vez (${fmtDate(last.date)}): ${esc(fmtSets(last.sets) || 'sin series')}${last.notes ? ` · “${esc(last.notes)}”` : ''}`
              : 'Primera vez que registras este ejercicio.'}</div>
            ${beat ? '<div class="beat big">🏆 Superaste la vez anterior</div>' : ''}
            ${ex.sets.length ? `<ol class="done-sets">${ex.sets.map((s, j) => `
              <li>
                <span class="n">${j + 1}</span>
                <span class="v">${esc(fmtSet(s))}${s.rir !== null && s.rir !== '' && s.rir !== undefined ? ` <small class="muted">RIR ${esc(s.rir)}</small>` : ''}</span>
                ${cmpLabel(s, last?.sets[j])}
                <button type="button" class="btn ghost icon" data-act="edit-set" data-i="${i}" data-j="${j}" aria-label="Editar serie ${j + 1}">✎</button>
              </li>`).join('')}</ol>` : ''}
            ${stairs ? `
            <div class="next-set" data-i="${i}">
              <div class="next-label">${ex.sets.length ? `Bloque ${ex.sets.length + 1}` : 'Anota tu escalera'}${target ? ` · a superar: <strong>${esc(fmtSet(target))}</strong>` : ''}</div>
              <div class="steppers cardio">
                ${stepper('minutes', 'Minutos', next.minutes, 1, 'decimal')}
                ${stepper('floors', 'Pisos', next.floors, 5, 'numeric')}
              </div>
              <div class="cardio-extra stairs">
                <label class="stepper"><span>Nivel</span><input inputmode="decimal" data-next="level" value="${esc(next.level)}" placeholder="–" aria-label="Nivel de la escaladora"></label>
                <div class="muted small" data-kmh>${esc(fmtFloorsRate(floorsRate(next)))}</div>
              </div>
              <button type="button" class="btn done-btn" data-act="done" data-i="${i}">✓ Cardio hecho</button>
            </div>` : cardio ? `
            <div class="next-set" data-i="${i}">
              <div class="next-label">${ex.sets.length ? `Bloque ${ex.sets.length + 1}` : 'Anota tu cardio'}${target ? ` · a superar: <strong>${esc(fmtSet(target))}</strong>` : ''}</div>
              <div class="steppers cardio">
                ${stepper('minutes', 'Minutos', next.minutes, 1, 'decimal')}
                ${stepper('distance_km', 'Km', next.distance_km, 0.5, 'decimal')}
              </div>
              <div class="cardio-extra">
                <label class="stepper"><span>Ritmo min/km</span><input inputmode="decimal" data-next="pace" value="${esc(next.pace)}" placeholder="m:ss" aria-label="Ritmo en minutos por kilómetro"></label>
                <label class="stepper"><span>Nivel</span><input inputmode="decimal" data-next="level" value="${esc(next.level)}" placeholder="–" aria-label="Nivel o resistencia de la máquina"></label>
                <label class="stepper"><span>Incl. %</span><input inputmode="decimal" data-next="incline" value="${esc(next.incline)}" placeholder="–" aria-label="Inclinación en porcentaje"></label>
              </div>
              <div class="muted small" data-kmh>${esc(fmtKmh(parsePace(next.pace)))}</div>
              <button type="button" class="btn done-btn" data-act="done" data-i="${i}">✓ Cardio hecho</button>
            </div>` : `
            <div class="next-set" data-i="${i}">
              <div class="next-label">Serie ${ex.sets.length + 1}${target ? ` · a superar: <strong>${esc(fmtSet(target))}</strong>` : ''}</div>
              <div class="steppers">
                ${stepper('reps', 'Reps', next.reps, 1, 'numeric')}
                ${stepper('weight', 'Kg', next.weight, 2.5, 'decimal')}
                <label class="stepper rir"><span>RIR</span><input inputmode="numeric" data-next="rir" value="${esc(next.rir)}" placeholder="–" aria-label="Repeticiones en reserva"></label>
              </div>
              <button type="button" class="btn done-btn" data-act="done" data-i="${i}">✓ Serie hecha</button>
            </div>`}
            <details class="live-more">
              <summary>${cardio ? `Comentarios${ex.notes ? ' ✎' : ''}` : `Descanso ${ex.rest_sec ? `${esc(ex.rest_sec)}s` : '90s'} · comentarios${ex.notes ? ' ✎' : ''}`}</summary>
              ${cardio ? '' : `<div class="row" style="flex-wrap:nowrap;align-items:flex-end">
                <label class="field" style="max-width:130px">Descanso (seg)<input inputmode="numeric" data-i="${i}" data-f="rest_sec" value="${esc(ex.rest_sec ?? '')}" placeholder="90"></label>
                <button type="button" class="btn ghost small" data-act="timer" data-i="${i}" title="Iniciar descanso">⏱ Descanso</button>
              </div>`}
              <label class="field">Comentarios del ejercicio<input data-i="${i}" data-f="notes" value="${esc(ex.notes)}" placeholder="${cardio ? 'Programa, pulsaciones, pisos, sensaciones…' : 'Técnica, sensaciones, ajustes de máquina…'}" maxlength="2000"></label>
            </details>
            ${nextEx && ex.sets.length ? `<button type="button" class="btn ghost next-ex" data-act="open-next" data-i="${i}">Siguiente: ${esc(nextName || 'ejercicio')} →</button>` : ''}
          </div>`;
      }).join('');
    };
    render();
    if (pendingLocal) save(true);

    $('.live-title input').addEventListener('input', (e) => { draft.title = e.target.value; save(); });

    list.addEventListener('input', (e) => {
      const el = e.target;
      const card = el.closest('[data-i]');
      const ex = card && draft.exercises[card.dataset.i];
      if (!ex) return;
      if (el.dataset.next) {
        setNext(ex, el.dataset.next, el.value, el);
      } else if (el.dataset.f) {
        ex[el.dataset.f] = el.value;
        save();
      }
    });

    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = Number(b.closest('[data-i]').dataset.i);
      const ex = draft.exercises[i];
      const last = lasts.get(ex.exercise_id);
      switch (b.dataset.act) {
        case 'open':
        case 'open-next': {
          const k = b.dataset.act === 'open-next' ? i + 1 : i;
          open = draft.exercises[k];
          render();
          $(`.live-ex[data-i="${k}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        case 'step': {
          const cur = nextOf(ex);
          const v = Math.max(0, Math.round(((numOrNull(cur[b.dataset.f]) || 0) + Number(b.dataset.d)) * 100) / 100);
          $(`.next-set input[data-next="${b.dataset.f}"]`, list).value = v;
          setNext(ex, b.dataset.f, v);
          return;
        }
        case 'done': {
          const v = nextOf(ex);
          const cardio = isCardioEx(state.exById.get(ex.exercise_id));
          const stairs = isStairsEx(state.exById.get(ex.exercise_id));
          const set = stairs
            ? { minutes: numOrNull(v.minutes), floors: numOrNull(v.floors), level: numOrNull(v.level), done_at: new Date().toISOString() }
            : cardio
            ? {
              minutes: numOrNull(v.minutes), distance_km: numOrNull(v.distance_km), level: numOrNull(v.level),
              incline: numOrNull(v.incline), done_at: new Date().toISOString(),
            }
            : { reps: numOrNull(v.reps), weight: numOrNull(v.weight), rir: numOrNull(v.rir), done_at: new Date().toISOString() };
          if (stairs && set.minutes === null && set.floors === null) { toast('Anota los minutos o los pisos', true); return; }
          if (cardio && !stairs && set.minutes === null && set.distance_km === null) { toast('Anota los minutos o los km', true); return; }
          if (!cardio && set.reps === null && set.weight === null) { toast('Anota las reps o los kilos', true); return; }
          const prev = last?.sets[ex.sets.length];
          const wasBeaten = beatLast(ex.sets, last);
          ex.sets.push(set);
          nextVals.delete(ex);
          if (!wasBeaten && beatLast(ex.sets, last)) toast('🏆 ¡Superaste la vez anterior!');
          else if (compareSet(set, prev) === 'up') toast(`↑ ${setDelta(set, prev)} vs la vez anterior`);
          if (!cardio) startTimer(numOrNull(ex.rest_sec) || 90); // después del cardio no hay descanso que contar
          save(true);
          render();
          return;
        }
        case 'edit-set':
          editLiveSet(ex, Number(b.dataset.j), () => { save(true); render(); });
          return;
        case 'remove-ex':
          if (ex.sets.length && !confirm('¿Quitar este ejercicio y sus series?')) return;
          draft.exercises.splice(i, 1);
          if (open === ex) open = draft.exercises[draft.exercises.length - 1] || null;
          save(true);
          render();
          return;
        case 'timer':
          startTimer(numOrNull(ex.rest_sec) || 90);
          return;
        default:
      }
    });

    const addLive = async (exercise) => {
      const last = await lastTime(exercise.id, id).catch(() => null);
      lasts.set(exercise.id, last);
      const ex = { exercise_id: exercise.id, rest_sec: last ? last.rest_sec : null, notes: '', sets: [] };
      draft.exercises.push(ex);
      open = ex;
      save(true);
      render();
      list.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#add-ex').addEventListener('click', () => pickExercise(addLive));
    $('#add-cardio').addEventListener('click', () => pickExercise(addLive, { cardio: true }));

    // Terminar. Si llevas rato sin anotar nada (olvidaste terminar), la duración se calcula hasta tu
    // última serie y no hasta ahora, y el formulario lo explica.
    const openFinish = () => {
      const withSets = draft.exercises.filter((ex) => ex.sets.length);
      const compared = withSets.filter((ex) => lasts.get(ex.exercise_id)?.sets.length);
      const beaten = compared.filter((ex) => beatLast(ex.sets, lasts.get(ex.exercise_id)));
      const last = lastActivity(draft);
      const stale = isStale(draft);
      const minutes = Math.max(1, Math.round(((stale ? last : Date.now()) - started) / 60000));
      const nSets = withSets.reduce((a, ex) => a + ex.sets.length, 0);
      let finished = false;
      const m = openModal(`
        <form method="dialog" id="finish-form" autocomplete="off">
          <div class="modal-head"><h2>${stale ? '¿Olvidaste terminar?' : 'Terminar entrenamiento'}</h2><button type="button" class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
          <div class="modal-body">
            ${stale ? `<p class="hint">Este entrenamiento sigue abierto. ${withSets.length ? 'Tu última serie fue' : 'Lo empezaste'}
              <strong>${esc(fmtWhen(last))}</strong> (${esc(fmtAgo(Date.now() - last))}).
              ${withSets.length ? 'La duración se calculó hasta esa serie.' : ''}</p>` : ''}
            <p style="margin:0">${withSets.length} ejercicio${withSets.length === 1 ? '' : 's'} · ${nSets} serie${nSets === 1 ? '' : 's'}${compared.length ? `<br>🏆 Superaste la vez anterior en <strong>${beaten.length} de ${compared.length}</strong> ejercicio${compared.length === 1 ? '' : 's'}` : ''}</p>
            ${withSets.length ? '' : '<p class="hint warn">No anotaste ninguna serie. Puedes descartar este entrenamiento.</p>'}
            ${withSets.length && withSets.length < draft.exercises.length ? (() => {
              const skipped = draft.exercises.filter((ex) => !ex.sets.length).map((ex) => (state.exById.get(ex.exercise_id) || {}).name || '¿?');
              return `<p class="hint">Sin series, no se guardan: ${esc(skipped.join(', '))}.</p>`;
            })() : ''}
            <div class="fields">
              <label class="field">Duración (min)<input inputmode="numeric" name="duration_min" value="${minutes}"></label>
              <label class="field">Esfuerzo (RPE 1-10)<select name="rpe"><option value="">—</option>${[...Array(10)].map((_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
              <label class="field full">Peso corporal (kg)<input inputmode="decimal" name="bodyweight" value="${esc(draft.bodyweight ?? '')}" placeholder="opcional"></label>
              <label class="field full">Comentarios de la sesión<textarea name="notes" maxlength="4000" placeholder="Cómo te sentiste, sueño, molestias…">${esc(draft.notes)}</textarea></label>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn danger" id="discard-live">Descartar</button>
            <span class="spacer"></span>
            <button type="button" class="btn ghost" data-close>Seguir</button>
            <button type="submit" class="btn">${stale ? 'Terminar' : 'Guardar'}</button>
          </div>
        </form>`);
      // Cerrar sin terminar = sigues entrenando: no se vuelve a preguntar hasta que anotes algo.
      if (stale) m.addEventListener('close', () => { if (!finished) dismissStale(id, last); }, { once: true });
      $('#discard-live', m).addEventListener('click', async () => {
        if (!confirm('¿Descartar este entrenamiento? Se borran todas sus series.')) return;
        finished = true;
        await stopSaving();
        try {
          await api('DELETE', `/sessions/${id}`);
        } catch (err) {
          if (err.status !== 404) { saver.closed = false; finished = false; toast(err.message, true); return; }
        }
        store.del(liveKey(id));
        m.close();
        toast('Entrenamiento descartado');
        location.hash = '#/sesiones';
      });
      $('#finish-form', m).addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const btn = e.target.querySelector('[type=submit]');
        btn.disabled = true;
        finished = true;
        await stopSaving(); // que un guardado pendiente no vuelva a marcarla "en curso"
        // Los ejercicios sin series (p. ej. de la rutina, que te saltaste) no se guardan.
        const final = {
          ...draft, in_progress: false, duration_min: fd.get('duration_min'), rpe: fd.get('rpe'), bodyweight: fd.get('bodyweight'), notes: fd.get('notes'),
          exercises: draft.exercises.filter((ex) => ex.sets.length),
        };
        try {
          await api('PUT', `/sessions/${id}`, sessionPayload(final));
          store.del(liveKey(id));
          stopTimer();
          m.close();
          toast(beaten.length ? `Entrenamiento guardado ✔ · 🏆 ${beaten.length} de ${compared.length}` : 'Entrenamiento guardado ✔');
          location.hash = '#/sesiones';
        } catch (err) {
          saver.closed = false;
          finished = false;
          toast(err.status ? err.message : 'Sin conexión. Inténtalo de nuevo.', true);
          btn.disabled = false;
        }
      });
    };
    $('#finish').addEventListener('click', openFinish);

    // Al abrir (o volver a) un entrenamiento que quedó abierto sin actividad, se pregunta si terminarlo.
    const promptIfStale = () => {
      if (!modal.open && isStale(draft) && !staleDismissed(id, lastActivity(draft))) openFinish();
    };
    state.onStale = promptIfStale;
    promptIfStale();
  }

  // Editar o borrar una serie ya anotada en vivo.
  function editLiveSet(ex, j, onDone) {
    const s = ex.sets[j];
    const cardio = isCardioEx(state.exById.get(ex.exercise_id));
    const stairs = isStairsEx(state.exById.get(ex.exercise_id));
    const m = openModal(`
      <form method="dialog" id="set-form" autocomplete="off">
        <div class="modal-head"><h2>${cardio ? 'Bloque' : 'Serie'} ${j + 1}</h2><button type="button" class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
        <div class="modal-body">
          ${stairs ? `<div class="fields">
            <label class="field">Minutos<input inputmode="decimal" name="minutes" value="${esc(s.minutes ?? '')}"></label>
            <label class="field">Pisos<input inputmode="numeric" name="floors" value="${esc(s.floors ?? '')}" placeholder="–"></label>
            <label class="field">Nivel<input inputmode="decimal" name="level" value="${esc(s.level ?? '')}" placeholder="–"></label>
          </div>` : cardio ? `<div class="fields">
            <label class="field">Minutos<input inputmode="decimal" name="minutes" value="${esc(s.minutes ?? '')}"></label>
            <label class="field">Km<input inputmode="decimal" name="distance_km" value="${esc(s.distance_km ?? '')}" placeholder="–"></label>
            <label class="field">Ritmo (min/km)<input inputmode="decimal" name="pace" value="${esc(fmtPace(paceOf(s)))}" placeholder="m:ss"></label>
            <label class="field">Nivel<input inputmode="decimal" name="level" value="${esc(s.level ?? '')}" placeholder="–"></label>
            <label class="field">Inclinación (%)<input inputmode="decimal" name="incline" value="${esc(s.incline ?? '')}" placeholder="–"></label>
          </div>` : `<div class="fields">
            <label class="field">Reps<input inputmode="numeric" name="reps" value="${esc(s.reps ?? '')}"></label>
            <label class="field">Kg<input inputmode="decimal" name="weight" value="${esc(s.weight ?? '')}"></label>
            <label class="field">RIR<input inputmode="numeric" name="rir" value="${esc(s.rir ?? '')}" placeholder="–"></label>
          </div>`}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn danger" id="del-set">Borrar</button>
          <span class="spacer"></span>
          <button type="button" class="btn ghost" data-close>Cancelar</button>
          <button type="submit" class="btn">Guardar</button>
        </div>
      </form>`);
    $('#del-set', m).addEventListener('click', () => {
      ex.sets.splice(j, 1);
      m.close();
      onDone();
    });
    if (cardio && !stairs) {
      // Minutos, km y ritmo se completan entre sí, igual que al anotar.
      $('#set-form', m).addEventListener('input', (e) => {
        const f = e.target.name;
        if (!['minutes', 'distance_km', 'pace'].includes(f)) return;
        const form = e.target.form;
        const v = linkCardio({ minutes: form.minutes.value, distance_km: form.distance_km.value, pace: form.pace.value }, f);
        for (const k of ['minutes', 'distance_km', 'pace']) if (k !== f) form[k].value = v[k] ?? '';
      });
    }
    $('#set-form', m).addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (stairs) {
        const set = { minutes: numOrNull(fd.get('minutes')), floors: numOrNull(fd.get('floors')), level: numOrNull(fd.get('level')) };
        if (set.minutes === null && set.floors === null) { toast('Anota los minutos o los pisos', true); return; }
        ex.sets[j] = { ...copySet(set), done_at: s.done_at };
        m.close();
        onDone();
        return;
      }
      if (cardio) {
        const set = {
          minutes: numOrNull(fd.get('minutes')), distance_km: numOrNull(fd.get('distance_km')),
          level: numOrNull(fd.get('level')), incline: numOrNull(fd.get('incline')),
        };
        if (set.minutes === null && set.distance_km === null) { toast('Anota los minutos o los km', true); return; }
        ex.sets[j] = { ...copySet(set), done_at: s.done_at };
        m.close();
        onDone();
        return;
      }
      const set = { reps: numOrNull(fd.get('reps')), weight: numOrNull(fd.get('weight')), rir: numOrNull(fd.get('rir')) };
      if (set.reps === null && set.weight === null) { toast('Anota las reps o los kilos', true); return; }
      ex.sets[j] = { ...set, done_at: s.done_at };
      m.close();
      onDone();
    });
  }

  // Selector de ejercicio (con búsqueda y creación rápida).
  // { cardio: true }: elegir el tipo de cardio (trotadora, caminadora, escalera…).
  function pickExercise(onPick, { cardio = false } = {}) {
    const recent = [...state.exercises].filter((e) => !e.archived);
    openModal(`
      <div class="modal-head"><h2>${cardio ? 'Tipo de cardio' : 'Agregar ejercicio'}</h2><button class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
      <div class="modal-body">
        <input id="pick-q" placeholder="${cardio ? 'Buscar: trotadora, escalera…' : 'Buscar ejercicio…'}" ${cardio ? '' : 'autofocus'}>
        <select id="pick-m"><option value="">Todos los grupos</option>${Object.entries(state.muscles).map(([k, v]) => `<option value="${k}" ${cardio && k === 'cardio' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <div class="pick-list" id="pick-list"></div>
        <button class="btn ghost" id="pick-new">+ ${cardio ? 'Otro tipo de cardio' : 'Crear ejercicio nuevo'}</button>
      </div>`);
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const draw = () => {
      const q = norm($('#pick-q').value.trim());
      const m = $('#pick-m').value;
      const list = recent
        .filter((e) => (!q || norm(e.name).includes(q)) && (!m || e.muscle === m || e.secondary.includes(m)))
        .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, 'es'));
      $('#pick-list').innerHTML = list.length
        ? list.map((e) => `<button type="button" data-id="${e.id}"><span>${esc(e.name)}</span><span class="chip">${esc(muscleLabel(e.muscle))}</span></button>`).join('')
        : '<p class="muted">Sin resultados. Puedes crearlo abajo.</p>';
    };
    draw();
    $('#pick-q').addEventListener('input', draw);
    $('#pick-m').addEventListener('change', draw);
    $('#pick-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      modal.close();
      onPick(state.exById.get(Number(b.dataset.id)));
    });
    $('#pick-new').addEventListener('click', () => editExercise(null, onPick, { name: $('#pick-q').value.trim(), muscle: $('#pick-m').value }));
  }

  // Formulario crear/editar ejercicio.
  function editExercise(ex, onSaved, defaults = {}) {
    const data = ex || { name: defaults.name || '', muscle: defaults.muscle || 'pecho', secondary: [] };
    openModal(`
      <form method="dialog" id="ex-form">
        <div class="modal-head"><h2>${ex ? 'Editar ejercicio' : 'Nuevo ejercicio'}</h2><button type="button" class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
        <div class="modal-body">
          <label class="field">Nombre<input name="name" value="${esc(data.name)}" required maxlength="80"></label>
          <label class="field">Grupo muscular principal
            <select name="muscle">${Object.entries(state.muscles).map(([k, v]) => `<option value="${k}" ${k === data.muscle ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
          </label>
          <div class="field">Grupos secundarios (cuentan como ½ serie)
            <div class="checks">${Object.entries(state.muscles).map(([k, v]) => `<label><input type="checkbox" name="secondary" value="${k}" ${data.secondary.includes(k) ? 'checked' : ''}>${esc(v)}</label>`).join('')}</div>
          </div>
        </div>
        <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn" type="submit">Guardar</button></div>
      </form>`);
    $('#ex-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = { name: fd.get('name'), muscle: fd.get('muscle'), secondary: fd.getAll('secondary').filter((m) => m !== fd.get('muscle')) };
      try {
        let saved;
        if (ex) {
          await api('PATCH', `/exercises/${ex.id}`, body);
          saved = { ...ex, ...body };
        } else {
          saved = await api('POST', '/exercises', body);
        }
        await loadExercises();
        modal.close();
        toast('Ejercicio guardado');
        onSaved && onSaved(state.exById.get(saved.id) || saved);
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ================= Vista: Detalle de sesión (solo lectura, para el administrador) =================
  async function viewSessionDetail(id) {
    const s = await api('GET', `/sessions/${id}`);
    // Lo que hizo la vez anterior a esta sesión en cada ejercicio, para comparar serie a serie.
    const prevs = await Promise.all(s.exercises.map((ex) =>
      api('GET', `/exercises/${ex.exercise_id}/history?limit=1&before=${id}`).then((h) => h.history[0] || null).catch(() => null)
    ));
    const allSets = s.exercises.filter((ex) => !isCardioEx(ex)).flatMap((ex) => ex.sets);
    const { volume, reps } = setsSummary(allSets);
    const cardioSets = s.exercises.filter(isCardioEx).flatMap((ex) => ex.sets);
    const cardioMin = cardioSets.reduce((a, x) => a + (numOrNull(x.minutes) || 0), 0);
    const cardioKm = cardioSets.reduce((a, x) => a + (numOrNull(x.distance_km) || 0), 0);
    const cardioFloors = cardioSets.reduce((a, x) => a + (numOrNull(x.floors) || 0), 0);
    const cmpLabel = (set, prev) => {
      const c = compareSet(set, prev);
      if (c === 'new') return '';
      return `<span class="cmp ${c}">${{ up: '↑', same: '=', down: '↓' }[c]} ${c === 'same' ? '' : setDelta(set, prev)}</span>`;
    };
    const longDate = fmtDate(s.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const updated = new Date(s.updated_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

    view.innerHTML = `
      <div class="page-head">
        <div style="min-width:0">
          <a href="${L('#/sesiones')}" class="muted small">‹ Sesiones</a>
          <h1>${esc(s.title || 'Entrenamiento')}${s.in_progress ? ' <span class="chip live">En curso</span>' : ''}</h1>
          <div class="muted small" style="margin-top:4px">${esc(longDate)}${s.in_progress
            ? ` · empezó ${new Date(s.created_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })} · actualizado ${updated}` : ''}</div>
        </div>
        ${s.in_progress ? '<button class="btn ghost small" id="refresh">Actualizar</button>' : ''}
      </div>
      <div class="stack">
        <div class="kpis">
          <div class="kpi"><div class="label">Duración</div><div class="value">${s.duration_min ? fmtMin(s.duration_min) : '—'}</div></div>
          <div class="kpi"><div class="label">Esfuerzo</div><div class="value">${s.rpe ?? '—'}<small>${s.rpe ? ' RPE' : ''}</small></div></div>
          <div class="kpi"><div class="label">Ejercicios</div><div class="value">${s.exercises.length}</div></div>
          <div class="kpi"><div class="label">Series</div><div class="value">${allSets.length}</div><span class="delta">${fmtNum(reps)} reps</span></div>
          <div class="kpi"><div class="label">Volumen</div><div class="value">${volume ? fmtKg(volume) : '—'}</div></div>
          <div class="kpi"><div class="label">Peso corporal</div><div class="value">${s.bodyweight ? `${fmtNum(s.bodyweight, 2)}<small> kg</small>` : '—'}</div></div>
          ${cardioSets.length ? `<div class="kpi"><div class="label">Cardio</div><div class="value">${fmtMin(cardioMin)}</div><span class="delta">${[cardioKm && `${fmtNum(cardioKm, 2)} km`, cardioFloors && `${fmtNum(cardioFloors)} pisos`].filter(Boolean).join(' · ')}</span></div>` : ''}
        </div>
        ${s.notes ? `<section class="card"><h2>Comentarios de la sesión</h2><p class="note">${esc(s.notes)}</p></section>` : ''}
        <section>
          <h2 style="margin:4px 2px 10px">Ejercicios</h2>
          ${s.exercises.length ? s.exercises.map((ex, i) => {
            const prev = prevs[i];
            return `
            <div class="ex-card">
              <div class="ex-head">
                <div class="name">
                  <strong><a href="${L(`#/ejercicio/${ex.exercise_id}`)}">${i + 1}. ${esc(ex.name)}</a></strong>
                  <div class="chips"><span class="chip main">${esc(muscleLabel(ex.muscle))}</span>${ex.secondary.map((m) => `<span class="chip">${esc(muscleLabel(m))}</span>`).join('')}</div>
                </div>
                ${beatLast(ex.sets, prev) ? '<span class="beat">🏆 Superó la vez anterior</span>' : ''}
              </div>
              <div class="ex-last">${prev
                ? `Vez anterior (${fmtDate(prev.date)}): ${esc(fmtSets(prev.sets) || 'sin series')}`
                : 'Primera vez que registra este ejercicio.'}</div>
              ${ex.sets.length && isStairsEx(ex) ? `<table class="sets read">
                <thead><tr><th>#</th><th>Min</th><th>Pisos</th><th>Pisos/min</th><th>Nivel</th><th>vs. anterior</th></tr></thead>
                <tbody>${ex.sets.map((set, j) => {
                  const v = (x, d) => (has(x) ? fmtNum(x, d) : '–');
                  const r = floorsRate(set);
                  return `<tr>
                  <td>${j + 1}</td><td>${v(set.minutes, 1)}</td><td>${v(set.floors, 0)}</td>
                  <td>${r ? fmtNum(r, 1) : '–'}</td><td>${v(set.level, 1)}</td>
                  <td>${cmpLabel(set, prev && prev.sets[j])}</td></tr>`;
                }).join('')}
                </tbody></table>` : ex.sets.length && isCardioEx(ex) ? `<table class="sets read">
                <thead><tr><th>#</th><th>Min</th><th>Km</th><th>Ritmo</th><th>Nivel</th><th>Incl.</th><th>vs. anterior</th></tr></thead>
                <tbody>${ex.sets.map((set, j) => {
                  const p = paceOf(set);
                  const v = (x, d) => (has(x) ? fmtNum(x, d) : '–');
                  return `<tr>
                  <td>${j + 1}</td><td>${v(set.minutes, 1)}</td><td>${v(set.distance_km, 2)}</td>
                  <td>${p ? `${fmtPace(p)}<br><span class="muted small">${fmtKmh(p)}</span>` : '–'}</td>
                  <td>${v(set.level, 1)}</td><td>${has(set.incline) ? `${fmtNum(set.incline, 1)}%` : '–'}</td>
                  <td>${cmpLabel(set, prev && prev.sets[j])}</td></tr>`;
                }).join('')}
                </tbody></table>` : ex.sets.length ? `<table class="sets read">
                <thead><tr><th>#</th><th>Reps</th><th>Kg</th><th>RIR</th><th>vs. anterior</th></tr></thead>
                <tbody>${ex.sets.map((set, j) => `<tr>
                  <td>${j + 1}</td><td>${set.reps ?? '–'}</td><td>${set.weight ? fmtNum(set.weight, 2) : '–'}</td>
                  <td>${set.rir ?? '–'}</td><td>${cmpLabel(set, prev && prev.sets[j])}</td></tr>`).join('')}
                </tbody></table>` : '<p class="muted small">Sin series registradas.</p>'}
              ${ex.rest_sec || ex.notes ? `<div class="ex-notes">
                ${ex.rest_sec ? `<span class="muted small">Descanso ${ex.rest_sec} s</span>` : ''}
                ${ex.notes ? `<p class="note">💬 ${esc(ex.notes)}</p>` : ''}
              </div>` : ''}
            </div>`;
          }).join('') : `<p class="muted card">${s.in_progress ? 'Todavía no confirma ninguna serie.' : 'Esta sesión no tiene ejercicios.'}</p>`}
        </section>
      </div>`;

    // Si está entrenando ahora, se actualiza sola cada 20 s (solo con la pestaña visible).
    if (s.in_progress) {
      const here = location.hash;
      let handle;
      const refresh = async () => {
        if (location.hash !== here) return;
        clearInterval(handle);
        state.cleanup = null;
        const y = window.scrollY;
        try {
          await viewSessionDetail(id);
          window.scrollTo(0, y);
        } catch (err) { toast(err.message, true); }
      };
      $('#refresh').addEventListener('click', refresh);
      handle = setInterval(() => { if (!document.hidden) refresh(); }, 20000);
      state.cleanup = () => clearInterval(handle);
    }
  }

  // ================= Vista: Rutinas =================
  async function viewRoutines() {
    const routines = await api('GET', '/routines');
    view.innerHTML = `
      <div class="page-head">
        <div>
          <a href="#/sesion/nueva" class="muted small">‹ Nuevo entrenamiento</a>
          <h1>Mis rutinas</h1>
        </div>
        <a class="btn" href="#/rutina/nueva">+ Nueva rutina</a>
      </div>
      ${routines.length ? `<div class="routine-list">${routines.map((r) => `
        <div class="routine-row card">
          <a class="name" href="#/rutina/${r.id}">
            <strong>${esc(r.name)}</strong>
            <div class="muted small">${esc(routineSummary(r))}</div>
            <div class="muted small">${esc(routineLast(r))}</div>
          </a>
          <a class="btn ghost small" href="#/rutina/${r.id}">Editar</a>
          <button type="button" class="btn small" data-start="${r.id}">Empezar</button>
        </div>`).join('')}</div>`
        : `<div class="empty"><p>Aún no tienes rutinas.<br>Crea una con los ejercicios que sueles hacer juntos
            (p. ej. “Pierna” o “Torso A”) y empiézala desde <strong>Nueva</strong>.</p>
            <a class="btn" href="#/rutina/nueva">+ Crear rutina</a></div>`}`;
    $$('[data-start]').forEach((b) => b.addEventListener('click', async () => {
      $$('[data-start]').forEach((x) => { x.disabled = true; });
      try {
        await startRoutine(routines.find((r) => r.id === Number(b.dataset.start)));
      } catch (err) {
        toast(err.status ? err.message : 'Sin conexión. Inténtalo de nuevo.', true);
        $$('[data-start]').forEach((x) => { x.disabled = false; });
      }
    }));
  }

  async function viewRoutineEditor(id) {
    lastCache.clear();
    await loadExercises();
    let routine = null;
    if (id) {
      routine = (await api('GET', '/routines')).find((r) => r.id === id);
      if (!routine) { toast('Rutina no encontrada', true); location.replace('#/rutinas'); return; }
    }
    const draft = { name: routine ? routine.name : '', exercises: routine ? routine.exercises.map((e) => e.exercise_id) : [] };

    view.innerHTML = `
      <div class="page-head">
        <div>
          <a href="#/rutinas" class="muted small">‹ Mis rutinas</a>
          <h1>${id ? 'Editar rutina' : 'Nueva rutina'}</h1>
        </div>
      </div>
      <form id="routine-form" autocomplete="off">
        <section class="card">
          <label class="field">Nombre de la rutina<input name="name" value="${esc(draft.name)}" placeholder="Ej.: Pierna, Torso A, Push…" maxlength="80" required></label>
        </section>
        <h2 style="margin:20px 2px 4px">Ejercicios</h2>
        <p class="muted small" style="margin:0 2px 10px">Al empezar la rutina se cargan en este orden, cada uno con lo que hiciste
          la última vez como objetivo. Durante el entrenamiento puedes saltarte, quitar o agregar ejercicios.</p>
        <div id="routine-ex"></div>
        <button type="button" class="btn ghost" id="add-ex" style="width:100%;margin-top:12px">+ Agregar ejercicio</button>
        <div class="save-bar">
          ${id ? '<button type="button" class="btn danger" id="delete">Eliminar</button><span class="spacer"></span>' : ''}
          <a class="btn ghost" href="#/rutinas">Cancelar</a>
          <button type="submit" class="btn">Guardar rutina</button>
        </div>
      </form>`;

    const form = $('#routine-form');
    const listEl = $('#routine-ex');
    const touch = () => { state.dirty = true; };

    const render = () => {
      if (!draft.exercises.length) {
        listEl.innerHTML = '<p class="muted card">Agrega los ejercicios de la rutina en el orden en que los haces.</p>';
        return;
      }
      listEl.innerHTML = draft.exercises.map((exId, i) => {
        const info = state.exById.get(exId) || { name: '¿?', muscle: 'otro', secondary: [] };
        return `
          <div class="ex-card">
            <div class="ex-head">
              <div class="name">
                <strong>${i + 1}. ${esc(info.name)}</strong>
                <div class="chips"><span class="chip main">${esc(muscleLabel(info.muscle))}</span>${info.archived ? '<span class="chip warn">Archivado</span>' : ''}</div>
              </div>
              <button type="button" class="btn ghost icon" data-act="up" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn ghost icon" data-act="down" data-i="${i}" aria-label="Bajar" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn ghost icon" data-act="remove" data-i="${i}" aria-label="Quitar ejercicio">✕</button>
            </div>
            <div class="ex-last" id="rlast-${i}"></div>
          </div>`;
      }).join('');
      draft.exercises.forEach(async (exId, i) => {
        const last = await lastTime(exId).catch(() => null);
        const el = $(`#rlast-${i}`);
        if (el && draft.exercises[i] === exId) {
          el.textContent = last ? `Última vez (${fmtDate(last.date)}): ${fmtSets(last.sets)}` : 'Aún no lo registras.';
        }
      });
    };
    render();

    form.addEventListener('input', (e) => { if (e.target.name === 'name') { draft.name = e.target.value; touch(); } });
    listEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = Number(b.dataset.i);
      const xs = draft.exercises;
      if (b.dataset.act === 'up') [xs[i - 1], xs[i]] = [xs[i], xs[i - 1]];
      else if (b.dataset.act === 'down') [xs[i + 1], xs[i]] = [xs[i], xs[i + 1]];
      else if (b.dataset.act === 'remove') xs.splice(i, 1);
      touch();
      render();
    });
    $('#add-ex').addEventListener('click', () => pickExercise((exercise) => {
      draft.exercises.push(exercise.id);
      touch();
      render();
      listEl.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));

    $('#delete')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta rutina? Tus entrenamientos hechos con ella no se borran.')) return;
      try {
        await api('DELETE', `/routines/${id}`);
        state.dirty = false;
        toast('Rutina eliminada');
        location.hash = '#/rutinas';
      } catch (err) { toast(err.message, true); }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!draft.exercises.length) { toast('Agrega al menos un ejercicio', true); return; }
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api(id ? 'PUT' : 'POST', id ? `/routines/${id}` : '/routines', draft);
        state.dirty = false;
        toast('Rutina guardada ✔');
        location.hash = '#/rutinas';
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }

  // ================= Vista: Ejercicios =================
  async function viewExercises() {
    await loadExercises();
    let showArchived = false;
    view.innerHTML = `
      <div class="page-head">
        <h1>Ejercicios</h1>
        ${ro() ? '' : '<div class="row"><a class="btn ghost" href="#/rutinas">Mis rutinas</a><button class="btn" id="new-ex">+ Nuevo</button></div>'}
      </div>
      <div class="row" style="margin-bottom:8px">
        <input id="ex-q" placeholder="Buscar…" style="flex:1;min-width:160px">
        <label class="row small muted" style="flex-wrap:nowrap"><input type="checkbox" id="ex-arch" style="width:auto;min-height:0"> Archivados</label>
      </div>
      <div id="ex-groups"></div>`;
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const draw = () => {
      const q = norm($('#ex-q').value.trim());
      const list = state.exercises.filter((e) => (showArchived || !e.archived) && (!q || norm(e.name).includes(q)));
      $('#ex-groups').innerHTML = Object.entries(state.muscles).map(([k, label]) => {
        const items = list.filter((e) => e.muscle === k);
        if (!items.length) return '';
        return `<h3 class="group-title">${esc(label)} · ${items.length}</h3><div class="ex-list">${items.map((e) => `
          <a class="ex-row ${e.archived ? 'archived' : ''}" href="${L(`#/ejercicio/${e.id}`)}">
            <span class="name">${esc(e.name)}${e.secondary.length ? `<br><span class="muted small">+ ${esc(e.secondary.map(muscleLabel).join(', '))}</span>` : ''}</span>
            <span class="muted small">${e.uses ? `${e.uses} ${e.uses === 1 ? 'vez' : 'veces'}` : ''}${e.archived ? ' · archivado' : ''}</span>
          </a>`).join('')}</div>`;
      }).join('') || '<p class="muted">Sin resultados.</p>';
    };
    draw();
    $('#ex-q').addEventListener('input', draw);
    $('#ex-arch').addEventListener('change', (e) => { showArchived = e.target.checked; draw(); });
    $('#new-ex')?.addEventListener('click', () => editExercise(null, draw));
  }

  async function viewExercise(exId) {
    const [h] = await Promise.all([api('GET', `/exercises/${exId}/history?limit=500`), loadExercises()]);
    const ex = state.exById.get(exId);
    const hist = h.history;
    if (isCardioEx(ex)) return renderCardioExercise(ex, hist);
    view.innerHTML = `
      <div class="page-head">
        <div>
          <a href="${L('#/ejercicios')}" class="muted small">‹ Ejercicios</a>
          <h1>${esc(ex.name)}</h1>
          <div class="chips" style="margin-top:6px"><span class="chip main">${esc(muscleLabel(ex.muscle))}</span>${ex.secondary.map((m) => `<span class="chip">${esc(muscleLabel(m))}</span>`).join('')}</div>
        </div>
        ${ro() ? '' : `<div class="row">
          <button class="btn ghost small" id="edit">Editar</button>
          <button class="btn ghost small" id="archive">${ex.archived ? 'Restaurar' : hist.length ? 'Archivar' : 'Eliminar'}</button>
        </div>`}
      </div>
      <div class="stack">
        <div class="kpis">
          <div class="kpi"><div class="label">Sesiones</div><div class="value">${hist.length}</div></div>
          <div class="kpi"><div class="label">Peso máximo</div><div class="value">${h.bestWeight ? `${fmtNum(h.bestWeight, 2)}<small> kg</small>` : '—'}</div></div>
          <div class="kpi"><div class="label">1RM estimado</div><div class="value">${h.bestE1rm ? `${fmtNum(h.bestE1rm, 1)}<small> kg</small>` : '—'}</div></div>
          <div class="kpi"><div class="label">Última vez</div><div class="value" style="font-size:1.1rem">${hist[0] ? fmtDate(hist[0].date, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</div></div>
        </div>
        ${hist.length > 1 ? '<section class="card"><h2>Progreso <small>1RM estimado (Epley) y volumen</small></h2><div class="chart-box"><canvas id="chart-ex"></canvas></div></section>' : ''}
        <section class="card">
          <h2>Historial</h2>
          ${hist.length ? `<div class="table-wrap"><table class="list">
            <thead><tr><th>Fecha</th><th>Series</th><th class="n">Volumen</th></tr></thead>
            <tbody>${hist.map((x) => `<tr>
              <td><a href="${L(`#/sesion/${x.session_id}`)}">${fmtDate(x.date, { day: 'numeric', month: 'short', year: '2-digit' })}</a>${x.title ? `<br><span class="muted small">${esc(x.title)}</span>` : ''}</td>
              <td>${esc(fmtSets(x.sets)) || '—'}${x.rest_sec ? `<br><span class="muted small">descanso ${x.rest_sec}s</span>` : ''}${x.notes ? `<br><span class="muted small">${esc(x.notes)}</span>` : ''}</td>
              <td class="n">${x.volume ? fmtKg(x.volume) : '—'}</td></tr>`).join('')}</tbody></table></div>`
            : `<p class="muted">${ro() ? 'Aún no registra' : 'Aún no has registrado'} este ejercicio.</p>`}
        </section>
      </div>`;

    $('#edit')?.addEventListener('click', () => editExercise(ex, () => route()));
    $('#archive')?.addEventListener('click', async () => {
      if (ex.archived) {
        await api('PATCH', `/exercises/${ex.id}`, { archived: false });
        toast('Ejercicio restaurado');
        return route();
      }
      if (!confirm(hist.length ? '¿Archivar? Se oculta de la lista pero conserva su historial.' : '¿Eliminar este ejercicio?')) return;
      const r = await api('DELETE', `/exercises/${ex.id}`);
      toast(r.archived ? 'Ejercicio archivado' : 'Ejercicio eliminado');
      location.hash = '#/ejercicios';
    });

    if (hist.length > 1) {
      const chron = [...hist].reverse();
      const { text, grid, accent } = chartDefaults();
      makeChart($('#chart-ex'), {
        data: {
          labels: chron.map((x) => fmtDate(x.date, { day: 'numeric', month: 'short' })),
          datasets: [
            { type: 'line', label: '1RM est. (kg)', data: chron.map((x) => x.e1rm || null), borderColor: accent, backgroundColor: accent, tension: 0.3, yAxisID: 'y', spanGaps: true },
            { type: 'bar', label: 'Volumen (kg)', data: chron.map((x) => x.volume), backgroundColor: `${MUSCLE_COLORS[ex.muscle] || accent}66`, yAxisID: 'y2', borderRadius: 3 },
          ],
        },
        options: {
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: text, boxWidth: 10 } }, tooltip: { mode: 'index', intersect: false } },
          scales: {
            x: { ticks: { color: text, maxTicksLimit: 10 }, grid: { display: false } },
            y: { position: 'left', ticks: { color: text }, grid: { color: grid } },
            y2: { position: 'right', beginAtZero: true, ticks: { color: text }, grid: { display: false } },
          },
        },
      });
    }
  }

  // Ficha de un tipo de cardio: tiempo, km y ritmo en vez de kilos y 1RM.
  function renderCardioExercise(ex, hist) {
    const tot = (sets, f) => sets.reduce((a, x) => a + (numOrNull(x[f]) || 0), 0);
    const stairs = isStairsEx(ex);
    const rows = hist.map((x) => {
      const min = tot(x.sets, 'minutes'), km = tot(x.sets, 'distance_km'), floors = tot(x.sets, 'floors');
      const paced = x.sets.filter(paceOf);
      const p = paced.length ? tot(paced, 'minutes') / tot(paced, 'distance_km') : null;
      const climbed = x.sets.filter(floorsRate);
      const fpm = climbed.length ? tot(climbed, 'floors') / tot(climbed, 'minutes') : null;
      return { ...x, min, km, floors, pace: p, fpm };
    });
    const totalMin = rows.reduce((a, r) => a + r.min, 0);
    const totalKm = rows.reduce((a, r) => a + r.km, 0);
    const totalFloors = rows.reduce((a, r) => a + r.floors, 0);
    const best = rows.map((r) => r.pace).filter(Boolean).sort((a, b) => a - b)[0];
    const bestFpm = rows.map((r) => r.fpm).filter(Boolean).sort((a, b) => b - a)[0];
    view.innerHTML = `
      <div class="page-head">
        <div>
          <a href="${L('#/ejercicios')}" class="muted small">‹ Ejercicios</a>
          <h1>${esc(ex.name)}</h1>
          <div class="chips" style="margin-top:6px"><span class="chip main">${esc(muscleLabel(ex.muscle))}</span></div>
        </div>
        ${ro() ? '' : `<div class="row">
          <button class="btn ghost small" id="edit">Editar</button>
          <button class="btn ghost small" id="archive">${ex.archived ? 'Restaurar' : hist.length ? 'Archivar' : 'Eliminar'}</button>
        </div>`}
      </div>
      <div class="stack">
        <div class="kpis">
          <div class="kpi"><div class="label">Sesiones</div><div class="value">${hist.length}</div></div>
          <div class="kpi"><div class="label">Tiempo total</div><div class="value">${totalMin ? fmtMin(totalMin) : '—'}</div></div>
          ${stairs ? `
          <div class="kpi"><div class="label">Pisos totales</div><div class="value">${totalFloors ? fmtNum(totalFloors) : '—'}</div></div>
          <div class="kpi"><div class="label">Mejor ritmo</div><div class="value">${bestFpm ? `${fmtNum(bestFpm, 1)}<small> pisos/min</small>` : '—'}</div></div>` : `
          <div class="kpi"><div class="label">Distancia total</div><div class="value">${totalKm ? `${fmtNum(totalKm, 1)}<small> km</small>` : '—'}</div></div>
          <div class="kpi"><div class="label">Mejor ritmo</div><div class="value">${best ? `${fmtPace(best)}<small> /km</small>` : '—'}</div>${best ? `<span class="delta">${fmtKmh(best)}</span>` : ''}</div>`}
        </div>
        ${hist.length > 1 ? `<section class="card"><h2>Progreso <small>minutos y ${stairs ? 'pisos' : 'km'} por sesión</small></h2><div class="chart-box"><canvas id="chart-ex"></canvas></div></section>` : ''}
        <section class="card">
          <h2>Historial</h2>
          ${rows.length ? `<div class="table-wrap"><table class="list">
            <thead><tr><th>Fecha</th><th>Bloques</th><th class="n">Ritmo</th></tr></thead>
            <tbody>${rows.map((x) => `<tr>
              <td><a href="${L(`#/sesion/${x.session_id}`)}">${fmtDate(x.date, { day: 'numeric', month: 'short', year: '2-digit' })}</a>${x.title ? `<br><span class="muted small">${esc(x.title)}</span>` : ''}</td>
              <td>${esc(fmtSets(x.sets)) || '—'}${x.notes ? `<br><span class="muted small">${esc(x.notes)}</span>` : ''}</td>
              <td class="n">${x.pace ? `${fmtPace(x.pace)}/km` : x.fpm ? fmtFloorsRate(x.fpm) : '—'}</td></tr>`).join('')}</tbody></table></div>`
            : `<p class="muted">${ro() ? 'Aún no registra' : 'Aún no has registrado'} este cardio.</p>`}
        </section>
      </div>`;

    $('#edit')?.addEventListener('click', () => editExercise(ex, () => route()));
    $('#archive')?.addEventListener('click', async () => {
      if (ex.archived) {
        await api('PATCH', `/exercises/${ex.id}`, { archived: false });
        toast('Ejercicio restaurado');
        return route();
      }
      if (!confirm(hist.length ? '¿Archivar? Se oculta de la lista pero conserva su historial.' : '¿Eliminar este ejercicio?')) return;
      const r = await api('DELETE', `/exercises/${ex.id}`);
      toast(r.archived ? 'Ejercicio archivado' : 'Ejercicio eliminado');
      location.hash = '#/ejercicios';
    });

    if (hist.length > 1) {
      const chron = [...rows].reverse();
      const { text, grid, accent } = chartDefaults();
      makeChart($('#chart-ex'), {
        data: {
          labels: chron.map((x) => fmtDate(x.date, { day: 'numeric', month: 'short' })),
          datasets: [
            { type: 'line', label: stairs ? 'Pisos' : 'Km', data: chron.map((x) => (stairs ? x.floors : x.km) || null), borderColor: accent, backgroundColor: accent, tension: 0.3, yAxisID: 'y', spanGaps: true },
            { type: 'bar', label: 'Minutos', data: chron.map((x) => Math.round(x.min * 10) / 10), backgroundColor: `${MUSCLE_COLORS.cardio}88`, yAxisID: 'y2', borderRadius: 3 },
          ],
        },
        options: {
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: text, boxWidth: 10 } }, tooltip: { mode: 'index', intersect: false } },
          scales: {
            x: { ticks: { color: text, maxTicksLimit: 10 }, grid: { display: false } },
            y: { position: 'left', beginAtZero: true, ticks: { color: text }, grid: { color: grid } },
            y2: { position: 'right', beginAtZero: true, ticks: { color: text }, grid: { display: false } },
          },
        },
      });
    }
  }

  // ================= Vista: Ajustes =================
  async function viewSettings() {
    const link = `${location.origin}/t/${token}`;
    view.innerHTML = `
      <div class="page-head"><h1>Ajustes</h1></div>
      <div class="stack">
        <section class="card">
          <h2>General</h2>
          <form id="settings" class="fields">
            <label class="field full">Nombre del espacio<input name="name" value="${esc(state.me.name)}" maxlength="80"></label>
            <label class="field">Meta de sesiones por semana<input name="weekly_goal" inputmode="numeric" value="${state.me.weekly_goal}"></label>
            <div class="field" style="align-self:end"><button class="btn" type="submit">Guardar</button></div>
          </form>
        </section>

        <section class="card">
          <h2>Tu enlace de acceso</h2>
          <p class="muted small" style="margin-top:0">Es la llave de tus datos: quien lo tenga puede verlos y editarlos. Guárdalo en favoritos o
            agrégalo a la pantalla de inicio del celular (menú del navegador → “Agregar a pantalla de inicio”).</p>
          <div class="link-box"><input readonly value="${esc(link)}" id="link"><button class="btn ghost" id="copy">Copiar</button></div>
          ${state.me.is_admin
            ? `<p class="muted small">Si crees que alguien más lo tiene, genera uno nuevo: el anterior dejará de funcionar en todos tus dispositivos.</p>
               <button class="btn danger" id="rotate">Generar enlace nuevo</button>`
            : '<p class="muted small">Si perdiste tu enlace o crees que alguien más lo tiene, pide uno nuevo a quien te lo dio.</p>'}
        </section>

        ${state.me.is_admin ? `
        <section class="card">
          <h2>Usuarios</h2>
          <p class="muted small" style="margin-top:0">Crea enlaces para otras personas: cada una tiene sus propios datos.
            Si alguien pierde su enlace, desde aquí le generas uno nuevo.</p>
          <a class="btn" href="#/usuarios">Administrar usuarios →</a>
        </section>` : ''}

        <section class="card">
          <h2>Respaldo</h2>
          <p class="muted small" style="margin-top:0">Descarga todos tus datos en un archivo JSON o restaura uno anterior.</p>
          <div class="row">
            <button class="btn ghost" id="export">Descargar respaldo</button>
            <label class="btn ghost">Importar…<input type="file" id="import" accept="application/json,.json" hidden></label>
          </div>
        </section>

        <section class="card">
          <h2>Este dispositivo</h2>
          <p class="muted small" style="margin-top:0">Deja de recordar el enlace en este navegador (no borra tus datos).</p>
          <button class="btn ghost" id="forget">Olvidar en este dispositivo</button>
        </section>
      </div>`;

    $('#settings').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('PATCH', '/me', { name: fd.get('name'), weekly_goal: fd.get('weekly_goal') });
        await loadMe();
        toast('Ajustes guardados');
      } catch (err) { toast(err.message, true); }
    });
    $('#copy').addEventListener('click', () => copyText(link));
    $('#rotate')?.addEventListener('click', async () => {
      if (!confirm('Se generará un enlace nuevo y el actual dejará de funcionar. ¿Continuar?')) return;
      const r = await api('POST', '/rotate');
      store.set(TOKEN_KEY, r.token);
      location.replace(`/t/${r.token}#/ajustes`);
    });
    $('#export').addEventListener('click', async () => {
      const data = await api('GET', '/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `entrenamientos-${todayIso()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('#import').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const replace = confirm('¿Reemplazar todas tus sesiones actuales por las del archivo?\n\nAceptar = reemplazar · Cancelar = agregar a las existentes');
        const r = await api('POST', `/import${replace ? '?mode=replace' : ''}`, data);
        await loadExercises();
        toast(`${r.imported} sesiones importadas`);
      } catch (err) {
        toast(err instanceof SyntaxError ? 'El archivo no es un JSON válido' : err.message, true);
      }
      e.target.value = '';
    });
    $('#forget').addEventListener('click', () => {
      if (!confirm('¿Olvidar el enlace en este dispositivo? Necesitarás abrirlo de nuevo para entrar.')) return;
      store.del(TOKEN_KEY);
      store.del(DRAFT_KEY);
      location.replace('/');
    });
  }

  // ================= Vista: Usuarios (administrador) =================
  const userLink = (tok) => `${location.origin}/t/${tok}`;

  async function copyText(text, msg = 'Enlace copiado') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = document.createElement('textarea');
      t.value = text;
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    toast(msg);
  }

  // Compartir (WhatsApp, correo…) donde el navegador lo permita; si no, copia.
  async function shareLink(name, link) {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Mis Entrenamientos', text: `Hola ${name}, este es tu enlace para registrar tus entrenamientos (no lo compartas):`, url: link });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    copyText(link);
  }

  function showLinkModal(user, title, note) {
    const link = userLink(user.token);
    const m = openModal(`
      <div class="modal-head"><h2>${esc(title)}</h2><button class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
      <div class="modal-body">
        <p style="margin:0">Envíale este enlace a <strong>${esc(user.name)}</strong>. Es su llave: quien lo tenga entra a sus datos.</p>
        <div class="link-box"><input readonly value="${esc(link)}"><button class="btn ghost" data-copy>Copiar</button></div>
        ${note ? `<p class="hint">${esc(note)}</p>` : ''}
      </div>
      <div class="modal-foot"><button class="btn ghost" data-close>Listo</button><button class="btn" data-share>Compartir</button></div>`);
    $('[data-copy]', m).addEventListener('click', () => copyText(link));
    $('[data-share]', m).addEventListener('click', () => shareLink(user.name, link));
  }

  async function viewUsers() {
    if (!state.me.is_admin) { location.replace('#/resumen'); return; }
    const users = await api('GET', `/admin/users?today=${todayIso()}`);
    const activity = (u) => {
      if (!u.sessions) return 'Aún no entrena';
      return `${u.sessions} ${u.sessions === 1 ? 'sesión' : 'sesiones'} · ${u.week} esta semana · última: ${fmtDate(u.last_date)}`;
    };
    view.innerHTML = `
      <div class="page-head">
        <h1>Usuarios</h1>
        <button class="btn" id="new-user">+ Nuevo usuario</button>
      </div>
      <p class="hint">Con <strong>Ver entrenamientos</strong> revisas sus sesiones, series y comentarios sin poder modificarlos.
        No abras sus enlaces en este navegador: la app recordaría el de ellos en vez del tuyo.
        Usa <strong>Copiar</strong> o <strong>Compartir</strong> para enviárselos.</p>
      <div class="user-list">
        ${users.map((u) => `
          <div class="user-card${u.disabled ? ' disabled' : ''}" data-id="${u.id}">
            <div class="user-main">
              <div class="user-name">
                <strong>${esc(u.name)}</strong>
                ${u.token === token ? '<span class="chip main">Tú · admin</span>' : ''}
                ${u.disabled ? '<span class="chip warn">Suspendido</span>' : ''}
                ${u.in_progress ? '<span class="chip live">Entrenando</span>' : ''}
              </div>
              <div class="muted small">${activity(u)}</div>
            </div>
            <div class="user-actions">
              ${u.token === token ? '' : `<a class="btn small" href="#/u/${u.id}/resumen">Ver entrenamientos</a>`}
              <button class="btn ghost small" data-act="copy">Copiar enlace</button>
              <button class="btn ghost small" data-act="share">Compartir</button>
              <details class="menu">
                <summary class="btn ghost small icon" aria-label="Más acciones">⋯</summary>
                <div class="menu-list">
                  <button data-act="rename">Cambiar nombre</button>
                  <button data-act="rotate">Generar enlace nuevo</button>
                  ${u.token === token ? '' : `<button data-act="toggle">${u.disabled ? 'Reactivar acceso' : 'Suspender acceso'}</button>
                  <button data-act="delete" class="danger">Eliminar usuario</button>`}
                </div>
              </details>
            </div>
          </div>`).join('')}
      </div>`;

    $('#new-user').addEventListener('click', () => {
      const m = openModal(`
        <form method="dialog" id="user-form" autocomplete="off">
          <div class="modal-head"><h2>Nuevo usuario</h2><button type="button" class="btn ghost icon" data-close aria-label="Cerrar">✕</button></div>
          <div class="modal-body">
            <label class="field">Nombre<input name="name" required maxlength="80" placeholder="Ej.: Ana" autofocus></label>
            <p class="muted small" style="margin:0">Se crea su espacio con el catálogo de ejercicios y un enlace propio para entrar.</p>
          </div>
          <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn" type="submit">Crear</button></div>
        </form>`);
      $('#user-form', m).addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const user = await api('POST', '/admin/users', { name: new FormData(e.target).get('name') });
          m.close();
          await route();
          showLinkModal(user, 'Usuario creado');
        } catch (err) { toast(err.message, true); }
      });
    });

    $('.user-list').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const u = users.find((x) => x.id === Number(b.closest('[data-id]').dataset.id));
      b.closest('details')?.removeAttribute('open');
      try {
        switch (b.dataset.act) {
          case 'copy': return copyText(userLink(u.token));
          case 'share': return shareLink(u.name, userLink(u.token));
          case 'rename': {
            const name = prompt('Nuevo nombre', u.name);
            if (!name || !name.trim() || name.trim() === u.name) return;
            await api('PATCH', `/admin/users/${u.id}`, { name });
            if (u.token === token) await loadMe();
            toast('Nombre actualizado');
            return route();
          }
          case 'rotate': {
            const self = u.token === token;
            if (!confirm(self
              ? 'Se generará un enlace nuevo para ti y el actual dejará de funcionar en todos tus dispositivos. ¿Continuar?'
              : `Se generará un enlace nuevo para ${u.name} y el actual dejará de funcionar. ¿Continuar?`)) return;
            const { token: tok } = await api('POST', `/admin/users/${u.id}/rotate`);
            if (self) {
              store.set(TOKEN_KEY, tok);
              location.replace(`/t/${tok}#/usuarios`);
              return;
            }
            showLinkModal({ ...u, token: tok }, 'Enlace nuevo', 'El enlace anterior ya no funciona.');
            return;
          }
          case 'toggle': {
            if (!u.disabled && !confirm(`¿Suspender el acceso de ${u.name}? Sus datos se conservan y puedes reactivarlo cuando quieras.`)) return;
            await api('PATCH', `/admin/users/${u.id}`, { disabled: !u.disabled });
            toast(u.disabled ? 'Acceso reactivado' : 'Acceso suspendido');
            return route();
          }
          case 'delete': {
            if (!confirm(`¿Eliminar a ${u.name} y todos sus entrenamientos? No se puede deshacer.`)) return;
            await api('DELETE', `/admin/users/${u.id}`);
            toast('Usuario eliminado');
            return route();
          }
          default:
        }
      } catch (err) { toast(err.message, true); }
    });
  }

  // ================= Arranque =================
  async function loadMe() {
    const me = await api('GET', '/me');
    state.me = me;
    state.muscles = me.muscles;
    $('#brand-name').textContent = me.name;
    document.title = me.name;
  }

  (async () => {
    try {
      await Promise.all([loadMe(), loadExercises()]);
    } catch (err) {
      if (err.status === 404) {
        store.del(TOKEN_KEY);
        renderLanding('invalid');
        return;
      }
      // Suspendido: se conserva el enlace para que vuelva a funcionar si lo reactivan.
      if (err.status === 403) { renderLanding('suspended'); return; }
      view.innerHTML = `<div class="empty"><p>No se pudo conectar con el servidor.</p><button class="btn ghost" onclick="location.reload()">Reintentar</button></div>`;
      return;
    }
    $('#nav').hidden = false;
    await route();
    checkStale();
  })();
})();
