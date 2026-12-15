// Company index: turns the flat list of briefs into "company profiles".
//
// There is no company record in the database. Every brief carries its own free
// text company name, website and contact, so a company here is derived: briefs
// are grouped when they share a website address or (after cleaning) the same
// company name. Nothing is stored, so old briefs are included and a wrong
// grouping can never damage data; it can only show up wrongly in this view.
//
// The email domain is deliberately NOT used to group: an agency employee may
// fill in briefs for several different clients with the same address. It is
// only used to suggest "possibly the same company" (`similar`).
//
// Pure functions, no database access (testable without a server).
import { parseJsonArray } from './jsonArray.js';
import { voiceNamesOf } from './extraVoices.js';

const SOCIAL_HOSTS = ['facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'wa.me', 'linktr.ee', 'google.com', 'goo.gl'];
const FREE_MAIL = ['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.nl', 'outlook.com', 'outlook.nl', 'live.nl', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.nl', 'icloud.com', 'me.com', 'ziggo.nl', 'kpnmail.nl', 'planet.nl', 'xs4all.nl', 'home.nl', 'online.nl', 'proton.me', 'protonmail.com', 'telenet.be', 'skynet.be'];
const LEGAL_WORDS = new Set(['bv', 'b.v', 'nv', 'n.v', 'vof', 'v.o.f', 'cv', 'c.v', 'bvba', 'gmbh', 'ltd', 'inc', 'holding', 'beheer']);

function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// "Roetgerink B.V. " -> "roetgerink". Empty when nothing usable is left.
export function normalizeCompanyName(name) {
  const cleaned = stripAccents(name).toLowerCase().replace(/&/g, ' en ').replace(/[^a-z0-9.\s]/g, ' ');
  const words = cleaned.split(/\s+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean).filter((w) => !LEGAL_WORDS.has(w));
  const joined = words.join(' ').trim();
  return joined.length >= 2 ? joined : '';
}

// "https://www.Roetgerink.nl/aanbod?x=1" -> "roetgerink.nl"; '' for social profiles and junk.
export function websiteDomain(url) {
  let s = String(url || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0].replace(/:\d+$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return '';
  const labels = s.split('.');
  // keep the last two labels (roetgerink.nl); three for common second-level suffixes (x.co.uk)
  const keep = labels.length > 2 && /^(co|com|org|net|ac)$/.test(labels[labels.length - 2]) ? 3 : 2;
  const domain = labels.slice(-keep).join('.');
  return SOCIAL_HOSTS.includes(domain) ? '' : domain;
}

export function emailDomain(email) {
  const m = String(email || '').trim().toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m) return '';
  return FREE_MAIL.includes(m[1]) ? '' : m[1];
}

function whenOf(b) {
  return String(b.submittedAt || b.createdAt || '');
}

// Briefs that count as a spot: submitted by the client, not a test.
export function companyBriefs(briefs) {
  return (briefs || []).filter((b) => b && b.submittedAt && !b.isTest && (normalizeCompanyName(b.companyName) || websiteDomain(b.website)));
}

function trackTitleOf(b) {
  const tracks = parseJsonArray(b.selectedTracks);
  const used = b.usedTrackId ? tracks.find((t) => t && t.id === b.usedTrackId) : null;
  const t = used || (tracks.length === 1 ? tracks[0] : null) || (b.selectedTrackTitle ? { title: b.selectedTrackTitle, artist: b.selectedTrackArtist } : null);
  if (!t || !t.title) return '';
  return t.title + (t.artist ? ' (' + t.artist + ')' : '');
}

function contactsOf(b) {
  const out = [];
  if (b.contactPerson || b.contactEmail) out.push({ name: String(b.contactPerson || '').trim(), email: String(b.contactEmail || '').trim() });
  for (const c of parseJsonArray(b.additionalContacts)) {
    if (c && (c.name || c.email)) out.push({ name: String(c.name || '').trim(), email: String(c.email || '').trim() });
  }
  return out;
}

// Group briefs into companies (union-find over "same website" and "same cleaned name").
export function buildCompanies(allBriefs) {
  const briefs = companyBriefs(allBriefs);
  const parent = briefs.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };

  const byDomain = new Map();
  const byName = new Map();
  briefs.forEach((b, i) => {
    const d = websiteDomain(b.website);
    const n = normalizeCompanyName(b.companyName);
    if (d) { if (byDomain.has(d)) union(i, byDomain.get(d)); else byDomain.set(d, i); }
    if (n) { if (byName.has(n)) union(i, byName.get(n)); else byName.set(n, i); }
  });

  const groups = new Map();
  briefs.forEach((b, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(b);
  });

  const companies = [];
  for (const list of groups.values()) {
    list.sort((a, b) => whenOf(b).localeCompare(whenOf(a))); // newest first
    const latest = list[0];
    const domains = [...new Set(list.map((b) => websiteDomain(b.website)).filter(Boolean))];
    const names = [...new Set(list.map((b) => String(b.companyName || '').trim()).filter(Boolean))];
    const agencies = [...new Set(list.map((b) => String(b.agencyName || '').trim()).filter(Boolean))];

    const voiceCounts = new Map();
    for (const b of list) for (const n of voiceNamesOf(b)) { const k = n.toLowerCase(); const e = voiceCounts.get(k) || { name: n, count: 0 }; e.count += 1; voiceCounts.set(k, e); }
    const musicCounts = new Map();
    for (const b of list) { const t = trackTitleOf(b); if (t) { const k = t.toLowerCase(); const e = musicCounts.get(k) || { title: t, count: 0 }; e.count += 1; musicCounts.set(k, e); } }

    const contactMap = new Map();
    for (const b of list) for (const c of contactsOf(b)) { const k = (c.email || c.name).toLowerCase(); if (k && !contactMap.has(k)) contactMap.set(k, c); }

    const lastVoiceBrief = list.find((b) => b.selectedVoiceLabel);
    const key = domains[0] || normalizeCompanyName(latest.companyName);
    companies.push({
      key,
      name: String(latest.companyName || '').trim() || domains[0] || 'Onbekend bedrijf',
      otherNames: names.filter((n) => n.toLowerCase() !== String(latest.companyName || '').trim().toLowerCase()),
      websites: domains,
      website: String(list.find((b) => b.website) ? list.find((b) => b.website).website : '').trim(),
      spots: list.length,
      delivered: list.filter((b) => b.deliveredAt).length,
      open: list.filter((b) => !b.deliveredAt).length,
      firstAt: whenOf(list[list.length - 1]) || null,
      lastAt: whenOf(latest) || null,
      agencies,
      lastAgency: String(latest.agencyName || '').trim(),
      contacts: [...contactMap.values()].slice(0, 8),
      voices: [...voiceCounts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      lastVoice: lastVoiceBrief ? lastVoiceBrief.selectedVoiceLabel : '',
      music: [...musicCounts.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)),
      // Why these briefs were put together: shown on the profile so a wrong merge is easy to spot.
      groupedBy: [domains.length ? 'website ' + domains.join(', ') : '', names.length > 1 ? 'naam ' + names.join(' / ') : '']
        .filter(Boolean).join(' · ') || 'één brief',
      briefs: list.map((b) => ({
        id: b.id,
        companyName: String(b.companyName || '').trim(),
        submittedAt: b.submittedAt,
        deliveredAt: b.deliveredAt || null,
        agencyName: String(b.agencyName || '').trim(),
        length: String(b.hoofdspotLength || ''),
        voice: b.selectedVoiceLabel || '',
        extraVoices: voiceNamesOf(b).filter((n) => n.toLowerCase() !== String(b.selectedVoiceLabel || '').toLowerCase()),
        music: trackTitleOf(b),
        contact: String(b.contactPerson || '').trim(),
        archived: !!b.archivedAt,
      })),
      _emailDomains: [...new Set(list.map((b) => emailDomain(b.contactEmail)).filter(Boolean))],
    });
  }

  // "Possibly the same company": different groups that share a business email domain.
  const byMailDomain = new Map();
  companies.forEach((c, i) => c._emailDomains.forEach((d) => { if (!byMailDomain.has(d)) byMailDomain.set(d, []); byMailDomain.get(d).push(i); }));
  companies.forEach((c, i) => {
    const sim = new Set();
    c._emailDomains.forEach((d) => (byMailDomain.get(d) || []).forEach((j) => { if (j !== i) sim.add(j); }));
    c.similar = [...sim].slice(0, 5).map((j) => ({ key: companies[j].key, name: companies[j].name }));
    delete c._emailDomains;
  });

  companies.sort((a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
  return companies;
}

// Search over name, other names, website, contacts and agency.
export function filterCompanies(companies, query) {
  const q = stripAccents(query).toLowerCase().trim();
  if (!q) return companies;
  return companies.filter((c) => {
    const hay = stripAccents([c.name, ...c.otherNames, ...c.websites, c.agencies.join(' '), c.contacts.map((x) => x.name + ' ' + x.email).join(' ')].join(' ')).toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}
