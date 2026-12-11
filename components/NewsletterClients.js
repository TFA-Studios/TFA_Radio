'use client';

// The owner's newsletter screens: partners, one partner (editions and
// settings) and one edition (its stories).
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LANGUAGES, LIMITS, countWords, formatPronunciations } from '../lib/newsletterRules';

const card = { background: '#FFFFFF', borderRadius: 12, padding: '16px 18px', border: '1px solid #D2CFC8', boxShadow: '0 1px 8px rgba(29,29,29,.07)' };
const input = { fontSize: 13.5, padding: '9px 11px', borderRadius: 8, border: '1px solid #BDB9AE', background: '#fff', color: '#1D1D1D', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' };
const labelStyle = { fontSize: 12.5, fontWeight: 500, color: '#1D1D1D', display: 'flex', flexDirection: 'column', gap: 5 };
const hint = { fontSize: 12, color: '#5C5850', lineHeight: 1.5, fontWeight: 400 };
const primary = { padding: '9px 18px', borderRadius: 999, fontSize: 13, fontWeight: 600, border: 'none', background: '#1D1D1D', color: '#fff', cursor: 'pointer' };
const ghost = { padding: '7px 14px', borderRadius: 999, fontSize: 12.5, fontWeight: 500, border: '1px solid #BDB9AE', background: '#fff', color: '#1D1D1D', cursor: 'pointer' };
const danger = { ...ghost, color: '#A33A29', borderColor: '#C2513F' };
const stack = { display: 'flex', flexDirection: 'column', gap: 14 };
const row = { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' };
const linkRow = { ...card, ...row, justifyContent: 'space-between', textDecoration: 'none', color: '#1D1D1D' };
const back = { fontSize: 13, color: '#1D1D1D', alignSelf: 'flex-start' };

// One place for saving: busy state, error message, then reload the page data.
function useApi() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function call(path, method, body) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/dashboard/newsletters' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data && data.error === 'missing_name' ? 'Vul een naam in.' : data && data.error === 'empty_story' ? 'Vul minstens een titel, link of tekst in.' : 'Opslaan is niet gelukt. Probeer het opnieuw.');
        return null;
      }
      router.refresh();
      return data;
    } catch (e) {
      setError('Geen verbinding. Probeer het opnieuw.');
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { call, busy, error, router };
}

function ErrorBox({ text }) {
  if (!text) return null;
  return <div role="alert" style={{ background: '#FBF3F1', border: '1px solid #C2513F', borderRadius: 10, padding: '10px 14px', fontSize: 13, color: '#A33A29' }}>{text}</div>;
}

function Field({ label, help, children }) {
  return <label style={labelStyle}>{label}{children}{help && <span style={hint}>{help}</span>}</label>;
}

// A delete button that asks for a second click.
function Delete({ label, onConfirm, busy }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" style={danger} onClick={() => setSure(true)}>{label}</button>;
  return (
    <span style={row}>
      <button type="button" style={{ ...danger, background: '#A33A29', color: '#fff' }} disabled={busy} onClick={onConfirm}>Ja, verwijderen</button>
      <button type="button" style={ghost} onClick={() => setSure(false)}>Annuleren</button>
    </span>
  );
}

export function PartnersClient({ partners }) {
  const { call, busy, error, router } = useApi();
  const [name, setName] = useState('');
  async function add(e) {
    e.preventDefault();
    const created = await call('', 'POST', { name });
    if (created) router.push('/dashboard/newsletters/' + created.id);
  }
  return (
    <div style={stack}>
      <ErrorBox text={error} />
      {partners.length === 0 && <div style={{ ...card, fontSize: 13.5 }}>Nog geen partners. Voeg hieronder de eerste toe.</div>}
      {partners.map((p) => (
        <Link key={p.id} href={'/dashboard/newsletters/' + p.id} style={linkRow}>
          <strong style={{ fontWeight: 600 }}>{p.name}</strong>
          <span style={hint}>{(LANGUAGES.find(([k]) => k === p.language) || ['', ''])[1]}{p.active ? '' : ' · gepauzeerd'}</span>
        </Link>
      ))}
      <form onSubmit={add} style={{ ...card, ...row }}>
        <input style={{ ...input, flex: '1 1 220px', width: 'auto' }} value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} placeholder="Naam van de partner" aria-label="Naam van de partner" />
        <button type="submit" style={primary} disabled={busy || !name.trim()}>Partner toevoegen</button>
      </form>
    </div>
  );
}

export function PartnerClient({ partner, editions }) {
  const { call, busy, error, router } = useApi();
  const [title, setTitle] = useState('');
  const [publishDate, setPublishDate] = useState('');
  const [saved, setSaved] = useState(false);
  const [form, setForm] = useState(() => ({ ...partner, pronunciations: formatPronunciations(partner.pronunciations) }));
  const set = (k) => (e) => { setSaved(false); setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); };

  async function addEdition(e) {
    e.preventDefault();
    const created = await call(`/partners/${partner.id}/editions`, 'POST', { title, publishDate });
    if (created) router.push('/dashboard/newsletters/editions/' + created.id);
  }
  async function save(e) {
    e.preventDefault();
    const { id, createdAt, updatedAt, ...values } = form;
    if (await call('/partners/' + partner.id, 'PATCH', values)) setSaved(true);
  }
  async function removePartner() {
    if (await call('/partners/' + partner.id, 'DELETE')) router.push('/dashboard/newsletters');
  }

  return (
    <div style={stack}>
      <Link href="/dashboard/newsletters" style={back}>← Alle partners</Link>
      <ErrorBox text={error} />

      <h2 style={{ fontSize: 17, margin: 0 }}>Edities</h2>
      <form onSubmit={addEdition} style={{ ...card, ...row }}>
        <input style={{ ...input, flex: '1 1 220px', width: 'auto' }} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="Titel, bijvoorbeeld Week 51" aria-label="Titel van de editie" />
        <input type="date" style={{ ...input, width: 'auto' }} value={publishDate} onChange={(e) => setPublishDate(e.target.value)} aria-label="Publicatiedatum" />
        <button type="submit" style={primary} disabled={busy || !title.trim()}>Nieuwe editie</button>
      </form>
      {editions.map((ed) => (
        <Link key={ed.id} href={'/dashboard/newsletters/editions/' + ed.id} style={linkRow}>
          <strong style={{ fontWeight: 600 }}>{ed.title || 'Zonder titel'}</strong>
          <span style={hint}>{ed.publishDate || 'geen datum'}</span>
        </Link>
      ))}

      <h2 style={{ fontSize: 17, margin: '10px 0 0' }}>Instellingen</h2>
      <form onSubmit={save} style={{ ...card, ...stack }}>
        <Field label="Naam"><input style={input} value={form.name} maxLength={LIMITS.name} onChange={set('name')} required /></Field>
        <Field label="Taal" help="Geldt voor nieuwe edities.">
          <select style={input} value={form.language} onChange={set('language')}>{LANGUAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
        <Field label="E-mailadres contactpersoon"><input type="email" style={input} value={form.contactEmail} maxLength={LIMITS.email} onChange={set('contactEmail')} /></Field>
        <Field label="ElevenLabs voice ID" help="Mag later; pas nodig bij het genereren van audio."><input style={input} value={form.voiceId} maxLength={LIMITS.voiceId} onChange={set('voiceId')} /></Field>
        <Field label="Instructies voor het script" help="Toon, aanspreekvorm, vaste intro en afsluiting.">
          <textarea style={{ ...input, minHeight: 110 }} value={form.scriptInstructions} maxLength={LIMITS.instructions} onChange={set('scriptInstructions')} />
        </Field>
        <Field label="Uitspraaklijst" help="Eén per regel, als: naam = zo spreek je het uit. Regels zonder = worden niet bewaard.">
          <textarea style={{ ...input, minHeight: 90 }} value={form.pronunciations} onChange={set('pronunciations')} />
        </Field>
        <div style={row}>
          <Field label="Minimaal aantal woorden"><input type="number" style={input} value={form.minWords} min={50} max={5000} onChange={set('minWords')} /></Field>
          <Field label="Maximaal aantal woorden"><input type="number" style={input} value={form.maxWords} min={50} max={5000} onChange={set('maxWords')} /></Field>
        </div>
        <label style={{ ...row, fontSize: 13.5 }}><input type="checkbox" checked={form.approvalRequired} onChange={set('approvalRequired')} /> Partner keurt het script goed vóór de audio</label>
        <label style={{ ...row, fontSize: 13.5 }}><input type="checkbox" checked={form.active} onChange={set('active')} /> Actief</label>
        <div style={row}>
          <button type="submit" style={primary} disabled={busy}>Opslaan</button>
          {saved && <span role="status" style={hint}>Opgeslagen</span>}
        </div>
      </form>
      <div><Delete label="Partner verwijderen (met alle edities)" busy={busy} onConfirm={removePartner} /></div>
    </div>
  );
}

const EMPTY_STORY = { title: '', url: '', sourceText: '', partnerNote: '', isLead: false };

function StoryForm({ initial, submitLabel, busy, onSubmit, onCancel }) {
  const [s, setS] = useState(initial);
  const set = (k) => (e) => setS((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  async function submit(e) {
    e.preventDefault();
    const { title, url, sourceText, partnerNote, isLead } = s;
    if (await onSubmit({ title, url, sourceText, partnerNote, isLead })) setS(initial);
  }
  return (
    <form onSubmit={submit} style={{ ...card, ...stack }}>
      <Field label="Titel"><input style={input} value={s.title} maxLength={LIMITS.title} onChange={set('title')} /></Field>
      <Field label="Link naar het artikel"><input style={input} value={s.url} maxLength={LIMITS.url} onChange={set('url')} placeholder="https://…" /></Field>
      <Field label="Tekst van het artikel" help={`${countWords(s.sourceText)} woorden`}>
        <textarea style={{ ...input, minHeight: 160 }} value={s.sourceText} maxLength={LIMITS.sourceText} onChange={set('sourceText')} />
      </Field>
      <Field label="Opmerking" help="Wat er zeker in moet, of hoe een naam klinkt."><textarea style={{ ...input, minHeight: 60 }} value={s.partnerNote} maxLength={LIMITS.note} onChange={set('partnerNote')} /></Field>
      <label style={{ ...row, fontSize: 13.5 }}><input type="checkbox" checked={s.isLead} onChange={set('isLead')} /> Hoofdverhaal</label>
      <div style={row}>
        <button type="submit" style={primary} disabled={busy || !(s.title.trim() || s.url.trim() || s.sourceText.trim())}>{submitLabel}</button>
        {onCancel && <button type="button" style={ghost} onClick={onCancel}>Annuleren</button>}
      </div>
    </form>
  );
}

export function EditionClient({ edition, partner, stories }) {
  const { call, busy, error, router } = useApi();
  const [editing, setEditing] = useState(null);
  const total = stories.reduce((n, s) => n + countWords(s.sourceText), 0);

  async function removeEdition() {
    if (await call('/editions/' + edition.id, 'DELETE')) router.push('/dashboard/newsletters/' + partner.id);
  }

  return (
    <div style={stack}>
      <Link href={'/dashboard/newsletters/' + partner.id} style={back}>← {partner.name}</Link>
      <ErrorBox text={error} />
      <div style={hint}>{stories.length} {stories.length === 1 ? 'verhaal' : 'verhalen'}, samen {total} woorden brontekst. Doel van het script: {partner.minWords} tot {partner.maxWords} woorden.</div>

      {stories.map((s, i) => editing === s.id ? (
        <StoryForm key={s.id} initial={s} submitLabel="Opslaan" busy={busy} onCancel={() => setEditing(null)}
          onSubmit={async (values) => { const ok = await call('/stories/' + s.id, 'PATCH', values); if (ok) setEditing(null); return false; }} />
      ) : (
        <div key={s.id} style={{ ...card, ...row, justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <strong style={{ fontWeight: 600 }}>{i + 1}. {s.title || 'Zonder titel'}</strong>
            {s.isLead && <span style={{ marginLeft: 8, fontSize: 11.5, fontWeight: 600, background: '#E6C858', borderRadius: 999, padding: '2px 9px' }}>Hoofdverhaal</span>}
            <div style={{ ...hint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {countWords(s.sourceText)} woorden{s.url && <> · <a href={s.url} target="_blank" rel="noreferrer">{s.url}</a></>}
            </div>
          </div>
          <div style={row}>
            <button type="button" style={ghost} disabled={busy || i === 0} onClick={() => call('/stories/' + s.id, 'PATCH', { move: 'up' })} aria-label="Omhoog">↑</button>
            <button type="button" style={ghost} disabled={busy || i === stories.length - 1} onClick={() => call('/stories/' + s.id, 'PATCH', { move: 'down' })} aria-label="Omlaag">↓</button>
            <button type="button" style={ghost} onClick={() => setEditing(s.id)}>Bewerken</button>
            <Delete label="Verwijderen" busy={busy} onConfirm={() => call('/stories/' + s.id, 'DELETE')} />
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: 17, margin: '10px 0 0' }}>Verhaal toevoegen</h2>
      <StoryForm initial={EMPTY_STORY} submitLabel="Toevoegen" busy={busy} onSubmit={(values) => call(`/editions/${edition.id}/stories`, 'POST', values)} />
      <div><Delete label="Editie verwijderen" busy={busy} onConfirm={removeEdition} /></div>
    </div>
  );
}
