'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb, createSpace, ensureSpace } = require('../src/db');
const { createApp } = require('../src/app');

// Con TEST_DATABASE_URL las pruebas corren contra un Postgres real; si no, contra PGlite en memoria.
async function setup(t) {
  const db = await openDb({ url: process.env.TEST_DATABASE_URL || '' });
  const space = await createSpace(db);
  const server = createApp(db).listen(0);
  t.after(async () => {
    server.close();
    await db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (method, path, body, token = space.token) => {
    const res = await fetch(`${base}/api/s/${token}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  return { db, space, server, base, api };
}

test('rechaza tokens inválidos', async (t) => {
  const { api } = await setup(t);
  const r = await api('GET', '/me', null, 'x'.repeat(32));
  assert.equal(r.status, 404);
});

test('flujo completo: sesión, historial y estadísticas', async (t) => {
  const { api, base, space } = await setup(t);

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);

  const page = await fetch(`${base}/t/${space.token}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');

  const exercises = (await api('GET', '/exercises')).body;
  const bench = exercises.find((e) => e.name === 'Press banca');
  const squat = exercises.find((e) => e.name === 'Sentadilla');
  assert.ok(bench && squat);

  const old = await api('POST', '/sessions', {
    date: '2026-09-21',
    exercises: [{ exercise_id: bench.id, sets: [{ reps: 8, weight: 60 }] }],
  });
  assert.equal(old.status, 201);

  const created = await api('POST', '/sessions', {
    date: '2026-09-29',
    title: 'Empuje + pierna',
    duration_min: 70,
    rpe: 8,
    notes: 'Buen día',
    exercises: [
      { exercise_id: bench.id, rest_sec: 120, notes: 'codos cerrados', sets: [{ reps: 8, weight: 65 }, { reps: 8, weight: 65 }, { reps: 6, weight: 67.5 }] },
      { exercise_id: squat.id, rest_sec: 180, sets: [{ reps: 5, weight: 100 }, { reps: 5, weight: 100 }] },
    ],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.exercises[0].sets.length, 3);
  assert.equal(created.body.exercises[0].rest_sec, 120);

  const bad = await api('POST', '/sessions', { date: '2026-02-30', exercises: [] });
  assert.equal(bad.status, 400);

  const stats = (await api('GET', '/stats?period=week&date=2026-09-30&today=2026-09-30')).body;
  assert.equal(stats.from, '2026-09-28');
  assert.equal(stats.totals.sessions, 1);
  assert.equal(stats.totals.sets, 5);
  assert.equal(stats.totals.minutes, 70);
  const chest = stats.muscles.find((m) => m.muscle === 'pecho');
  assert.equal(chest.sets, 3);
  const triceps = stats.muscles.find((m) => m.muscle === 'triceps');
  assert.equal(triceps.secondarySets, 3);
  assert.equal(triceps.effective, 1.5);
  assert.equal(stats.previous.sessions, 1);
  assert.equal(stats.records.length, 1);
  assert.equal(stats.records[0].name, 'Press banca');
  assert.equal(stats.allTime.sessions, 2);
  assert.equal(stats.allTime.weekStreak, 2);

  const year = (await api('GET', '/stats?period=year&date=2026-09-30&today=2026-09-30')).body;
  assert.equal(year.buckets.length, 12);
  assert.equal(year.buckets[8].sessions, 2);

  const month = (await api('GET', '/stats?period=month&date=2026-09-30&today=2026-09-30')).body;
  assert.equal(month.totals.sessions, 2);

  const hist = (await api('GET', `/exercises/${bench.id}/history`)).body;
  assert.equal(hist.history.length, 2);
  assert.equal(hist.bestWeight, 67.5);

  const id = created.body.id;
  const upd = await api('PUT', `/sessions/${id}`, { ...created.body, exercises: [{ exercise_id: squat.id, sets: [{ reps: 3, weight: 110 }] }] });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.exercises.length, 1);

  // Un ejercicio con historial se archiva en vez de borrarse.
  const del = await api('DELETE', `/exercises/${squat.id}`);
  assert.deepEqual(del.body, { archived: true });

  const exp = (await api('GET', '/export')).body;
  assert.equal(exp.sessions.length, 2);
  const imp = await api('POST', '/import?mode=replace', exp);
  assert.deepEqual(imp.body, { imported: 2 });
  assert.equal((await api('GET', '/sessions')).body.length, 2);

  const rotated = (await api('POST', '/rotate')).body.token;
  assert.equal((await api('GET', '/me')).status, 404);
  assert.equal((await api('GET', '/me', null, rotated)).status, 200);
});

test('sesión en vivo: se crea vacía, se autoguarda y se termina', async (t) => {
  const { api } = await setup(t);
  const bench = (await api('GET', '/exercises')).body.find((e) => e.name === 'Press banca');

  assert.equal((await api('GET', '/sessions/active')).body, null);
  const created = await api('POST', '/sessions', { date: '2026-09-30', title: 'Torso', in_progress: true, exercises: [] });
  assert.equal(created.status, 201);
  assert.equal(created.body.in_progress, true);
  const id = created.body.id;

  const active = (await api('GET', '/sessions/active')).body;
  assert.equal(active.id, id);

  // El autoguardado reenvía la sesión completa varias veces: no debe duplicar series.
  const body = { ...created.body, exercises: [{ exercise_id: bench.id, rest_sec: 90, sets: [{ reps: 8, weight: 60 }] }] };
  await api('PUT', `/sessions/${id}`, body);
  body.exercises[0].sets.push({ reps: 8, weight: 62.5, rir: 1 });
  const saved = await api('PUT', `/sessions/${id}`, body);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.exercises.length, 1);
  assert.equal(saved.body.exercises[0].sets.length, 2);
  assert.equal(saved.body.in_progress, true);

  const list = (await api('GET', '/sessions')).body;
  assert.equal(list[0].in_progress, true);
  assert.equal(list[0].set_count, 2);

  const done = await api('PUT', `/sessions/${id}`, { ...body, in_progress: false, duration_min: 55 });
  assert.equal(done.body.in_progress, false);
  assert.equal((await api('GET', '/sessions/active')).body, null);
});

test('sesión olvidada: guarda la hora de cada serie y se cierra sola a las 24 h', async (t) => {
  const { api, db } = await setup(t);
  const bench = (await api('GET', '/exercises')).body.find((e) => e.name === 'Press banca');
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();

  // Empezó hace 30 h y la última serie fue 29 h atrás (≈ 60 min de entrenamiento).
  const s = (await api('POST', '/sessions', { date: '2026-09-30', in_progress: true, exercises: [] })).body;
  const lastSet = ago(29);
  const saved = (await api('PUT', `/sessions/${s.id}`, {
    ...s,
    exercises: [{ exercise_id: bench.id, sets: [{ reps: 8, weight: 60, done_at: ago(29.5) }, { reps: 8, weight: 60, done_at: lastSet }, { reps: 5, done_at: 'no es fecha' }] }],
  })).body;
  assert.equal(saved.exercises[0].sets[1].done_at, lastSet);
  assert.equal(saved.exercises[0].sets[2].done_at, undefined, 'una hora inválida se ignora');
  // Otra olvidada, sin series: se borra en vez de cerrarse.
  const empty = (await api('POST', '/sessions', { date: '2026-09-30', in_progress: true, exercises: [] })).body;
  // Una reciente no se toca.
  const fresh = (await api('POST', '/sessions', { date: '2026-09-30', in_progress: true, exercises: [] })).body;

  await db.query(`UPDATE sessions SET created_at = $1, updated_at = $2 WHERE id = $3`, [new Date(Date.parse(lastSet) - 3600000).toISOString(), lastSet, s.id]);
  await db.query(`UPDATE sessions SET created_at = $1, updated_at = $1 WHERE id = $2`, [ago(26), empty.id]);

  await api('GET', '/me'); // al abrir la app se cierran las olvidadas
  const closed = (await api('GET', `/sessions/${s.id}`)).body;
  assert.equal(closed.in_progress, false);
  assert.equal(closed.auto_closed, true);
  assert.equal(closed.duration_min, 60);
  assert.equal((await api('GET', `/sessions/${empty.id}`)).status, 404);
  assert.equal((await api('GET', `/sessions/${fresh.id}`)).body.in_progress, true);
  assert.equal((await api('GET', '/sessions')).body.find((x) => x.id === s.id).auto_closed, true);

  // Al revisarla y guardarla deja de marcarse como cerrada sola, y conserva la hora de las series.
  const reviewed = (await api('PUT', `/sessions/${s.id}`, { ...closed, rpe: 8 })).body;
  assert.equal(reviewed.auto_closed, false);
  assert.equal(reviewed.duration_min, 60);
  assert.ok(reviewed.exercises[0].sets[0].done_at);
});

test('el cron diario cierra las sesiones olvidadas de todos los usuarios', async (t) => {
  const { api, db, base } = await setup(t);
  const ana = (await api('POST', '/admin/users', { name: 'Ana' })).body;
  const ex = (await api('GET', '/exercises', null, ana.token)).body[0];
  const s = (await api('POST', '/sessions', {
    date: '2026-09-30', in_progress: true,
    exercises: [{ exercise_id: ex.id, sets: [{ reps: 5, weight: 20 }] }], // sin hora: sesión de antes del cambio
  }, ana.token)).body;
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  await db.query(`UPDATE sessions SET created_at = $1, updated_at = $2 WHERE id = $3`, [ago(48), ago(47), s.id]);

  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  const closed = (await api('GET', `/sessions/${s.id}`, null, ana.token)).body;
  assert.equal(closed.in_progress, false);
  assert.equal(closed.duration_min, 60, 'sin hora por serie se usa el último guardado');
});

test('administración de usuarios: crear, enlace nuevo, suspender y eliminar', async (t) => {
  const { api, db } = await setup(t);
  const me = (await api('GET', '/me')).body;
  assert.equal(me.is_admin, true);

  const created = await api('POST', '/admin/users', { name: 'Ana' });
  assert.equal(created.status, 201);
  const ana = created.body;
  assert.equal(ana.is_admin, false);
  const asAna = (method, path, body, token = ana.token) => api(method, path, body, token);

  const anaMe = (await asAna('GET', '/me')).body;
  assert.equal(anaMe.name, 'Ana');
  assert.equal(anaMe.is_admin, false);
  assert.ok((await asAna('GET', '/exercises')).body.length > 0, 'se precarga el catálogo');

  // Ana no administra ni cambia su propio enlace.
  assert.equal((await asAna('GET', '/admin/users')).status, 403);
  assert.equal((await asAna('POST', '/rotate')).status, 403);

  const ex = (await asAna('GET', '/exercises')).body[0];
  await asAna('POST', '/sessions', { date: '2026-09-29', exercises: [{ exercise_id: ex.id, sets: [{ reps: 5, weight: 20 }] }] });
  const users = (await api('GET', '/admin/users?today=2026-09-30')).body;
  assert.equal(users.length, 2);
  assert.equal(users[0].is_admin, true);
  const row = users.find((u) => u.id === ana.id);
  assert.equal(row.sessions, 1);
  assert.equal(row.week, 1);
  assert.equal(row.last_date, '2026-09-29');

  const rotated = (await api('POST', `/admin/users/${ana.id}/rotate`)).body.token;
  assert.equal((await asAna('GET', '/me')).status, 404);
  assert.equal((await asAna('GET', '/me', null, rotated)).status, 200);

  await api('PATCH', `/admin/users/${ana.id}`, { disabled: true, name: 'Ana María' });
  const suspended = await asAna('GET', '/me', null, rotated);
  assert.equal(suspended.status, 403);
  await api('PATCH', `/admin/users/${ana.id}`, { disabled: false });
  assert.equal((await asAna('GET', '/me', null, rotated)).body.name, 'Ana María');

  assert.equal((await api('PATCH', `/admin/users/${users[0].id}`, { disabled: true })).status, 400);
  assert.equal((await api('DELETE', `/admin/users/${users[0].id}`)).status, 400);
  assert.equal((await api('DELETE', '/admin/users/999999')).status, 404);

  assert.deepEqual((await api('DELETE', `/admin/users/${ana.id}`)).body, { deleted: true });
  assert.equal((await asAna('GET', '/me', null, rotated)).status, 404);
  const left = await db.one('SELECT (SELECT COUNT(*)::int FROM sessions WHERE space_id = $1) AS s, (SELECT COUNT(*)::int FROM exercises WHERE space_id = $1) AS e', [ana.id]);
  assert.deepEqual(left, { s: 0, e: 0 });
});

test('el administrador ve los entrenamientos de otro usuario (solo lectura)', async (t) => {
  const { api } = await setup(t);
  const ana = (await api('POST', '/admin/users', { name: 'Ana' })).body;
  const asAna = (method, path, body) => api(method, path, body, ana.token);
  const bench = (await asAna('GET', '/exercises')).body.find((e) => e.name === 'Press banca');
  const first = (await asAna('POST', '/sessions', {
    date: '2026-09-22', exercises: [{ exercise_id: bench.id, sets: [{ reps: 8, weight: 30 }] }],
  })).body;
  const second = (await asAna('POST', '/sessions', {
    date: '2026-09-29', title: 'Torso', rpe: 7, notes: 'Me sentí bien',
    exercises: [{ exercise_id: bench.id, notes: 'Agarre cerrado', sets: [{ reps: 8, weight: 32.5, rir: 2 }] }],
  })).body;

  const as = (path) => api('GET', `/admin/users/${ana.id}/as${path}`);
  assert.equal((await api('GET', `/admin/users/${ana.id}`)).body.name, 'Ana');
  const list = (await as('/sessions')).body;
  assert.deepEqual(list.map((s) => s.id), [second.id, first.id]);
  const detail = (await as(`/sessions/${second.id}`)).body;
  assert.equal(detail.notes, 'Me sentí bien');
  assert.equal(detail.exercises[0].notes, 'Agarre cerrado');
  assert.deepEqual(detail.exercises[0].sets, [{ reps: 8, weight: 32.5, rir: 2 }]);
  assert.equal((await as('/exercises')).body.find((e) => e.id === bench.id).uses, 2);
  assert.equal((await as(`/stats?period=week&date=2026-09-29`)).body.totals.sessions, 1);

  // "La vez anterior" a la sesión del 29 es la del 22.
  const prev = (await as(`/exercises/${bench.id}/history?limit=1&before=${second.id}`)).body.history;
  assert.deepEqual(prev.map((h) => h.session_id), [first.id]);

  // Solo lectura: no puede crear, editar ni borrar en los datos de Ana.
  const base = `/admin/users/${ana.id}/as`;
  assert.equal((await api('PUT', `${base}/sessions/${second.id}`, { date: '2026-09-29', exercises: [] })).status, 404);
  assert.equal((await api('DELETE', `${base}/sessions/${second.id}`)).status, 404);
  assert.equal((await api('POST', `${base}/sessions`, { date: '2026-09-29', exercises: [] })).status, 404);
  assert.equal((await asAna('GET', `/sessions/${second.id}`)).body.exercises.length, 1);

  // Las sesiones de Ana no se ven como propias del administrador.
  assert.equal((await api('GET', `/sessions/${second.id}`)).status, 404);
  // Un usuario normal no puede ver a otros.
  const me = (await api('GET', '/me')).body;
  const adminId = (await api('GET', '/admin/users')).body.find((u) => u.is_admin).id;
  assert.ok(me.is_admin);
  assert.equal((await asAna('GET', `/admin/users/${adminId}/as/sessions`)).status, 403);
  assert.equal((await as('/exercises/999999/history')).status, 404);
  assert.equal((await api('GET', '/admin/users/999999/as/sessions')).status, 404);
});

test('rutinas: crear, editar, empezar una sesión con ellas y borrarlas', async (t) => {
  const { api, db } = await setup(t);
  const all = (await api('GET', '/exercises')).body;
  const bench = all.find((e) => e.name === 'Press banca');
  const squat = all.find((e) => e.name === 'Sentadilla');
  const row = all.find((e) => e.name !== bench.name && e.name !== squat.name);

  assert.deepEqual((await api('GET', '/routines')).body, []);
  assert.equal((await api('POST', '/routines', { name: '', exercises: [bench.id] })).status, 400);
  assert.equal((await api('POST', '/routines', { name: 'Vacía', exercises: [] })).status, 400);
  assert.equal((await api('POST', '/routines', { name: 'Mala', exercises: [999999] })).status, 400);

  const created = await api('POST', '/routines', { name: 'Pierna', exercises: [squat.id, bench.id] });
  assert.equal(created.status, 201);
  const r = created.body;
  assert.deepEqual(r.exercises.map((e) => e.exercise_id), [squat.id, bench.id]);
  assert.equal(r.times, 0);

  const edited = (await api('PUT', `/routines/${r.id}`, { name: 'Pierna A', exercises: [{ exercise_id: bench.id }, row.id, squat.id] })).body;
  assert.equal(edited.name, 'Pierna A');
  assert.deepEqual(edited.exercises.map((e) => e.exercise_id), [bench.id, row.id, squat.id]);

  // Sesión empezada con la rutina: queda asociada; al terminarla cuenta como hecha.
  const s = (await api('POST', '/sessions', {
    date: '2026-09-30', title: 'Pierna A', in_progress: true, routine_id: r.id,
    exercises: edited.exercises.map((e) => ({ exercise_id: e.exercise_id, sets: [] })),
  })).body;
  assert.equal(s.routine_id, r.id);
  assert.equal(s.exercises.length, 3);
  assert.equal((await api('GET', '/routines')).body[0].times, 0, 'una sesión en curso no cuenta');
  await api('PUT', `/sessions/${s.id}`, { ...s, in_progress: false, exercises: [{ exercise_id: bench.id, sets: [{ reps: 8, weight: 60 }] }] });
  const listed = (await api('GET', '/routines')).body[0];
  assert.equal(listed.times, 1);
  assert.equal(listed.last_date, '2026-09-30');

  // Respaldo: las rutinas se exportan por nombre y se importan sin duplicarse.
  const exp = (await api('GET', '/export')).body;
  assert.deepEqual(exp.routines, [{ name: 'Pierna A', exercises: [bench.name, row.name, squat.name] }]);
  assert.equal(exp.sessions[0].routine_id, undefined);
  await api('POST', '/import', { ...exp, sessions: [], routines: [...exp.routines, { name: 'Nueva', exercises: ['Ejercicio importado'] }] });
  const afterImport = (await api('GET', '/routines')).body;
  assert.deepEqual(afterImport.map((x) => x.name), ['Nueva', 'Pierna A']);
  assert.equal(afterImport[0].exercises[0].name, 'Ejercicio importado');

  // Otro usuario no ve ni usa mis rutinas.
  const ana = (await api('POST', '/admin/users', { name: 'Ana' })).body;
  assert.deepEqual((await api('GET', '/routines', null, ana.token)).body, []);
  assert.equal((await api('PUT', `/routines/${r.id}`, { name: 'x', exercises: [bench.id] }, ana.token)).status, 404);
  const anaEx = (await api('GET', '/exercises', null, ana.token)).body[0];
  const anaS = (await api('POST', '/sessions', { date: '2026-09-30', routine_id: r.id, exercises: [{ exercise_id: anaEx.id, sets: [] }] }, ana.token)).body;
  assert.equal(anaS.routine_id, null);

  // Borrar un ejercicio sin historial lo quita de las rutinas; borrar la rutina conserva las sesiones.
  const fresh = (await api('POST', '/exercises', { name: 'Solo rutina', muscle: 'pecho' })).body;
  await api('PUT', `/routines/${r.id}`, { name: 'Pierna A', exercises: [bench.id, fresh.id] });
  assert.deepEqual((await api('DELETE', `/exercises/${fresh.id}`)).body, { deleted: true });
  assert.equal((await api('GET', '/routines')).body.find((x) => x.id === r.id).exercises.length, 1);
  assert.deepEqual((await api('DELETE', `/routines/${r.id}`)).body, { deleted: true });
  assert.equal((await api('GET', `/sessions/${s.id}`)).body.routine_id, null);
  assert.equal((await api('DELETE', `/routines/${r.id}`)).status, 404);

  // Al eliminar un usuario se borran también sus rutinas.
  await api('POST', '/routines', { name: 'De Ana', exercises: [anaEx.id] }, ana.token);
  assert.deepEqual((await api('DELETE', `/admin/users/${ana.id}`)).body, { deleted: true });
  assert.equal((await db.one('SELECT COUNT(*)::int AS n FROM routines WHERE space_id = $1', [ana.id])).n, 0);
});

test('al cerrarse sola, una sesión de rutina descarta los ejercicios que no hiciste', async (t) => {
  const { api, db } = await setup(t);
  const [a, b] = (await api('GET', '/exercises')).body;
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const s = (await api('POST', '/sessions', {
    date: '2026-09-30', in_progress: true,
    exercises: [{ exercise_id: a.id, sets: [{ reps: 5, weight: 20, done_at: ago(29) }] }, { exercise_id: b.id, sets: [] }],
  })).body;
  await db.query('UPDATE sessions SET created_at = $1, updated_at = $1 WHERE id = $2', [ago(30), s.id]);
  await api('GET', '/me');
  const closed = (await api('GET', `/sessions/${s.id}`)).body;
  assert.equal(closed.in_progress, false);
  assert.deepEqual(closed.exercises.map((e) => e.exercise_id), [a.id]);
});

test('los espacios están aislados entre sí', async (t) => {
  const { api, db } = await setup(t);
  const other = await createSpace(db);
  const ex = (await api('GET', '/exercises')).body[0];
  const s = (await api('POST', '/sessions', { date: '2026-09-30', exercises: [{ exercise_id: ex.id, sets: [{ reps: 1 }] }] })).body;
  assert.equal((await api('GET', `/sessions/${s.id}`, null, other.token)).status, 404);
  const cross = await api('POST', '/sessions', { date: '2026-09-30', exercises: [{ exercise_id: ex.id, sets: [] }] }, other.token);
  assert.equal(cross.status, 400);
});

test('ACCESS_TOKEN solo crea el espacio si la base está vacía', async () => {
  const db = await openDb({ url: '' });
  const token = 'token-de-prueba-123456789';
  const first = await ensureSpace(db, token);
  assert.equal(first.token, token);
  assert.equal((await ensureSpace(db, token)).id, first.id);
  await db.query('UPDATE spaces SET token = $1 WHERE id = $2', ['otro-token-rotado-123456789', first.id]);
  assert.equal(await ensureSpace(db, token), null);
  assert.equal((await db.one('SELECT COUNT(*)::int AS n FROM spaces')).n, 1);
  await db.close();
});

test('cardio: tipos, minutos, km, nivel e inclinación, separado de las series de pesas', async (t) => {
  const { api } = await setup(t);
  const exercises = (await api('GET', '/exercises')).body;
  const byName = (n) => exercises.find((e) => e.name === n);
  for (const n of ['Trotadora', 'Caminadora', 'Escalera (escaladora)', 'Elíptica']) assert.equal(byName(n)?.muscle, 'cardio', n);
  const treadmill = byName('Trotadora');
  const stairs = byName('Escalera (escaladora)');
  const bench = byName('Press banca');

  const created = await api('POST', '/sessions', {
    date: '2026-09-29',
    exercises: [
      { exercise_id: bench.id, sets: [{ reps: 8, weight: 60 }] },
      { exercise_id: treadmill.id, sets: [{ minutes: 30, distance_km: 5, incline: 2 }, { minutes: 10, distance_km: 1.25 }] },
      { exercise_id: stairs.id, sets: [{ minutes: 15, floors: 60, level: 8 }] },
    ],
  });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.exercises[0].sets, [{ reps: 8, weight: 60, rir: null }], 'las series de pesas no cambian');
  assert.deepEqual(created.body.exercises[1].sets[0], { reps: null, weight: null, rir: null, minutes: 30, distance_km: 5, incline: 2 });
  assert.deepEqual(created.body.exercises[2].sets[0], { reps: null, weight: null, rir: null, minutes: 15, level: 8, floors: 60 });

  const bad = await api('POST', '/sessions', { date: '2026-09-29', exercises: [{ exercise_id: treadmill.id, sets: [{ minutes: -5 }] }] });
  assert.equal(bad.status, 400);

  const stats = (await api('GET', '/stats?period=week&date=2026-09-30&today=2026-09-30')).body;
  assert.equal(stats.totals.sets, 1, 'el cardio no suma series de pesas');
  assert.equal(stats.totals.volume, 480);
  assert.equal(stats.totals.cardioMinutes, 55);
  assert.equal(stats.totals.cardioKm, 6.3);
  assert.equal(stats.totals.cardioSessions, 1);
  assert.ok(!stats.muscles.some((m) => m.muscle === 'cardio'));
  assert.ok(!stats.topExercises.some((e) => e.muscle === 'cardio'));
  const tread = stats.cardio.find((c) => c.name === 'Trotadora');
  assert.equal(tread.minutes, 40);
  assert.equal(tread.km, 6.25);
  assert.equal(tread.bestPace, 6);
  assert.equal(tread.avgPace, 6.4);
  const st = stats.cardio.find((c) => c.name === 'Escalera (escaladora)');
  assert.equal(st.minutes, 15);
  assert.equal(st.avgPace, null);
  assert.equal(st.floors, 60);
  assert.equal(st.avgFloorsPerMin, 4);
  assert.equal(stats.totals.cardioFloors, 60);
  assert.equal(stats.allTime.cardioFloors, 60);
  assert.equal(stats.buckets[1].cardio, 55);
  assert.equal(stats.allTime.cardioMinutes, 55);
  assert.equal(stats.allTime.sets, 1);

  const hist = (await api('GET', `/exercises/${treadmill.id}/history`)).body;
  assert.equal(hist.history[0].sets[1].distance_km, 1.25);
});

test('cardio: los usuarios que ya existían reciben los tipos nuevos una sola vez', async (t) => {
  const { db, api } = await setup(t);
  const stairs = (await api('GET', '/exercises')).body.find((e) => e.name === 'Escalera (escaladora)');
  await api('DELETE', `/exercises/${stairs.id}`);
  await db.query("DELETE FROM app_migrations WHERE name = '2026-12-tipos-cardio'");
  await db.query("DELETE FROM exercises WHERE name = 'Trotadora'");
  const schema = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
  await db.exec(schema); // como al arrancar la app
  let names = (await api('GET', '/exercises')).body.map((e) => e.name);
  assert.ok(names.includes('Trotadora') && names.includes('Escalera (escaladora)'));
  const again = (await api('GET', '/exercises')).body.find((e) => e.name === 'Escalera (escaladora)');
  await api('DELETE', `/exercises/${again.id}`);
  await db.exec(schema);
  names = (await api('GET', '/exercises')).body.map((e) => e.name);
  assert.ok(!names.includes('Escalera (escaladora)'), 'si lo borras no vuelve a aparecer');
});
