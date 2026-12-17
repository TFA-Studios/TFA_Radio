// Data layer for the producer-facing music/voice library (app/dashboard/library).
// There's no equivalent table in the original Express app — the client-flow
// voice/music pages there use hard-coded in-memory pools (see voice.html's
// VOICE_POOL and music.html's PLAYLISTS). This gives the producer dashboard
// a real, editable backing store for the same idea, with the same
// Postgres-or-in-memory fallback pattern as lib/db.js.

import { unstable_noStore as noStore } from 'next/cache';
import { nanoid } from 'nanoid';
import { singleFlight } from './singleFlight.js';
import { movedOrder, cleanPlaylistName } from './playlistOrder.js';

const USE_PG = !!process.env.POSTGRES_URL;

// Deleting (or replacing) a track/voice used to only ever remove the
// database row — the actual audio file stayed behind in Vercel Blob
// storage forever, silently eating into the (1GB on Hobby) storage quota
// that getBlobStorageUsage() below reports on. This is the fix: call it
// from deleteTrack/deleteVoice (removing an item) and from
// updateTrack/updateVoice (replacing an item's audio file — the OLD file
// is just as orphaned as a deleted one otherwise). Best-effort and never
// throws, same "never block the real action" philosophy as lib/slack.js —
// a Blob-side failure (already deleted, no store configured locally, a
// network hiccup) must never stop the DB delete/update the producer asked
// for from succeeding.
async function deleteBlobIfPresent(audioUrl) {
  if (!audioUrl) return;
  try {
    const { del } = await import('@vercel/blob');
    await del(audioUrl);
  } catch (e) {
    console.error('[library] Blob delete failed for ' + audioUrl + ':', e && e.message);
  }
}

// These are TFA's own curated playlist names (not a generic genre list) —
// producers have already been organizing tracks around them internally, so
// the category names here match that curation rather than something new.
export const MUSIC_CATEGORIES = ['Upbeat & Energiek', 'Warm & Vertrouwd', 'Zakelijk & Strak', 'Speels & Luchtig', 'Chill & Modern', 'Klassiek & Tijdloos'];

// One short line per playlist, shown to the client on the music-picker step.
// Deliberately describes the music itself (tempo, instrumentation, texture)
// rather than a target industry or use-case ("voor food", "voor B2B", ...) —
// naming an industry risks a client dismissing a track that would actually
// suit them just because the label named a different sector.
export const MUSIC_CATEGORY_DESCRIPTIONS = {
  'Upbeat & Energiek': 'Drijvend en vol energie, met een hoog tempo en een sterk, herkenbaar ritme.',
  'Warm & Vertrouwd': 'Akoestisch en ingetogen, met een zachte, oprechte klank.',
  'Zakelijk & Strak': 'Minimalistisch en strak geproduceerd, met een heldere, doelgerichte klank.',
  'Speels & Luchtig': 'Speels en kleurrijk, met een lichte, vrolijke melodie.',
  'Chill & Modern': 'Ontspannen en hedendaags, met een subtiele lo-fi productie.',
  'Klassiek & Tijdloos': 'Orkestraal en op piano gespeeld, met een elegante, tijdloze uitstraling.',
};

export const DEFAULT_VOICE_TAGS = [
  'Warm & vertrouwd',
  'Zakelijk & professioneel',
  'Energiek & enthousiast',
  'Rustig & kalm',
  'Speels & vrolijk',
];

function seedTracks() {
  return [
    { id: nanoid(10), title: 'Bright Momentum', artist: 'Nova Sound', category: 'Upbeat & Energiek', duration: '0:22', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Home Ground', artist: 'Elin Voss', category: 'Warm & Vertrouwd', duration: '0:22', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Clear Line', artist: 'Studio Halden', category: 'Zakelijk & Strak', duration: '0:20', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Sunny Side', artist: 'Milo Park', category: 'Upbeat & Energiek', duration: '0:20', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Slow Bloom', artist: 'Yuna Marsh', category: 'Chill & Modern', duration: '0:22', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Quiet Grandeur', artist: 'Wren Solberg', category: 'Klassiek & Tijdloos', duration: '0:23', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'Grid System', artist: 'Iris Noor', category: 'Speels & Luchtig', duration: '0:23', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), title: 'First Light', artist: 'Ensemble Aurea', category: 'Klassiek & Tijdloos', duration: '0:22', audioUrl: '', fileId: '', originalFilename: '', hidden: false },
  ].map((t) => ({ ...t, createdAt: new Date().toISOString() }));
}

function seedVoices() {
  return [
    { id: nanoid(10), name: 'Sanne', gender: 'vrouw', ageRange: '35-54', tags: ['Warm & vertrouwd', 'Rustig & kalm'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), name: 'Naomi', gender: 'vrouw', ageRange: '18-34', tags: ['Energiek & enthousiast', 'Speels & vrolijk'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), name: 'Daan', gender: 'man', ageRange: '35-54', tags: ['Zakelijk & professioneel', 'Rustig & kalm'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), name: 'Bram', gender: 'man', ageRange: '18-34', tags: ['Energiek & enthousiast', 'Speels & vrolijk'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), name: 'Marit', gender: 'vrouw', ageRange: '55+', tags: ['Warm & vertrouwd', 'Rustig & kalm'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
    { id: nanoid(10), name: 'Ruben', gender: 'man', ageRange: '35-54', tags: ['Zakelijk & professioneel', 'Warm & vertrouwd'], audioUrl: '', fileId: '', originalFilename: '', hidden: false },
  ].map((v) => ({ ...v, createdAt: new Date().toISOString() }));
}

const mem = {
  tracks: null,
  voices: null,
  playlists: null,
};
function memTracks() {
  if (!mem.tracks) mem.tracks = seedTracks();
  return mem.tracks;
}
function seedPlaylists() {
  const now = new Date().toISOString();
  return MUSIC_CATEGORIES.map((name, i) => ({ id: nanoid(10), name, description: MUSIC_CATEGORY_DESCRIPTIONS[name] || '', hidden: false, position: i, createdAt: now }));
}
function memPlaylists() {
  if (!mem.playlists) mem.playlists = seedPlaylists();
  return mem.playlists;
}
function memVoices() {
  if (!mem.voices) mem.voices = seedVoices();
  return mem.voices;
}

const runMigrations = singleFlight(async function migrate() {
  if (!USE_PG) return;
  const { sql } = await import('@vercel/postgres');
  await sql`
    CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      artist TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      duration TEXT NOT NULL DEFAULT '',
      "audioUrl" TEXT NOT NULL DEFAULT '',
      "fileId" TEXT NOT NULL DEFAULT '',
      "originalFilename" TEXT NOT NULL DEFAULT '',
      hidden BOOLEAN NOT NULL DEFAULT FALSE,
      "createdAt" TEXT NOT NULL
    );
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS voices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT '',
      "ageRange" TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      "audioUrl" TEXT NOT NULL DEFAULT '',
      "fileId" TEXT NOT NULL DEFAULT '',
      "originalFilename" TEXT NOT NULL DEFAULT '',
      hidden BOOLEAN NOT NULL DEFAULT FALSE,
      "createdAt" TEXT NOT NULL
    );
  `;
  // Additive migrations for tables created before these columns existed.
  await sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS "audioUrl" TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE voices ADD COLUMN IF NOT EXISTS "audioUrl" TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS "fileId" TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE voices ADD COLUMN IF NOT EXISTS "fileId" TEXT NOT NULL DEFAULT '';`;
  // Original uploaded filename — kept separate from the client-facing
  // title/name so the producer can trace which file version was uploaded.
  await sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS "originalFilename" TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE voices ADD COLUMN IF NOT EXISTS "originalFilename" TEXT NOT NULL DEFAULT '';`;
  // "Hidden" — lets a producer take a track/voice out of the client-facing
  // picker (the /api/library/tracks and /voices routes filter these out)
  // without deleting it, e.g. to temporarily pull something that turned out
  // to have a licensing question, or that isn't ready yet. Still fully
  // visible and manageable in the dashboard library itself, just marked.
  await sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;`;
  await sql`ALTER TABLE voices ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;`;
  await sql`
    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      hidden BOOLEAN NOT NULL DEFAULT FALSE,
      position INTEGER NOT NULL DEFAULT 0,
      "createdAt" TEXT NOT NULL
    );
  `;
  // First run: the six original playlists, in their original order.
  const existing = await sql`SELECT COUNT(*)::int AS n FROM playlists`;
  if (!existing.rows[0].n) {
    for (const p of seedPlaylists()) {
      await sql`INSERT INTO playlists (id, name, description, hidden, position, "createdAt") VALUES (${p.id}, ${p.name}, ${p.description}, ${p.hidden}, ${p.position}, ${p.createdAt}) ON CONFLICT (name) DO NOTHING`;
    }
  }
});

function trackRowOut(row) {
  return row ? { id: row.id, title: row.title, artist: row.artist, category: row.category, duration: row.duration, audioUrl: row.audioUrl || '', fileId: row.fileId || '', originalFilename: row.originalFilename || '', hidden: !!row.hidden, createdAt: row.createdAt } : null;
}
function voiceRowOut(row) {
  if (!row) return null;
  let tags = [];
  try { tags = JSON.parse(row.tags || '[]'); } catch (e) { tags = []; }
  return { id: row.id, name: row.name, gender: row.gender, ageRange: row.ageRange, tags, audioUrl: row.audioUrl || '', fileId: row.fileId || '', originalFilename: row.originalFilename || '', hidden: !!row.hidden, createdAt: row.createdAt };
}

export async function listTracks() {
  // Never serve a remembered copy of the library: clients must see what the team just changed.
  noStore();
  if (!USE_PG) return memTracks().slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT * FROM tracks ORDER BY "createdAt" DESC`;
  return rows.map(trackRowOut);
}

export async function createTrack({ title, artist, category, duration, audioUrl, fileId, originalFilename, hidden }) {
  const entry = { id: nanoid(10), title: title || '', artist: artist || '', category: category || MUSIC_CATEGORIES[0], duration: duration || '', audioUrl: audioUrl || '', fileId: fileId || '', originalFilename: originalFilename || '', hidden: !!hidden, createdAt: new Date().toISOString() };
  if (!USE_PG) { memTracks().unshift(entry); return entry; }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  await sql`INSERT INTO tracks (id, title, artist, category, duration, "audioUrl", "fileId", "originalFilename", hidden, "createdAt") VALUES (${entry.id}, ${entry.title}, ${entry.artist}, ${entry.category}, ${entry.duration}, ${entry.audioUrl}, ${entry.fileId}, ${entry.originalFilename}, ${entry.hidden}, ${entry.createdAt})`;
  return entry;
}

export async function deleteTrack(id) {
  if (!USE_PG) {
    const list = memTracks();
    const i = list.findIndex((t) => t.id === id);
    const [removed] = i !== -1 ? list.splice(i, 1) : [];
    if (removed) await deleteBlobIfPresent(removed.audioUrl);
    return;
  }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT "audioUrl" FROM tracks WHERE id = ${id}`;
  await sql`DELETE FROM tracks WHERE id = ${id}`;
  await deleteBlobIfPresent(rows[0]?.audioUrl);
}

// Batch delete for the library's "select multiple, delete at once" flow —
// just loops the existing single-delete, which is simple and plenty fast at
// the scale a producer's library actually reaches.
export async function deleteTracksBulk(ids) {
  for (const id of ids) await deleteTrack(id);
}

// Partial update, preserving any field not present in `patch` (in
// particular audioUrl, which the edit form only sends when a replacement
// file was actually chosen) — read-merge-write so the caller never has to
// resend the whole record just to change one field.
export async function updateTrack(id, patch) {
  if (!USE_PG) {
    const list = memTracks();
    const i = list.findIndex((t) => t.id === id);
    if (i === -1) return null;
    const previousAudioUrl = list[i].audioUrl;
    list[i] = { ...list[i], ...patch };
    if (patch.audioUrl && previousAudioUrl && previousAudioUrl !== patch.audioUrl) {
      await deleteBlobIfPresent(previousAudioUrl);
    }
    return list[i];
  }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT * FROM tracks WHERE id = ${id}`;
  const current = trackRowOut(rows[0]);
  if (!current) return null;
  const merged = { ...current, ...patch };
  await sql`
    UPDATE tracks SET title = ${merged.title}, artist = ${merged.artist}, category = ${merged.category},
      duration = ${merged.duration || ''}, "audioUrl" = ${merged.audioUrl}, "fileId" = ${merged.fileId},
      "originalFilename" = ${merged.originalFilename || ''}, hidden = ${!!merged.hidden}
    WHERE id = ${id}
  `;
  // A replaced audio file (edit form uploaded a new one) leaves the OLD
  // blob orphaned unless we clean it up here too — same leak as delete,
  // just on update instead. Only when the URL actually changed, and only
  // after the DB write succeeds.
  if (patch.audioUrl && current.audioUrl && current.audioUrl !== patch.audioUrl) {
    await deleteBlobIfPresent(current.audioUrl);
  }
  return merged;
}

// Uniform-patch bulk update — e.g. reassign a whole batch of selected
// tracks to one category, or hide/unhide a batch at once. Loops the
// single-item update (same reasoning as deleteTracksBulk).
export async function updateTracksBulk(ids, patch) {
  const out = [];
  for (const id of ids) out.push(await updateTrack(id, patch));
  return out;
}

// Batch rename by find/replace on the title — e.g. stripping a shared
// prefix like "REC_" from a batch of imported filenames-as-titles. Each
// track's replacement is computed from its own current title, then written
// through the normal single-item update.
export async function renameTracksBulk(ids, { find, replace }) {
  const out = [];
  for (const id of ids) {
    const list = USE_PG ? null : memTracks();
    let current;
    if (!USE_PG) {
      current = list.find((t) => t.id === id);
    } else {
      await runMigrations();
      const { sql } = await import('@vercel/postgres');
      const { rows } = await sql`SELECT * FROM tracks WHERE id = ${id}`;
      current = trackRowOut(rows[0]);
    }
    if (!current) continue;
    const nextTitle = find ? current.title.split(find).join(replace || '') : current.title;
    out.push(await updateTrack(id, { title: nextTitle }));
  }
  return out;
}

export async function listVoices() {
  // Never serve a remembered copy of the library: clients must see what the team just changed.
  noStore();
  if (!USE_PG) return memVoices().slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT * FROM voices ORDER BY "createdAt" DESC`;
  return rows.map(voiceRowOut);
}

export async function createVoice({ name, gender, ageRange, tags, audioUrl, fileId, originalFilename, hidden }) {
  const entry = { id: nanoid(10), name: name || '', gender: gender || '', ageRange: ageRange || '', tags: Array.isArray(tags) ? tags : [], audioUrl: audioUrl || '', fileId: fileId || '', originalFilename: originalFilename || '', hidden: !!hidden, createdAt: new Date().toISOString() };
  if (!USE_PG) { memVoices().unshift(entry); return entry; }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  await sql`INSERT INTO voices (id, name, gender, "ageRange", tags, "audioUrl", "fileId", "originalFilename", hidden, "createdAt") VALUES (${entry.id}, ${entry.name}, ${entry.gender}, ${entry.ageRange}, ${JSON.stringify(entry.tags)}, ${entry.audioUrl}, ${entry.fileId}, ${entry.originalFilename}, ${entry.hidden}, ${entry.createdAt})`;
  return entry;
}

export async function deleteVoice(id) {
  if (!USE_PG) {
    const list = memVoices();
    const i = list.findIndex((v) => v.id === id);
    const [removed] = i !== -1 ? list.splice(i, 1) : [];
    if (removed) await deleteBlobIfPresent(removed.audioUrl);
    return;
  }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT "audioUrl" FROM voices WHERE id = ${id}`;
  await sql`DELETE FROM voices WHERE id = ${id}`;
  await deleteBlobIfPresent(rows[0]?.audioUrl);
}

// See deleteTracksBulk above — same idea, voice side.
export async function deleteVoicesBulk(ids) {
  for (const id of ids) await deleteVoice(id);
}

// See updateTrack above — same read-merge-write partial-update idea.
export async function updateVoice(id, patch) {
  if (!USE_PG) {
    const list = memVoices();
    const i = list.findIndex((v) => v.id === id);
    if (i === -1) return null;
    const previousAudioUrl = list[i].audioUrl;
    list[i] = { ...list[i], ...patch };
    if (patch.audioUrl && previousAudioUrl && previousAudioUrl !== patch.audioUrl) {
      await deleteBlobIfPresent(previousAudioUrl);
    }
    return list[i];
  }
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT * FROM voices WHERE id = ${id}`;
  const current = voiceRowOut(rows[0]);
  if (!current) return null;
  const merged = { ...current, ...patch };
  await sql`
    UPDATE voices SET name = ${merged.name}, gender = ${merged.gender}, "ageRange" = ${merged.ageRange},
      tags = ${JSON.stringify(merged.tags)}, "audioUrl" = ${merged.audioUrl}, "fileId" = ${merged.fileId},
      "originalFilename" = ${merged.originalFilename || ''}, hidden = ${!!merged.hidden}
    WHERE id = ${id}
  `;
  // See updateTrack above — same orphaned-blob cleanup on a replaced file.
  if (patch.audioUrl && current.audioUrl && current.audioUrl !== patch.audioUrl) {
    await deleteBlobIfPresent(current.audioUrl);
  }
  return merged;
}

// See updateTracksBulk above — same idea, voice side.
export async function updateVoicesBulk(ids, patch) {
  const out = [];
  for (const id of ids) out.push(await updateVoice(id, patch));
  return out;
}

// Reads Vercel Blob storage usage (the free "Hobby" tier caps this at 1GB)
// so the library dashboard can show a producer how much room they have left
// without leaving the page. Paginates through @vercel/blob's list() and
// sums sizes; gracefully reports "not configured" rather than throwing when
// no Blob store token is set (e.g. running purely on the in-memory backend
// locally), since that's a normal, expected state, not an error.
export async function getBlobStorageUsage() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { configured: false, totalBytes: 0, fileCount: 0 };
  }
  try {
    const { list } = await import('@vercel/blob');
    let totalBytes = 0;
    let fileCount = 0;
    let cursor;
    do {
      const page = await list({ cursor, limit: 1000 });
      for (const blob of page.blobs) {
        totalBytes += blob.size || 0;
        fileCount += 1;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return { configured: true, totalBytes, fileCount };
  } catch (e) {
    return { configured: false, totalBytes: 0, fileCount: 0, error: true };
  }
}

// ---- Playlists (music categories) -------------------------------------
// A playlist is a named group of tracks (tracks.category holds its name).
// Producers can add seasonal ones (e.g. Kerst), hide them when the season
// is over (hidden playlists and their tracks disappear for clients but
// stay in the library) and set the order clients see.
function playlistRowOut(row) {
  return { id: row.id, name: row.name, description: row.description || '', hidden: !!row.hidden, position: row.position, createdAt: row.createdAt };
}

export async function listPlaylists() {
  // Never serve a remembered copy of the library: clients must see what the team just changed.
  noStore();
  if (!USE_PG) return memPlaylists().slice().sort((a, b) => a.position - b.position);
  await runMigrations();
  const { sql } = await import('@vercel/postgres');
  const { rows } = await sql`SELECT * FROM playlists ORDER BY position ASC, "createdAt" ASC`;
  return rows.map(playlistRowOut);
}

export async function createPlaylist({ name, description }) {
  const clean = cleanPlaylistName(name);
  if (!clean) return { error: 'empty' };
  const all = await listPlaylists();
  if (all.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return { error: 'duplicate' };
  const entry = { id: nanoid(10), name: clean, description: String(description || '').trim().slice(0, 200), hidden: false, position: all.length ? Math.max(...all.map((p) => p.position)) + 1 : 0, createdAt: new Date().toISOString() };
  if (!USE_PG) { memPlaylists().push(entry); return { playlist: entry }; }
  const { sql } = await import('@vercel/postgres');
  await sql`INSERT INTO playlists (id, name, description, hidden, position, "createdAt") VALUES (${entry.id}, ${entry.name}, ${entry.description}, ${entry.hidden}, ${entry.position}, ${entry.createdAt})`;
  return { playlist: entry };
}

// Rename, re-describe, hide or show. A rename also moves the playlist's
// tracks along (tracks refer to their playlist by name).
export async function updatePlaylist(id, patch) {
  const all = await listPlaylists();
  const current = all.find((p) => p.id === id);
  if (!current) return { error: 'not_found' };
  const next = { ...current };
  if (typeof patch.name === 'string') {
    const clean = cleanPlaylistName(patch.name);
    if (!clean) return { error: 'empty' };
    if (all.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) return { error: 'duplicate' };
    next.name = clean;
  }
  if (typeof patch.description === 'string') next.description = patch.description.trim().slice(0, 200);
  if (typeof patch.hidden === 'boolean') next.hidden = patch.hidden;
  if (!USE_PG) {
    const list = memPlaylists();
    list[list.findIndex((p) => p.id === id)] = next;
    if (next.name !== current.name) memTracks().forEach((t) => { if (t.category === current.name) t.category = next.name; });
    return { playlist: next };
  }
  const { sql } = await import('@vercel/postgres');
  await sql`UPDATE playlists SET name = ${next.name}, description = ${next.description}, hidden = ${next.hidden} WHERE id = ${id}`;
  if (next.name !== current.name) await sql`UPDATE tracks SET category = ${next.name} WHERE category = ${current.name}`;
  return { playlist: next };
}

export async function movePlaylist(id, dir) {
  const all = await listPlaylists();
  const order = movedOrder(all.map((p) => p.id), id, dir);
  if (!USE_PG) {
    const list = memPlaylists();
    order.forEach((pid, i) => { const p = list.find((x) => x.id === pid); if (p) p.position = i; });
    return true;
  }
  const { sql } = await import('@vercel/postgres');
  for (let i = 0; i < order.length; i++) await sql`UPDATE playlists SET position = ${i} WHERE id = ${order[i]}`;
  return true;
}

// Only empty playlists can be deleted; otherwise hide it instead.
export async function deletePlaylist(id) {
  const all = await listPlaylists();
  const current = all.find((p) => p.id === id);
  if (!current) return { error: 'not_found' };
  const tracks = await listTracks();
  if (tracks.some((t) => t.category === current.name)) return { error: 'not_empty' };
  if (!USE_PG) { mem.playlists = memPlaylists().filter((p) => p.id !== id); return { ok: true }; }
  const { sql } = await import('@vercel/postgres');
  await sql`DELETE FROM playlists WHERE id = ${id}`;
  return { ok: true };
}
