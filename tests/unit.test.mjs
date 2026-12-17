// Run with: npm test   (Node 22+, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeEditIntoVariation } from '../lib/scriptMerge.js';
import { rateLimit, _resetForTests } from '../lib/rateLimit.js';
import { toPublicBrief } from '../lib/publicBrief.js';
import { fetchWithTimeout, fetchWithRetry } from '../lib/http.js';
import { parseImpressions, parseGenderSplit, variationInfoLabel, safeWebsiteUrl, briefStageOf } from '../components/flowData.js';
import { matchVoices } from '../lib/voiceMatch.js';
import { parseJsonArray } from '../lib/jsonArray.js';
import { singleFlight } from '../lib/singleFlight.js';
import { isUnseenBrief, isRealBrief } from '../lib/briefState.js';
import { autoArchiveCutoff, AUTO_ARCHIVE_DAYS } from '../lib/autoArchive.js';

test('merge: an edit to the main script reaches the variation', () => {
  const r = mergeEditIntoVariation('Koop nu bij Jansen.', 'Koop nu bij Jansen in Zwolle.', 'Koop nu bij Jansen. Black Friday!');
  assert.equal(r.conflicts, 0);
  assert.match(r.text, /Zwolle/);
  assert.match(r.text, /Black Friday/);
});
test('merge: wholesale rewrite resets the variation to the new main', () => {
  const r = mergeEditIntoVariation('een twee drie vier vijf zes', 'totaal andere tekst hier nu', 'een twee drie vier vijf zes extra');
  assert.equal(r.reset, true);
});
test('rateLimit: blocks after the limit and recovers after the window', async () => {
  _resetForTests();
  for (let i = 0; i < 3; i++) assert.equal(rateLimit('k', 3, 50).ok, true);
  assert.equal(rateLimit('k', 3, 50).ok, false);
  assert.equal(rateLimit('other', 3, 50).ok, true);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(rateLimit('k', 3, 50).ok, true);
});
test('publicBrief: internal notes never leave the server', () => {
  const out = toPublicBrief({ id: 'x', internalNotes: '[{"text":"geheim"}]', companyName: 'A' });
  assert.equal(out.internalNotes, '[]');
  assert.equal(out.companyName, 'A');
});
test('http: timeout aborts a hung request', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))));
  await assert.rejects(fetchWithTimeout('https://example.test/', {}, 30), /timed out/);
  globalThis.fetch = orig;
});
test('http: retries only on 429/5xx answers, bounded', async () => {
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('', { status: 503, headers: { 'retry-after': '0' } }); };
  const res = await fetchWithRetry('https://example.test/', {}, { timeoutMs: 100, retries: 2 });
  assert.equal(res.status, 503);
  assert.equal(calls, 3);
  calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('', { status: 400 }); };
  await fetchWithRetry('https://example.test/', {}, { timeoutMs: 100, retries: 2 });
  assert.equal(calls, 1);
  globalThis.fetch = orig;
});
test('impressions: free-text input is understood', () => {
  for (const [txt, n] of [['500k', 500000], ['1,5 miljoen', 1500000], ['250.000', 250000]]) {
    const p = parseImpressions(txt);
    assert.equal(p.ok, true); assert.equal(p.value, n);
  }
});
test('gender split: "man / vrouw - 30 / 70" is 30% men', () => {
  const g = parseGenderSplit('man / vrouw - 30 / 70');
  assert.equal(g.men, 30); assert.equal(g.women, 70);
});
test('voice match: "no preference" on gender never blocks the age filter', () => {
  const pool = [
    { id: 'a', gender: 'man', ageRange: '18-34', tags: [] },
    { id: 'b', gender: 'vrouw', ageRange: '55+', tags: [] },
    { id: 'c', gender: 'vrouw', ageRange: '18-34', tags: [] },
  ];
  const r = matchVoices(pool, { gender: null, age: '18-34', tags: [] });
  assert.deepEqual(r.voices.map((v) => v.id), ['a', 'c']);
  assert.deepEqual(r.relaxed, []);
});
test('voice match: relaxes and reports only criteria the client actually set', () => {
  const pool = [{ id: 'a', gender: 'man', ageRange: '55+', tags: ['warm'] }];
  const r = matchVoices(pool, { gender: 'man', age: '18-34', tags: [] });
  assert.equal(r.voices.length, 1);
  assert.deepEqual(r.relaxed, ['geslacht', 'leeftijd']);
});
test('variation label shows only what the client wrote', () => {
  assert.equal(variationInfoLabel({ kind: 'periode', detail: 'Black Friday', airing: 'nov' }), 'Black Friday · uitzending: nov');
  assert.ok(!/bijv/i.test(variationInfoLabel({ kind: 'periode', detail: '' })));
});
test('website links: only safe http(s) hosts', () => {
  assert.equal(safeWebsiteUrl('bakkerij.nl'), 'https://bakkerij.nl/');
  assert.equal(safeWebsiteUrl('javascript:alert(1)'), '');
  assert.equal(safeWebsiteUrl('localhost'), '');
});
test('stage: released scripts mean the client is choosing', () => {
  assert.equal(briefStageOf({ submittedAt: 'x', scriptsReleasedAt: 'y' }), 'choosing');
  assert.equal(briefStageOf({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z' }), 'final');
});
test('voice match: always alphabetical, with or without preferences', () => {
  const pool = [
    { id: '1', name: 'Zoë', gender: 'vrouw', ageRange: '18-34', tags: [] },
    { id: '2', name: 'bram', gender: 'man', ageRange: '18-34', tags: [] },
    { id: '3', name: 'Anouk', gender: 'vrouw', ageRange: '35-54', tags: [] },
  ];
  assert.deepEqual(matchVoices(pool, { gender: null, age: null, tags: [] }).voices.map((v) => v.name), ['Anouk', 'bram', 'Zoë']);
  assert.deepEqual(matchVoices(pool, { gender: null, age: '18-34', tags: [] }).voices.map((v) => v.name), ['bram', 'Zoë']);
});
test('proposals: replace keeps position, remove keeps at least one, add stops at the pool limit', async () => {
  const { applyProposalOp, MAX_DRAFTS } = await import('../lib/scriptProposals.js');
  const h = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(applyProposalOp(h, { type: 'replace', versionId: 'b', version: { id: 'n' } }).history.map((x) => x.id), ['a', 'n']);
  assert.equal(applyProposalOp([{ id: 'a' }], { type: 'remove', versionId: 'a' }).error, 'last_one');
  assert.deepEqual(applyProposalOp(h, { type: 'remove', versionId: 'a' }).history.map((x) => x.id), ['b']);
  const full = Array.from({ length: MAX_DRAFTS }, (_, i) => ({ id: i }));
  assert.equal(applyProposalOp(full, { type: 'add', version: { id: 'x' } }).error, 'too_many');
});
test('proposals: a new draft is only sent by default while there is room, a rewrite keeps the choice', async () => {
  const { applyProposalOp, isSending } = await import('../lib/scriptProposals.js');
  const three = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const added = applyProposalOp(three, { type: 'add', version: { id: 'd' } }).history;
  assert.equal(added.length, 4);
  assert.equal(isSending(added[3]), false);
  const two = applyProposalOp([{ id: 'a' }, { id: 'b' }], { type: 'add', version: { id: 'c' } }).history;
  assert.equal(isSending(two[2]), true);
  const off = [{ id: 'a', send: false }, { id: 'b' }];
  const rewritten = applyProposalOp(off, { type: 'replace', versionId: 'a', version: { id: 'n' } }).history;
  assert.equal(isSending(rewritten[0]), false);
  assert.equal(isSending(rewritten[1]), true);
});
test('release plan: only chosen drafts with text go out, max three, at least one', async () => {
  const { releasePlan } = await import('../lib/scriptProposals.js');
  const pool = [{ id: 'a', main: 'A' }, { id: 'b', main: 'B', send: false }, { id: 'c', main: 'C' }, { id: 'd', main: '  ' }];
  const plan = releasePlan(pool);
  assert.deepEqual(plan.send.map((x) => x.id), ['a', 'c']);
  assert.deepEqual(plan.withheld.map((x) => x.id), ['b', 'd']);
  assert.equal(releasePlan([{ id: 'a', main: 'A', send: false }]).error, 'nothing_to_send');
  assert.equal(releasePlan([1, 2, 3, 4].map((n) => ({ id: n, main: 'x' }))).error, 'too_many_to_send');
});
test('public brief hides drafts until the scripts are released', () => {
  const draft = { id: 'x', scriptHistory: '[{"main":"geheim"}]', generatedScript: 'geheim', generatedVarScript: 'v', variationScripts: '["v"]', scriptSource: 'claude' };
  const hidden = toPublicBrief(draft);
  assert.equal(hidden.scriptHistory, '[]');
  assert.equal(hidden.generatedScript, '');
  assert.equal(hidden.variationScripts, '');
  assert.equal(toPublicBrief({ ...draft, scriptsReleasedAt: '2026-11-05T10:00:00Z' }).generatedScript, 'geheim');
  assert.equal(toPublicBrief({ ...draft, finalizedAt: '2026-11-05T10:00:00Z' }).generatedScript, 'geheim');
});
test('tones: only known tones come back', async () => {
  const { parseTones } = await import('../components/flowData.js');
  assert.deepEqual(parseTones({ toneOfVoice: '["warm","bogus","grappig"]' }), ['warm', 'grappig']);
  assert.deepEqual(parseTones({ toneOfVoice: 'kapot' }), []);
});
test('event log: appends, caps and sanitises', async () => {
  const { addEvent, parseEvents, MAX_EVENTS } = await import('../lib/eventLog.js');
  let list = [];
  for (let i = 0; i < MAX_EVENTS + 5; i++) list = addEvent(list, { actor: 'bogus', type: 't', text: 'x' + i }, 'id' + i, '2026-10-21T10:00:00Z');
  assert.equal(list.length, MAX_EVENTS);
  assert.equal(list[list.length - 1].actor, 'systeem');
  assert.deepEqual(parseEvents('not json'), []);
});
test('indicators: script and production stages are separate and consistent', async () => {
  const { scriptIndicator, productionIndicator } = await import('../components/statusIndicators.js');
  assert.equal(scriptIndicator({}).label, 'Brief open');
  assert.equal(scriptIndicator({ submittedAt: 'x' }).label, 'Nakijken');
  assert.equal(scriptIndicator({ submittedAt: 'x', scriptsReleasedAt: 'y' }).label, 'Klant kiest');
  assert.equal(scriptIndicator({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z', scriptAuditStatus: 'approved' }).label, 'Akkoord');
  assert.equal(scriptIndicator({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z', scriptAuditStatus: 'pending' }).tone, 'attention');
  assert.equal(productionIndicator({}).label, 'Niet gestart');
  assert.equal(productionIndicator({ productionStatus: 'script_choosing' }).label, 'Niet gestart');
  assert.equal(productionIndicator({ productionStatus: 'in_revision' }).tone, 'attention');
  assert.equal(productionIndicator({ productionStatus: 'approved', deliveredAt: 'd' }).label, 'Geleverd');
});
test('lengthLevel: strict ok / long', async () => {
  const { lengthLevel } = await import('../lib/lengthLevel.js');
  assert.equal(lengthLevel(20, 20), 'ok');
  assert.equal(lengthLevel(20.5, 20), 'long');
  assert.equal(lengthLevel(26, 20), 'long');
});
test('splitVoices: recommended first, rest ordered by age closeness then gender', async () => {
  const { splitVoices } = await import('../lib/voiceMatch.js');
  const pool = [
    { id: '1', name: 'A', gender: 'man', ageRange: '55+' },
    { id: '2', name: 'B', gender: 'vrouw', ageRange: '55+' },
    { id: '3', name: 'C', gender: 'vrouw', ageRange: '35-54' },
    { id: '4', name: 'D', gender: 'man', ageRange: '35-54' },
    { id: '5', name: 'E', gender: 'man', ageRange: '18-34' },
  ];
  const r = splitVoices(pool, { gender: 'man', age: '55+', tags: [] });
  assert.deepEqual(r.recommended.map((v) => v.id), ['1']);
  assert.deepEqual(r.others.map((v) => v.id), ['2', '4', '3', '5']);
});
test('eventLog: full proposal text and coalescing of rapid edits', async () => {
  const { addEvent, describeProposal } = await import('../lib/eventLog.js');
  assert.match(describeProposal({ main: 'Hoi', variations: ['A', 'B'] }), /Variatie 2:\nB/);
  let list = addEvent([], { actor: 'klant', type: 'client_edit', text: 'x', detail: 'one', coalesce: true }, 'a', '2026-10-22T10:00:00.000Z');
  list = addEvent(list, { actor: 'klant', type: 'client_edit', text: 'x', detail: 'two', coalesce: true }, 'b', '2026-10-22T10:05:00.000Z');
  assert.equal(list.length, 1);
  assert.equal(list[0].detail, 'two');
  list = addEvent(list, { actor: 'klant', type: 'client_edit', text: 'x', detail: 'three', coalesce: true }, 'c', '2026-10-22T11:00:00.000Z');
  assert.equal(list.length, 2);
});
test('playlistOrder: moving and cleaning names', async () => {
  const { movedOrder, cleanPlaylistName } = await import('../lib/playlistOrder.js');
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 'x', 1), ['a', 'b', 'c']);
  assert.equal(cleanPlaylistName('  Kerst   &  Winter '), 'Kerst & Winter');
});
test('voice match: age is kept before gender when relaxing', () => {
  const pool = [
    { id: 'a', name: 'A', gender: 'vrouw', ageRange: '55+', tags: [] },
    { id: 'b', name: 'B', gender: 'man', ageRange: '35-54', tags: [] },
  ];
  const r = matchVoices(pool, { gender: 'man', age: '55+', tags: [] });
  assert.deepEqual(r.voices.map((v) => v.id), ['a']);
  assert.deepEqual(r.relaxed, ['geslacht']);
});
test('scriptJobState: idle, running, failed and stale running jobs', async () => {
  const { jobState, STALE_MS } = await import('../lib/scriptJobState.js');
  const now = Date.parse('2026-10-22T12:00:00.000Z');
  assert.equal(jobState('', now).status, 'idle');
  assert.equal(jobState('garbage', now).status, 'idle');
  assert.equal(jobState(JSON.stringify({ status: 'running', startedAt: new Date(now - 5000).toISOString() }), now).status, 'running');
  assert.equal(jobState(JSON.stringify({ status: 'running', startedAt: new Date(now - STALE_MS - 1000).toISOString() }), now).status, 'failed');
  assert.equal(jobState(JSON.stringify({ status: 'failed', message: 'x' }), now).message, 'x');
});
test('aiErrors: readable reasons without leaking provider output', async () => {
  const { describeAiError, isFatalAiError } = await import('../lib/aiErrors.js');
  assert.match(describeAiError('Claude', new Error('Anthropic API error 404: model x')), /model bestaat niet/);
  assert.match(describeAiError('Claude', new Error('Anthropic API error 401: secret')), /API-sleutel/);
  assert.ok(!/secret/.test(describeAiError('Claude', new Error('Anthropic API error 401: secret'))));
  assert.match(describeAiError('Claude', new Error('Request timed out after 40000ms')), /time-out/);
  assert.equal(isFatalAiError(new Error('Anthropic API error 429: x')), false);
  assert.equal(isFatalAiError(new Error('Anthropic API error 404: x')), true);
});

test('parseJsonArray: tolerant of empty, malformed and non-array values', () => {
  assert.deepEqual(parseJsonArray('[1,2]'), [1, 2]);
  assert.deepEqual(parseJsonArray(''), []);
  assert.deepEqual(parseJsonArray(null), []);
  assert.deepEqual(parseJsonArray(undefined), []);
  assert.deepEqual(parseJsonArray('{not json'), []);
  assert.deepEqual(parseJsonArray('{"a":1}'), []);
});
test('singleFlight: concurrent callers share one run', async () => {
  let runs = 0;
  const setup = singleFlight(async () => { runs += 1; await new Promise((r) => setTimeout(r, 20)); });
  await Promise.all([setup(), setup(), setup()]);
  await setup();
  assert.equal(runs, 1);
});
test('singleFlight: a failed run is retried by the next call', async () => {
  let runs = 0;
  const setup = singleFlight(async () => { runs += 1; if (runs === 1) throw new Error('boom'); });
  await assert.rejects(setup(), /boom/);
  await setup();
  await setup();
  assert.equal(runs, 2);
});
test('isUnseenBrief: new until a producer opened it after submission', () => {
  assert.equal(isUnseenBrief(null), false);
  assert.equal(isUnseenBrief({}), false);
  assert.equal(isUnseenBrief({ submittedAt: '2026-11-01T10:00:00Z' }), true);
  assert.equal(isUnseenBrief({ submittedAt: '2026-11-01T10:00:00Z', seenAt: '2026-11-01T11:00:00Z' }), false);
  assert.equal(isUnseenBrief({ submittedAt: '2026-11-02T10:00:00Z', seenAt: '2026-11-01T11:00:00Z' }), true);
});
test('isRealBrief: test briefs are not real', () => {
  assert.equal(isRealBrief({ id: 'a' }), true);
  assert.equal(isRealBrief({ id: 'a', isTest: false }), true);
  assert.equal(isRealBrief({ id: 'a', isTest: true }), false);
  assert.equal(isRealBrief(null), false);
});
test('slack: a test brief never pings, a real brief does', async () => {
  process.env.SLACK_WEBHOOK_URL = 'https://hooks.example.invalid/x';
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return { ok: true, status: 200, text: async () => 'ok' }; };
  try {
    const slack = await import('../lib/slack.js');
    const brief = { id: 'x', companyName: 'Jansen' };
    await slack.notifyNewBrief({ ...brief, isTest: true }, 'https://d', 3);
    await slack.notifyClientConfirmed({ ...brief, isTest: true }, 'https://d');
    await slack.notifyFeedback({ ...brief, isTest: true }, 'https://d');
    assert.equal(calls, 0);
    await slack.notifyFeedback(brief, 'https://d');
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.SLACK_WEBHOOK_URL;
  }
});
test('email status: problems stick, delivered does not undo a bounce', async () => {
  const { nextEmailStatus } = await import('../lib/emailStatus.js');
  assert.equal(nextEmailStatus('sent', 'email.delivered'), 'delivered');
  assert.equal(nextEmailStatus('delivered', 'email.delivery_delayed'), 'delivered');
  assert.equal(nextEmailStatus('sent', 'email.bounced'), 'bounced');
  assert.equal(nextEmailStatus('bounced', 'email.delivered'), 'bounced');
  assert.equal(nextEmailStatus('delivered', 'email.complained'), 'complained');
  assert.equal(nextEmailStatus('complained', 'email.bounced'), 'complained');
  assert.equal(nextEmailStatus('sent', 'email.opened'), 'sent');
});
test('webhook signature: valid, tampered, expired and missing secret', async () => {
  const { verifyWebhook } = await import('../lib/svix.js');
  const { createHmac } = await import('node:crypto');
  const secret = 'whsec_' + Buffer.from('geheim-geheim-geheim').toString('base64');
  const body = '{"type":"email.delivered"}';
  const now = 1800000000;
  const sign = (b, ts) => 'v1,' + createHmac('sha256', Buffer.from('geheim-geheim-geheim')).update('msg_1.' + ts + '.' + b).digest('base64');
  const good = { id: 'msg_1', timestamp: String(now), signature: 'v1,bogus ' + sign(body, now), body, secret, nowSeconds: now };
  assert.equal(verifyWebhook(good), true);
  assert.equal(verifyWebhook({ ...good, body: body + ' ' }), false);
  assert.equal(verifyWebhook({ ...good, nowSeconds: now + 3600 }), false);
  assert.equal(verifyWebhook({ ...good, secret: '' }), false);
});
test('proof hash: stable for the same content, changes when an answer changes', async () => {
  const { proofHash } = await import('../lib/proofHash.js');
  const a = { briefId: 'b1', kind: 'submitted', createdAt: '2026-11-06T10:00:00Z', sections: [{ title: 'T', items: [{ label: 'x', value: '1' }] }] };
  assert.equal(proofHash(a), proofHash(JSON.parse(JSON.stringify(a))));
  assert.notEqual(proofHash(a), proofHash({ ...a, sections: [{ title: 'T', items: [{ label: 'x', value: '2' }] }] }));
  assert.notEqual(proofHash(a), proofHash({ ...a, createdAt: '2026-11-06T10:00:01Z' }));
});
test('proof pdf text: unsupported characters never reach the built-in font', async () => {
  const { pdfText } = await import('../lib/pdfText.js');
  assert.equal(pdfText('30″ → “top” – € 😀'), '30" -> "top" - € ?');
  assert.equal(pdfText('café ë'), 'café ë');
});
test('variations: "no" means zero even when an old count is still stored', async () => {
  const { variationsCountOf, variationsSummaryLabel } = await import('../components/flowData.js');
  assert.equal(variationsCountOf({ needsVariations: false, variationsCount: '1' }), 0);
  assert.equal(variationsSummaryLabel({ needsVariations: false, variationsCount: '2' }), '');
  assert.equal(variationsCountOf({ needsVariations: true, variationsCount: '2' }), 2);
  assert.equal(variationsCountOf({ needsVariations: true, variationsCount: '' }), 1);
  assert.equal(variationsCountOf({ needsVariations: true }), 1);
  assert.equal(variationsCountOf(null), 0);
});

test('autoArchiveCutoff: a delivery is old enough after the grace period', () => {
  const now = new Date('2026-11-20T12:00:00.000Z');
  assert.equal(AUTO_ARCHIVE_DAYS, 7);
  assert.equal(autoArchiveCutoff(now), '2026-11-13T12:00:00.000Z');
  assert.ok('2026-11-13T11:59:00.000Z' < autoArchiveCutoff(now));
  assert.ok(!('2026-11-14T00:00:00.000Z' < autoArchiveCutoff(now)));
});

test('emailOutcomeMessage: says what happened to the mail', async () => {
  const { emailOutcomeMessage } = await import('../lib/slack.js');
  const brief = { companyName: 'Bakkerij Jansen' };
  const ok = emailOutcomeMessage(brief, { label: 'Scripts naar klant', to: ['a@b.nl'], ok: true, note: '2 scripts verstuurd, 1 niet verstuurd. De klant kan nu kiezen.' }, 'https://x.nl/dashboard');
  assert.match(ok, /Scripts naar klant verstuurd/);
  assert.match(ok, /Bakkerij Jansen\* → a@b.nl/);
  assert.match(ok, /1 niet verstuurd/);
  assert.match(ok, /Bekijk in dashboard/);
  const bad = emailOutcomeMessage(brief, { label: 'Definitieve levering', to: ['a@b.nl'], ok: false, reason: 'Resend API error 422' }, '');
  assert.match(bad, /NIET verstuurd/);
  assert.match(bad, /Reden: Resend API error 422/);
  assert.doesNotMatch(bad, /:outbox_tray:/);
});

test('v4 tags: only tags may be added to the script', async () => {
  const { onlyTagsAdded, stripTags, tagStats, buildTagPrompt } = await import('../lib/scriptTagsCore.js');
  const src = 'Bij Bakkerij Jansen is het brood vers. Nu twee voor één!';
  assert.ok(onlyTagsAdded(src, '[warmly] Bij Bakkerij Jansen is het brood vers. [excited] Nu twee voor één!'));
  assert.ok(onlyTagsAdded(src, 'Bij Bakkerij Jansen is het brood vers. [pause] Nu twee voor één!'));
  assert.ok(!onlyTagsAdded(src, '[warmly] Bij Bakkerij Jansen is het brood heel vers. Nu twee voor één!'));
  assert.ok(!onlyTagsAdded(src, '[warmly] Bij Bakkerij Jansen is het brood vers.'));
  assert.ok(!onlyTagsAdded(src, '[warmly Bij Bakkerij Jansen is het brood vers. Nu twee voor één!'));
  assert.ok(!onlyTagsAdded(src, ''));
  assert.equal(stripTags('[a] hoi [b, c] wereld').replace(/\s+/g, ' ').trim(), 'hoi wereld');
  assert.deepEqual(tagStats('[a] hoi [b] wereld [pause]'), { count: 3, trailing: true });
  assert.equal(tagStats('[a] hoi').trailing, false);
  const p = buildTagPrompt({ context: '- Bedrijf: X', scripts: [{ label: 'Hoofdscript', text: 'Hoi.' }], density: 'licht', instruction: 'rustiger' });
  assert.match(p, /LICHT/);
  assert.match(p, /rustiger/);
  assert.match(p, /ENGELS/);
});

// ---- Herinner klant (lib/reminders.js) ------------------------------------
import { reminderTargetOf, reminderState, lastReminderAt, REMINDER_COOLDOWN_MS } from '../lib/reminders.js';
{
  const test2 = (await import('node:test')).test;
  const assert2 = (await import('node:assert/strict')).default;
  const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
  const DAY = 86400000;
  test2('reminder: nobody to remind while TFA writes scripts', () => {
    assert2.equal(reminderTargetOf({ submittedAt: iso(DAY), contactEmail: 'a@b.nl' }), null);
  });
  test2('reminder: released scripts wait on the client', () => {
    const t = reminderTargetOf({ submittedAt: iso(9 * DAY), scriptsReleasedAt: iso(4 * DAY), contactEmail: 'a@b.nl' });
    assert2.equal(t.kind, 'script');
    assert2.equal(reminderState({ submittedAt: iso(9 * DAY), scriptsReleasedAt: iso(4 * DAY), contactEmail: 'a@b.nl' }).waitingDays, 4);
  });
  test2('reminder: review round without feedback or approval waits on the client', () => {
    const b = { submittedAt: iso(9 * DAY), finalizedAt: iso(5 * DAY), contactEmail: 'a@b.nl', reviewRounds: JSON.stringify([{ createdAt: iso(2 * DAY), feedback: [], approvedAt: null }]) };
    assert2.equal(reminderTargetOf(b).kind, 'review');
    const fb = { ...b, reviewRounds: JSON.stringify([{ createdAt: iso(2 * DAY), feedback: [{ text: 'x' }], approvedAt: null }]) };
    assert2.equal(reminderTargetOf(fb), null);
    const ap = { ...b, reviewRounds: JSON.stringify([{ createdAt: iso(2 * DAY), feedback: [], approvedAt: iso(DAY) }]) };
    assert2.equal(reminderTargetOf(ap), null);
  });
  test2('reminder: counter proposal, delivered, archived and test briefs', () => {
    assert2.equal(reminderTargetOf({ submittedAt: iso(DAY), finalizedAt: iso(DAY), scriptAuditStatus: 'counter', scriptAuditedAt: iso(DAY), contactEmail: 'a@b.nl' }).kind, 'counter');
    assert2.equal(reminderTargetOf({ submittedAt: iso(DAY), finalizedAt: iso(DAY), deliveredAt: iso(1), reviewRounds: JSON.stringify([{ createdAt: iso(DAY), feedback: [] }]) }), null);
    assert2.equal(reminderTargetOf({ submittedAt: iso(DAY), scriptsReleasedAt: iso(DAY), archivedAt: iso(1) }), null);
    assert2.equal(reminderTargetOf({ submittedAt: iso(DAY), scriptsReleasedAt: iso(DAY), isTest: true }), null);
  });
  test2('reminder: unsent draft only with an e-mail address', () => {
    assert2.equal(reminderTargetOf({ contactEmail: '' }), null);
    assert2.equal(reminderTargetOf({ contactEmail: 'a@b.nl', updatedAt: iso(DAY) }).kind, 'brief');
  });
  test2('reminder: 24 hour cooldown from the last reminder in the history', () => {
    const base = { submittedAt: iso(9 * DAY), scriptsReleasedAt: iso(4 * DAY), contactEmail: 'a@b.nl' };
    const recent = { ...base, eventLog: JSON.stringify([{ type: 'reminder', at: iso(3600000) }]) };
    assert2.equal(reminderState(recent).canSend, false);
    assert2.equal(reminderState(recent).tooSoon, true);
    const old = { ...base, eventLog: JSON.stringify([{ type: 'reminder', at: iso(REMINDER_COOLDOWN_MS + 60000) }]) };
    assert2.equal(reminderState(old).canSend, true);
    assert2.ok(lastReminderAt(old));
    assert2.equal(reminderState({ ...base, contactEmail: '' }).canSend, false);
  });
}

{
  const test3 = (await import('node:test')).test;
  const assert3 = (await import('node:assert/strict')).default;
  const iso3 = (msAgo) => new Date(Date.now() - msAgo).toISOString();
  const D = 86400000;
  test3('reminder: only reminders from the current wait count, and they are counted', () => {
    const b = { submittedAt: iso3(20 * D), finalizedAt: iso3(10 * D), contactEmail: 'a@b.nl',
      reviewRounds: JSON.stringify([{ createdAt: iso3(5 * D), feedback: [], approvedAt: null }]),
      eventLog: JSON.stringify([{ type: 'reminder', at: iso3(12 * D) }, { type: 'reminder', at: iso3(3 * D) }, { type: 'reminder', at: iso3(2 * D) }]) };
    const s = reminderState(b);
    assert3.equal(s.count, 2);
    assert3.equal(s.canSend, true);
  });
}

{
  const test4 = (await import('node:test')).test;
  const assert4 = (await import('node:assert/strict')).default;
  const { reminderVariant: rv, reminderTargetOf: rt } = await import('../lib/reminders.js');
  const h = (n, extra) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: 'v' + i, main: 'Tekst ' + i, ...(extra && extra[i] ? extra[i] : {}) })));
  test4('reminder wording: one script sent versus several', () => {
    assert4.equal(rv({ scriptHistory: h(3) }, 'script'), 'script');
    assert4.equal(rv({ scriptHistory: h(1) }, 'script'), 'script_single');
    // three drafts but only one switched on for the client
    assert4.equal(rv({ scriptHistory: h(3, [{}, { send: false }, { send: false }]) }, 'script'), 'script_single');
    assert4.equal(rv({ scriptHistory: h(1) }, 'review'), 'review');
    const t = rt({ submittedAt: '2026-11-01T00:00:00Z', scriptsReleasedAt: '2026-11-02T00:00:00Z', contactEmail: 'a@b.nl', scriptHistory: h(1) });
    assert4.equal(t.ask, 'het script te bekijken');
  });
}

{
  const test5 = (await import('node:test')).test;
  const assert5 = (await import('node:assert/strict')).default;
  const { nextStepOf, progressOf, wasReleasedBefore } = await import('../components/statusIndicators.js');
  test5('next step: key, tab and who for every stage', () => {
    assert5.equal(nextStepOf({}).key, 'waiting_brief');
    assert5.equal(nextStepOf({ submittedAt: 'x' }).key, 'review_scripts');
    assert5.equal(nextStepOf({ submittedAt: 'x' }).tab, 'script');
    assert5.equal(nextStepOf({ submittedAt: 'x', scriptsReleasedAt: 'y' }).who, 'client');
    assert5.equal(nextStepOf({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z', scriptAuditStatus: 'approved' }).key, 'start_production');
    assert5.equal(nextStepOf({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z', scriptAuditStatus: 'approved', productionStatus: 'approved' }).key, 'deliver');
    assert5.equal(nextStepOf({ deliveredAt: 'd' }).who, 'done');
  });
  test5('progress: done steps in order, first open step is "now"', () => {
    const p = progressOf({ submittedAt: '2026-12-01T10:00:00Z', scriptsReleasedAt: '2026-12-01T12:00:00Z', scriptHistory: JSON.stringify([{ id: 'a', main: 'x' }, { id: 'b', main: 'y' }]) });
    assert5.deepEqual(p.map((s) => s.state), ['done', 'done', 'now', 'todo', 'todo']);
    assert5.equal(p[1].sub, '2 voorstellen');
    assert5.equal(p[2].sub, 'Wacht op klant: scriptkeuze');
    assert5.equal(progressOf({ submittedAt: 'x', scriptsReleasedAt: 'y', finalizedAt: 'z', reviewApprovedAt: 'r', deliveredAt: 'd' }).every((s) => s.state === 'done'), true);
  });
  test5('released before: reads the event log', () => {
    assert5.equal(wasReleasedBefore({}), false);
    assert5.equal(wasReleasedBefore({ eventLog: JSON.stringify([{ type: 'draft_edited' }]) }), false);
    assert5.equal(wasReleasedBefore({ eventLog: JSON.stringify([{ type: 'released' }, { type: 'reopened' }]) }), true);
  });
}

import { withPersonalSeen, PER_PERSON_SEEN_FROM } from '../lib/seenState.js';
import { wantsCategory } from '../lib/pushTargets.js';
import { isUnseenBrief as _isUnseen } from '../lib/briefState.js';

test('personal seen: opening by one person does not clear it for another', () => {
  const b = { id: 'x', submittedAt: '2026-12-10T10:00:00.000Z', seenAt: null };
  const karim = withPersonalSeen([b], new Map([['x', '2026-12-10T11:00:00.000Z']]))[0];
  const marco = withPersonalSeen([b], new Map())[0];
  assert.equal(_isUnseen(karim), false);
  assert.equal(_isUnseen(marco), true);
});

test('personal seen: old shared marks still count as seen, new ones do not', () => {
  const old = { id: 'a', submittedAt: '2026-11-01T10:00:00.000Z', seenAt: '2026-11-02T10:00:00.000Z' };
  const fresh = { id: 'b', submittedAt: '2026-12-10T10:00:00.000Z', seenAt: '2026-12-10T10:05:00.000Z' };
  const out = withPersonalSeen([old, fresh], new Map());
  assert.equal(_isUnseen(out[0]), false);
  assert.equal(_isUnseen(out[1]), true);
  assert.ok(PER_PERSON_SEEN_FROM);
});

test('push categories are per device', () => {
  assert.equal(wantsCategory({ categories: 'check,other' }, 'other'), true);
  assert.equal(wantsCategory({ categories: 'check' }, 'other'), false);
  assert.equal(wantsCategory({ categories: '' }, 'check'), false);
});

import { targetWordCount as _twc, targetSyllables as _tsy, syllableCountOf as _syl, estimateSeconds as _est } from '../lib/spotLength.js';
import { lengthLevel as _lvl } from '../lib/lengthLevel.js';

test('spot length: 20 seconds holds 92 syllables (about 46 words), strictly', () => {
  assert.equal(_tsy(20), 92);
  assert.equal(_tsy(30), 138);
  assert.equal(_tsy(10), 46);
  assert.equal(_twc(20), 46);
  assert.equal(_lvl(_est(92), 20), 'ok');
  assert.equal(_lvl(_est(93), 20), 'long');
});

test('syllables: Dutch vowel groups, abbreviations, web addresses, brackets', () => {
  assert.equal(_syl('ja'), 1);
  assert.equal(_syl('vierhonderdvijftig'), 5);
  assert.equal(_syl('Roetgerink'), 3);
  assert.equal(_syl('PVT'), 3);                          // spelled out
  assert.equal(_syl('roetgerink.nl'), 3 + 1 + 2);        // naam punt nl
  assert.equal(_syl('[warm, fast] ja'), 1);              // tags are not spoken
  assert.equal(_syl(''), 0);
  // numbers are spoken as Dutch words, not counted digit by digit
  assert.equal(_syl('40.000'), 4);        // veertigduizend
  assert.equal(_syl('1784'), 7);          // zeventien vierentachtig (years are said in two halves)
  assert.equal(_syl('2026'), 6);          // twintig zesentwintig
  assert.equal(_syl('1900'), 5);          // negentienhonderd
  assert.ok(_syl('1250 euro') > _syl('1250') + _syl('euro')); // an amount is not read as a year
  assert.equal(_syl('100'), 2);
  // a long-word script counts heavier than a short-word script of equal word count
  assert.ok(_syl('installatiemogelijkheden verduurzamingsadvies') > _syl('ik wil nu een deal met jou'));
});

test('word count ignores anything between brackets (voice tags and notes)', async () => {
  const { wordCountOf, stripBracketed } = await import('../lib/spotLength.js');
  assert.equal(wordCountOf('[warm, confident] Een twee drie [fast] vier.'), 4);
  assert.equal(wordCountOf('Een (zachtjes) twee {pauze} drie <beat> vier'), 4);
  assert.equal(wordCountOf('[excited, fast]'), 0);
  assert.equal(wordCountOf('Een [twee\nregels] drie'), 2);
  assert.equal(wordCountOf('Een [niet gesloten twee drie'), 5); // a stray bracket hides nothing
  assert.equal(wordCountOf(''), 0);
  assert.equal(stripBracketed('a [b] c').replace(/\s+/g, ' '), 'a c');
});

test('attention count: unseen briefs plus scripts to check, once each, no tests or archive', async () => {
  const { attentionCount } = await import('../lib/attention.js');
  const mk = (o) => ({ status: 'todo', hoofdspotLength: '20', eventLog: '[]', ...o });
  const seen = '2026-12-02T00:00:00.000Z';
  const briefs = [
    mk({ id: 'a', submittedAt: '2026-12-01T10:00:00Z', seenAt: null }),                 // unseen AND to check: counts once
    mk({ id: 'b', submittedAt: '2026-12-01T10:00:00Z', seenAt: seen }),                  // seen but still to check: counts
    mk({ id: 'c', submittedAt: '2026-12-01T10:00:00Z', seenAt: seen, scriptsReleasedAt: '2026-12-02T01:00:00Z' }), // waiting on the client, seen: no
    mk({ id: 'd', submittedAt: '2026-12-01T10:00:00Z', seenAt: null, isTest: true }),    // test: no
    mk({ id: 'e', submittedAt: '2026-12-01T10:00:00Z', seenAt: null, archivedAt: '2026-12-03T00:00:00Z' }), // archived: no
  ];
  assert.equal(attentionCount(briefs), 2);
});

test('mail context: quoted body, links and the long-body fallback', async () => {
  const m = await import('../lib/mailContext.js');
  const items = [
    { id: 'b', group: 'r2', label: 'Map van 3 dec', at: '3 dec 14:20', text: 'Iets sneller\ngraag' },
    { id: 'a', group: 'r1', label: 'Map van 1 dec', at: '1 dec 09:10', text: 'Stem te zacht' },
  ];
  const body = m.buildMailBody(items, { firstName: 'Piet' });
  assert.ok(body.startsWith('Hoi Piet,'));
  assert.ok(body.includes('Map van 3 dec · 3 dec 14:20\n> Iets sneller\n> graag'));
  assert.ok(body.indexOf('Map van 3 dec') < body.indexOf('Map van 1 dec'));
  assert.ok(!m.buildMailBody([], {}).includes('Ter herinnering'));
  assert.deepEqual(m.presetIds(items, 'latest'), ['b']);
  assert.deepEqual(m.presetIds(items, 'latest_round'), ['b']);
  assert.deepEqual(m.presetIds(items, 'all'), ['b', 'a']);
  const short = m.buildMailLink('mailto', { to: 'p@x.nl', cc: 'q@x.nl', subject: 'Re: test', body });
  assert.ok(short.bodyIncluded && short.url.startsWith('mailto:p@x.nl?') && short.url.includes('cc=q%40x.nl'));
  const web = m.buildMailLink('web', { to: 'p@x.nl', subject: 'S', body: 'hoi' });
  assert.ok(web.url.startsWith('https://outlook.office.com/mail/deeplink/compose?to=p%40x.nl'));
  const long = m.buildMailLink('mailto', { to: 'p@x.nl', subject: 'S', body: 'x'.repeat(3000) });
  assert.equal(long.bodyIncluded, false);
  assert.ok(!long.url.includes('body='));
  const html = m.buildMailHtml(items, { firstName: 'Piet' });
  assert.ok(html.includes('<blockquote') && html.includes('Iets sneller<br>graag'));
});

test('extra voices: trims, dedupes, skips the main voice, caps the list', async () => {
  const { normalizeExtraVoices, MAX_EXTRA_VOICES } = await import('../lib/extraVoices.js');
  const out = normalizeExtraVoices([{ name: '  Sanne ' }, { name: 'sanne' }, { name: 'Daan', id: 'v1' }, { name: '' }, { name: 'Main' }, null], 'main');
  assert.deepEqual(out, [{ name: 'Sanne' }, { id: 'v1', name: 'Daan' }]);
  const many = normalizeExtraVoices(Array.from({ length: 30 }, (_, i) => ({ name: 'V' + i })));
  assert.equal(many.length, MAX_EXTRA_VOICES);
});

test('voices used on a brief: main plus extras, by name, no duplicates', async () => {
  const { voiceNamesOf } = await import('../lib/extraVoices.js');
  assert.deepEqual(voiceNamesOf({ selectedVoiceId: 'v1', selectedVoiceLabel: 'Sanne', extraVoices: JSON.stringify([{ name: 'Marloes' }, { id: 'x', name: 'sanne' }]) }), ['Sanne', 'Marloes']);
  assert.deepEqual(voiceNamesOf({ extraVoices: JSON.stringify([{ name: 'Daan' }]) }), ['Daan']);
  assert.deepEqual(voiceNamesOf({}), []);
});

// --- Company index (lib/companies.js)
import { normalizeCompanyName, websiteDomain, emailDomain, buildCompanies, filterCompanies } from '../lib/companies.js';

const cb = (o) => ({ id: 'x' + Math.random().toString(36).slice(2, 7), submittedAt: '2026-11-01T10:00:00Z', isTest: false, companyName: '', website: '', contactEmail: '', contactPerson: '', agencyName: '', selectedTracks: '[]', extraVoices: '[]', additionalContacts: '[]', ...o });

test('companies: names are cleaned (legal suffix, accents, case)', () => {
  assert.equal(normalizeCompanyName('Roetgerink B.V. '), 'roetgerink');
  assert.equal(normalizeCompanyName('  CAFÉ  de Zon '), 'cafe de zon');
  assert.equal(normalizeCompanyName('X'), '');
});
test('companies: website domains, socials and junk', () => {
  assert.equal(websiteDomain('https://www.Roetgerink.nl/aanbod?x=1'), 'roetgerink.nl');
  assert.equal(websiteDomain('roetgerink.nl'), 'roetgerink.nl');
  assert.equal(websiteDomain('shop.example.co.uk/x'), 'example.co.uk');
  assert.equal(websiteDomain('https://www.facebook.com/roetgerink'), '');
  assert.equal(websiteDomain('geen website'), '');
});
test('companies: free mail is not a business domain', () => {
  assert.equal(emailDomain('piet@gmail.com'), '');
  assert.equal(emailDomain('Piet@Roetgerink.nl'), 'roetgerink.nl');
});
test('companies: same website or same cleaned name joins briefs, different companies stay apart', () => {
  const list = buildCompanies([
    cb({ companyName: 'Roetgerink', website: 'https://www.roetgerink.nl' }),
    cb({ companyName: 'Roetgerink Enter B.V.', website: 'roetgerink.nl/aanbod', submittedAt: '2026-12-01T10:00:00Z' }),
    cb({ companyName: 'roetgerink', website: '' }),
    cb({ companyName: 'Beukenhorst Koffie', website: 'beukenhorst.nl' }),
  ]);
  assert.equal(list.length, 2);
  const r = list.find((c) => /roetgerink/i.test(c.name));
  assert.equal(r.spots, 3);
  assert.equal(r.name, 'Roetgerink Enter B.V.'); // newest name wins
  assert.ok(r.otherNames.length >= 1);
});
test('companies: an agency address does not merge different clients', () => {
  const list = buildCompanies([
    cb({ companyName: 'Bakkerij Jansen', contactEmail: 'anna@advision.nl', agencyName: 'Advision Media' }),
    cb({ companyName: 'Garage Smit', contactEmail: 'anna@advision.nl', agencyName: 'Advision Media' }),
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[0].similar.length, 1); // only suggested as "possibly the same"
});
test('companies: tests, drafts and nameless briefs are left out', () => {
  const list = buildCompanies([
    cb({ companyName: 'Echt', website: 'echt.nl' }),
    cb({ companyName: 'Test BV', isTest: true }),
    cb({ companyName: 'Concept', submittedAt: null }),
    cb({ companyName: '', website: '' }),
  ]);
  assert.equal(list.length, 1);
});
test('companies: voices (main + extra), music, delivered count and last voice', () => {
  const list = buildCompanies([
    cb({ companyName: 'Roetgerink', website: 'roetgerink.nl', submittedAt: '2026-10-01T10:00:00Z', selectedVoiceId: 'v1', selectedVoiceLabel: 'Sanne', deliveredAt: '2026-10-10T10:00:00Z', selectedTracks: JSON.stringify([{ id: 't1', title: 'Sunny', artist: 'A' }, { id: 't2', title: 'Blue' }]), usedTrackId: 't2' }),
    cb({ companyName: 'Roetgerink', website: 'roetgerink.nl', submittedAt: '2026-11-15T10:00:00Z', selectedVoiceId: 'v2', selectedVoiceLabel: 'Daan', extraVoices: JSON.stringify([{ name: 'Sanne' }]) }),
  ]);
  const c = list[0];
  assert.equal(c.spots, 2);
  assert.equal(c.delivered, 1);
  assert.equal(c.open, 1);
  assert.equal(c.lastVoice, 'Daan');
  assert.deepEqual(c.voices.map((v) => [v.name, v.count]), [['Daan', 1], ['Sanne', 2]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  assert.equal(c.music[0].title, 'Blue');
  assert.equal(c.briefs[0].extraVoices[0], 'Sanne');
});
test('companies: search finds by name, website, contact and agency, ignoring accents', () => {
  const list = buildCompanies([cb({ companyName: 'Café de Zon', website: 'cafedezon.nl', contactPerson: 'Piet Jansen', agencyName: 'Advision Media' })]);
  assert.equal(filterCompanies(list, 'cafe zon').length, 1);
  assert.equal(filterCompanies(list, 'jansen').length, 1);
  assert.equal(filterCompanies(list, 'advision').length, 1);
  assert.equal(filterCompanies(list, 'nope').length, 0);
});

// --- Review approved while a counter proposal is still open
import { nextStepOf as _nextStep, scriptIndicator as _scriptInd, productionIndicator as _prodInd } from '../components/statusIndicators.js';
import { attentionCount as _attention } from '../lib/attention.js';
const _briefCounter = { id: 'b1', submittedAt: '2026-11-20T10:00:00Z', scriptsReleasedAt: '2026-11-21T10:00:00Z', finalizedAt: '2026-11-22T10:00:00Z', scriptAuditStatus: 'counter', scriptCounterText: 'x', productionStatus: 'awaiting_review', deliveredAt: null };

test('counter open, client still has to react: we wait for the client', () => {
  assert.equal(_nextStep(_briefCounter).key, 'waiting_counter');
  assert.equal(_nextStep(_briefCounter).who, 'client');
});
test('counter open AND review approved: the approval is not hidden, we have to decide', () => {
  const b = { ..._briefCounter, productionStatus: 'approved', reviewApprovedAt: '2026-12-14T09:00:00Z' };
  const n = _nextStep(b);
  assert.equal(n.key, 'counter_vs_approved');
  assert.equal(n.who, 'us');
  assert.equal(n.tab, 'script');
  assert.equal(_scriptInd(b).label, 'Beslissen');
  assert.equal(_prodInd(b).label, 'Goedgekeurd');
});
test('counter closed after approval: ready to deliver again', () => {
  const b = { ..._briefCounter, productionStatus: 'approved', scriptAuditStatus: 'approved' };
  assert.equal(_nextStep(b).key, 'deliver');
});
test('the decision counts as needing attention (badge)', () => {
  const b = { ..._briefCounter, productionStatus: 'approved', seenAt: '2026-12-01T00:00:00Z' };
  assert.equal(_attention([b]), 1);
  assert.equal(_attention([{ ...b, scriptAuditStatus: 'approved' }]), 0); // "Leveren" is not a check item
});

test('messages: build, append, and unread state on both sides', async () => {
  const m = await import('../lib/messages.js');
  assert.equal(m.buildMessage({ from: 'tfa', text: '   ' }), null);
  const t0 = '2026-12-14T10:00:00.000Z';
  const a = m.buildMessage({ from: 'tfa', who: 'Marco', text: 'Kun je dit bevestigen?', topic: 'script', at: t0 });
  assert.equal(a.from, 'tfa');
  assert.equal(a.topic, 'script');
  assert.equal(m.buildMessage({ from: 'tfa', text: 'x', topic: 'onzin' }).topic, 'algemeen');
  // via only counts for messages from the client
  assert.equal(m.buildMessage({ from: 'tfa', text: 'x', via: 'e-mail' }).via, '');
  assert.equal(m.buildMessage({ from: 'klant', text: 'x', via: 'e-mail' }).via, 'e-mail');

  let brief = { messages: '[]', messagesClientSeenAt: null, messagesStaffReadAt: null };
  brief = { ...brief, messages: JSON.stringify(m.appendMessage(brief, a)) };
  assert.equal(m.clientUnreadMessages(brief).length, 1);
  assert.equal(m.staffUnreadMessages(brief).length, 0);
  brief.messagesClientSeenAt = '2026-12-14T11:00:00.000Z';
  assert.equal(m.clientUnreadMessages(brief).length, 0);

  const reply = m.buildMessage({ from: 'klant', text: 'Ja, graag korter.', at: '2026-12-14T12:00:00.000Z' });
  const logged = m.buildMessage({ from: 'klant', text: 'Per mail ontvangen', via: 'e-mail', at: '2026-12-14T12:30:00.000Z' });
  brief = { ...brief, messages: JSON.stringify(m.appendMessage({ messages: brief.messages }, reply)) };
  brief = { ...brief, messages: JSON.stringify(m.appendMessage(brief, logged)) };
  // feedback logged by staff on the client's behalf never counts as unread
  assert.equal(m.staffUnreadMessages(brief).length, 1);
  brief.messagesStaffReadAt = '2026-12-14T13:00:00.000Z';
  assert.equal(m.staffUnreadMessages(brief).length, 0);
  assert.deepEqual(m.clientFeedbackTexts(brief), ['Ja, graag korter.', 'Per mail ontvangen']);
  // cap
  let many = { messages: '[]' };
  for (let i = 0; i < m.MAX_MESSAGES + 5; i++) many = { messages: JSON.stringify(m.appendMessage(many, m.buildMessage({ from: 'klant', text: 'n' + i }))) };
  assert.equal(m.messagesOf(many).length, m.MAX_MESSAGES);
});

test('next step: an unread client message comes first and counts as attention', async () => {
  const { nextStepOf } = await import('../components/statusIndicators.js');
  const { attentionCount } = await import('../lib/attention.js');
  const base = { id: 'b1', submittedAt: '2026-12-01T10:00:00.000Z', scriptsReleasedAt: '2026-12-02T10:00:00.000Z', messagesStaffReadAt: null, seenBy: '{}' };
  const msg = JSON.stringify([{ id: 'm1', at: '2026-12-10T10:00:00.000Z', from: 'klant', who: 'Piet', text: 'Vraagje', topic: 'algemeen', via: '' }]);
  assert.equal(nextStepOf({ ...base, messages: '[]' }).key, 'waiting_script');
  const n = nextStepOf({ ...base, messages: msg });
  assert.equal(n.key, 'reply_client');
  assert.equal(n.who, 'us');
  assert.equal(n.tab, 'berichten');
  // once someone opened the thread the normal step is back
  assert.equal(nextStepOf({ ...base, messages: msg, messagesStaffReadAt: '2026-12-11T10:00:00.000Z' }).key, 'waiting_script');
  // logged-on-behalf feedback does not ask for a reply
  const logged = JSON.stringify([{ id: 'm2', at: '2026-12-10T10:00:00.000Z', from: 'klant', who: 'Piet', text: 'Per mail', topic: 'algemeen', via: 'e-mail' }]);
  assert.equal(nextStepOf({ ...base, messages: logged }).key, 'waiting_script');
  assert.equal(attentionCount([{ ...base, messages: msg, seenBy: '{"x":"y"}' }], ''), 1);
  // a delivered brief stays "Geleverd"
  assert.equal(nextStepOf({ ...base, deliveredAt: '2026-12-12T10:00:00.000Z', messages: msg }).key, 'delivered');
});

test('public brief: the client gets the messages but not the staff read marker', () => {
  const p = toPublicBrief({ id: 'b1', messages: '[{"id":"m1","text":"hoi"}]', messagesStaffReadAt: '2026-12-10T10:00:00.000Z', messagesClientSeenAt: null });
  assert.ok(!('messagesStaffReadAt' in p) || p.messagesStaffReadAt === undefined || p.messagesStaffReadAt === null);
});

test('script assist: the client feedback the AI gets to see, and the instruction built from it', async () => {
  const { clientScriptFeedback, buildAssistComment } = await import('../lib/scriptAssist.js');
  const msgs = JSON.stringify([
    { id: '1', at: '2026-12-10T10:00:00.000Z', from: 'tfa', who: 'Marco', text: 'Klopt de tagline?', topic: 'script', via: '' },
    { id: '2', at: '2026-12-10T11:00:00.000Z', from: 'klant', who: 'Piet', text: 'Graag iets korter.', topic: 'script', via: '' },
    { id: '3', at: '2026-12-10T12:00:00.000Z', from: 'klant', who: 'Piet', text: 'Muziek zachter.', topic: 'productie', via: '' },
    { id: '4', at: '2026-12-10T13:00:00.000Z', from: 'klant', who: 'Piet', text: 'Per telefoon: toon warmer.', topic: 'algemeen', via: 'telefoon' },
  ]);
  const items = clientScriptFeedback({ messages: msgs, scriptAuditReply: 'Past niet bij ons.', scriptAuditStatus: 'nofit', scriptAuditedAt: '2026-12-09T10:00:00.000Z' });
  assert.deepEqual(items.map((i) => i.text), ['Past niet bij ons.', 'Graag iets korter.', 'Per telefoon: toon warmer.']); // our own messages and production remarks stay out
  assert.match(items[0].label, /geen voorstel past/);
  assert.match(items[2].label, /via telefoon/);
  const c = buildAssistComment(items, 'tagline behouden');
  assert.match(c, /Graag iets korter/);
  assert.match(c, /Extra aanwijzing van TFA: tagline behouden/);
  assert.ok(c.length <= 1000);
  const long = buildAssistComment([{ text: 'x'.repeat(2000) }, { text: 'y'.repeat(2000) }, { text: 'z'.repeat(2000) }], '');
  assert.ok(long.length <= 1000);
  assert.deepEqual(clientScriptFeedback({ messages: '[]' }), []);
});

// ---- script rounds, locking, variations after the main check, voorstel, parts ----

test('script rounds: each "Dit moet anders" is a round, and the client page learns it without seeing the log', async () => {
  const { scriptRoundOf } = await import('../components/statusIndicators.js');
  const ev = (n) => JSON.stringify(Array.from({ length: n }).map(() => ({ type: 'no_fit' })).concat([{ type: 'released' }]));
  assert.equal(scriptRoundOf({ eventLog: '[]' }), 1);
  assert.equal(scriptRoundOf({ eventLog: ev(2) }), 3);
  const pub = toPublicBrief({ id: 'x', eventLog: ev(2), messages: '[]', scriptsReleasedAt: '2026-12-01' });
  assert.equal(pub.scriptChangeRounds, 2);
  assert.equal(pub.staffMessaged, false);
  assert.equal(pub.eventLog, '[]');
  const talked = toPublicBrief({ id: 'x', eventLog: '[]', messages: JSON.stringify([{ id: 'a', from: 'tfa', text: 'hoi' }]) });
  assert.equal(talked.staffMessaged, true);
});

test('script lock: staff notes and the suggestion stay hidden from the client until pushed', () => {
  const b = { id: 'x', scriptLockedAt: '2026-12-10T10:00:00Z', scriptLockedNote: 'telefoon met Jan', suggestedVoices: '["v1"]', suggestionNote: 'Sanne past', suggestionPushedAt: '' };
  const hidden = toPublicBrief(b);
  assert.equal(hidden.scriptLockedAt, '2026-12-10T10:00:00Z');
  assert.equal(hidden.scriptLockedNote, '');
  assert.equal(hidden.suggestedVoices, '[]');
  assert.equal(hidden.suggestionNote, '');
  const shown = toPublicBrief({ ...b, suggestionPushedAt: '2026-12-11T09:00:00Z' });
  assert.equal(shown.suggestedVoices, '["v1"]');
  assert.equal(shown.suggestionNote, 'Sanne past');
});

test('script lock: a locked script reads as set and waits for the voice and music of the client; opening it again clears that', async () => {
  const { scriptIndicator, nextStepOf } = await import('../components/statusIndicators.js');
  const base = { submittedAt: '2026-12-01', scriptsReleasedAt: '2026-12-02', scriptApproved: false, eventLog: '[]', scriptAuditStatus: '' };
  assert.equal(scriptIndicator(base).label, 'Klant kiest');
  const locked = { ...base, scriptApproved: true, scriptLockedAt: '2026-12-03T10:00:00Z' };
  assert.equal(scriptIndicator(locked).label, 'Vastgezet');
  assert.equal(nextStepOf(locked).key, 'waiting_voice');
  assert.equal(scriptIndicator({ ...locked, scriptLockedAt: '', scriptApproved: false }).label, 'Klant kiest');
  // once the client confirmed everything the lock no longer changes the status
  assert.equal(scriptIndicator({ ...locked, finalizedAt: '2026-12-04' }).label, 'Akkoord');
});

test('variations gate: only proposals that go out need variations, and a changed main is flagged', async () => {
  const { variationsGate, variationsRequired, hasVariations } = await import('../lib/variationsGate.js');
  const brief = { needsVariations: true, variationCount: 2, variationsMainSnapshot: '' };
  const none = { needsVariations: false };
  assert.equal(variationsRequired(none), false);
  assert.equal(variationsGate(none, [{ id: 'a', main: 'x' }]).missing.length, 0);
  assert.equal(variationsRequired(brief), true);
  const count = variationsGate(brief, []).count;
  assert.ok(count >= 1);
  const full = Array.from({ length: count }).map((_, i) => 'variatie ' + (i + 1));
  const hist = [
    { id: 'a', main: 'Tekst A', variations: [] },
    { id: 'b', main: 'Tekst B', variations: full },
    { id: 'c', main: 'Tekst C', variations: [], send: false },
    { id: 'd', main: 'Tekst D', variation: 'oude enkele variatie', variations: [] },
  ];
  const gate = variationsGate(brief, hist);
  assert.deepEqual(gate.missing, count > 1 ? ['a', 'd'] : ['a']);
  assert.equal(hasVariations(hist[1], count), true);
  const stale = variationsGate({ ...brief, variationsMainSnapshot: JSON.stringify({ b: 'Een eerdere hoofdtekst' }) }, [hist[1]]);
  assert.deepEqual(stale.stale, ['b']);
  const fresh = variationsGate({ ...brief, variationsMainSnapshot: JSON.stringify({ b: 'Tekst B' }) }, [hist[1]]);
  assert.deepEqual(fresh.stale, []);
});

test('extra voices: part and music are kept, the same voice may serve two parts', async () => {
  const { normalizeExtraVoices, extraVoiceLines, voiceNamesOf } = await import('../lib/extraVoices.js');
  const out = normalizeExtraVoices([
    { name: 'Marloes', part: 'Variatie 2', music: 'Sunny Side' },
    { name: 'marloes', part: 'Variatie 1' },
    { name: 'Marloes', part: 'Variatie 2' },
    { name: 'Daan' },
    { name: 'Sanne' },
  ], 'Sanne');
  assert.equal(out.length, 3);
  assert.deepEqual(extraVoiceLines({ extraVoices: JSON.stringify(out) }), ['Marloes (Variatie 2, muziek: Sunny Side)', 'marloes (Variatie 1)', 'Daan']);
  // the reports still count each voice once, by name
  const names = voiceNamesOf({ selectedVoiceId: 'v', selectedVoiceLabel: 'Sanne', extraVoices: JSON.stringify(out) });
  assert.deepEqual(names, ['Sanne', 'Marloes', 'Daan']);
});

test('suggestion: picks are capped, links must be https, the client only sees it once pushed', async () => {
  const { suggestionOf, cleanDemoLink, MAX_SUGGESTED } = await import('../lib/suggestion.js');
  assert.equal(MAX_SUGGESTED, 3);
  assert.deepEqual(suggestionOf({ suggestedVoices: '["a","b","c","d"]' }).voices, ['a', 'b', 'c']);
  assert.deepEqual(suggestionOf({ suggestedVoices: 'kapot' }).voices, []);
  assert.equal(cleanDemoLink('https://f.io/abc'), 'https://f.io/abc');
  assert.equal(cleanDemoLink(''), '');
  assert.equal(cleanDemoLink('javascript:alert(1)'), null);
  assert.equal(cleanDemoLink('http://f.io/abc'), null);
});


test('variations after the client chose: phases, status line and what the client may see', async () => {
  const { variationsPhaseOf, variationsHiddenFromClient, chosenEntryOf } = await import('../lib/variationsFlow.js');
  const { nextStepOf } = await import('../components/statusIndicators.js');
  const { toPublicBrief } = await import('../lib/publicBrief.js');
  const base = { needsVariations: true, variationDetail: JSON.stringify([{ type: 'actie', text: 'a' }, { type: 'actie', text: 'b' }]), submittedAt: '2026-12-01', scriptsReleasedAt: '2026-12-02', variationsAfterChoice: '1', scriptGeneratedAt: 'T1',
    scriptHistory: JSON.stringify([{ id: 'v1', main: 'Hoofd een', createdAt: 'T0' }, { id: 'v2', main: 'Hoofd twee', createdAt: 'T1' }]) };
  const phase = (o) => variationsPhaseOf({ ...base, ...o });
  assert.equal(phase({ needsVariations: false }), 'none');
  assert.equal(phase({ scriptsReleasedAt: null }), 'drafting');
  assert.equal(phase({ variationsAfterChoice: '' }), 'legacy');
  assert.equal(phase({}), 'choosing');
  assert.equal(chosenEntryOf({ ...base }).id, 'v2');
  assert.equal(phase({ scriptApproved: true }), 'make');
  const withVars = JSON.stringify([{ id: 'v2', main: 'Hoofd twee', createdAt: 'T1', variations: ['A', 'B'] }]);
  assert.equal(phase({ scriptApproved: true, scriptHistory: withVars }), 'review');
  assert.equal(phase({ scriptApproved: true, scriptHistory: withVars, variationsReleasedAt: '2026-12-03' }), 'released');
  assert.equal(variationsHiddenFromClient({ ...base, scriptApproved: true }), true);
  // status line: it is our task while the client waits on us
  assert.equal(nextStepOf({ ...base, scriptApproved: true }).key, 'variations_make');
  assert.equal(nextStepOf({ ...base, scriptApproved: true, scriptHistory: withVars }).key, 'variations_review');
  assert.equal(nextStepOf({ ...base }).key, 'waiting_script');
  // the client never gets variation text before they are released
  const pub = toPublicBrief({ ...base, scriptApproved: true, scriptHistory: withVars, generatedVarScript: 'A', variationScripts: JSON.stringify(['A', 'B']) });
  assert.equal(pub.variationScripts, '[]');
  assert.equal(pub.generatedVarScript, '');
  assert.deepEqual(JSON.parse(pub.scriptHistory)[0].variations, []);
  assert.equal(pub.variationsPhase, 'review');
  assert.equal(pub.variationsAfterChoice, '');
  const out = toPublicBrief({ ...base, scriptApproved: true, scriptHistory: withVars, variationsReleasedAt: '2026-12-03', generatedVarScript: 'A', variationScripts: JSON.stringify(['A', 'B']) });
  assert.equal(JSON.parse(out.variationScripts).length, 2);
});

import { counterDraftOf as _cdOf, feedbackKeyOf as _fkOf } from '../lib/counterDraftState.js';
test('counter draft: current only while the feedback and script are unchanged', () => {
  const brief = { generatedScript: 'Hoofdtekst.', editedScript: null, scriptAuditReply: 'Korter graag', scriptAuditStatus: 'nofit', messages: '[]' };
  assert.equal(_cdOf(brief), null);
  const key = _fkOf(brief);
  const withDraft = { ...brief, counterDraft: JSON.stringify({ status: 'ready', text: 'Kort.', key, at: '2026-12-18T10:00:00Z' }) };
  const d = _cdOf(withDraft);
  assert.equal(d.status, 'ready');
  assert.equal(d.text, 'Kort.');
  assert.equal(d.current, true);
  // newer feedback makes the draft stale
  assert.equal(_cdOf({ ...withDraft, scriptAuditReply: 'Toch iets anders' }).current, false);
  // so does a change to the main script
  assert.equal(_cdOf({ ...withDraft, editedScript: 'Nieuwe tekst.' }).current, false);
  // broken JSON is ignored
  assert.equal(_cdOf({ ...brief, counterDraft: '{nope' }), null);
});
