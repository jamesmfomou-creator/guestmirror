import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { currentIdentity } from "@/lib/access/session";
import { listGrantsByEmail } from "@/lib/access/accessStore";
import { isConciergerieGrantUsable } from "@/lib/access/entitlements";
import { PRICING_VERSION, priceIdFor, stripeModeOf } from "@/lib/plans";
import { b2bMode } from "@/lib/b2b/access";
import { PRO_LAUNCH_ID, proSalesOpen } from "@/lib/proOffer";

// GuestMirror Pro subscription checkout (34,90 €/mois), from an ACCOUNT, not
// from a report: the professional is logged in (/pro: e-mail + 6-digit code),
// the subscription is created for that address, and the rights are opened by
// the signed webhook only (lib/stripe/webhookHandlers.ts, Conciergerie grant:
// 20 analyses per paid month). Nothing is granted here.
//
// Refused unless Pro sales are open AND the B2B space is open to every
// subscriber (B2B_MODE=all): never take money for a space that is not live.

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export async function POST() {
  if (!proSalesOpen() || b2bMode() !== "all") {
    return json({ error: "GuestMirror Pro n'est pas encore disponible.", code: "pro_not_open" }, 403);
  }
  const identity = await currentIdentity();
  // A full session only (proved e-mail), never a checkout-scoped one.
  if (!identity || identity.scopeCheckoutSessionId !== null) {
    return json({ error: "Connecte-toi pour choisir GuestMirror Pro.", code: "login_required" }, 401);
  }
  const email = identity.email;
  const grants = await listGrantsByEmail(email);
  if (grants.some((g) => isConciergerieGrantUsable(g, Date.now()))) {
    // Already subscribed: straight to the professional space, never a second subscription.
    return json({ url: "/espace/logements" });
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return json({ error: "Paiement indisponible sur cet environnement.", code: "stripe_unavailable" }, 503);
  const priceId = priceIdFor("conciergerie", stripeModeOf(secretKey));
  if (!priceId) return json({ error: "Cette offre n'est pas disponible pour le moment." }, 503);

  const metadata = {
    app: "guestmirror",
    offer: "conciergerie",
    product: "guestmirror_pro",
    launch: PRO_LAUNCH_ID,
    price_id: priceId,
    pricing_version: PRICING_VERSION,
  };
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: email,
      client_reference_id: `pro:${email}`.slice(0, 200),
      success_url: `${SITE_URL}/espace/logements?pro=welcome`,
      cancel_url: `${SITE_URL}/pro?canceled=1`,
      metadata,
      subscription_data: { metadata },
    });
    return json({ url: session.url });
  } catch (err) {
    console.error("[pro-checkout] session creation failed:", err instanceof Error ? err.message : err);
    return json({ error: "Le paiement n'a pas pu être initié. Merci de réessayer." }, 502);
  }
}
