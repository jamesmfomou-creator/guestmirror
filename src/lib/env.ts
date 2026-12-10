export const DEMO_MODE = process.env.DEMO_MODE === "true" || !process.env.ANTHROPIC_API_KEY;

export const SUPABASE_CONFIGURED = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Stripe: only STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are read. Prices
// come from lib/plans.ts (pricing v2); the former STRIPE_PRICE_* variables
// are no longer used and can stay set without effect.

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

// Preproduction switch (guestmirror-staging): EMAIL_DELIVERY_DISABLED=1 keeps
// RESEND_API_KEY in place but no email can leave -- every sender goes
// through lib/email.ts, which checks EMAIL_CONFIGURED. Never set in production.
export const EMAIL_DELIVERY_DISABLED = process.env.EMAIL_DELIVERY_DISABLED === "1";
export const EMAIL_CONFIGURED = Boolean(process.env.RESEND_API_KEY) && !EMAIL_DELIVERY_DISABLED;
// Staging only: with no email leaving (EMAIL_DELIVERY_DISABLED=1), verification
// codes are returned to the browser and pre-filled, so the owner can walk the
// whole customer journey (Mon espace, rights, Pro signup). Needs BOTH switches;
// production sets neither.
export const STAGING_SHOW_ACCESS_CODES =
  EMAIL_DELIVERY_DISABLED && process.env.STAGING_SHOW_ACCESS_CODES === "1";
