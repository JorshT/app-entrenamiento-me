'use strict';

const D = require('./dates');
const { MUSCLES } = require('./catalog');

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// 1RM estimado (Epley). Solo es razonable para series de hasta ~12 reps.
function e1rm(weight, reps) {
  if (!weight || !reps || reps < 1 || reps > 12) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

// El cardio se mide en minutos y km, no en series, reps ni kilos.
const isCardio = (r) => r.muscle === 'cardio';

// Ritmo en minutos por km (null si falta la distancia o el tiempo).
const pace = (minutes, km) => (minutes > 0 && km > 0 ? minutes / km : null);

function splitSecondary(s) {
  return s ? s.split(',').filter(Boolean) : [];
}

// Carga todas las series (una fila por serie; ejercicios sin series dan una fila con set_id null).
function loadRows(db, spaceId, from, to) {
  return db.query(
      `SELECT s.id AS session_id, s.date, s.duration_min, s.rpe,
              se.id AS se_id, e.id AS exercise_id, e.name AS exercise, e.muscle, e.secondary,
              st.id AS set_id, st.reps, st.weight, st.minutes, st.distance_km, st.floors
         FROM sessions s
         LEFT JOIN session_exercises se ON se.session_id = s.id
         LEFT JOIN exercises e ON e.id = se.exercise_id
         LEFT JOIN sets st ON st.session_exercise_id = se.id
        WHERE s.space_id = $1 AND s.date BETWEEN $2 AND $3
        ORDER BY s.date, s.id, se.position, st.position`,
      [spaceId, from, to]
    );
}

function emptyTotals() {
  return {
    sessions: 0, days: 0, minutes: 0, sets: 0, reps: 0, volume: 0, avgRpe: null, exercises: 0,
    cardioMinutes: 0, cardioKm: 0, cardioFloors: 0, cardioSessions: 0,
  };
}

function computeTotals(rows) {
  const t = emptyTotals();
  const sessions = new Map();
  const days = new Set();
  const exercises = new Set();
  const cardioSessions = new Set();
  for (const r of rows) {
    if (!sessions.has(r.session_id)) sessions.set(r.session_id, r);
    days.add(r.date);
    if (r.exercise_id) exercises.add(r.exercise_id);
    if (r.set_id && isCardio(r)) {
      t.cardioMinutes += r.minutes || 0;
      t.cardioKm += r.distance_km || 0;
      t.cardioFloors += r.floors || 0;
      cardioSessions.add(r.session_id);
    } else if (r.set_id) {
      t.sets += 1;
      t.reps += r.reps || 0;
      t.volume += (r.reps || 0) * (r.weight || 0);
    }
  }
  t.sessions = sessions.size;
  t.days = days.size;
  t.exercises = exercises.size;
  t.cardioSessions = cardioSessions.size;
  t.cardioMinutes = Math.round(t.cardioMinutes);
  t.cardioKm = Math.round(t.cardioKm * 10) / 10;
  let rpeSum = 0;
  let rpeN = 0;
  for (const s of sessions.values()) {
    t.minutes += s.duration_min || 0;
    if (s.rpe) {
      rpeSum += s.rpe;
      rpeN += 1;
    }
  }
  t.avgRpe = rpeN ? Math.round((rpeSum / rpeN) * 10) / 10 : null;
  t.volume = Math.round(t.volume);
  return t;
}

// Buckets para el gráfico de evolución: días (semana), semanas (mes) o meses (año).
function buildBuckets(period, from, to) {
  const buckets = [];
  if (period === 'week') {
    for (let i = 0; i < 7; i++) {
      const d = D.addDays(from, i);
      buckets.push({ key: d, label: `${DAYS[i]} ${Number(d.slice(8))}`, from: d, to: d });
    }
  } else if (period === 'month') {
    let w = D.startOfWeek(from);
    while (w <= to) {
      const wFrom = w < from ? from : w;
      const wEnd = D.addDays(w, 6);
      const wTo = wEnd > to ? to : wEnd;
      buckets.push({ key: w, label: `${Number(wFrom.slice(8))}-${Number(wTo.slice(8))}`, from: wFrom, to: wTo });
      w = D.addDays(w, 7);
    }
  } else {
    for (let m = 0; m < 12; m++) {
      const mFrom = `${from.slice(0, 4)}-${String(m + 1).padStart(2, '0')}-01`;
      buckets.push({ key: mFrom, label: MONTHS[m], from: mFrom, to: D.endOfMonth(mFrom) });
    }
  }
  return buckets.map((b) => ({ ...b, sessions: 0, sets: 0, volume: 0, minutes: 0, cardio: 0, muscles: {} }));
}

function periodLabel(period, from) {
  if (period === 'week') {
    const to = D.addDays(from, 6);
    return `Semana del ${Number(from.slice(8))} ${MONTHS[Number(from.slice(5, 7)) - 1]} al ${Number(
      to.slice(8)
    )} ${MONTHS[Number(to.slice(5, 7)) - 1]} ${to.slice(0, 4)}`;
  }
  if (period === 'month') {
    const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return `${names[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
  }
  return from.slice(0, 4);
}

// Semanas "transcurridas" del período, para promedios semanales (no cuenta el futuro).
function elapsedWeeks(from, to, today) {
  const end = today < to ? today : to;
  if (end < from) return 1;
  return Math.max(1, (D.diffDays(from, end) + 1) / 7);
}

async function weekStreak(db, spaceId, today) {
  const rows = await db.query('SELECT DISTINCT date FROM sessions WHERE space_id = $1', [spaceId]);
  const weeks = new Set(rows.map((r) => D.startOfWeek(r.date)));
  let w = D.startOfWeek(today);
  // Si esta semana aún no entrenas, la racha se cuenta desde la semana pasada.
  if (!weeks.has(w)) w = D.addDays(w, -7);
  let streak = 0;
  while (weeks.has(w)) {
    streak += 1;
    w = D.addDays(w, -7);
  }
  return streak;
}

async function allTime(db, spaceId, today) {
  const row = await db.one(
    `SELECT MIN(date)::text AS first, MAX(date)::text AS last, COUNT(*)::int AS sessions,
            COALESCE(SUM(duration_min), 0)::int AS minutes
       FROM sessions WHERE space_id = $1`,
    [spaceId]
  );
  const sets = await db.one(
    `SELECT COUNT(st.id) FILTER (WHERE e.muscle <> 'cardio')::int AS sets,
            COALESCE(SUM(st.reps * st.weight) FILTER (WHERE e.muscle <> 'cardio'), 0)::float8 AS volume,
            COALESCE(SUM(st.minutes) FILTER (WHERE e.muscle = 'cardio'), 0)::float8 AS cardio_minutes,
            COALESCE(SUM(st.distance_km) FILTER (WHERE e.muscle = 'cardio'), 0)::float8 AS cardio_km,
            COALESCE(SUM(st.floors) FILTER (WHERE e.muscle = 'cardio'), 0)::int AS cardio_floors
       FROM sets st
       JOIN session_exercises se ON se.id = st.session_exercise_id
       JOIN exercises e ON e.id = se.exercise_id
       JOIN sessions s ON s.id = se.session_id
      WHERE s.space_id = $1`,
    [spaceId]
  );
  return {
    first: row.first,
    last: row.last,
    sessions: row.sessions,
    minutes: row.minutes,
    sets: sets.sets,
    volume: Math.round(sets.volume),
    cardioMinutes: Math.round(sets.cardio_minutes),
    cardioKm: Math.round(sets.cardio_km * 10) / 10,
    cardioFloors: sets.cardio_floors,
    daysSinceFirst: row.first ? D.diffDays(row.first, today) + 1 : 0,
    daysSinceLast: row.last ? D.diffDays(row.last, today) : null,
    weekStreak: await weekStreak(db, spaceId, today),
  };
}

// Mejores marcas previas al período, por ejercicio.
async function bestBefore(db, spaceId, before) {
  const rows = await db.query(
      `SELECT se.exercise_id, st.reps, st.weight
         FROM sets st
         JOIN session_exercises se ON se.id = st.session_exercise_id
         JOIN exercises e ON e.id = se.exercise_id
         JOIN sessions s ON s.id = se.session_id
        WHERE s.space_id = $1 AND s.date < $2 AND st.weight > 0 AND st.reps > 0 AND e.muscle <> 'cardio'`,
      [spaceId, before]
    );
  const best = new Map();
  for (const r of rows) {
    const b = best.get(r.exercise_id) || { weight: 0, e1rm: 0 };
    b.weight = Math.max(b.weight, r.weight);
    b.e1rm = Math.max(b.e1rm, e1rm(r.weight, r.reps));
    best.set(r.exercise_id, b);
  }
  return best;
}

async function computeStats(db, space, { period = 'week', date, today }) {
  today = D.isIsoDate(today) ? today : D.todayIso();
  date = D.isIsoDate(date) ? date : today;
  const { from, to } = D.periodRange(period, date);
  const prev = D.periodRange(period, D.shiftPeriod(period, date, -1));

  const rows = await loadRows(db, space.id, from, to);
  const totals = computeTotals(rows);
  const previous = computeTotals(await loadRows(db, space.id, prev.from, prev.to));
  const weeks = elapsedWeeks(from, to, today);

  const buckets = buildBuckets(period, from, to);
  const bucketFor = (date) => buckets.find((b) => date >= b.from && date <= b.to);

  const muscles = {};
  const exercises = new Map();
  const cardio = new Map();
  const seenSessionInBucket = new Set();
  const trainedDays = {};

  for (const r of rows) {
    const b = bucketFor(r.date);
    trainedDays[r.date] = (trainedDays[r.date] || 0) + (r.set_id ? 1 : 0);
    if (b && !seenSessionInBucket.has(r.session_id)) {
      seenSessionInBucket.add(r.session_id);
      b.sessions += 1;
      b.minutes += r.duration_min || 0;
    }
    if (!r.set_id) continue;

    if (isCardio(r)) {
      if (b) b.cardio += r.minutes || 0;
      const c = cardio.get(r.exercise_id) || {
        id: r.exercise_id, name: r.exercise, sessions: new Set(), blocks: 0, minutes: 0, km: 0, bestPace: null,
        pacedMin: 0, pacedKm: 0, // solo los bloques con tiempo y distancia, para el ritmo medio
        floors: 0, floorsTimed: 0, floorsMin: 0, bestFloorsPerMin: null, // escalera: pisos y pisos por minuto
      };
      c.sessions.add(r.session_id);
      c.blocks += 1;
      c.minutes += r.minutes || 0;
      c.km += r.distance_km || 0;
      c.floors += r.floors || 0;
      if (r.floors > 0 && r.minutes > 0) {
        c.floorsTimed += r.floors;
        c.floorsMin += r.minutes;
        const fpm = r.floors / r.minutes;
        if (c.bestFloorsPerMin === null || fpm > c.bestFloorsPerMin) c.bestFloorsPerMin = fpm;
      }
      const p = pace(r.minutes, r.distance_km);
      if (p) {
        if (c.bestPace === null || p < c.bestPace) c.bestPace = p;
        c.pacedMin += r.minutes;
        c.pacedKm += r.distance_km;
      }
      cardio.set(r.exercise_id, c);
      continue;
    }

    const vol = (r.reps || 0) * (r.weight || 0);
    const m = (muscles[r.muscle] ||= { muscle: r.muscle, sets: 0, secondarySets: 0, reps: 0, volume: 0 });
    m.sets += 1;
    m.reps += r.reps || 0;
    m.volume += vol;
    for (const sec of splitSecondary(r.secondary)) {
      (muscles[sec] ||= { muscle: sec, sets: 0, secondarySets: 0, reps: 0, volume: 0 }).secondarySets += 1;
    }

    if (b) {
      b.sets += 1;
      b.volume += vol;
      b.muscles[r.muscle] = (b.muscles[r.muscle] || 0) + 1;
    }

    const ex = exercises.get(r.exercise_id) || {
      id: r.exercise_id,
      name: r.exercise,
      muscle: r.muscle,
      sets: 0,
      reps: 0,
      volume: 0,
      sessions: new Set(),
      bestWeight: 0,
      bestE1rm: 0,
    };
    ex.sets += 1;
    ex.reps += r.reps || 0;
    ex.volume += vol;
    ex.sessions.add(r.session_id);
    ex.bestWeight = Math.max(ex.bestWeight, r.weight || 0);
    ex.bestE1rm = Math.max(ex.bestE1rm, e1rm(r.weight, r.reps));
    exercises.set(r.exercise_id, ex);
  }

  const muscleList = Object.values(muscles)
    .map((m) => ({
      ...m,
      label: MUSCLES[m.muscle] || m.muscle,
      volume: Math.round(m.volume),
      // Series "efectivas": directas + la mitad de las indirectas.
      effective: m.sets + m.secondarySets * 0.5,
      perWeek: Math.round((m.sets / weeks) * 10) / 10,
      effectivePerWeek: Math.round(((m.sets + m.secondarySets * 0.5) / weeks) * 10) / 10,
    }))
    .sort((a, b) => b.effective - a.effective);

  const before = await bestBefore(db, space.id, from);
  const exerciseList = [...exercises.values()].map((e) => ({
    ...e,
    sessions: e.sessions.size,
    volume: Math.round(e.volume),
    bestE1rm: Math.round(e.bestE1rm * 10) / 10,
  }));
  const records = exerciseList
    .filter((e) => {
      const b = before.get(e.id);
      return b && (e.bestWeight > b.weight || e.bestE1rm > Math.round(b.e1rm * 10) / 10);
    })
    .map((e) => {
      const b = before.get(e.id);
      return {
        id: e.id,
        name: e.name,
        weight: e.bestWeight,
        prevWeight: b.weight,
        e1rm: e.bestE1rm,
        prevE1rm: Math.round(b.e1rm * 10) / 10,
      };
    });

  return {
    period,
    from,
    to,
    label: periodLabel(period, from),
    prevDate: D.shiftPeriod(period, date, -1),
    nextDate: D.shiftPeriod(period, date, 1),
    isCurrent: today >= from && today <= to,
    weeks: Math.round(weeks * 10) / 10,
    weeklyGoal: space.weekly_goal,
    totals,
    previous,
    muscles: muscleList,
    buckets: buckets.map(({ key, label, sessions, sets, volume, minutes, cardio, muscles }) => ({
      key,
      label,
      sessions,
      sets,
      volume: Math.round(volume),
      minutes,
      cardio: Math.round(cardio),
      muscles,
    })),
    // Cardio por tipo (trotadora, escalera…): minutos, km y mejor ritmo (min/km).
    cardio: [...cardio.values()]
      .map(({ pacedMin, pacedKm, floorsTimed, floorsMin, ...c }) => ({
        ...c,
        sessions: c.sessions.size,
        minutes: Math.round(c.minutes * 10) / 10,
        km: Math.round(c.km * 100) / 100,
        bestPace: c.bestPace && Math.round(c.bestPace * 100) / 100,
        avgPace: pace(pacedMin, pacedKm) && Math.round(pace(pacedMin, pacedKm) * 100) / 100,
        avgFloorsPerMin: floorsMin ? Math.round((floorsTimed / floorsMin) * 10) / 10 : null,
        bestFloorsPerMin: c.bestFloorsPerMin && Math.round(c.bestFloorsPerMin * 10) / 10,
      }))
      .sort((a, b) => b.minutes - a.minutes),
    trainedDays,
    topExercises: exerciseList.sort((a, b) => b.sets - a.sets).slice(0, 10),
    records,
    allTime: await allTime(db, space.id, today),
  };
}

module.exports = { computeStats, e1rm };
