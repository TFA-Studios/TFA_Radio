// How a script's estimated reading time compares to the booked spot length.
// Strict: there is no tolerance. A script either fits the spot or it does not.
//   ok    fits (20" spot: up to 92 syllables)
//   long  too long: flagged in red for the client and for the team. Nothing is
//         blocked: the client can always continue and TFA checks the length.
export function lengthLevel(seconds, target) {
  return seconds > target + 1e-6 ? 'long' : 'ok';
}
