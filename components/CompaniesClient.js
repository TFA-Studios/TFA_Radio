'use client';

import { useMemo, useState } from 'react';
import { filterCompanies } from '../lib/companies';
import { safeWebsiteUrl } from './flowData';

// The Bedrijven tab: a searchable list of companies and, next to it, the
// profile of the selected one (history of spots, voices and music used before,
// contacts, agencies). Read-only; the data comes from lib/companies.js.
const cardStyle = { background: '#FFFFFF', borderRadius: 12, padding: '16px 18px', border: '1px solid #D2CFC8', boxShadow: '0 1px 8px rgba(29,29,29,.07)' };
const inputStyle = { width: 'auto', fontSize: 13.5, padding: '9px 11px', borderRadius: 8, border: '1px solid #BDB9AE', background: '#fff', color: '#1D1D1D', boxSizing: 'border-box' };
const labelStyle = { fontSize: 11.5, fontWeight: 600, letterSpacing: '.05em', textTransform: 'uppercase', color: '#6B675D', margin: '0 0 6px' };
const chip = { fontSize: 12, fontWeight: 600, borderRadius: 999, padding: '3px 10px', background: '#F2EFE3', color: '#1D1D1D', whiteSpace: 'nowrap' };

function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  try { return new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }).format(d).replace(/\./g, ''); } catch (e) { return iso.slice(0, 10); }
}

const SORTS = {
  last: { label: 'Laatste spot', fn: (a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')) },
  most: { label: 'Meeste spots', fn: (a, b) => b.spots - a.spots || String(b.lastAt || '').localeCompare(String(a.lastAt || '')) },
  name: { label: 'Naam (A–Z)', fn: (a, b) => a.name.localeCompare(b.name, 'nl') },
};

function Profile({ c, onPick }) {
  const url = safeWebsiteUrl(c.website);
  return (
    <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 21, fontWeight: 500, letterSpacing: '-.01em' }}>{c.name}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <span style={chip}>{c.spots} spot{c.spots === 1 ? '' : 's'}</span>
          <span style={chip}>{c.delivered} geleverd</span>
          {c.open > 0 && <span style={{ ...chip, background: '#E6C858' }}>{c.open} lopend</span>}
          {url && <a href={url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12.5, color: '#6E5410' }}>{c.websites[0] || c.website}</a>}
        </div>
        {c.otherNames.length > 0 && <div style={{ fontSize: 12.5, color: '#5C5850', marginTop: 8 }}>Ook ingevuld als: {c.otherNames.join(', ')}</div>}
      </div>

      <div className="tfa-co-cols" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 18 }}>
        <div>
          <div style={labelStyle}>Stem</div>
          {c.voices.length === 0 ? <div style={{ fontSize: 13, color: '#6B675D' }}>Nog geen stem gekozen</div> : (
            <div style={{ fontSize: 13.5, lineHeight: 1.6 }}>
              {c.lastVoice && <div>Laatst gekozen: <b>{c.lastVoice}</b></div>}
              <div style={{ color: '#5C5850' }}>{c.voices.map((v) => v.name + (v.count > 1 ? ' (' + v.count + '×)' : '')).join(', ')}</div>
            </div>
          )}
        </div>
        <div>
          <div style={labelStyle}>Muziek</div>
          {c.music.length === 0 ? <div style={{ fontSize: 13, color: '#6B675D' }}>Geen track vastgelegd</div> : (
            <div style={{ fontSize: 13.5, lineHeight: 1.6, color: '#1D1D1D' }}>{c.music.map((m) => m.title + (m.count > 1 ? ' (' + m.count + '×)' : '')).join(', ')}</div>
          )}
        </div>
        <div>
          <div style={labelStyle}>Agentschap</div>
          <div style={{ fontSize: 13.5, lineHeight: 1.6 }}>{c.agencies.length ? c.agencies.join(', ') : <span style={{ color: '#6B675D' }}>Geen agentschap</span>}</div>
        </div>
        <div>
          <div style={labelStyle}>Contactpersonen</div>
          {c.contacts.length === 0 ? <div style={{ fontSize: 13, color: '#6B675D' }}>—</div> : c.contacts.map((p, i) => (
            <div key={i} style={{ fontSize: 13.5, lineHeight: 1.55 }}>
              {p.name && <span>{p.name}</span>}{p.name && p.email ? ' · ' : ''}{p.email && <a href={'mailto:' + p.email} style={{ color: '#6E5410', wordBreak: 'break-word' }}>{p.email}</a>}
            </div>
          ))}
        </div>
      </div>

      <div>
        <div style={labelStyle}>Eerdere spots</div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {c.briefs.map((b, i) => (
            <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: i ? '1px solid #F0EEE6' : 'none', flexWrap: 'wrap' }}>
              <div style={{ minWidth: 92, fontSize: 13, fontWeight: 500 }}>{day(b.submittedAt)}</div>
              <div style={{ flex: 1, minWidth: 180, fontSize: 13, lineHeight: 1.5 }}>
                <div>{b.length ? b.length + ' sec' : ''}{b.voice ? (b.length ? ' · ' : '') + b.voice + (b.extraVoices.length ? ' + ' + b.extraVoices.join(', ') : '') : ''}</div>
                <div style={{ color: '#5C5850' }}>{[b.music, b.agencyName, b.contact].filter(Boolean).join(' · ')}</div>
              </div>
              <span style={{ ...chip, background: b.deliveredAt ? '#E4EFD9' : '#F7EBC0' }}>{b.deliveredAt ? 'Geleverd ' + day(b.deliveredAt) : 'Lopend'}{b.archived && !b.deliveredAt ? ' · gearchiveerd' : ''}</span>
              <a href={'/dashboard?brief=' + encodeURIComponent(b.id)} style={{ fontSize: 12.5, fontWeight: 600, color: '#6E5410' }}>Open brief →</a>
            </div>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 12, color: '#6B675D', lineHeight: 1.55, borderTop: '1px solid #F0EEE6', paddingTop: 12 }}>
        Samengevoegd op: {c.groupedBy}. Klopt dit niet, dan zie je hier waarom deze briefs bij elkaar staan.
        {c.similar.length > 0 && (
          <div style={{ marginTop: 6 }}>
            Mogelijk hetzelfde bedrijf (zelfde zakelijke e-maildomein):{' '}
            {c.similar.map((s, i) => (
              <span key={s.key}>{i ? ', ' : ''}<button type="button" onClick={() => onPick(s.key)} style={{ border: 0, background: 'none', padding: 0, color: '#6E5410', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>{s.name}</button></span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CompaniesClient({ companies }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('last');
  const [selectedKey, setSelectedKey] = useState('');

  const list = useMemo(() => filterCompanies(companies, query).slice().sort(SORTS[sort].fn), [companies, query, sort]);
  const selected = companies.find((c) => c.key === selectedKey) || null;
  const repeat = companies.filter((c) => c.spots > 1).length;

  if (!companies.length) {
    return <div style={{ ...cardStyle, fontSize: 14, color: '#5C5850' }}>Nog geen bedrijven. Zodra een klant een brief indient, verschijnt het bedrijf hier.</div>;
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Zoek op bedrijf, website, contact of agentschap" aria-label="Zoek bedrijven" style={{ ...inputStyle, flex: '1 1 260px', maxWidth: 420 }} />
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sorteren" style={inputStyle}>
          {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        <span style={{ fontSize: 12.5, color: '#5C5850' }}>{companies.length} bedrijven · {repeat} met meer dan één spot</span>
      </div>

      <div className="tfa-co-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 380px) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        <div style={{ ...cardStyle, padding: 6, maxHeight: '72vh', overflowY: 'auto' }}>
          {list.length === 0 && <div style={{ padding: 14, fontSize: 13.5, color: '#5C5850' }}>Geen bedrijven gevonden.</div>}
          {list.map((c) => {
            const active = c.key === selectedKey;
            return (
              <button key={c.key} type="button" onClick={() => setSelectedKey(c.key)} aria-pressed={active}
                style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', border: 0, borderRadius: 8, padding: '10px 12px', cursor: 'pointer', background: active ? 'rgba(230,200,88,.28)' : 'transparent', color: '#1D1D1D' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                  <span style={{ display: 'block', fontSize: 12, color: '#5C5850', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Laatste spot {day(c.lastAt)}{c.lastAgency ? ' · ' + c.lastAgency : ''}
                  </span>
                </span>
                <span style={{ ...chip, background: c.spots > 1 ? '#E6C858' : '#F2EFE3' }}>{c.spots}×</span>
              </button>
            );
          })}
        </div>

        <div>
          {selected ? <Profile c={selected} onPick={setSelectedKey} /> : (
            <div style={{ ...cardStyle, fontSize: 14, color: '#5C5850' }}>Kies links een bedrijf om zijn eerdere spots, stemmen en muziek te zien.</div>
          )}
        </div>
      </div>
      <style dangerouslySetInnerHTML={{ __html: '@media (max-width: 860px){.tfa-co-grid{grid-template-columns:minmax(0,1fr)!important}}' }} />
    </div>
  );
}
