// What needs one person's attention, as a number: briefs they have not opened
// yet (personal, see lib/seenState.js) plus briefs waiting for a script check
// (the Nakijken table). One definition for the dashboard, the installed app's
// badge on every page, and the badge sent along with push notifications.
import { nextStepOf } from '../components/statusIndicators.js';
import { isUnseenBrief } from './briefState.js';

const CHECK_KEYS = ['review_scripts', 'check_script', 'new_script', 'counter_vs_approved', 'reply_client', 'variations_make', 'variations_review'];

// briefs must already carry this person's own seenAt (withPersonalSeen).
export function attentionCount(briefs) {
  let n = 0;
  for (const b of briefs || []) {
    if (!b || b.archivedAt || b.isTest) continue;
    const step = nextStepOf(b);
    if ((step.who === 'us' && CHECK_KEYS.includes(step.key)) || isUnseenBrief(b)) n++;
  }
  return n;
}
