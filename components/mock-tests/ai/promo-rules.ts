// When the "AI tutor" popover may appear. It is temporary: after PROMO_UNTIL it
// never shows, and removing it later is this folder's two files and one line in
// app/layout.tsx.

export const PROMO_DELAY_MS = 60_000;
/** Last day it shows, India time. */
export const PROMO_UNTIL = '2027-01-31';

// Never over a running test or a typing exam, or on sign-in and admin pages.
const QUIET = [
  /^\/mock-tests\/timed-demo/,
  /^\/mock-tests\/[^/]+\/[^/]+/,
  /^\/typing/,
  /^\/sign-in/,
  /^\/admin/,
];

export function promoAllowed(pathname: string, now = Date.now()) {
  return (
    now <= Date.parse(`${PROMO_UNTIL}T23:59:59+05:30`) &&
    !QUIET.some((path) => path.test(pathname))
  );
}
