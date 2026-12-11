// Who counts as the owner? Pure rule, no Next.js or Clerk imports, so it can be
// unit-tested. Used by the guards in lib/access.js for sections that only the
// owner may see (for now: the partner newsletters).
//
// The owner list comes from the OWNER_EMAILS env var (comma separated). It
// fails closed: no list means nobody gets in.

export function parseOwnerEmails(raw) {
  return String(raw || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function isOwnerViewer(viewer, { ownerEmails, clerkConfigured, production }) {
  if (!viewer || viewer.role !== 'staff') return false;
  // Without Clerk there is no identity to check: allow local development only.
  if (!clerkConfigured) return !production;
  const owners = parseOwnerEmails(ownerEmails);
  // Only verified addresses count, never one somebody merely typed in.
  return (viewer.verified || []).some((e) => owners.includes(String(e).toLowerCase()));
}
