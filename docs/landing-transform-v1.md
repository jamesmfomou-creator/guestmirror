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
