'use client';

import { lengthLevel } from '../lib/lengthLevel';

const LEVELS = {
  ok: { color: '#1D7A46', track: '#D9EBDF' },
  long: { color: '#C2513F', track: '#F3D9D3' },
};

// Length meter for the client's script steps. Green = fits the booked spot,
// red = probably too long. It never blocks anything and never shows how far
// over the script is: the client can always continue, and TFA checks the
// length and adjusts the script where needed. The black tick marks the spot.
export default function LengthMeter({ seconds, target }) {
  const level = lengthLevel(seconds, target);
  const { color, track } = LEVELS[level];
  const pct = Math.min((seconds / target) * 100, 125);
  const message = level === 'ok'
    ? 'Past binnen de spot van ' + target + ' seconden.'
    : 'Dit script lijkt langer dan de spot van ' + target + ' seconden. Je kunt gewoon doorgaan: TFA controleert de lengte en past het script aan, zodat de voice-over rustig kan inspreken. Na onze aanpassing sturen we het ter controle weer naar je terug.';
  return (
    <div role="status" aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#5C5850' }}>
        <span>Geschatte lengte</span>
        <span style={{ fontWeight: 600, color }}>{level === 'ok' ? 'Past binnen ' + target + '″' : 'Waarschijnlijk te lang'}</span>
      </div>
      <div style={{ marginTop: 6, height: 8, borderRadius: 4, background: track, overflow: 'hidden', position: 'relative' }}>
        <div aria-hidden="true" style={{ position: 'absolute', left: (100 / 1.25) + '%', top: 0, bottom: 0, width: 2, background: '#1D1D1D', opacity: 0.55, zIndex: 1 }} />
        <div style={{ height: '100%', borderRadius: 4, width: pct * (100 / 125) + '%', background: color, transition: 'width .15s ease, background .15s ease' }} />
      </div>
      <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 500, color }}>
        {level === 'ok' ? '✓ ' : '⚠ '}{message}
      </div>
    </div>
  );
}
