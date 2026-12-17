'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import StepShell from '../../../../components/StepShell';
import Preloader from '../../../../components/Preloader';
import useMinDelay from '../../../../components/useMinDelay';
import { TONE_LABELS, variationsCountOf, briefStageOf } from '../../../../components/flowData';
import { parseJsonArray } from '../../../../lib/jsonArray.js';

const DEFAULT_DISCLAIMER = 'Nog geen verplichte tekst ontvangen, deze verschijnt hier zodra ingevuld in de brief.';
function parseHistory(brief) {
  return parseJsonArray(brief && brief.scriptHistory ? brief.scriptHistory : '');
}

// Step 4: the client picks one of TFA's proposals and then has exactly two
// choices: "Akkoord" or "Dit moet anders" (a short text box). The client no
// longer edits the text themselves: TFA does the rewriting, so the spot length
// stays under control and the whole conversation stays in SpotFlow. Once approved (and if the client asked
// for variation(s) back on the delivery step), approving navigates on to
// the dedicated variations subpage instead of revealing anything further
// down this same page — see app/brief/[id]/script/variations/page.js and
// StepShell's showVariationsSubnav for the matching sidebar entry.
export default function ScriptPage({ params }) {
  const { id } = params;
  const router = useRouter();
  // See the identical comment in contact/page.js. Only applies to the
  // "no variations needed" path below — when variations ARE needed, the
  // client still has to go through the variations subpage first (its own
  // "Doorgaan naar de stem" step honors the same flag for the same reason).
  const returnToOverview = useSearchParams().get('from') === 'overview';
  const [brief, setBrief] = useState(null);
  const [selectingVersionId, setSelectingVersionId] = useState(null);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const showLoader = useMinDelay(!firstLoadDone, 700);
  // Set the instant a "continue" action is clicked, before its save call
  // resolves — see the identical comment in contact/page.js.
  const [navigating, setNavigating] = useState(false);
  // "Dit moet anders": the one way to ask for a change.
  const [noFitOpen, setNoFitOpen] = useState(false);
  const [noFitText, setNoFitText] = useState('');
  const [noFitBusy, setNoFitBusy] = useState(false);
  const [noFitError, setNoFitError] = useState('');
  const activeVersionIdRef = useRef(null);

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

  const selectVersion = useCallback(async (versionId) => {
    setSelectingVersionId(versionId);
    try {
      const res = await fetch(`/api/briefs/${id}/select-script`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId }),
      });
      if (res.ok) setBrief(await res.json());
    } catch (e) {}
    setSelectingVersionId(null);
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const b = await fetchBrief();
      if (cancelled) return;
      // The script step only opens once TFA's copywriters have released the
      // scripts. Anything earlier goes to the status page.
      if (b) {
        const stage = briefStageOf(b);
        if (stage === 'writing') { router.replace(`/brief/${id}/review`); return; }
        if (stage === 'filling') { router.replace(`/brief/${id}/details`); return; }
      }
      setFirstLoadDone(true);
    })();
    const interval = setInterval(async () => {
      // Do not refresh while the client is typing a change request.
      if (typeof document !== 'undefined' && document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
      await fetchBrief();
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function sendNoFit() {
    if (noFitBusy) return;
    const text = noFitText.trim();
    if (!text) { setNoFitError('Schrijf kort wat er anders moet.'); return; }
    setNoFitBusy(true); setNoFitError('');
    try {
      const res = await fetch(`/api/briefs/${id}/no-fit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, versionId: activeVersionIdRef.current, scope: 'main' }),
      });
      if (res.ok) { setBrief(await res.json()); setNoFitOpen(false); setNoFitText(''); }
      else setNoFitError('Versturen lukte niet. Probeer het opnieuw.');
    } catch (e) { setNoFitError('Geen verbinding. Probeer het opnieuw.'); }
    setNoFitBusy(false);
  }

  async function approveAndContinue() {
    if (!brief || !brief.generatedScript) return;
    // Approving always navigates somewhere: on to the dedicated variations
    // subpage (app/brief/[id]/script/variations) when variations were asked
    // for, otherwise on to the voice step. The text is never edited by the
    // client, so there is nothing to save first.
    setNavigating(true);
    if (brief.needsVariations) {
      try {
        await fetch(`/api/briefs/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scriptApproved: true }),
        });
      } catch (e) {}
      // TFA writes the variations after the client chose: wait on the status page.
      if (['choosing', 'make', 'review'].includes(brief.variationsPhase)) { router.push(`/brief/${id}/review`); return; }
      router.push(`/brief/${id}/script/variations${returnToOverview ? '?from=overview' : ''}`);
      return;
    }
    router.push(returnToOverview ? `/brief/${id}/overview` : `/brief/${id}/voice`);
  }

  if (showLoader || navigating) return <Preloader />;

  if (!brief) {
    return (
      <StepShell briefId={id} current={4} brief={null} bigNum="04" kicker="Voorstellen van onze copywriter" title="Jouw script" backHref={`/brief/${id}/review`} backLabel="Terug naar de status" showWipe>
        <div style={{ background: '#FBF3F1', border: '1px solid #C2513F', borderRadius: 10, padding: '12px 14px', fontSize: 12.5, color: '#C2513F' }}>
          Geen brief gevonden bij deze link.
        </div>
      </StepShell>
    );
  }

  const spotLength = brief.hoofdspotLength || '20';
  const hasVariation = !!brief.needsVariations;
  const variationCount = variationsCountOf(brief);
  const scriptApproved = !!brief.scriptApproved;
  const disclaimerText = brief.disclaimerText && brief.disclaimerText.trim() ? brief.disclaimerText : DEFAULT_DISCLAIMER;
  const hasRealDisclaimer = !!(brief.disclaimerText && brief.disclaimerText.trim());

  let tones = [];
  try {
    const parsed = brief.toneOfVoice ? JSON.parse(brief.toneOfVoice) : [];
    tones = Array.isArray(parsed) ? parsed.filter((t) => TONE_LABELS[t]) : [];
  } catch (e) {}

  const hasGenerated = !!brief.generatedScript;
  const generatedText = brief.generatedScript || '';

  const history = parseHistory(brief);
  const finalized = !!brief.finalizedAt;
  // Which stored version is currently "active" (what generatedScript points
  // at) — matched by generation timestamp, which is unique per entry.
  const activeVersionId = (history.find((h) => h.createdAt === brief.scriptGeneratedAt) || {}).id || null;

  activeVersionIdRef.current = activeVersionId;
  const lockedByTfa = !!brief.scriptLockedAt;
  const changeRounds = Number(brief.scriptChangeRounds) || 0;
  const chosenText = (brief.editedScript !== null && brief.editedScript !== undefined && brief.editedScript !== '') ? brief.editedScript : generatedText;

  let approveLabel;
  if (!hasVariation) approveLabel = returnToOverview ? 'Terug naar overzicht' : (lockedByTfa ? 'Verder naar de stem →' : 'Akkoord, verder naar de stem');
  else if (['choosing', 'make', 'review'].includes(brief.variationsPhase)) approveLabel = scriptApproved ? 'Naar de status →' : 'Akkoord';
  else if (!scriptApproved) approveLabel = 'Akkoord, verder naar de variatie' + (variationCount > 1 ? 's' : '');
  else approveLabel = 'Verder naar de variatie' + (variationCount > 1 ? 's' : '') + ' →';

  return (
    <StepShell
      briefId={id}
      current={4}
      brief={brief}
      subtitle={'Hoofdspot · ' + spotLength + '″'}
      bigNum="04"
      showWipe
      kicker="Voorstellen van onze copywriter"
      title="Jouw script"
      hint={lockedByTfa ? 'Dit script staat vast, zoals besproken met TFA.' : 'Onze copywriter schreef scriptvoorstellen op basis van je brief. Kies er een. Past het nog niet helemaal? Laat het ons weten, dan passen wij het voor je aan.'}
      backHref={`/brief/${id}/review`}
      backLabel="Terug naar de status"
    >
      {tones.length > 0 && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#6E5410', background: 'rgba(230,200,88,.18)', borderRadius: 20, padding: '5px 12px', margin: '0 0 4px' }}>
          Toon uit je brief: {tones.map((t) => TONE_LABELS[t]).join(' & ')}
        </div>
      )}

      {hasGenerated && history.length > 0 && (
        <div style={{ margin: '18px 0 4px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#6E5410' }}>
            {history.length > 1 ? 'Onze scriptvoorstellen voor jou' : 'Ons scriptvoorstel voor jou'}
          </div>
          <p style={{ fontSize: 12.5, color: '#5C5850', margin: '6px 0 12px', lineHeight: 1.5 }}>
            {lockedByTfa ? 'Hieronder staat het vastgezette script.' : (history.length > 1 ? 'Kies het voorstel dat het best bij je past en laat daaronder weten of het akkoord is.' : 'Laat hieronder weten of dit akkoord is.')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {history.map((h, i) => {
              const isActive = h.id === activeVersionId;
              const isBusy = selectingVersionId === h.id;
              return (
                <div
                  key={h.id}
                  style={{
                    border: '1.5px solid ' + (isActive ? '#E6C858' : '#E3DFD2'),
                    background: isActive ? '#FBF9EC' : '#FFFFFF',
                    borderRadius: 14, padding: '16px 18px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: isActive ? '#6E5410' : '#6B675D' }}>
                        Voorstel {i + 1}{isActive && history.length > 1 ? ' · gekozen ✓' : ''}
                      </div>
                      {h.recommended && history.length > 1 && (
                        <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '.04em', color: '#6E5410', border: '1px solid #E6D9A3', borderRadius: 999, padding: '2px 8px', background: '#FFFDF3' }}>
                          Onze aanbeveling
                        </span>
                      )}
                    </div>
                    {history.length > 1 && !isActive && !finalized && !lockedByTfa && (
                      <button
                        type="button"
                        className="ghost-btn"
                        disabled={isBusy}
                        onClick={() => selectVersion(h.id)}
                        style={{ width: 'auto', flex: 'none', padding: '6px 14px', fontSize: 12 }}
                      >
                        {isBusy ? 'Bezig…' : 'Kies dit voorstel'}
                      </button>
                    )}
                  </div>
                  {/* The script is the most important text in the whole flow: plain
                      body font (like the rest of the form) but set apart with a
                      tinted block and a gold edge so it stands out. */}
                  <div style={{ fontSize: 15.5, lineHeight: 1.65, fontWeight: 500, color: '#1D1D1D', background: isActive ? '#FFF8D9' : '#FBF9EC', borderLeft: '3px solid #E6C858', borderRadius: 8, padding: '12px 14px' }}>
                    {h.main}
                  </div>
                  {h.recommended && h.reason && history.length > 1 && (
                    <div style={{ marginTop: 9, fontSize: 12.5, lineHeight: 1.5, color: '#5C5850' }}>
                      <span style={{ fontWeight: 600, color: '#6E5410' }}>Waarom wij hiervoor kiezen: </span>{h.reason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {hasGenerated && history.length > 0 && lockedByTfa && !finalized && (
        <div style={{ margin: '14px 0 0', background: '#EEF6EA', border: '1.5px solid #A9CF9E', borderRadius: 12, padding: '14px 16px', fontSize: 13.5, lineHeight: 1.6, color: '#1D1D1D' }}>
          <strong>TFA heeft je script vastgezet zoals besproken.</strong> Je hoeft niets meer aan te passen en kunt direct verder.
          {chosenText && (
            <div style={{ marginTop: 10, fontSize: 15, lineHeight: 1.65, fontWeight: 500, background: '#FFFFFF', borderLeft: '3px solid #A9CF9E', borderRadius: 8, padding: '10px 14px', whiteSpace: 'pre-wrap' }}>{chosenText}</div>
          )}
        </div>
      )}
      {!hasGenerated && (
        <div style={{ margin: '16px 0 4px', fontSize: 12.5, color: '#6B675D' }}>
          De scriptvoorstellen zijn nog niet beschikbaar.
        </div>
      )}

      <div className="box" style={{ marginTop: 8, background: '#FBF9EC', border: '1px solid #EAE3C4', borderRadius: 14, padding: '16px 24px' }}>
        <div>
          <div style={{ fontSize: 10.5, letterSpacing: '.06em', textTransform: 'uppercase', color: '#383209', fontWeight: 500 }}>
            Verplichte tekst uit je brief: TFA neemt dit altijd op
          </div>
          <div style={{ fontSize: 12.5, color: hasRealDisclaimer ? '#1D1D1D' : '#6B675D', marginTop: 4, lineHeight: 1.5 }}>&ldquo;{disclaimerText}&rdquo;</div>
        </div>
      </div>

      {hasGenerated && history.length > 0 && !finalized && (
        <div style={{ marginTop: 26, paddingTop: 22, borderTop: '2px solid #EAE7DE' }}>
          {lockedByTfa ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-primary" onClick={approveAndContinue}>{approveLabel}</button>
            </div>
          ) : brief.scriptAuditStatus === 'nofit' ? (
            <div style={{ background: '#F6F4EC', border: '1px solid #E3DFD2', borderRadius: 12, padding: '14px 16px', fontSize: 13.5, color: '#1D1D1D', lineHeight: 1.6 }}>
              <strong>Bedankt, we hebben je opmerking ontvangen.</strong> TFA past het script aan en stuurt je een nieuwe versie. Je krijgt een e-mail zodra die klaarstaat.
            </div>
          ) : (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#6B675D', marginBottom: 12 }}>
                Wat vind je van {history.length > 1 ? 'je gekozen voorstel' : 'dit voorstel'}?
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="btn-primary" style={{ flex: 'none', minWidth: 220 }} onClick={approveAndContinue} disabled={!hasGenerated}>{approveLabel}</button>
                {!noFitOpen && (
                  <button type="button" className="ghost-btn" style={{ width: 'auto', flex: 'none', padding: '14px 24px', fontSize: 14, fontWeight: 700 }} onClick={() => setNoFitOpen(true)}>
                    Dit moet anders
                  </button>
                )}
              </div>
              {noFitOpen && (
                <div style={{ marginTop: 16, background: '#F6F4EC', border: '1px solid #E3DFD2', borderRadius: 12, padding: '14px 16px' }}>
                  <label htmlFor="script-change" style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#1D1D1D', marginBottom: 8 }}>Wat moet er anders?</label>
                  <textarea
                    id="script-change"
                    style={{ minHeight: 100 }}
                    maxLength={800}
                    value={noFitText}
                    placeholder="Bijvoorbeeld: korter, warmer, of de website erbij. Noem eventueel welk voorstel je bedoelt."
                    onChange={(e) => setNoFitText(e.target.value)}
                  />
                  <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="btn-primary" style={{ flex: 'none', padding: '11px 22px' }} disabled={noFitBusy} onClick={sendNoFit}>{noFitBusy ? 'Bezig…' : 'Verstuur naar TFA'}</button>
                    <button type="button" className="ghost-btn" style={{ width: 'auto', flex: 'none', padding: '10px 16px', fontSize: 12.5 }} onClick={() => { setNoFitOpen(false); setNoFitError(''); }}>Annuleren</button>
                    <span style={{ fontSize: 12, color: '#5C5850' }}>TFA past het script voor je aan. Je hoeft zelf niets te schrijven.</span>
                  </div>
                  {noFitError && <div role="alert" style={{ marginTop: 8, fontSize: 12.5, fontWeight: 600, color: '#C2513F' }}>{noFitError}</div>}
                </div>
              )}
            </>
          )}
          {changeRounds >= 2 && !lockedByTfa && brief.scriptAuditStatus !== 'nofit' && (
            <div style={{ marginTop: 14, fontSize: 12.5, color: '#5C5850', lineHeight: 1.55 }}>
              Liever even overleggen? Dat kan via <a href={`/brief/${id}/review#berichten`} style={{ color: '#1D1D1D', fontWeight: 600 }}>Berichten</a>.
            </div>
          )}
        </div>
      )}

      {finalized && (
        <p style={{ marginTop: 22, fontSize: 12.5, color: '#5C5850', lineHeight: 1.55 }}>
          Je brief is verstuurd. Wil je nog iets aan het script laten veranderen? Laat het ons weten via <a href={`/brief/${id}/review#berichten`} style={{ color: '#1D1D1D', fontWeight: 600 }}>Berichten</a> op je statuspagina.
        </p>
      )}

      <p style={{ marginTop: 20, fontSize: 11.5, color: '#6B675D', lineHeight: 1.5 }}>
        Op het overzicht kun je alles nog een keer nalopen voordat je verstuurt.
      </p>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes tfa-script-spin {
          to { transform: rotate(360deg); }
        }
      ` }} />
    </StepShell>
  );
}
