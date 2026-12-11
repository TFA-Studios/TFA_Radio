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
import { singleFlight } from './singleFlight.js';
import { parseJsonArray } from './jsonArray.js';

const USE_PG = !!process.env.POSTGRES_URL;
const mem = { partners: [] };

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

export async function listPartners() {
  if (!USE_PG) return mem.partners.map(partnerOut);
  await migrate();
  const { sql } = await import('@vercel/postgres');
  const res = await sql`SELECT * FROM newsletter_partners ORDER BY name`;
  return res.rows.map(partnerOut);
}
