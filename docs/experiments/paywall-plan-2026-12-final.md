# Paywall plan (v2_plan): final results, experiment closed early

- Experiment id: `paywall_plan_2026_12`, 100 % of B2C traffic, sequential (not a randomised A/B test).
- Started: 2026-12-07 16:01 Paris. Planned end: 2026-12-14 16:01 Paris.
- **Closed: 2026-12-12 14:31 Paris, before its planned end**, by the GuestMirror 3.0 launch (owner's decision). Covered: 119 h of the planned 168 h.
- Computed read-only on production `analytics_events` with `getWeeklyComparison(now = closure)` (lib/admin/weeklyComparison.ts), i.e. the same rules as /admin/analytics:
  - distinct visitors;
  - Stripe payments deduplicated;
  - renewals apart;
  - internal events and test addresses excluded.
- Raw output: `paywall-plan-2026-12-final.json`.

| | 23 → 29 nov. (168 h) | 30 nov. → 6 déc. (168 h) | Paywall plan (119 h, stopped) |
|---|---|---|---|
| Landing visitors | 265 | 139 | 62 |
| Saw their result | 101 | 56 | 25 |
| Saw the paywall | 65 | 35 | 24 |
| Offer clicks (7,90 € + lifetime) | 5 | 2 | 1 |
| Checkouts | 5 | 2 | 1 |
| B2C payments | 4 | 0 | 0 |
| B2C revenue | 31,60 € | 0 € | 0 € |
| Revenue / result viewer | 0,31 € | 0 € | 0 € |
| Result viewed → payment | 3 / 101 | 0 / 56 | 0 / 25 |
| New GuestMirror Pro subscriptions | 0 | 0 | 0 |
| Renewals (legacy Plus) | 1 (6,90 €) | 1 (6,90 €) | 1 (6,90 €) |

**Reading:**
- Not conclusive.
- With 25 result viewers and 0 or 1 sale, no difference between the periods can be told from noise.
- Traffic fell by half, then by half again, so volume, not the paywall, is the first limit.
- The paywall is seen far more often under v2_plan (24 of 25 result viewers, against 65 of 101 before), because "paywall vu" changed meaning: v2_plan shows the paywall at once, while before it opened after a click.
- These figures must not be compared with GuestMirror 3.0 (`product_version` `guestmirror_v3`, from 2026-12-12 14:31 Paris). Its result page and paywall are different.

History kept intact: no event was modified or deleted. Events of the experiment keep `experiment_config = paywall_plan_2026_12`. Events after the launch carry `guestmirror_v3_2026_12` and `product_version = guestmirror_v3`.
