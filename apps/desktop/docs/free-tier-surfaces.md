# Free tier surfaces: Billing, statusbar chip, onboarding ready screen

Long form of the free-tier rule in `apps/desktop/src/AGENTS.md`: which store mirrors the backend
status, how the billing view branches, and the copy that is not allowed in user-facing text.

`$freeTierStatus` mirrors `free_tier.status` (pull; refreshed with the status snapshot and after a
sign-in). `deriveBillingView` branches on `billing.free_tier_account` BEFORE `logged_in` (status
`free_tier`: notice + one Sign in, Plan/Model/Connectors summary, no payment or usage rows); the
`logged_out` notice's Sign in opens the same dialog, never a portal link (a link writes no
credential). The sign-in dialog is a single claimed owner (first mount wins, like the real-profile
consent prompt) and its states map 1:1 to the poll route's `status` + `reason`. Copy is the ruled
free-tier copy: never "guest", "anonymous" or "claim" in user-facing text.

Full detail: `apps/desktop/docs/free-tier-surfaces-billing-statusbar-chip-onboarding-ready-screen.md`.
