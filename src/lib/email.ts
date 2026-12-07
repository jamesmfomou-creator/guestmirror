import { EMAIL_CONFIGURED, EMAIL_DELIVERY_DISABLED, SITE_URL } from "@/lib/env";
import { BRAND_NAME } from "@/lib/brand";

/**
 * Transactional email via Resend's HTTP API (plain fetch, no SDK -- one
 * call site, not worth a dependency). Added after a support case where a
 * customer paid but had no way to find her report again besides keeping
 * the browser tab open: this sends the direct link the moment the
 * backend confirms a real unlock (webhook-driven, never a client
 * redirect), so it can't fire without a genuine payment.
 *
 * No-ops safely if RESEND_API_KEY isn't set -- must never block or
 * break payment/unlock handling, which is why every call site wraps
 * this in its own try/catch on top.
 */

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "GuestMirror <onboarding@resend.dev>";

async function sendEmail(params: { to: string; subject: string; html: string; idempotencyKey?: string }): Promise<void> {
  if (!EMAIL_CONFIGURED) {
    if (EMAIL_DELIVERY_DISABLED) console.log(`[email] delivery disabled (EMAIL_DELIVERY_DISABLED=1), not sent: ${params.subject.slice(0, 60)}`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
      // Only B2B notifications pass one (Resend drops a repeat of the same key).
      ...(params.idempotencyKey ? { "Idempotency-Key": params.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: params.to,
      subject: params.subject,
      html: params.html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API error ${res.status}: ${body}`);
  }
}

/**
 * One-off feedback request to users who completed an analysis but never
 * paid (see scripts/send-feedback-campaign.ts) -- deliberately plain,
 * no button, no branding-heavy layout, no link: the sole purpose is a
 * reply with feedback, not a click.
 */
export async function sendFeedbackRequestEmail(params: { to: string }): Promise<void> {
  await sendEmail({
    to: params.to,
    subject: "Ton avis sur GuestMirror",
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17; font-size: 15px; line-height: 1.6;">
        <p>Bonjour,</p>
        <p>Merci d'avoir testé GuestMirror 🙏</p>
        <p>Je suis en train d'améliorer l'outil et j'aimerais beaucoup avoir ton retour.</p>
        <p>Qu'est-ce que tu as aimé ?<br>Et s'il y avait une chose à améliorer ou à ajouter, ce serait quoi ?</p>
        <p>Même quelques mots me suffisent.</p>
        <p>Merci beaucoup,<br>James<br>${BRAND_NAME}</p>
      </div>
    `,
  });
}

/**
 * Follow-up to sendFeedbackRequestEmail for anyone who hasn't replied to
 * the first request (see scripts/send-feedback-campaign-reminder.ts) --
 * shorter, acknowledges it's a reminder, same plain/no-button spirit.
 */
export async function sendFeedbackReminderEmail(params: { to: string }): Promise<void> {
  await sendEmail({
    to: params.to,
    subject: "Petit rappel — ton avis sur GuestMirror",
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17; font-size: 15px; line-height: 1.6;">
        <p>Bonjour,</p>
        <p>Je me permets de revenir vers toi — je n'ai pas eu de retour de ta part et ton avis compte vraiment pour moi.</p>
        <p>Qu'est-ce qui t'a plu dans GuestMirror ? Et si tu changeais une seule chose, ce serait quoi ?</p>
        <p>Même deux mots suffisent 🙏</p>
        <p>Merci beaucoup,<br>James<br>${BRAND_NAME}</p>
      </div>
    `,
  });
}

/**
 * 6-digit code proving the visitor reads this mailbox, before a subscription
 * or lifetime right attached to it can be used (lib/access/session.ts).
 * Unlike the other helpers, a failure here is reported to the caller: the
 * visitor is waiting for this email.
 */
export async function sendAccessCodeEmail(params: { to: string; code: string }): Promise<void> {
  if (!EMAIL_CONFIGURED) return;
  await sendEmail({
    to: params.to,
    subject: `Ton code ${BRAND_NAME} : ${params.code}`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17;">
        <h1 style="font-size: 20px;">Ton code de vérification</h1>
        <p>Saisis ce code sur ${BRAND_NAME} pour utiliser ton abonnement ou ton accès à vie :</p>
        <p style="font-size: 32px; font-weight: 700; letter-spacing: 6px; margin: 24px 0;">${params.code}</p>
        <p style="font-size: 13px; color: #6f6a62;">Il est valable 10 minutes. Si tu n'as rien demandé, ignore simplement cet e-mail.</p>
        <p style="font-size: 13px; color: #6f6a62;">— L'équipe ${BRAND_NAME}</p>
      </div>
    `,
  });
}

/** The link to an already unlocked report, sent to its owner on request (never shown on screen). */
export async function sendExistingReportEmail(params: { to: string; analysisId: string }): Promise<void> {
  const url = `${SITE_URL}/result/${params.analysisId}`;
  await sendEmail({
    to: params.to,
    subject: `Ton rapport ${BRAND_NAME}`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17;">
        <h1 style="font-size: 20px;">Voici le lien de ton rapport</h1>
        <p>Tu as demandé à retrouver ton rapport ${BRAND_NAME} déjà débloqué.</p>
        <p style="margin: 24px 0;">
          <a href="${url}" style="background: #d9673f; color: #fff; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 600; display: inline-block;">
            Voir mon rapport
          </a>
        </p>
        <p style="font-size: 13px; color: #6f6a62;">Si tu n'as rien demandé, ignore simplement cet e-mail.</p>
      </div>
    `,
  });
}

export async function sendUnlockEmail(params: {
  to: string;
  analysisId: string;
}): Promise<void> {
  const url = `${SITE_URL}/result/${params.analysisId}?unlocked=1`;
  await sendEmail({
    to: params.to,
    subject: `Ton ${BRAND_NAME} complet est prêt`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17;">
        <h1 style="font-size: 20px;">Ton analyse complète est prête ✅</h1>
        <p>Merci pour ton paiement. Tu peux dès maintenant consulter toutes tes recommandations : photo à mettre en avant, ordre optimisé, titres, description, actions prioritaires.</p>
        <p style="margin: 24px 0;">
          <a href="${url}" style="background: #d9673f; color: #fff; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 600; display: inline-block;">
            Voir mon analyse complète
          </a>
        </p>
        <p style="font-size: 13px; color: #6f6a62;">Garde ce lien précieusement, c'est le tien : ${url}</p>
        <p style="font-size: 13px; color: #6f6a62;">— L'équipe ${BRAND_NAME}</p>
      </div>
    `,
  });
}

/**
 * Sent once when a Conciergerie subscription or a lifetime access is
 * confirmed by Stripe (webhook, never the success page). Explains how to log
 * in to Mon espace. The one-time report email (sendUnlockEmail) is unchanged.
 */
export async function sendSpaceReadyEmail(params: { to: string; offer: "lifetime" | "conciergerie" }): Promise<void> {
  if (!EMAIL_CONFIGURED) return;
  // GuestMirror Pro (the Conciergerie grant) lands on the professional space.
  const url = params.offer === "lifetime" ? `${SITE_URL}/espace` : `${SITE_URL}/espace/logements`;
  const offer =
    params.offer === "lifetime"
      ? "<strong>Accès à vie</strong> : tes analyses sont illimitées, chaque rapport de ton adresse s'affiche en entier."
      : "<strong>GuestMirror Pro</strong> : 20 analyses par mois (renouvelées à chaque échéance, non cumulables), tes logements, les analyses groupées et l'export PDF. Sans engagement : tu résilies quand tu veux depuis Mon espace.";
  await sendEmail({
    to: params.to,
    subject: `Ton espace ${BRAND_NAME} est prêt`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; color: #1c1a17;">
        <h1 style="font-size: 20px;">Ton espace ${BRAND_NAME} est prêt</h1>
        <p>Merci ! Ton offre est activée — ${offer}</p>
        <p>Dans ton espace, tu retrouves toutes tes analyses, ton offre, et tu lances de nouvelles analyses avec tes droits.</p>
        <p style="margin: 24px 0;">
          <a href="${url}" style="background: #d9673f; color: #fff; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 600; display: inline-block;">
            ${params.offer === "lifetime" ? "Accéder à mon espace" : "Ouvrir mon espace professionnel"}
          </a>
        </p>
        <p><strong>Pour te connecter :</strong> saisis cette adresse (${params.to}) sur ${url}, puis le code à 6 chiffres que tu reçois par e-mail. Aucun mot de passe à créer. Utilise aussi cette adresse pour tes nouvelles analyses.</p>
        <p style="font-size: 13px; color: #6f6a62;">Une question ? Réponds simplement à cet e-mail.</p>
        <p style="font-size: 13px; color: #6f6a62;">— L'équipe ${BRAND_NAME}</p>
      </div>
    `,
  });
}

/** B2B notifications (lib/b2b/notify.ts) reuse the same sender. */
export { sendEmail as sendTransactionalEmail };

/** B2B AI budget alert (lib/b2b/budgetAlert.ts), to the owner only (B2B_ALERT_EMAIL). */
export async function sendBudgetAlertEmail(p: { to: string; threshold: number; spentUsd: number; capUsd: number; since: Date }): Promise<void> {
  const full = p.threshold >= 1;
  await sendEmail({
    to: p.to,
    subject: full ? "GuestMirror Pro — budget IA atteint, analyses suspendues" : `GuestMirror Pro — ${Math.round(p.threshold * 100)} % du budget IA utilisé`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 520px; margin: 0 auto; color: #1c1a17;">
        <p><strong>${p.spentUsd.toFixed(2)} $</strong> utilisés sur <strong>${p.capUsd} $</strong> (budget IA B2B depuis le ${p.since.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}).</p>
        <p>${
          full
            ? "Les nouvelles analyses Pro sont suspendues : elles s'arrêtent sans consommer de crédit et les clients peuvent relancer plus tard. Les analyses B2C ne sont pas concernées."
            : "Pense à relever AI_BUDGET_USD (Vercel, puis redéploiement) si l'activité continue à ce rythme. Les analyses B2C ne sont pas concernées."
        }</p>
      </div>
    `,
  });
}
