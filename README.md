# WealthRoute

Personal finance & wealth planning assistant, version **3.3**. Core files:
`index.html` (the whole app), `tests.html` (test suite),
`manifest.webmanifest`, `service-worker.js` (PWA install/offline shell), and
`worker.js`/`wrangler.toml` (optional Cloudflare Worker for live rates and the
AI assistant). No bundler or TypeScript compiler for the app itself:
everything is inlined into a single `<script>`/`<style>` tag per file.
Use npm for validation and to prepare the bundled DOMPurify dependency. GitHub Actions runs the same validation on pushes and pull requests so regressions are caught before deploy.

App sections use clean paths such as `/dashboard` and `/transactions`.
Cloudflare Pages serves the single-page app for these paths, and older `/#/...`
links are redirected to their clean-path equivalents by the app.

**Architecture change in 2.0: real accounts, not local-only storage.**
Every visitor signs up or logs in (email/password, Google, or Apple) before
seeing any data; all financial records live in Firestore under that account,
not in this browser. Log into the same account from a phone, another computer,
or after clearing browser data, and your data is exactly as you left it. See
"Accounts, data, and privacy" below for the full picture, including what this
means for offline use.

User feedback and its implementation status are tracked in
[FEEDBACK.md](FEEDBACK.md).

When the service worker detects a newly deployed version, an update notice
offers **Refresh now**. Increment `CACHE_NAME` in `service-worker.js` for each
app-shell release so open clients can detect the updated worker. Users do not
need to clear the app cache manually.

## Feedback status

| ID | Topic | Priority | Status | Notes |
| --- | --- | --- | --- | --- |
| F-001 | Google sign-in domain authorization | High | Closed | Verified on the Pages deployment; the unauthorized-domain issue is resolved. |
| F-002 | Signup format popup | Medium | Open | Email/password-only signup now creates a temporary username automatically; deploy and verify the live form before closing. |
| F-003 | Google Play beta packaging | Later | Backlog | Needs packaging review, release readiness checks, and Play Store requirements. |
| F-004 | Monetization review | Later | Backlog | Needs privacy/trust review before deciding on ads or other revenue paths. |

## Resolved fixes

| Date | Fix | Outcome |
| --- | --- | --- |
| 2026-11-15 | Google sign-in domain authorization | Fixed and verified on the Pages deployment; the unauthorized-domain sign-in error no longer appears. |
| 2026-11-16 | Signup format popup | Fixed and verified; signup no longer asks for a username field and auto-creates a temporary member username instead. |

## What's new in 3.3

- **Background payment push:** opted-in browser subscriptions can receive generic bill and debt-payment reminders while WealthRoute is closed. Push is scheduled by the Cloudflare Worker and respects per-type choices and quiet hours. VAPID keys, D1 migration 0003, and Worker deployment are required; see setup below. Device sound and display are controlled by the browser and operating system.
- **Version 3.3.0** is used in package metadata, Settings, and exported backups; the PWA shell cache is refreshed.

## What's new in 3.2

- **Notifications:** a per-account Firestore notification center adds deduplicated reminders for bills and debt payments due within three days or overdue by up to seven days when the dashboard is opened. It includes unread counts, mark-read/unread, delete, and clear-read actions. Optional browser notifications have bill/debt type preferences and local-time quiet hours, and use the device's default notification behavior while the app is open. The app does not yet deliver push notifications while closed.
- **Theme polish:** shared financial cards now use consistent theme-aware surfaces, softer depth, and responsive notification controls.
- **Version 3.2.0** is used in package metadata, Settings, and exported backups; the PWA shell cache is refreshed.

## What's new in 3.1

- **Quick expense entry:** Dashboard and Activity open the same accessible expense sheet. Enter amount, category and date; description is optional in quick entry. The last category is remembered per account on this browser. Failed entries stay editable, and retries reuse the same transaction ID.
- **Mobile continuity:** tabs retain their scroll positions and identified disclosures during the session. Existing form drafts stay in memory, not across reloads. Back or Escape dismisses the expense sheet; account changes clear drafts and tab state.
- **Save feedback:** pending, saved, offline and failed states remain visible. Failed forms offer Retry save; a queued offline write is not reported as saved before acknowledgement.
- **Allocation guidance and payment timeline:** actual 50/30/20 percentages now have target markers and short currency-based guidance, not a financial score. Upcoming payments combines overdue bills and debt minimums with the next seven days in date order.
- **Reviewed account reconciliation:** Savings compares an entered available balance with a fresh tracked savings-pot or emergency-account balance. Review the difference and provide a reason before confirming. Missing contributions, transfers and repayments should be entered first. Pot corrections retain an embedded audit history; emergency corrections append a `balanceAdjustment` ledger entry. Neither creates Activity spending, income or borrowing. Stale reviewed balances are rejected, and retries are idempotent. Later account activity can change the balance again; this is a dated correction, not a bank connection or continuously enforced balance.
- **Verification scope:** automated regressions cover correction history, cents, stale reviews, rejected commits, account changes, duplicate retries and tab scroll restoration. Isolated browser checks cover quick entry, drafts, Back/Escape, reconciliation and narrow layouts. Physical-phone notch, on-screen keyboard, VoiceOver/TalkBack and interrupted-network checks remain release gates; desktop browser emulation does not certify them.
- **Reviewed CSV transaction imports:** map statement columns and date/sign formats, edit rows, flag exact duplicates and likely transfers, import only spending, and undo the complete atomic import. There is no direct bank connection.
- **Recurring-spend review:** stable monthly charges are suggested after repeated history; nothing is added to budgets automatically.
- **Budget-cycle reconciliation:** Financial Insights compares spending, balance left, top category, and prior-cycle change using your payday cycle.
- **Wealth tables:** Assets and Investments render their shared sortable and filterable table controls.
- **Estimated total wealth and net worth:** Wealth automatically totals assets,
  investments, active savings pots, and emergency fund balances. Estimated
  dashboard net worth subtracts outstanding debts from that same total.
  Archived savings pots are excluded;
  returned emergency-fund borrowing no longer reduces the emergency balance.
  For an asset already tracked in a savings pot or emergency fund, set its
  **Counted in** source on Wealth to prevent counting the manual asset value twice.
  Existing asset sources are not guessed or changed automatically. Historical
  net-worth snapshots remain as recorded; past reserve balances are not reconstructed.
- **Passkey-first fresh launches:** Firebase sign-in is memory-only, so each new page launch starts at login. Passkey is shown first, with Apple, email/password, and Google available as recovery. Briefly switching apps does not itself sign the user out.

## 3.0 Highlights

- **Balance-first dashboard:** a subtly accent-tinted net-worth card with two-column
  balance rows, emergency fund and total assets, a compact annual overview,
  and direct links to Transactions, Budget, Savings, and Goals. A responsive
  month selector browses past records and future estimates; balances remain
  current, and future cash-flow figures are identified as estimates.
- **50/30/20 actuals:** the dashboard follows the same payday-to-payday period as
  Activity. Needs are essential spending and debt minimums paid; wants are
  discretionary spending; the 20% group is recorded savings/investment
  contributions plus debt payments above the minimum. Budget reservations and
  existing balances are not added to actuals. Unknown categories remain
  unclassified, and future-dated activity is excluded until its date arrives.
  Activity supports Needs/Wants/Savings overrides and links to bill/debt records
  to avoid counting the same payment twice. Use Already recorded elsewhere for
  transactions duplicated in another contribution ledger. Savings actuals and
  legacy debt entries without dates follow their assigned budget month; confirmed
  pot transfers and emergency contributions use their recorded dates. Bills
  marked paid use their recorded monthly amount unless linked Activity supplies
  the payment amount. This chart does not change estimated left to spend or stored balances.
- **Dashboard privacy:** the eye button hides or shows all dashboard amounts,
  monetary deltas, chart contents, debt progress details, and financial
  recommendation details together. The preference is remembered on this
  browser per account and reapplied when the dashboard rerenders.
- **Password visibility:** login and signup have a separate show/hide button.
  Passwords start hidden on each form; toggling never changes the typed value
  or stores a password. Password reset remains email-based.
- **Responsive controls:** two-column balance rows on phones, larger touch
  targets, compact mobile shortcuts, and existing light/dark and PWA
  safe-area support.
- **Cleaner transaction view:** one spending-breakdown card with compact category rows and a date-grouped
  activity ledger with signed amounts, inline editing, and labeled fields on phones.
- **Income and spending funds:** Advance reduces payday income. Savings taken,
  buffer allocations, and extra spending funds affect the spending budget,
  not reported earnings. Manage spending funds on Activity; savings pots are
  updated separately.
- **Dashboard and reports:** the Dashboard focuses on the current budget
  period. Use **Reports** to review other months and years.
- **Responsive navigation:** the primary links appear horizontally when the
  header has enough room: Dashboard, Transactions, Debts, Savings, and Wealth.
  Settings is the last item in the hamburger menu on desktop and mobile. Smaller
  desktops use compact links and the hamburger; phones retain bottom navigation
  and a header hamburger. Fit is measured from actual links and actions rather
  than a fixed desktop breakpoint. Support, installation, and logout remain
  available in both layouts.

### Payday Budgeting

Set your payday under **Settings > Payday**: choose a day of the month or
**Last day of the month**, with an optional previous-Friday rule for weekends.
The default is the **25th**. With that default, the budget named October runs
from **25 September through 24 October**; November begins on 25 October. Dashboard, Variable
Expenses, and the payday-enabled Transactions view use these same date
boundaries. Variable Expenses lets you record an expense as an Actual or in
Transactions; do not record the same expense in both, since both reduce the
cycle balance.

Fixed Expenses uses the current payday budget month too. An expense's **End month**
is the last budget month it counts toward. From the following budget month it is
excluded from fixed-expense totals and hidden from the default list automatically.
**Show ended expenses** reveals those records without adding them back to current
totals; they are retained for historical budgets. Expenses without an end month
continue recurring. Editing an amount or end month refreshes the list and total.

For early or irregular full salary payments, open **I've been paid** on Income
at any time. It also appears in the dashboard budget panel from seven days before
your configured payday through payday itself, and disappears once that cycle's
pay is confirmed. The window follows any previous-Friday weekend adjustment.
Confirm the cycle, actual pay date and amount received
after advances. For example, confirming November's pay on 23 October ends the
old cycle on 22 October and starts November's budget on the 23rd. It will not
fund or reset again on the usual payday. The regular schedule stays unchanged;
past recorded cycle dates are preserved when settings change. Weekend adjustment
does not include public holidays; use the same manual action for those exceptions.
Pay received is recorded separately from automatic scheduled rollover. Repeated
confirmation cannot add the same salary twice, and does not add a transaction or
move money into savings pots. Partial salary advances remain separate.

On Income, select a month. The table has Source, Amount, Frequency, Start
month, End month, Advance, and Savings taken. Amount is income before
advances and savings. Deductions belong to the selected month, not every
future month. Savings taken is an amount only; edits save automatically.
Total income previews numeric edits while typing. Leaving the field saves
the change and reloads affected records from the server, without a page refresh.

**Total income = income sources - advances.** Buffer, savings set aside, and
spending top-ups never change this number or annual income.

**Base spending budget = total income - savings taken - fixed expenses - actual
variable expenses - monthly minimum payments on active debts.** These totals
stay linked to their pages. Updating the budget does not mark a debt as paid.

**Total spending budget = base spending budget + allocated buffer + extra funds
received during the pay cycle - previous shortfall carried forward.**

**Estimated left to spend = total spending budget - recorded transaction spending.**
Overspending is displayed as **Estimated over budget by** with a positive amount,
without hiding or erasing the underlying deficit. Since purchases are entered
manually, this is an estimate; **Spent** remains the total of recorded expenses.

Savings taken only reduces the spending budget. Add that money
to the chosen savings pots manually on Savings. Increasing, reducing, or
clearing the income deduction never changes a pot balance. Edits require an
online connection. Current/past months activate funding automatically;
future months stay planned. Revisit/edit a future plan after payday to activate it.

On **Transactions > Spending budget > Manage buffer**, allocate money from the **Opening
buffer** to this period's spending budget. The allocation cannot exceed positive
carry-over. Unallocated buffer remains outside the spending budget. Negative
carry-over is retained as a shortfall, not treated as negative income.
The opening balance is editable for a started pay cycle. Open **Correct opening balance**,
set it to `0`, and choose **Apply** if you had no carry-over when you first started using
the app. Corrections are saved and will not be overwritten by rollover or
refresh. Reducing available buffer also reduces any allocation above that
amount; with auto-use enabled, the allocation follows the corrected positive
balance. Negative corrections are carried as a shortfall. Savings pots and
transaction records are not changed by this correction.
The spending-funds section displays the opening balance beside the allocation form
and auto-use switch on desktop, stacking them on phones. Balance correction
is collapsed until requested; all controls remain keyboard accessible.
The always-visible **Spending budget** summary shows total budget, spent, and
estimated left to spend (or estimated over budget). **Add funds** opens the
funding form beside the summary. Funding history is not displayed; recorded
entries remain intact.
Quick-expense and add-funds amount fields accept comma grouping (1,000) and
decimal-comma input (1,50).
**Budget breakdown** contains base-budget and added-funds
corrections, while **Manage buffer** keeps occasional balance maintenance separate.
**Add funds** records a positive amount, source, and date within
the selected started pay cycle, no later than today. It increases that period's
spending budget directly, regardless of the buffer auto-use setting. Each entry
has a stable ID so retries cannot duplicate it. Correct the total added funds
under **Budget breakdown**; linked advance receipts remain managed on Income.
These are funds already available, not earnings. Record any savings or emergency
withdrawal on Savings first; adding spending funds does not withdraw it again.
Old buffer deposits remain in their original records and appear as already
included in the buffer, never as a second top-up. Opening corrections do not
change the extra-funds ledger. Funding edits require an online connection.
Borrowed funds should also be recorded as a debt manually; its monthly minimum
payment is included in the budget calculation. Adding funds does not create a
debt or change savings pots automatically.

On your payday, the previous cycle's remaining money plus any unused reserve
becomes Available buffer. The opening amount is saved once per cycle, so
refreshing or reopening on another device cannot credit it again. Later edits
to historical spending do not silently rewrite a captured opening buffer.
Corrections to a cycle's added-funds total are included in its remaining balance
and carry forward when the next cycle's opening amount is calculated.
Use **Buffer allocated to spending** to choose how much to spend, or enable
**Use opening buffer automatically** to include positive buffer now and at later paydays.
The toggle defaults off and is saved per account. Disabling it leaves the
current allocation editable; it does not remove an amount already allocated.

Overspending becomes a shortfall and reduces the next budget automatically,
even with auto-use off. It is deducted once, not hidden or reset to zero.
The first rollover for a cycle requires an online connection to read fresh
records and commit the opening amount atomically. If the app is closed on
payday, rollover runs when that cycle is next opened. An open app checks the
payday boundary every minute and when brought back into view; historic month
selections are preserved. Previous unused reserves remain available too.

Everyday transactions reduce remaining money; the Transactions progress bar shows the
Transactions current balance divided by Total spending budget, multiplied
by 100 and clamped to 0-100%;
extra receipts increase that same budget denominator.
The dashboard shows actual recorded spending, with
a spent-percentage bar. Transactions retains its remaining-percentage bar.

An Advance in the table reduces the selected future salary only. Record its
receipt using Add extra spending funds on Activity if not already entered or
automatically linked to an advance receipt. Do not also put
the principal in Variable Expenses; separate fees remain expenses. Existing
advance receipt links and pot transfers are retained. Older aggregate
deductions appear on the first active income row until edited. Pot credits
from the earlier automatic-linking implementation are preserved, not reversed
or credited again when changing the new amount-only deduction.

Transactions is spending-only and uses the selected pay-cycle budget. New
entries are always Spend; there is no transaction-type selector. Every entry reduces
that budget; there is no reserved-expense checkbox or exemption. Legacy
reserved flags are ignored, so those entries now count as spending too.
Old Add money records are preserved but not displayed in a funding history;
they increase their pay cycle's spending budget once, are not converted into
expenses, and retain their carry-over behavior.
Enter everyday spending here rather than duplicating expenses already
deducted on the Fixed/Variable Expenses pages. Budget funding is not copied
into editable transaction rows. Existing transaction records are preserved.

**Existing-data setup:** export a backup first. Remove advance principal
from Variable Expenses yourself, preserve existing advance receipts, and
reconcile the initial balance and earlier Add money entries before
editing historical Income deductions. Do not also enter a funded payday
budget as Add money. Add new savings to pots manually, but do not duplicate
credits already made by the earlier linked-savings implementation. Existing records
are not automatically deleted or reclassified, because names alone cannot
reliably identify an advance, salary deposit, or duplicate savings transfer.
An old manual payday top-up must be reconciled before confirming that same
payday. Legacy general-savings entries are not automatically linked to pots.

### Previous release: 2.0

- **Real accounts**: email/password, Google, and Apple sign-in, a required unique
  username, password reset, all backed by Firebase Auth.
- **Firestore is the only data store.** IndexedDB is gone entirely \u2014 every
  account's data lives under its own path in Firestore, enforced by security
  rules, so one account can never see another's data, even on a shared
  browser.
- **Every page is gated behind sign-in.** Nothing renders \u2014 not even the
  shell \u2014 until Firebase resolves an authenticated user.
- **Redesigned navigation**: a horizontal quick-access bar (Dashboard,
  Transactions, Debts, Savings, Settings) on wider screens, plus a
  grouped dropdown for everything else, with no duplicate entries between
  the two. Mobile keeps the full list in the dropdown since it has no
  horizontal bar.
- **Installable PWA, properly this time**: real app icons (192/512/maskable)
  replace the previously empty manifest icon list, plus iOS home-screen meta
  tags. Previously the empty icon list silently blocked Chrome/Android's
  install prompt.
- **Retired** the local-only backup mechanisms that only made sense before
  accounts existed: folder-based auto-backup (File System Access API) and
  the passphrase + Cloudflare Worker encrypted cloud backup. Manual JSON
  export/import is kept in Settings \u2192 Data Management, now reading/writing
  your Firestore data instead of a local database.

## Design

Light and dark mode follow device settings, including changes while the app
is open, until you choose a manual theme using the top-bar toggle. Settings >
Preferences > Theme lets you return to Device theme. Deep emerald as the primary accent,
warm gold reserved for medium-priority signal, a serif used for the net
worth figure and headings, sans-serif for everything functional. No
external font/icon dependencies \u2014 system font stacks only, so this doesn't
add to the "needs internet" list beyond the Excel tab and your account
(see below).

The 3.0 dashboard uses a theme-matched balance card with unframed balance rows,
a separate annual overview, and compact icon shortcuts. Cards retain a
maximum 8px corner radius; mobile rows and long amounts reflow without
page-level horizontal scrolling. Spending categories appear as compact rows
in one card, with amounts, percentage shares, and proportional bars;
transaction activity groups rows by date. Phones show compact description,
category, and amount rows, with Edit revealing the fields and Delete action.
Only one mobile editor opens at a time, and it stays open after an inline save.
Transactions has a labelled quick-entry form below the balances, a decimal
keyboard hint, and a remembered last category per account. Activity includes
Today, Collapse all, Expand all, and individual date controls. Suggestions and
category details are collapsed initially. Unsaved entry values survive view
refreshes within the session; failures leave the form available for retry.
The mobile bottom bar includes Activity and hides while editing a text field.
The save indicator reports pending writes, server acknowledgement, offline
status, and write failures. Offline writes are not labelled Saved before the
server acknowledges them. Deletions retain the existing Undo action.

## Accounts, data, and privacy

Settings \u2192 **Profile** shows your username and email, lets you change your
username (must be unique, 3\u201320 characters, letters/numbers/underscores),
and \u2014 for email/password accounts \u2014 send yourself a password reset email.
Google accounts manage their password through Google instead.

New email/password sign-ups require at least eight characters, with a lowercase
ASCII letter and a number; uppercase letters and symbols are allowed too.
Signup also checks Firebase's active password policy before creating an account.
Existing passwords can still log in.
The app shows one password visibility button and suppresses Edge's native
duplicate. Firebase Authentication's policy was verified on 2026-11-01 as
enforced: minimum eight, lowercase letter and numeric character, with no forced
upgrade on existing-user login. Firebase-hosted password resets follow that
server policy. Recheck the policy after backend configuration changes.

First-use welcome messages guide account setup and can be replayed under
Settings > About. Financial assessments remain unavailable until income and
expenses or debt are recorded and required exchange rates are present.

AI explanations now include funded income, fixed and variable reservations,
debt payments, reserved savings, budget adjustments, buffer, extra funds and
prior shortfall separately. Health scores use the dashboard's /1000 scale.
Expandable Verified figures are app-rendered, not model-generated; new saved
conversations retain the exact summary used for that answer. Older conversations
remain readable without a summary. Emergency cover includes the emergency-fund
ledger plus independent high-liquidity assets, without counting reserve-linked
assets twice. General savings pots are not automatically emergency funds; AI
reports months of cover as unavailable when the essential-expense baseline is
missing rather than claiming the fund is empty.

Settings > Account also offers permanent account deletion. Export a JSON
backup first. Email/password accounts must re-enter their password; Google
accounts must complete Google's sign-in prompt. If deletion is interrupted,
sign in again and retry. Some records may already have been removed.

Each account's financial records live under `users/{uid}/...` in Firestore,
scoped entirely to that account by security rules
(`request.auth.uid == uid`) \u2014 not just hidden by the UI. Nobody else who
signs into this app, on this device or any other, can read or write your
data.

**Balance visibility is display privacy, not encryption or access control.**
The dashboard eye button replaces displayed amounts and sensitive details
with placeholders, including charts and closed spending breakdowns. Original
content is restored when you show balances again. Other pages, exports, and
stored financial records are unchanged; hide mode does not conceal bill names,
health scores, or recommendation titles. Only the visibility preference is
saved in localStorage under a per-account key, never passwords or balances.
If browser storage is unavailable, the toggle still works for the current view.

**Offline behavior changed from 1.x.** The app previously worked fully
offline via IndexedDB with no login at all. Now: the very first sign-in on
any device needs a network connection, but after that Firestore's built-in
offline cache lets you keep reading and editing while offline \u2014 writes queue
up and sync automatically once you're back online.

On a shared browser, sign out when finished. Sign-out clears Firestore's
offline cache; account data remains isolated by the published Firestore rules.

## This pass: editing, Excel fix, and a professionalism pass

**Editable everywhere.** Transactions, Debts, Assets, Investments, and
Spreadsheet all have inline-editable cells now (previously some only
supported delete). Record deletions show a brief Undo action; account and
whole-data deletion remain confirmation-based. Tables flash green on a
successful save and clamp numeric fields to non-negative.

**Excel import bug fixed.** `readSheetRows` assumed column headers always
sit in row 1 and relied on SheetJS's default object-conversion, which
silently drops any column with a blank header cell. Real spreadsheets
routinely violate the row-1 assumption \u2014 including your own source
workbook, whose month sheets have headers at row 14, row 26, etc. Fixed
with a header-row picker in the Excel tab and a rewritten row parser that
gives blank headers a synthetic label instead of dropping them. Also fixed
amount parsing to handle accounting-style negatives like `(500.00)`.
Verified against a simulated sheet shaped like your actual workbook.

**Expense Categories now has a UI** (Settings \u2192 Expense Categories) \u2014 tag
fixed/variable expenses essential or discretionary, assign them on
Transactions or Spreadsheet. This is what actually turns on accurate
essential-expense-based emergency fund math and the "discretionary
spending increased" recommendation; without it those features were running
on a fallback approximation.

**Debts now carry a currency**, and net worth conversion actually applies
it \u2014 previously debts were silently assumed to already be in your base
currency regardless of what you entered.

**Health score's net worth trend is smoothed** across a small window of
recent snapshots instead of comparing only the two most recent points, so
one noisy data point can't swing the whole score.

**New Reports tab**: income vs expenses by month, essential vs
discretionary spending by month, spending by category, and assets/
liabilities history \u2014 built from `aggregateMonthlyTotals` and
`aggregateSpendingByCategory`, two new pure functions, both tested.

**Transactions is now sortable** by clicking any column header.

**Debt edit no longer loses focus.** Editing a debt's numbers needs to
recalculate the payoff projection (which depends on every debt together),
but that used to re-render the whole page; now only the projection section
re-renders, so the row you're editing keeps focus.

## How to run this

Requires a Firebase project (Authentication + Firestore) \u2014 see "Setting up
your own Firebase project" below if you're deploying your own copy. This
repo's `index.html` already points at a live project, so you can also just
serve the files as-is to try it.

**`file://` pages won't work** \u2014 Firebase Auth (popups/redirects) and
Firestore both need `http://` or `https://`. **GitHub Pages works out of the
box**, since it serves everything over `https://`.

For local testing:
```bash
python3 -m http.server 8000
# open http://localhost:8000
```

The Excel tab loads SheetJS from a CDN (`cdn.jsdelivr.net`), and signing in
needs a network connection the first time on any device \u2014 after that,
Firestore's offline cache keeps the app usable without a connection.

## Setting up your own Firebase project

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. **Authentication** \u2192 Sign-in method \u2192 enable **Email/Password** (and
  **Google** and **Apple** if you want those options too. Apple sign-in also
  requires an Apple Developer Services ID, Sign in with Apple configuration,
  and its key credentials in Firebase's Apple provider settings; use the
  following URL as the Return URL when configuring the Apple Service ID:
  `https://wealthroute-cabd6.firebaseapp.com/__/auth/handler`.
  The Apple button stays hidden until its credentials are ready; then set
  `APPLE_SIGN_IN_ENABLED` to `true` in `index.html`.
  **Anonymous** is optional for browser tests; the runner can use a disposable
  email/password account.
  Under **Authentication → Settings → Authorized domains**, add each deployed
  hostname (for example, `wealth-route.pages.dev`, without `https://`). Add
  `kudzanaigomera.github.io` too if you still use the GitHub Pages site.
3. **Firestore Database** \u2192 create a database, then publish the contents of
  [firestore.rules](firestore.rules) in the Rules tab. These rules restrict
  profiles and financial collections to their account owner, permit individual
  username availability checks, deny username listing, and prevent reassignment
  of another user's username claim. Committing this file or publishing the
  website does **not** deploy the Firebase rules; publish them separately.
4. Project settings \u2192 add a Web app \u2192 copy the six `firebaseConfig` values
  (they're public identifiers, not secrets) into `FIREBASE_CONFIG` near the
  top of the `WR.account` module in `index.html`, and into the matching
  `FIREBASE_CONFIG` in `tests.html`.

## Running tests

Run `npm install`, `npm run build`, and `npm test` for the production-helper
checks. On Windows with a restricted PowerShell execution policy, use
`npm.cmd` instead of `npm`. The build copies DOMPurify into the local
`vendor` folder; ship that folder alongside the HTML and service worker.

Serve the folder (see above), then open `tests.html` for browser tests.
Storage tests use an isolated Firebase app with in-memory authentication,
falling back to a disposable email/password user if anonymous sign-in is
disabled. Test records and the test user are removed afterward. The runner
does not reuse a signed-in app user's authentication session.

Version 3.0 checks cover dashboard masking and exact restoration, preference
retention across rerenders and separation between accounts, unavailable
localStorage, password show/hide without changing the value, and matching
release versions. The browser UI suite loads the production visibility helpers
without signing in or accessing financial records. Responsive visual checks
should include 320px, 375px, 768px, and 1440px widths in both themes, keyboard
focus on the eye buttons, and login/signup/reset modes. Real iOS home-screen
safe-area behavior still requires an on-device check.

`npm test` also exercises the production payday functions with isolated,
in-memory transactional fixtures: date boundaries, cent-rounded funding,
positive/negative carry-over, future dates, planned versus confirmed funding,
advance receipt linking and duplicate guards, savings confirmation/edit/reversal,
missing pots, insufficient reversal balances, per-source deductions, compact
Income rendering, and buffer single counting.
These tests never access a real account. Browser form/layout checks should
also cover Income, Transactions, Dashboard, and Savings in both themes.

Production checks also cover valid/direct/inverse currency conversions,
missing-rate exclusions, currency-weighted forecast inputs, account-switch
read cancellation, session draft isolation, same-page render races, load-error
retry, and atomic emergency-fund movements. HTML is sanitized centrally;
form identifiers avoid DOM-clobbering names such as `name` and `target`.

CSV import checks cover ISO and day/month date parsing, invalid dates, signed
amounts, duplicate detection, transfer exclusion, non-spend rows, recurring
charge candidates, cycle boundaries, category totals, and whole-import Undo.

Income, debt creation, savings pots/transfers, emergency-fund contributions
and movements, and Settings preference/rate/category forms retain unsaved
drafts during view refreshes and navigation within the current session.
Successful saves clear their draft; authentication changes clear all drafts.
Passwords and file inputs are excluded. Reloading or closing the app still
discards unsaved session drafts. Missing/invalid exchange rates are excluded
from totals with warnings; amounts are never silently treated as 1:1.

The checked-in rules require separate deployment and backend verification:
use two disposable accounts to confirm each can access its own financial
records but cannot read or write the other's, and cannot modify the other's
username claim. Local UI fixtures cannot certify the deployed rules.

The rules emulator suite is available with `npm run test:rules`. It requires
Java on `PATH`; it tests the checked-in rules, not the rules currently
published in Firebase Console.

### Mobile release checklist

Automated checks cover save failure/retry, pending writes, duplicate-submit
protection, device-theme reset, and transaction controls. Before releasing,
check the installed app and browser versions on an actual iPhone and Android:

- Add spending with the keyboard open; check numeric input, labels, and safe areas.
- Use Today and date collapse controls; delete a transaction and Undo it.
- Switch device themes, manually override, then return to Device theme.
- Go offline during a save; confirm the pending indicator and later acknowledgement.
- Check slow connectivity, larger accessibility text, and both orientations.
- Check keyboard-only navigation and screen-reader names for forms, tables,
  navigation, and progress indicators.
- Check login, password reset, and session restoration after several days.

Desktop browser emulation cannot certify native keyboards, iOS home-screen
safe areas, background session retention, or password-reset email delivery.

## What's built

The main navigation now opens Transactions for day-to-day activity and keeps
monthly variable-expense budgeting in its own page. Savings combines general
savings, editable pots (including transfers and archived goals), and the
emergency fund with its own editable target. Wealth combines investment
tracking and assets; Goals tracks
independent personal targets. Reports, Forecast, Excel and Wealth Assistant
remain available through their existing direct routes, but are not in the
main navigation.

Annual dashboard income counts recurring sources from the first month with a
dated financial record in that year through the selected month. Set an income
source's start and end months on the Income page if its range differs.

Savings entries are new monthly contributions, not repeated account balances.
Unused general savings carry into later months; moving them into a pot changes
their location without increasing the combined balance. Payoff Strategy uses
the current debt balance, annual interest rate, and monthly-equivalent minimum
payments (weekly 52/12, biweekly 26/12, quarterly 1/3, yearly 1/12). Dates
and interest are estimates; actual interest, rate changes, and new borrowing
must be reconciled against lender statements.

**Dashboard** \u2014 net worth, payday budget, remaining money, carry-over, debt, emergency fund
months, financial health score with a transparent per-component breakdown,
the "What Should I Do Now?" recommendations panel, cash flow and net worth
charts, one-click net worth snapshot recording.

**Transactions** \u2014 date-grouped, inline-editable everyday activity,
connected payday funding, carry-over, and remaining-budget progress.
**Variable Expenses** retains monthly budget-vs-actual expense planning.

**Debts** \u2014 inline-editable including currency, plus avalanche/snowball/
hybrid prioritisation with a month-by-month payoff simulator: total months
to debt-free, total interest paid, and interest/time saved from an
adjustable extra monthly payment.

The page separates "Debts I owe" and "Owed to me" into tabs. Loan details,
paid-off history, the monthly tracker, and payoff settings can be expanded
as needed. Dashboard Paid/Unpaid actions share the debt payment ledger and
update balances atomically; payment changes require an online connection.
The dashboard's Budgeted for the month deducts advances, savings, fixed/actual
variable expenses, and monthly debt minimums, and includes allocated
buffer. Recommendations use the payday
budget where a cycle is saved; otherwise they retain the legacy cash-flow
calculation. Reservation changes do not mark debts as paid.

The separate **Money owed to me** section records personal loans and bills
paid on someone else's behalf, including the person, principal, currency,
source account, dates, notes, and optional one-off interest percentage.
Partial repayments reduce the outstanding amount; fully repaid entries keep
their repayment history. Source accounts are descriptive records only:
entries and repayments do not automatically debit or credit account balances,
change your own debts, or enter net worth calculations.

**Assets / Investments** \u2014 inline-editable tracking, liquidity tagging
(drives the emergency fund calculation), risk category.

**Forecast** \u2014 configurable multi-year net worth projection (debt paydown +
investment growth), clearly labelled as a projection, not a promise.

**Reports** \u2014 income vs expenses by month, essential vs discretionary
spending by month, spending by category, assets/liabilities history \u2014 built
from every month of data on record.

**Spreadsheet** \u2014 month/year navigation with an editable table for the
selected month, writing directly to the same store the Dashboard reads.

**Excel** \u2014 import (upload \u2192 pick sheet \u2192 pick header row \u2192 map columns \u2192
preview with per-row validation \u2192 confirm) and export (all current data to
a new workbook).

**Wealth Assistant** \u2014 optional, off by default. Uses a Cloudflare Worker so the provider key never reaches the browser. See "Live updates and assistant" below.

**Settings** \u2014 base currency, country, emergency fund target, assumed
investment return, risk profile, expense categories (essential/
discretionary tagging), live or manually-entered exchange rates, JSON
export/import for portability, delete-all-data. Plus a **Profile** section
for account management (username, password reset, log out) \u2014 see
"Accounts, data, and privacy" above.

## Live updates and assistant

`worker.js` exposes `/rates`, `/assistant`, and passkey routes. Wealth Assistant
offers budget explanations and current-versus-previous-month reviews using
app-calculated financial summaries. AI never calculates stored balances or
changes financial records. CSV review can request category suggestions for up
to 50 selected spending rows with blank categories; suggestions remain editable
and require the existing Import selected confirmation. Income, transfers,
duplicate checks and whole-import Undo are unchanged.

Every AI request requires a Firebase ID token and explicit consent. Explanations
send the question and aggregate summaries, not record names or raw transactions.
Categorisation sends only merchant descriptions and category labels, not dates,
amounts or account IDs. Descriptions and free-text questions may contain personal
details, so users can edit them before consent. Google receives the supplied
content under its Gemini service terms; do not promise zero retention. Questions
and answers are saved in the user's existing private assistantChats collection.
The Worker stores UID, UTC day and request count in D1 for a 20-request daily
per-account limit (failed provider calls also consume a slot). Limits reset at
midnight UTC. The provider key is a Cloudflare secret, never shipped to browsers.

1. Create a free Gemini API key in Google AI Studio. Gemini's free developer
  tier is suitable for personal use, subject to Google's current quotas.
2. Install Wrangler, sign in, and deploy from this folder:
  ```bash
  npm install -g wrangler
  wrangler login
  wrangler secret put GEMINI_API_KEY
  wrangler d1 migrations apply wealthroute-passkeys --remote
  wrangler deploy
  ```
3. In the Cloudflare Worker dashboard, add a plain-text `ALLOWED_ORIGINS`
  variable with the exact app origin, for example
  `https://your-account.github.io`. For local testing add
  `http://localhost:8000` too, comma-separated.
4. The assistant uses the deployed app Worker (`PASSKEY_WORKER_URL`), with the
  existing Advanced Settings Worker URL override available for development.
  `FIREBASE_PROJECT_ID` must match the client project. The existing `PASSKEY_DB`
  binding must have migration `0002_assistant_usage.sql` applied; without quota
  protection the endpoint refuses requests. `GEMINI_MODEL` in wrangler.toml is
  configurable; choose a model available to your Google project.

Run `node scripts/check-app.js --improvements-only` for focused production
parsing, password, insufficient-data, import-suggestion and mocked Worker
authentication/consent/quota regressions. These tests do not deploy the Worker,
call Gemini, or certify published Firebase settings.

### Background push delivery

Background push is optional. It sends a generic payment reminder (no bill name
or amount) through the browser's push provider; the app's notification inbox
remains in Firestore. Browser and operating-system settings determine sound and
presentation. Alerts use the selected bill/debt categories and quiet hours.
Subscriptions are removed on sign-out where the browser and Worker are
reachable; a provider may retain an unreachable subscription until it expires.

1. Apply D1 migration `0003_notifications.sql` to the existing
   `wealthroute-passkeys` database and configure the Worker:
   ```bash
   npx wrangler d1 migrations apply wealthroute-passkeys --remote
   npm run push:keys:check
   npm run push:keys
   npx wrangler secret put WEB_PUSH_VAPID_KEYS
   npx wrangler deploy
   ```
   Paste the JSON printed by `push:keys` directly into Wrangler's local prompt.
   The command generates a private key, so do not share its output in chat,
   commit it, or add it to logs. Save the generated pair securely and reuse the
   same pair for future deployments; rotating it requires users to subscribe
   again. `WEB_PUSH_ADMIN_CONTACT` is already set as a public Worker variable.
   To set the secret in Cloudflare instead of Wrangler, open **Workers & Pages >
   wealth-route > Settings > Variables and Secrets**, add a secret named
   `WEB_PUSH_VAPID_KEYS`, paste the generated JSON as its value, then deploy the
   Worker. Do not add this secret only to the Pages project.
2. Deploy the site with the matching Worker URL in `PASSKEY_WORKER_URL` and
   ensure the site origin appears in `ALLOWED_ORIGINS`. Confirm
   `WEB_PUSH_VAPID_KEYS` is configured as a secret on that production Worker,
   not only on the Pages project. Users can then enable push under
   **Settings > Notifications**. The inbox at **Notifications** shows only
   reminders and read/delete actions. The dashboard registers reminders
   for payment dates up to three days ahead; the Worker sends due reminders
   every five minutes.
3. Before production, verify subscription, reminder scheduling, preference
   updates, cancellation, and delivery using a non-production D1 database and
   test account. Do not apply remote migrations or deploy from a local test.

Run `npm run push:keys:check` to verify local key generation without printing
the generated keys. `npm test` includes static Worker, quiet-hour, endpoint,
and D1 schema regressions. Real push delivery and sound are not simulated by
these checks. Physical iOS/Android testing is still required; iOS Web Push
requires an eligible iOS version and an installed Home Screen web app.

### Passkey sign-in and automatic device lock

The same Worker can verify passkeys and issue Firebase sign-in tokens. This
does not use AI credits. Cloudflare Worker and D1 usage has separate free-tier
limits. Apple, email, and Google sign-in remain available as recovery methods.

1. In Cloudflare, open **Storage & Databases > D1** and create a database named
  `wealthroute-passkeys`. Copy its database ID into the `database_id` field in
  `wrangler.toml`, replacing the placeholder.
2. From this repository, apply the schema to the remote database:
  ```bash
  npx wrangler d1 migrations apply PASSKEY_DB --remote
  ```
3. In Firebase Console, open **Project settings > Service accounts > Firebase
  Admin SDK**, generate a private key, and download the JSON file.
4. Add that JSON to Cloudflare as a secret:
  ```bash
  npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
  ```
  Paste the JSON into the terminal prompt. Never add it to this repository or
  share it in chat.
5. Deploy the updated Worker:
  ```bash
  npx wrangler deploy
  ```
  The existing `wrangler.toml` already sets the Firebase project, app origin,
  and passkey relying-party domain. Keep those values aligned with the website
  domain.
6. Copy the deployed Worker URL into `PASSKEY_WORKER_URL` near the Firebase
  account module in `index.html`, then publish the updated app to GitHub Pages.
  This compiled URL makes passkey sign-in available on new devices. The
  existing Settings endpoint remains a per-browser override.
7. Sign in normally, open **Settings > Account**, and choose **Add passkey**.
  The device will offer Face ID, fingerprint, Windows Hello, or its screen
  passcode where supported. Automatic lock is enabled for that device after
  the first passkey is added; **Lock now** is also available there.

Built-in Apple passkeys require iOS/iPadOS 16 or later. iPhone 7 is limited to
iOS 15, so use Apple, Google, or email/password on that phone. Settings explains this
instead of offering an unsupported passkey prompt; the account's existing
passkeys can still be listed and removed after signing in. Android support
depends on the browser and passkey provider; use an up-to-date Chrome browser
with a device screen lock and a passkey provider enabled. Unsupported browsers
keep the Apple, Google, and email/password alternatives.

Passkeys are registered to the account, not to the visible list's current phone.
iCloud Keychain or another password manager may sync an existing passkey to a
second phone, so a separate registration is not always needed. Automatic lock
is a per-browser/device preference and is not enabled just because a different
phone has registered a passkey. Device-support and credential-flow regression
tests are mocked; native Android and iPhone prompts require real-device testing.

Automatic lock signs out and clears Firestore's local cache. Signing in again
requires an internet connection; email and Google remain available if a
passkey is unavailable. Passkeys are tied to the configured app domain, so
changing the website domain later requires updating the relying-party settings
and registering passkeys for that domain.

For a second free option, Groq offers a rate-limited developer API and can
replace the Gemini request in `worker.js`. Do not put either provider key in
`index.html`, local storage, or `wrangler.toml`. Configure Cloudflare rate
limiting/WAF before sharing a public Worker, because browser-origin checks
are helpful but are not user authentication.

## Honest deviations from the original 42-point brief

Built everything reasonably achievable in a static, dependency-light app.
A few things were deliberately simplified or left out \u2014 flagged here rather
than left for you to discover:

- **Goal Tracker and Habit Tracker**: excluded entirely, per your explicit
  instruction. No representation anywhere in the data model or UI.
- **AI Assistant needs your deployed Worker.** It is off by default and
  works only after a Cloudflare Worker URL and Gemini secret are configured.
  Provider free tiers are quota-limited and may change.
- **Excel import uses generic column mapping**, not a hardcoded parser tied
  to your exact 16-sheet workbook layout. This is more robust (survives
  structural differences, works with any spreadsheet) but means it won't
  auto-detect your original workbook's sections \u2014 you map columns yourself
  once per import.
- **Excel export produces WealthRoute's own data model** (one sheet per
  entity), not a reproduction of the original Annual Overview / 12 month
  sheets / Networth / Goal / Habit template.
- **Forecast models debt paydown and investment growth only.** Property,
  vehicles, and other assets are held constant in projections \u2014 deliberately,
  since guessing future property appreciation is exactly the kind of
  unfounded certainty your brief warned against. Income/expense growth
  assumptions aren't modelled as separate scenario presets (section 18's
  "reduce expenses" / "increase income" scenario buttons) \u2014 you can
  approximate these by adjusting the debt payment / investment contribution
  inputs directly.
- **Expense anomaly detection is limited** to one thing: discretionary
  spend vs. the prior month, as a percentage change. The brief's fuller
  vision (subscription creep detection, lifestyle inflation trends, unusual
  transaction flags) isn't built \u2014 it needs transaction-level history over
  many months, which nothing in this version has yet.
- **No income-opportunity suggestions** (section 19's "eventually suggest
  income-generating opportunities based on skills/capital/time") \u2014 out of
  scope for a static app with no external data sources.
- **Multi-currency supports a free live lookup** through the Worker, with
  manual entry and the last saved rate retained as fallbacks. It fixes the
  source workbook's actual bug: USD assets and foreign-currency debts are
  converted into net worth instead of silently assumed to be at parity.

## Project layout (development only \u2014 not part of the shipped app)

The two shipped files are self-contained. During development this was built
and verified as separate modules before being concatenated \u2014 mentioned here
in case you want to extend it that way rather than editing the single files
directly:

```
db, repository, repositories, models       storage layer (Sprint 1)
financial/cashflow, debt              core calculations (Sprint 2)
financial/networth, emergencyfund,
  healthscore, debtpayoff, investment,
  forecast, reports                Phase 2/3 + reporting calculations
recommendations/rules              "What Should I Do Now?" engine
excel/io                     Excel import/export
charts                       hand-rolled SVG bar/line charts
ui/snapshot, dashboard, transactions,
  debts, assets-investments, forecast,
  reports, spreadsheet, excel-view,
  settings, assistant, router          views + navigation
bootstrap                     app entry point
```

## Known remaining gaps

Flagging what's still open rather than letting it be a surprise:

- **Assets and Investments still need more list controls** as record counts
  grow; Debts and Transactions already support sorting/filtering.
- **No direct bank connections.** Transactions can be imported from CSV, but
  automated feeds require choosing a provider that supports the users' banks
  and region, then reviewing its security and cost.
- **Not every page has recent click-through coverage** \u2014
  authentication, navigation, the Dashboard, Debts, and Settings/Profile
  were all verified live in a real browser against a live Firebase project,
  but Transactions, Assets, Investments, Forecast, the Excel workflow, and
  the Reports charts were carried over unchanged and re-verified only by
  code review, not by clicking through them post-migration.

## Next Improvements

- [x] Add explicit account deletion with provider re-authentication and
  confirmation.
- [x] Verify account deletion with a disposable account and confirm its
  username claim is released.
- [x] Run the isolated demo Firestore rules suite and verify published
  account isolation with two disposable accounts (2026-11-01). Temporary
  users and records were deleted; existing users' financial data was untouched.
- [ ] Complete the release checklist on physical iPhone and Android devices,
  including offline writes, accessibility, and session restoration.

Release verification on 2026-11-01: the normal production test command passes,
including AI security, summary accuracy, password rules and explicit logout
cache isolation. Browser fixtures passed tutorial completion, single password
visibility control, consent gating, stored verified figures, review-first CSV
import/Undo, and 320-1440px light/dark layouts. This is not physical-phone
certification. Publish the frontend through the usual manual GitHub Pages
commit/push flow and complete the physical-device checklist before a wider launch.
- [ ] Add first-time-user account recovery and deletion guidance.
- [ ] Split `index.html` into storage, financial-core, and UI modules in
  behavior-preserving steps, keeping the no-bundler deployment model.
- [x] Add review-first CSV transaction import with duplicate and transfer
  review plus whole-import Undo.
- [x] Add review-only recurring-spend suggestions and prior-cycle comparison.
- [ ] Add a simple feedback loop for early users to report UX and calculation
  issues.
