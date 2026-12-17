'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import StepShell from '../../../../../components/StepShell';
import Preloader from '../../../../../components/Preloader';
import useMinDelay from '../../../../../components/useMinDelay';
import { variationsCountOf, parseVariationScripts, parseVariationInfo, variationInfoLabel } from '../../../../../components/flowData';

// Dedicated subpage for reviewing/customizing each requested variation of
// the (already-approved) hoofdspot script — split out of script/page.js per
// Karim's feedback: variations used to be tab-buttons revealed further down
// the SAME script page once approved, which read as misleading ("tabs" that
// weren't really separate pages) and left no way to come back and adjust a
// variation later except by re-approving the script. Now it's a real
// subpage, reachable any time via the sidebar (see StepShell's
// showVariationsSubnav) or the button on the script step itself.
export default function ScriptVariationsPage({ params }) {
  const { id } = params;
  const router = useRouter();
  const returnToOverview = useSearchParams().get('from') === 'overview';
  const [brief, setBrief] = useState(null);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const showLoader = useMinDelay(!firstLoadDone, 700);
  const [navigating, setNavigating] = useState(false);
  const [noFitOpen, setNoFitOpen] = useState(false);
  const [noFitText, setNoFitText] = useState('');
  const [noFitWhich, setNoFitWhich] = useState('all');
  const [noFitBusy, setNoFitBusy] = useState(false);
  const [noFitError, setNoFitError] = useState('');

  const fetchBrief = useCallback(async () => {
    try {
      const res = await fetch(`/api/briefs/${id}`);
      if (!res.ok) return null;
      const data = await res.json();
      setBrief(data);
      return data;
    } catch (e) {
      return null;
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await fetchBrief();
      if (!cancelled) setFirstLoadDone(true);
    })();
    const interval = setInterval(() => { if (!document.hidden) fetchBrief(); }, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [fetchBrief]);

  async function sendNoFit() {
    const msg = noFitText.trim();
    if (!msg) { setNoFitError('Vertel kort wat er anders moet.'); return; }
    setNoFitBusy(true);
    setNoFitError('');
    try {
      const body = { message: msg };
      if (noFitWhich !== 'all') { body.scope = 'variation'; body.variation = parseInt(noFitWhich, 10); }
      const res = await fetch(`/api/briefs/${id}/no-fit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error('failed');
      const data = await res.json().catch(() => null);
      if (data) setBrief(data); else await fetchBrief();
      setNoFitOpen(false);
      setNoFitText('');
    } catch (e) {
      setNoFitError('Versturen is niet gelukt. Probeer het nog eens.');
    }
    setNoFitBusy(false);
  }

  if (showLoader || navigating) return <Preloader />;

  if (!brief || !brief.scriptApproved || !variationsCountOf(brief)) {
    return (
      <StepShell briefId={id} current={4} brief={brief} bigNum="04" kicker="Klaar voor je review" title="Jouw variaties" backHref={`/brief/${id}/script`} backLabel="Terug naar je script">
        <div style={{ background: '#FBF3F1', border: '1px solid #C2513F', borderRadius: 10, padding: '12px 14px', fontSize: 12.5, color: '#C2513F' }}>
          {!brief
            ? 'Geen brief gevonden bij deze link.'
            : 'Keur eerst je hoofdscript goed op de vorige pagina, dan verschijnen je variaties hier.'}
        </div>
      </StepShell>
    );
  }

  // TFA writes the variations after the client chose: until they are
  // released there is nothing to look at.
  if (['make', 'review'].includes(brief.variationsPhase)) {
    return (
      <StepShell briefId={id} current={4} brief={brief} bigNum="04" kicker="Script goedgekeurd" title="Jouw variaties" backHref={`/brief/${id}/script`} backLabel="Terug naar je script">
        <div style={{ background: '#F6F4EC', border: '1px solid #E3DFD2', borderRadius: 12, padding: '14px 16px', fontSize: 13.5, color: '#1D1D1D', lineHeight: 1.6 }}>
          <strong>TFA bereidt de variaties voor.</strong> Je krijgt een e-mail zodra ze klaarstaan. Daarna kun je ze bekijken en verder met de stem en de muziek.
        </div>
      </StepShell>
    );
  }

  const spotLength = brief.hoofdspotLength || '20';
  const variationCount = variationsCountOf(brief);
  const scriptText = brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : (brief.generatedScript || '');
  const stored = parseVariationScripts(brief);
  const infos = parseVariationInfo(brief);
  const waitingForTfa = brief.scriptAuditStatus === 'nofit';
  const boxStyle = { background: '#F8F6EF', border: '1px solid #ECE9DF', borderRadius: 10, padding: '14px 16px', fontSize: 15, lineHeight: 1.7, color: '#1D1D1D', whiteSpace: 'pre-wrap' };

  return (
    <StepShell
      briefId={id}
      current={4}
      brief={brief}
      subtitle={'Hoofdspot · ' + spotLength + '″'}
      bigNum="04"
      kicker="Script goedgekeurd"
      title={variationCount > 1 ? 'Jouw variaties' : 'Jouw variatie'}
      hint={'Onze copywriter schreef ' + (variationCount > 1 ? 'je variaties' : 'je variatie') + ' op basis van je brief en je goedgekeurde script. Klopt ' + (variationCount > 1 ? 'het' : 'het') + '? Ga dan verder. Moet er iets anders, vertel ons dan wat, wij passen het voor je aan.'}
      backHref={`/brief/${id}/script`}
      backLabel="Terug naar je script"
    >
      {Array.from({ length: variationCount }).map((_, i) => {
        const text = stored[i] !== undefined && String(stored[i]).trim() ? stored[i] : scriptText;
        const label = variationInfoLabel(infos[i]);
        return (
          <div key={i} style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#6B675D', marginBottom: 6 }}>
              {variationCount > 1 ? 'Variatie ' + (i + 1) : 'Variatie'}{label ? ' · ' + label : ''}
            </div>
            <div style={boxStyle}>{text}</div>
          </div>
        );
      })}

      <div style={{ marginTop: 20, paddingTop: 22, borderTop: '1px solid #EAE7DE' }}>
        {waitingForTfa ? (
          <div style={{ background: '#F6F4EC', border: '1px solid #E3DFD2', borderRadius: 12, padding: '14px 16px', fontSize: 13.5, color: '#1D1D1D', lineHeight: 1.6 }}>
            <strong>Bedankt, we hebben je opmerking ontvangen.</strong> TFA past de variaties aan en laat het je weten zodra ze klaarstaan.
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="btn-primary" style={{ flex: 'none', minWidth: 240, whiteSpace: 'nowrap', padding: '14px 26px' }} onClick={() => { setNavigating(true); router.push(returnToOverview ? `/brief/${id}/overview` : `/brief/${id}/voice`); }}>
                {returnToOverview ? 'Akkoord, terug naar overzicht' : 'Akkoord, verder naar de stem'}
              </button>
              {!noFitOpen && (
                <button type="button" className="ghost-btn" style={{ width: 'auto', flex: 'none', padding: '14px 24px', fontSize: 14, fontWeight: 700 }} onClick={() => setNoFitOpen(true)}>
                  Dit moet anders
                </button>
              )}
            </div>
            {noFitOpen && (
              <div style={{ marginTop: 16, background: '#F6F4EC', border: '1px solid #E3DFD2', borderRadius: 12, padding: '14px 16px' }}>
                {variationCount > 1 && (
                  <div style={{ marginBottom: 10 }}>
                    <label htmlFor="var-which" style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#1D1D1D', marginBottom: 6 }}>Waar gaat het over?</label>
                    <select id="var-which" value={noFitWhich} onChange={(e) => setNoFitWhich(e.target.value)} style={{ border: '1px solid #D4CFC0', borderRadius: 8, padding: '8px 10px', fontSize: 14, background: '#fff' }}>
                      <option value="all">Alle variaties</option>
                      {Array.from({ length: variationCount }).map((_, i) => <option key={i} value={String(i)}>Variatie {i + 1}</option>)}
                    </select>
                  </div>
                )}
                <label htmlFor="var-change" style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#1D1D1D', marginBottom: 8 }}>Wat moet er anders?</label>
                <textarea id="var-change" style={{ minHeight: 100 }} maxLength={800} value={noFitText} onChange={(e) => setNoFitText(e.target.value)} placeholder="Bijvoorbeeld: de tweede variatie mag korter en wat luchtiger." />
                {noFitError && <div style={{ fontSize: 12.5, color: '#C2513F', marginTop: 6 }}>{noFitError}</div>}
                <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                  <button type="button" className="btn-primary" style={{ flex: 'none', width: 'auto', padding: '12px 22px' }} onClick={sendNoFit} disabled={noFitBusy}>{noFitBusy ? 'Versturen…' : 'Verstuur naar TFA'}</button>
                  <button type="button" className="ghost-btn" style={{ width: 'auto', flex: 'none', padding: '12px 20px' }} onClick={() => { setNoFitOpen(false); setNoFitError(''); }}>Annuleren</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </StepShell>
  );
}
