# Landing transform_v1 (branch landing-transform-v1, 2026-12-12)

## Flag

- `LANDING_EXPERIENCE=transform_v1` serves the transformation landing, but only when `RESULT_EXPERIENCE=transformation_v1` is also set (lib/landingExperience.ts). The landing promises that result page.
- Otherwise the current landing (`results_v1`) is served, pixel-identical.
- Every client event of the session carries `landing_version` (sessionStorage `gm_landing_version`, set before `landing_view`).
- Compare by `landing_version`. Deploy after the paywall test (14/12 16:01 Paris) so that its data is not mixed.

## Hero

- Badge "L'assistant IA des hôtes Airbnb".
- H1 "Transforme ton annonce Airbnb pour attirer **plus de voyageurs.**", with the owner's subtitle.
- CTA "Transformer mon annonce" (HeroForm `ctaLabel`; same flow and the same events).
- Reassurance line: Gratuit pour commencer, Transformation automatique, Aucune connexion Airbnb nécessaire.
- Real analyses count (HeroAnalysesProof; production shows "1 000").

## Visual

HeroTransformVisual. One villa in two Pexels photos by Ahmet ÇÖTÜR (public/landing/transform/CREDITS.md):
- "Avant GuestMirror": the living room as the cover, with a bland title.
- "Optimisée avec GuestMirror": the infinity pool as the new cover, retouched by the real studio, with the new title, the description, and the gallery in its new order.
- Chips list what was done.
- A caption says it is an illustrative example.

The photos are already professional (HDR). The studio's measured impact is 21–26/100, so the visual does not claim a dramatic retouch. What carries the story is the cover choice, which the product really makes.

## Animation

- CSS only (globals.css `.htx-*`), about 4 s, played once from the first paint.
- No JavaScript is needed, and the resting state is the final state (works with reduced motion and with no JS).
- Below xl, a single card morphs from before to after, and the old cover stays as an inset.

## Rest of the page (transform_v1 only)

- Section 01 is now "Ce que tu récupères" (TransformDeliverables, CTA location `deliverables`).
- Steps: 4 transformation steps.
- The score progression section (BeforeAfterShowcase) is hidden.
- Pricing heading and CTA, FAQ (adds "modifie mon annonce ?" and "IA qui invente ?") and final CTA are updated.
- Case study photos are lazy-loaded in both versions.

## Measured on staging

Conditions: Chromium, 4G, CPU slowed 4×, 390 px.
- LCP 1.4 s, CLS 0.
- Hero images about 190 KB.
- Form above the fold at 360–430 px, including 375×667.
- No horizontal overflow from 360 to 1440 px.

## Not verified

- WebKit / iOS Safari: the Playwright WebKit build could not be installed.
- To do on a real iPhone, including the Instagram in-app browser.

## Advisor feedback, 2026-12-12 (commit 4f9330a)

- H1: "Transforme ton annonce Airbnb, **automatiquement.**" (accent on the last word). Phones use a smaller size.
- Subtitle:
  - full on tablet and desktop: "Colle le lien de ton annonce. GuestMirror améliore tes photos, réécrit ton titre et ta description, et te livre une annonce optimisée, prête à publier.";
  - short on phones: "Colle le lien : GuestMirror améliore tes photos, ton titre et ta description."
- Right under the CTA, on every size:
  - "✓ Gratuit pour commencer ✓ Sans connexion Airbnb";
  - then the proof "Déjà plus de N analyses réalisées". N is the real count rounded down to the hundred; nothing shows below 100.
  - The checks and proof that used to sit below the visual are removed.
- Navbar CTA: "Transformer mon annonce" when transform_v1 is on ("Transformer" below 460 px). Otherwise it stays "Tester mon annonce".
- Visual: one photo shown before and after the studio, instead of the villa pair.
  - Photo: Pexels 30580637, Karolina K. Studio impact 40: brighter, windows and lamps less burnt, colour cast corrected.
  - The card ends on a half/half split ("Avant" | "Après") with the badge "Plus lumineuse · couleurs corrigées".
  - Chips limited to what is true here: Photos retouchées, Titre optimisé, Description réécrite.
  - Title and description describe only what is visible in the photo.
  - The advisor's reference image (a fully restaged room) cannot be reproduced honestly: the studio does not add furniture or decor.
- Staging-only `HERO_PROOF_PREVIEW_COUNT`:
  - used only when `STAGING_SHOW_ACCESS_CODES=1`, so the staging captures can show the proof (TEST has fewer than 100 analyses);
  - set to 1000 on guestmirror-staging;
  - never set in production; remove it during the staging cleanup.
- Captures: ~/Desktop/guestmirror-landing-transformation/v2-retours-conseiller/.

## Advisor feedback, round 2 (commit bb6309f)

- Title back to "Transforme ton annonce Airbnb pour attirer **plus de voyageurs.**". This was the owner's choice: the advisor's new mockup used this title.
- Subtitle (all sizes): "Colle le lien de ton Airbnb. GuestMirror optimise tes photos, ton titre et ta description pour te livrer une annonce prête à publier."
- Under the CTA:
  - first the proof, as plain text with a shield icon;
  - then "Gratuit pour commencer · Sans connexion Airbnb" in muted text.
- Production figure checked once on guestmirror.fr (2026-12-12): "Déjà plus de 1 000 analyses réalisées", the real count rounded down.
- Visual: the same-photo apartment is kept (owner's choice). The advisor's "Ancienne couverture" note was about the villa inset, which no longer exists.
- Captures: ~/Desktop/guestmirror-landing-transformation/v3-retours-conseiller-2/.

## Hero "wow" pass (commits 44eb73c, 8e9da3e)

Brief: improve only the hero visual. Title, subtitle, CTA, proof, funnel, pricing and paywall are unchanged.

- Photo: Pexels 30767888, a loft bedroom in Santa Teresa, Brazil, by Jonathan Borba.
  - Chosen from about 70 Pexels candidates, each run through the real studio.
  - Studio impact 73 (the previous photo scored 40). Mean luminance goes from 99 to 131 (the previous photo: 157 to 161).
  - Same frame and same crop for before and after. Nothing added or removed.
  - Rejected: a watermarked 3D render (impact 87), and a bedroom where the studio created a green-cyan halo above a lamp (Pexels 40080688, worth a look as a studio edge case).
- Slider (HeroCompareSlider, client component):
  - The CSS animation (`@property --htx-pos`) starts with the first paint, before hydration:
    - 0.6 s: the original photo;
    - then a sweep until the whole photo is retouched;
    - then the handle settles in the middle (about 3.8 s).
  - Then the "Optimisée" label, the new title (3.1 s), the description (3.4 s), the badge "Plus lumineuse · contraste renforcé" (3.85 s) and the chips (from 4.1 s).
  - Manual control: drag anywhere on the photo with mouse, pen or finger (`touch-action: pan-y` keeps vertical scrolling), or use the arrow keys / Home / End on the handle (role="slider").
  - The first interaction stops the animation.
  - With reduced motion, the slider rests at 50 % and everything shows at once.
  - The handle moves with a transform on a full-size track, so CLS is 0. The first version moved it with `left`, which gave CLS 0.018.
- Measured on staging (Chromium, 4G, CPU slowed 4×, 390 px):
  - hero images 202 KB, CLS 0;
  - LCP 1.2–3.2 s depending on the run, following FCP (0.7–2.0 s), i.e. server variance;
  - no overflow from 360 to 1440 px; form above the fold.
- Not tested: WebKit / iOS Safari and a real touch drag. On iOS, check that the vertical scroll over the photo stays smooth.
- Known, not from this change: a hydration warning in dev on the HeroForm input (`caret-color`).
- Deliverables: ~/Desktop/guestmirror-landing-transformation/v4-effet-waouh/ (captures, 3 GIF demos, the studio's original/retouched pair).
