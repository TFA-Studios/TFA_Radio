'use client';

import { lengthLevel } from '../lib/lengthLevel';
import { targetWordCount } from '../lib/spotLength';

const LEVELS = {
  ok: { color: '#1D7A46', track: '#D9EBDF' },
  check: { color: '#B7791F', track: '#F3E6C9' },
  long: { color: '#C2513F', track: '#F3D9D3' },
};

// Strict length meter for the client's script steps: green = fits (with a
// words-left counter), red = too long (adding words and continuing are
// blocked by the page). The black tick marks the booked spot length.
export default function LengthMeter({ seconds, target, words, staff = false }) {
  const level = lengthLevel(seconds, target);
  const { color, track } = LEVELS[level];
  const pct = Math.min((seconds / target) * 100, 125);
  const max = targetWordCount(target);
  const left = typeof words === 'number' ? max - words : null;
  const message = level === 'ok'
    ? (left === null ? 'Past binnen ' + target + ' seconden.' : left === 0 ? 'Past precies: je zit op het maximum van ' + max + ' woorden.' : 'Past binnen ' + target + ' seconden. Je hebt nog ' + left + ' woord' + (left === 1 ? '' : 'en') + ' ruimte.')
    : staff
      ? 'Te lang voor ' + target + ' seconden' + (left === null ? '' : ': ' + (-left) + ' woord' + (left === -1 ? '' : 'en') + ' te veel') + '. Kort in voordat je dit vrijgeeft.'
      : 'Te lang voor ' + target + ' seconden' + (left === null ? '' : ': ' + (-left) + ' woord' + (left === -1 ? '' : 'en') + ' te veel') + '. Haal woorden weg tot het past. Meer woorden toevoegen en doorgaan kan pas als het script weer binnen ' + target + ' seconden valt.';
  return (
    <div role="status" aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#5C5850' }}>
        <span>Geschatte lengte</span>
        <span style={{ fontWeight: 600, color }}>{seconds.toFixed(1)}s van {target}″{typeof words === 'number' ? ' · ' + words + '/' + max + ' woorden' : ''}</span>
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
