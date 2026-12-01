// "Herinner klant": which step a client is holding up, how long that has been
// going on, and whether TFA may send another reminder yet. Pure functions, no
// I/O, so they can be tested and used by both the API and the dashboard.
//
// Reminders are always sent by hand (never automatically). A reminder is
// logged in the brief's history as an event of type 'reminder'.
import { parseJsonArray } from './jsonArray.js';
import { parseEvents } from './eventLog.js';
import { releasePlan } from './scriptProposals.js';

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
// From this many days of waiting the dashboard row shows the waiting time.
export const REMINDER_SHOW_AFTER_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

// What the client is being asked to do. `path` is the client page the e-mail
// links to; `ask` is the short description used in the dashboard.
const TARGETS = {
  brief: { path: '/contact', ask: 'de brief af te maken' },
  script: { path: '/script', ask: 'een script te kiezen' },
  counter: { path: '/overview', ask: 'ons scriptvoorstel te bekijken' },
  review: { path: '/review', ask: 'de commercial te beoordelen' },
};

function lastReviewRound(brief) {
  const rounds = parseJsonArray(brief.reviewRounds);
  return rounds.length ? rounds[rounds.length - 1] : null;
}

// null when the ball is not with the client (or there is nobody to mail).
export function reminderTargetOf(brief) {
  if (!brief || brief.archivedAt || brief.isTest) return null;
  const has = (kind, since) => ({ kind, ...TARGETS[kind], since: since || brief.updatedAt || brief.createdAt || null });
  if (!brief.submittedAt) {
    // A draft: only worth a reminder when we know where to send it.
    return brief.contactEmail && String(brief.contactEmail).trim() ? has('brief', brief.updatedAt || brief.createdAt) : null;
  }
  if (brief.finalizedAt) {
    if (brief.deliveredAt) return null;
    if (brief.scriptAuditStatus === 'counter') return has('counter', brief.scriptAuditedAt);
    const round = lastReviewRound(brief);
    if (round && !round.approvedAt && !(Array.isArray(round.feedback) && round.feedback.length)) {
      return has('review', round.createdAt);
    }
    return null;
  }
  if (brief.scriptsReleasedAt) {
    const t = has('script', brief.scriptsReleasedAt);
    // One script sent instead of several: nothing to "choose" from.
    if (reminderVariant(brief, 'script') === 'script_single') t.ask = 'het script te bekijken';
    return t;
  }
  return null; // TFA is still writing the scripts
}

// Reminders in the history that belong to the current wait (sent at or after
// the moment the client started waiting), oldest first. A reminder about the
// script step must not show up once the client is waiting on the review.
export function remindersSince(brief, since) {
  const from = Date.parse(since || '');
  return parseEvents(brief && brief.eventLog)
    .filter((e) => e && e.type === 'reminder' && e.at && (!Number.isFinite(from) || Date.parse(e.at) >= from))
    .map((e) => e.at)
    .sort();
}

// ISO time of the most recent reminder for the current wait, or null.
export function lastReminderAt(brief, since) {
  const list = remindersSince(brief, since);
  return list.length ? list[list.length - 1] : null;
}

export function daysSince(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((now - t) / DAY_MS));
}

// Everything the UI and the API need in one object.
export function reminderState(brief, now = Date.now()) {
  const target = reminderTargetOf(brief);
  if (!target) return { target: null };
  const sent = remindersSince(brief, target.since);
  const lastAt = sent.length ? sent[sent.length - 1] : null;
  const nextAt = lastAt ? Date.parse(lastAt) + REMINDER_COOLDOWN_MS : 0;
  const hasEmail = !!(brief.contactEmail && String(brief.contactEmail).trim());
  return {
    target,
    waitingDays: daysSince(target.since, now),
    lastAt,
    count: sent.length,
    canSend: hasEmail && now >= nextAt,
    tooSoon: hasEmail && now < nextAt,
    hasEmail,
  };
}

// Dutch "x geleden" for the confirm text and the button hint.
export function agoLabel(iso, now = Date.now()) {
  const d = daysSince(iso, now);
  if (d === 0) return 'vandaag';
  if (d === 1) return 'gisteren';
  return d + ' dagen geleden';
}

// Which wording the e-mail uses. Sometimes TFA sends the client one script
// instead of several to choose from; then "kies een versie" would be wrong.
export function reminderVariant(brief, kind) {
  if (kind !== 'script') return kind;
  const plan = releasePlan(parseJsonArray(brief && brief.scriptHistory));
  return plan.send && plan.send.length === 1 ? 'script_single' : 'script';
}
