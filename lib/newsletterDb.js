// Storage for the partner newsletters: its own tables, separate from the
// commercial briefs (lib/db.js). Same Postgres-or-memory pattern as
// lib/emailLog.js; the tables are created on first use.
//
// Everything hangs off a partner, so a new partner is a new row with its own
// settings, never new code.
//
//  newsletter_partners  one per partner, with their settings
//  newsletter_editions  one per newsletter of a partner
//  newsletter_stories   the parts of an edition (intro, stories, outro); each
//                       part gets its own audio so it can be redone alone.
//                       No audio is stored, only the ElevenLabs history id.
import { nanoid } from 'nanoid';
import { singleFlight } from './singleFlight.js';
import { partnerColumns, editionColumns, storyColumns } from './newsletterRules.js';
import { parseJsonArray } from './jsonArray.js';

const USE_PG = !!process.env.POSTGRES_URL;
// On globalThis so pages and API routes share it in local development.
const mem = globalThis.__tfaNewsletterMem || (globalThis.__tfaNewsletterMem = { newsletter_partners: [], newsletter_editions: [], newsletter_stories: [] });

export const newsletterStorage = USE_PG ? 'postgres' : 'memory';

const migrate = singleFlight(async function run() {
  if (!USE_PG) return;
  const { sql } = await import('@vercel/postgres');
  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_partners (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'nl',
      contact_email TEXT NOT NULL DEFAULT '',
      voice_id TEXT NOT NULL DEFAULT '',
      voice_settings TEXT NOT NULL DEFAULT '{}',
      pronunciations TEXT NOT NULL DEFAULT '[]',
      script_instructions TEXT NOT NULL DEFAULT '',
      min_words INTEGER NOT NULL DEFAULT 400,
      max_words INTEGER NOT NULL DEFAULT 550,
      approval_required BOOLEAN NOT NULL DEFAULT TRUE,
      link_token_hash TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_editions (
      id TEXT PRIMARY KEY,
      partner_id TEXT NOT NULL REFERENCES newsletter_partners (id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'nl',
      publish_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      submitted_at TEXT,
      approved_hash TEXT NOT NULL DEFAULT '',
      approved_at TEXT,
      delivery_link TEXT NOT NULL DEFAULT '',
      delivered_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_stories (
      id TEXT PRIMARY KEY,
      edition_id TEXT NOT NULL REFERENCES newsletter_editions (id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'story',
      position INTEGER NOT NULL DEFAULT 0,
      is_lead BOOLEAN NOT NULL DEFAULT FALSE,
      title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      source_text TEXT NOT NULL DEFAULT '',
      partner_note TEXT NOT NULL DEFAULT '',
      script_text TEXT NOT NULL DEFAULT '',
      history_id TEXT NOT NULL DEFAULT '',
      voice_id TEXT NOT NULL DEFAULT '',
      voice_settings TEXT NOT NULL DEFAULT '{}',
      generated_text TEXT NOT NULL DEFAULT '',
      generated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS newsletter_editions_partner_idx ON newsletter_editions (partner_id)`;
  await sql`CREATE INDEX IF NOT EXISTS newsletter_stories_edition_idx ON newsletter_stories (edition_id, position)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS newsletter_partners_token_idx ON newsletter_partners (link_token_hash) WHERE link_token_hash <> ''`;
});

// The link token hash never leaves this file.
function partnerOut(r) {
  return {
    id: r.id, name: r.name, language: r.language, contactEmail: r.contact_email,
    voiceId: r.voice_id, pronunciations: parseJsonArray(r.pronunciations),
    scriptInstructions: r.script_instructions, minWords: r.min_words, maxWords: r.max_words,
    approvalRequired: r.approval_required, active: r.active,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function editionOut(r) {
  return {
    id: r.id, partnerId: r.partner_id, title: r.title, language: r.language, publishDate: r.publish_date,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function storyOut(r) {
  return {
    id: r.id, editionId: r.edition_id, kind: r.kind, position: r.position, isLead: r.is_lead,
    title: r.title, url: r.url, sourceText: r.source_text, partnerNote: r.partner_note, updatedAt: r.updated_at,
  };
}

// --- Small row helpers. Table and column names only ever come from this file
// and lib/newsletterRules.js, never from a request; values are parameters.
const DEFAULTS = {
  newsletter_partners: { language: 'nl', contact_email: '', voice_id: '', voice_settings: '{}', pronunciations: '[]', script_instructions: '', min_words: 400, max_words: 550, approval_required: true, link_token_hash: '', active: true },
  newsletter_editions: { title: '', language: 'nl', publish_date: '', status: 'draft' },
  newsletter_stories: { kind: 'story', position: 0, is_lead: false, title: '', url: '', source_text: '', partner_note: '' },
};

async function pg() {
  await migrate();
  return (await import('@vercel/postgres')).sql;
}

async function rows(table, column, value) {
  if (!USE_PG) return mem[table].filter((r) => !column || r[column] === value);
  const sql = await pg();
  const res = column ? await sql.query(`SELECT * FROM ${table} WHERE ${column} = $1`, [value]) : await sql.query(`SELECT * FROM ${table}`);
  return res.rows;
}
const one = async (table, id) => (await rows(table, 'id', String(id || '')))[0] || null;

async function insert(table, values) {
  const now = new Date().toISOString();
  const row = { id: nanoid(12), ...DEFAULTS[table], ...values, created_at: now, updated_at: now };
  if (!USE_PG) { mem[table].push(row); return row; }
  const sql = await pg();
  const cols = Object.keys(row);
  await sql.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map((c) => row[c]));
  return row;
}

async function update(table, id, values) {
  const patch = { ...values, updated_at: new Date().toISOString() };
  if (!USE_PG) {
    const row = mem[table].find((r) => r.id === id);
    if (row) Object.assign(row, patch);
    return;
  }
  const sql = await pg();
  const cols = Object.keys(patch);
  await sql.query(`UPDATE ${table} SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE id = $${cols.length + 1}`, [...cols.map((c) => patch[c]), id]);
}

// Postgres removes the children itself (ON DELETE CASCADE).
async function remove(table, id) {
  if (!USE_PG) {
    if (table === 'newsletter_partners') for (const e of mem.newsletter_editions.filter((r) => r.partner_id === id)) await remove('newsletter_editions', e.id);
    if (table === 'newsletter_editions') mem.newsletter_stories = mem.newsletter_stories.filter((r) => r.edition_id !== id);
    mem[table] = mem[table].filter((r) => r.id !== id);
    return;
  }
  const sql = await pg();
  await sql.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
}

const byPosition = (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at);
const newestFirst = (a, b) => (b.publish_date || b.created_at).localeCompare(a.publish_date || a.created_at);

// --- Partners
export async function listPartners() {
  return (await rows('newsletter_partners')).slice().sort((a, b) => a.name.localeCompare(b.name)).map(partnerOut);
}
export async function getPartner(id) {
  const r = await one('newsletter_partners', id);
  return r ? partnerOut(r) : null;
}
export async function createPartner(body) {
  const values = partnerColumns(body);
  if (!values.name) return null;
  return partnerOut(await insert('newsletter_partners', values));
}
export async function updatePartner(id, body) {
  if (!(await one('newsletter_partners', id))) return null;
  const values = partnerColumns(body);
  if (values.name === '') delete values.name;
  await update('newsletter_partners', id, values);
  return getPartner(id);
}
export async function deletePartner(id) {
  if (!(await one('newsletter_partners', id))) return false;
  await remove('newsletter_partners', id);
  return true;
}

// --- Editions (always belong to one partner)
export async function listEditions(partnerId) {
  return (await rows('newsletter_editions', 'partner_id', partnerId)).slice().sort(newestFirst).map(editionOut);
}
export async function getEdition(id) {
  const r = await one('newsletter_editions', id);
  return r ? editionOut(r) : null;
}
export async function createEdition(partnerId, body) {
  const partner = await one('newsletter_partners', partnerId);
  if (!partner) return null;
  return editionOut(await insert('newsletter_editions', { ...editionColumns(body), partner_id: partner.id, language: partner.language }));
}
export async function updateEdition(id, body) {
  if (!(await one('newsletter_editions', id))) return null;
  await update('newsletter_editions', id, editionColumns(body));
  return getEdition(id);
}
export async function deleteEdition(id) {
  if (!(await one('newsletter_editions', id))) return false;
  await remove('newsletter_editions', id);
  return true;
}

// --- Stories
export async function listStories(editionId) {
  return (await rows('newsletter_stories', 'edition_id', editionId)).slice().sort(byPosition).map(storyOut);
}

// An edition has at most one lead story.
async function clearOtherLeads(editionId, keepId) {
  for (const r of await rows('newsletter_stories', 'edition_id', editionId)) {
    if (r.id !== keepId && r.is_lead) await update('newsletter_stories', r.id, { is_lead: false });
  }
}

export async function createStory(editionId, body) {
  if (!(await one('newsletter_editions', editionId))) return null;
  const values = storyColumns(body);
  if (!values.title && !values.url && !values.source_text) return null;
  const existing = await rows('newsletter_stories', 'edition_id', editionId);
  const position = existing.reduce((max, r) => Math.max(max, r.position), 0) + 1;
  const row = await insert('newsletter_stories', { ...values, edition_id: editionId, position });
  if (row.is_lead) await clearOtherLeads(editionId, row.id);
  return storyOut(row);
}
export async function updateStory(id, body) {
  const row = await one('newsletter_stories', id);
  if (!row) return null;
  await update('newsletter_stories', id, storyColumns(body));
  if (body && body.isLead === true) await clearOtherLeads(row.edition_id, id);
  return storyOut(await one('newsletter_stories', id));
}
export async function moveStory(id, direction) {
  const row = await one('newsletter_stories', id);
  if (!row) return false;
  const list = (await rows('newsletter_stories', 'edition_id', row.edition_id)).slice().sort(byPosition);
  const from = list.findIndex((r) => r.id === id);
  const to = from + (direction === 'up' ? -1 : 1);
  if (to < 0 || to >= list.length) return true;
  [list[from], list[to]] = [list[to], list[from]];
  for (let i = 0; i < list.length; i++) await update('newsletter_stories', list[i].id, { position: i + 1 });
  return true;
}
export async function deleteStory(id) {
  if (!(await one('newsletter_stories', id))) return false;
  await remove('newsletter_stories', id);
  return true;
}
