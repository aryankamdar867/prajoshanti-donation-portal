# Lottery eligibility policy — for organisational approval

**Status:** provisional (version `2026-12-provisional`)
**Where it is enforced:** `public.lottery_policy()` and `public.beneficiary_priority_category()`
in `supabase/migrations/20261228000007_monthly_lottery.sql`. Every screen and the lottery
itself use these two functions. A change goes in a new migration that updates them and
bumps `version`. Each lottery stores the policy version it used.

## Current rules

| Rule | Provisional decision | Needs approval |
| --- | --- | --- |
| Who can be selected | Beneficiaries with status **Active** only. Pending verification, inactive, rejected and archived are excluded. | Yes |
| Priority 1 | Woman with a disability (`has_disability = yes`) | Yes |
| Priority 2 | "Above 50" = **51 or older in completed years** on the lottery date | Yes: confirm 51+ rather than 50+ |
| Priority 3 | Husband status **widowed, divorced, separated or never married** | Yes |
| Not Priority 3 | **Other** and the older **Deserted** value (no current form option) | Yes: decide whether either should count |
| Several conditions | Counted only in her highest priority (1 before 2 before 3) | — |
| Monthly target | 200 unique women | Yes |
| Order of filling | All of Priority 1 (random if more than 200), then Priority 2, then Priority 3 | — |
| Previous winners | Remain eligible every month | Yes: is a repeat-selection limit wanted? |
| Fewer than 200 eligible | Everyone eligible is selected and the shortfall is recorded | — |
| Nobody eligible | The lottery is refused and nothing is recorded | Yes |
| Which months | Only the current month or the next month (India time) | Yes |
| Rerun / replace | Not possible. One lottery per month, and results are final. | Yes: is an approved cancellation process needed? |
| Gender | Not checked. Registration allows Male and Other; anyone active and in a priority is eligible. | Yes: should the lottery require Female? |

## Points the organisation should decide

1. **Age threshold.** Is it 51+ completed years ("above 50"), or 50+?
2. **Husband status "Other" and "Deserted".** Should either count as "without a husband"?
3. **Repeat winners.** Unlimited (current), or e.g. not selected in the previous N months?
4. **Late registrations.** A lottery cannot be rerun, so women who become eligible after
   that month's lottery wait for the next month. Is that acceptable?
5. **Cancellation.** If a lottery must be voided (e.g. data error), what approval is
   required? This is not built. Any process should keep the original results and record
   who approved the cancellation.
6. **Gender.** Should the lottery check `gender = female`?
7. **Pending verification.** Registrations are currently saved as Active immediately. Should
   new registrations need verification before they become eligible?
