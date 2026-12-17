import { NextResponse } from 'next/server';
import { toPublicBrief } from '../../../../../lib/publicBrief';
import { waitUntil } from '@vercel/functions';
import { autoCounterDraft } from '../../../../../lib/counterDraft';
import { getBrief, saveScriptAudit, addInternalNote, logBriefEvent, markClientResponded } from '../../../../../lib/db';
import { notifyNoFit } from '../../../../../lib/slack';

export const dynamic = 'force-dynamic';

// The quiet "none of these proposals fit" route under the script proposals.
// Deliberately light: it flags the brief for the team (to-do list, internal
// note, Slack) and does nothing else; a producer decides what happens next.
export async function POST(request, { params }) {
  const body = (await request.json().catch(() => ({}))) || {};
  const existing = await getBrief(params.id);
  if (!existing) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!existing.scriptsReleasedAt || existing.finalizedAt) return NextResponse.json({ error: 'not_available' }, { status: 409 });
  const raw = typeof body.message === 'string' ? body.message.trim().slice(0, 800) : '';
  // Which text the remark is about: the chosen main proposal, or one of the variations.
  let about = '';
  if (body.scope === 'variation' && Number.isInteger(body.variation) && body.variation >= 0 && body.variation < 20) {
    about = 'Variatie ' + (body.variation + 1);
  } else if (typeof body.versionId === 'string') {
    try {
      const list = JSON.parse(existing.scriptHistory || '[]');
      const n = Array.isArray(list) ? list.findIndex((h) => h && h.id === body.versionId) + 1 : 0;
      if (n > 0 && list.length > 1) about = 'Voorstel ' + n;
    } catch (e) { /* no label */ }
  }
  const message = about && raw ? about + ': ' + raw : raw;
  const now = new Date().toISOString();
  await saveScriptAudit(params.id, { scriptAuditStatus: 'nofit', scriptAuditReply: message, scriptAuditedAt: now });
  await markClientResponded(params.id);
  // Start the AI draft now, so it is already waiting when TFA opens the brief.
  waitUntil(autoCounterDraft(params.id));
  await addInternalNote(params.id, { author: 'Klant', text: 'De klant wil iets anders aan het script.' + (message ? ' Toelichting: ' + message : '') }).catch(() => {});
  await logBriefEvent(params.id, { actor: 'klant', type: 'no_fit', text: 'Klant vroeg om een aanpassing van het script', detail: message });
  const brief = await getBrief(params.id);
  let dashboardUrl;
  try { dashboardUrl = new URL(request.url).origin + '/dashboard'; } catch (e) {}
  try { await notifyNoFit(brief, message, dashboardUrl); } catch (err) { console.error('[no-fit] slack failed:', err && err.message); }
  return NextResponse.json(toPublicBrief(brief));
}
