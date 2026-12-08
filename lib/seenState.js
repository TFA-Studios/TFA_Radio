// "New" is personal: a brief counts as unseen for you until YOU have opened
// it, whatever the others did. Opening a brief writes a row for that person
// (see markSeenBy in lib/db.js).
//
// Briefs opened before this existed only have the old shared mark (seenAt).
// That mark still counts as "seen" for everybody, but only for opens before
// the cut-over below, so nothing that was already handled shows up as new again.
export const PER_PERSON_SEEN_FROM = '2026-12-09T00:00:00.000Z';

// Returns the briefs with seenAt replaced by this person's own mark.
export function withPersonalSeen(briefs, seenMap) {
  return (briefs || []).map((b) => {
    const own = seenMap && seenMap.get(b.id);
    const legacy = b.seenAt && b.seenAt < PER_PERSON_SEEN_FROM ? b.seenAt : null;
    return { ...b, seenAt: own || legacy || null };
  });
}

// The key a person is stored under.
export function seenKeyOf(viewer) {
  return (viewer && viewer.email) || 'local';
}
