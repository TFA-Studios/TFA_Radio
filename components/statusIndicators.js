// One place that decides how a brief's script stage and production stage are
// shown in the overview. Deliberately separate from the editable workflow
// `status` (To-do / Wacht op klant / ...): the script column answers "where is
// the script", the production column answers "where is the production", and
// the status column stays the producer's own to-do state. Pure functions so
// they can be tested and reused (table, modal) without duplicating the rules.
import { scriptCheckState } from './flowData.js';
import { parseJsonArray } from '../lib/jsonArray.js';
import { staffUnreadMessages } from '../lib/messages.js';
import { variationsPhaseOf } from '../lib/variationsFlow.js';

// tone: 'neutral' (nothing to do), 'ok' (done), 'attention' (needs TFA).
// rank is used for sorting: higher = needs more attention / is further along.
export function scriptIndicator(brief) {
  if (!brief || !brief.submittedAt) return { tone: 'neutral', icon: 'dash', label: 'Brief open', title: 'De klant heeft de brief nog niet verstuurd', rank: 0 };
  const check = scriptCheckState(brief);
  if (check === 'pending') return { tone: 'attention', icon: 'alert', label: 'Controleren', title: 'De klant paste het script aan: nog controleren', rank: 6 };
  if (check === 'nofit') return { tone: 'attention', icon: 'alert', label: 'Aanpassing gevraagd', title: 'De klant vroeg om een aanpassing van het script', rank: 5 };
  if (check === 'counter' && brief.productionStatus === 'approved') return { tone: 'attention', icon: 'alert', label: 'Beslissen', title: 'De klant keurde de review goed, maar ons tegenvoorstel voor het script staat nog open', rank: 7 };
  if (check === 'counter') return { tone: 'neutral', icon: 'clock', label: 'Wacht op klant', title: 'Tegenvoorstel verstuurd, wacht op de klant', rank: 3 };
  if (brief.finalizedAt) return { tone: 'ok', icon: 'check', label: 'Akkoord', title: 'Script goedgekeurd door de klant', rank: 1 };
  if (brief.scriptsReleasedAt && brief.scriptLockedAt) return { tone: 'ok', icon: 'check', label: 'Vastgezet', title: 'TFA zette het script vast namens de klant', rank: 1 };
  if (brief.scriptsReleasedAt) return { tone: 'neutral', icon: 'clock', label: 'Klant kiest', title: 'De voorstellen staan bij de klant', rank: 2 };
  return { tone: 'attention', icon: 'alert', label: 'Nakijken', title: 'De voorstellen wachten op jouw controle en vrijgave', rank: 4 };
}

export function productionIndicator(brief) {
  if (brief && brief.deliveredAt) return { tone: 'ok', icon: 'check', label: 'Geleverd', title: 'Definitieve audio is geleverd', rank: 5 };
  switch (brief && brief.productionStatus) {
    case 'approved': return { tone: 'ok', icon: 'check', label: 'Goedgekeurd', title: 'De klant keurde de review goed', rank: 4 };
    case 'in_revision': return { tone: 'attention', icon: 'alert', label: 'Feedback', title: 'Feedback van de klant ontvangen', rank: 3 };
    case 'awaiting_review': return { tone: 'neutral', icon: 'clock', label: 'Review verzonden', title: 'Wacht op de review van de klant', rank: 2 };
    default: return { tone: 'neutral', icon: 'dash', label: 'Niet gestart', title: 'De productie is nog niet gestart', rank: 0 };
  }
}

// The one "what happens next" line the dashboard table and the brief header
// show instead of separate Script and Production columns. `who` is 'us' when
// TFA has to act, 'client' when we wait for the client, 'done' when nothing is
// left. Wording for waiting states always starts with "Wacht op klant:".
// `key` names the step, `tab` is the brief tab where it is handled, and rank
// sorts the briefs that need TFA first.
// Round of the script conversation: 1 = the first proposals, 2 = after one
// change request, and so on. From round 3 the team steers via Berichten.
export function scriptRoundOf(brief) {
  try {
    const list = JSON.parse((brief && brief.eventLog) || '[]');
    return 1 + (Array.isArray(list) ? list.filter((e) => e && e.type === 'no_fit').length : 0);
  } catch (e) { return 1; }
}

export function nextStepOf(brief) {
  if (brief && brief.deliveredAt) return { who: 'done', key: 'delivered', tab: 'uitlevering', label: 'Geleverd', rank: 0 };
  if (!brief || !brief.submittedAt) return { who: 'client', key: 'waiting_brief', tab: 'overzicht', label: 'Wacht op klant: brief', rank: 1 };
  // The client wrote to us in SpotFlow and nobody on the team has opened it yet: answering comes first.
  if (staffUnreadMessages(brief).length) return { who: 'us', key: 'reply_client', tab: 'berichten', label: 'Bericht van klant beantwoorden', rank: 10 };
  const check = scriptCheckState(brief);
  if (check === 'pending') return { who: 'us', key: 'check_script', tab: 'script', label: 'Script controleren', rank: 7 };
  if (check === 'nofit') return { who: 'us', key: 'new_script', tab: 'script', label: (scriptRoundOf(brief) >= 3 ? 'Nieuwe versie maken · ronde ' + scriptRoundOf(brief) : 'Nieuwe versie maken'), rank: 6 };
  // The client approved the production while our counter proposal for the script is still open:
  // the approval must not be hidden behind "waiting for the client". We have to decide.
  if (check === 'counter' && brief.productionStatus === 'approved') return { who: 'us', key: 'counter_vs_approved', tab: 'script', label: 'Review goedgekeurd, tegenvoorstel nog open', rank: 9 };
  if (check === 'counter') return { who: 'client', key: 'waiting_counter', tab: 'script', label: 'Wacht op klant: tegenvoorstel', rank: 2 };
  if (!brief.finalizedAt) {
    // The client chose a main script; the variations are ours to write and check.
    const vPhase = brief.scriptsReleasedAt ? variationsPhaseOf(brief) : 'none';
    if (vPhase === 'make') return { who: 'us', key: 'variations_make', tab: 'script', label: 'Variaties maken', rank: 6 };
    if (vPhase === 'review') return { who: 'us', key: 'variations_review', tab: 'script', label: 'Variaties nakijken en vrijgeven', rank: 6 };
    if (brief.scriptsReleasedAt && brief.scriptLockedAt) return { who: 'client', key: 'waiting_voice', tab: 'script', label: 'Wacht op klant: stem en muziek', rank: 2 };
    return brief.scriptsReleasedAt
      ? { who: 'client', key: 'waiting_script', tab: 'script', label: 'Wacht op klant: scriptkeuze', rank: 2 }
      : { who: 'us', key: 'review_scripts', tab: 'script', label: 'Scripts nakijken', rank: 5 };
  }
  switch (brief.productionStatus) {
    case 'approved': return { who: 'us', key: 'deliver', tab: 'uitlevering', label: 'Leveren', rank: 8 };
    case 'in_revision': return { who: 'us', key: 'feedback', tab: 'productie', label: 'Feedback verwerken', rank: 7 };
    case 'awaiting_review': return { who: 'client', key: 'waiting_review', tab: 'productie', label: 'Wacht op klant: review', rank: 3 };
    default: return { who: 'us', key: 'start_production', tab: 'productie', label: 'Productie starten', rank: 4 };
  }
}

// True when the proposals were released to the client at least once before
// (the event log keeps a "released" entry). Used to word a second release as an update.
export function wasReleasedBefore(brief) {
  return parseJsonArray(brief && brief.eventLog).some((e) => e && e.type === 'released');
}

// The progress list on the brief's Overzicht: one entry per milestone with its
// state ('done' | 'now' | 'todo'), when it happened and a short sub line.
export function progressOf(brief) {
  const b = brief || {};
  const next = nextStepOf(b);
  const events = parseJsonArray(b.eventLog);
  const sent = (() => { try { const h = parseJsonArray(b.scriptHistory); return h.length; } catch (e) { return 0; } })();
  const rounds = parseJsonArray(b.reviewRounds).length;
  const steps = [
    { key: 'submitted', label: 'Brief verzonden', at: b.submittedAt || null, sub: b.agencyName ? 'Via ' + b.agencyName : '' },
    { key: 'released', label: 'Scripts vrijgegeven', at: b.scriptsReleasedAt || null, sub: b.scriptsReleasedAt && sent ? sent + (sent === 1 ? ' voorstel' : ' voorstellen') : '' },
    { key: 'confirmed', label: 'Klant bevestigde brief en script', at: b.finalizedAt || null, sub: b.finalizedAt && scriptCheckState(b) ? 'Met aanpassing, controleren' : '' },
    { key: 'review', label: 'Productie en review', at: b.reviewApprovedAt || null, sub: rounds ? rounds + (rounds === 1 ? ' ronde' : ' rondes') : '' },
    { key: 'delivered', label: 'Geleverd', at: b.deliveredAt || null, sub: '' },
  ];
  const chosen = events.filter((e) => e && e.type === 'script_chosen').slice(-1)[0];
  if (chosen && !b.finalizedAt) steps[1].sub = (steps[1].sub ? steps[1].sub + ' · ' : '') + 'klant koos een voorstel';
  let nowSet = false;
  return steps.map((st) => {
    if (st.at) return { ...st, state: 'done' };
    if (!nowSet) { nowSet = true; return { ...st, state: next.who === 'done' ? 'todo' : 'now', sub: next.who === 'done' ? st.sub : next.label }; }
    return { ...st, state: 'todo' };
  });
}
