import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { NextResponse } from 'next/server';
import { getBrief, saveVariationsFor, saveStaffFields, addBriefMessage, logBriefEvent } from '../../../../../../lib/db';
import { buildMessage } from '../../../../../../lib/messages';
import { sendVariationsReadyEmail } from '../../../../../../lib/email';
import { variationsPhaseOf, chosenEntryOf } from '../../../../../../lib/variationsFlow.js';
import { variationsCountOf } from '../../../../../../components/flowData.js';

// Staff only. The variations of the main script the client chose.
//
// PUT  { variations: [text, ...] } -> save TFA's edits to them
// POST { notify? }                  -> release them to the client
export const dynamic = 'force-dynamic';

function origin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}

async function loadChosen(id) {
  const brief = await getBrief(id);
  if (!brief) return { error: NextResponse.json({ error: 'not_found' }, { status: 404 }) };
  if (!brief.scriptsReleasedAt || brief.variationsAfterChoice !== '1') {
    return { error: NextResponse.json({ error: 'not_applicable', message: 'Bij deze brief worden de variaties niet na de keuze van de klant geschreven.' }, { status: 409 }) };
  }
  if (!brief.scriptApproved) return { error: NextResponse.json({ error: 'not_chosen', message: 'De klant heeft nog geen hoofdspot goedgekeurd.' }, { status: 409 }) };
  const entry = chosenEntryOf(brief);
  if (!entry) return { error: NextResponse.json({ error: 'no_script' }, { status: 409 }) };
  return { brief, entry };
}

export async function PUT(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const loaded = await loadChosen(params.id);
  if (loaded.error) return loaded.error;
  if (!Array.isArray(body.variations)) return NextResponse.json({ error: 'invalid_variations' }, { status: 400 });
  const list = body.variations.map((v) => String(v || '').slice(0, 4000));
  const saved = await saveVariationsFor(params.id, loaded.entry.id, list);
  if (!saved) return NextResponse.json({ error: 'save_failed' }, { status: 500 });
  return NextResponse.json(saved);
}

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const loaded = await loadChosen(params.id);
  if (loaded.error) return loaded.error;
  let brief = loaded.brief;
  if (brief.variationsReleasedAt) return NextResponse.json({ error: 'already_released', message: 'De variaties zijn al vrijgegeven aan de klant.' }, { status: 409 });
  if (variationsPhaseOf(brief) !== 'review') {
    return NextResponse.json({ error: 'not_ready', message: 'Maak eerst de variaties.' }, { status: 409 });
  }
  const viewer = await getViewer();
  const count = variationsCountOf(brief);
  brief = (await saveStaffFields(params.id, { variationsReleasedAt: new Date().toISOString() })) || brief;
  await logBriefEvent(params.id, { actor: 'tfa', type: 'variations_released', text: 'Variaties vrijgegeven aan de klant (' + count + ')', who: viewer.email || '' });
  const message = buildMessage({ from: 'tfa', who: viewer.email ? viewer.email.split('@')[0] : 'TFA', topic: 'script',
    text: 'De variaties bij je gekozen script staan klaar. Bekijk ze in SpotFlow en laat weten of ze akkoord zijn.' });
  let emailed = false;
  if (message) await addBriefMessage(params.id, message);
  if (body.notify !== false) {
    try { emailed = !!(await sendVariationsReadyEmail(brief, origin(request), origin(request) + '/dashboard?brief=' + params.id)); }
    catch (err) { console.error('[variations] email failed:', err && err.message); }
  }
  const fresh = await getBrief(params.id);
  return NextResponse.json({ ok: true, emailed, brief: fresh });
}
