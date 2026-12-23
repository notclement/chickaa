# Phases

[1.21 expands free access, adds planning and reporting tools and introduces Supporter storage.](RELEASE-1.21.md)

| Phase | What | Status | Version |
|---|---|---|---|
| 1 | Foundation + installable PWA shell | ✅ Done | 0.1.0 |
| 2 | Accounts, trips, invite links + QR | ✅ Done | 0.2.0 |
| 3 | Financial engine (exact money, splits, ledger) | ✅ Done | 0.3.0 |
| 4 | Expenses, currencies, balances, trip deletion, profile photos | ✅ Done | 0.4.0 – 0.4.1 |
| 5 | Settle up: minimum-transfer plan, finish/reopen trip | ✅ Done | 0.5.0 |
| 6 | Transfer tracking: sent / confirmed / disputed, fully settled | ✅ Done | 0.6.0 – 0.6.2 · **MVP** |
| 7 | Offline viewing: last-loaded trips with "last updated" time | ✅ Done | 0.7.0 |
| 8 | Release: polish, security + money review, real-device testing, final docs | ✅ Done (real-phone checklist pending) | 1.0.0-rc.1 |
| — | Fresh start + admin, test report run 2 fixes | ✅ Done | 1.1.0 |
| — | Admin users list (users and their trips) | ✅ Done | 1.2.0 |
| — | Expense categories + filter, admin permanent delete | ✅ Done | 1.3.0 |
| — | Supporter status, Invite a friend, admin supporter controls | ✅ Done | 1.4.0 |
| — | Become a Supporter page (PayNow QR + reference, Telegram) | ✅ Done | 1.5.0 |
| — | Admin: disable accounts (read-only), Disabled folder | ✅ Done | 1.6.0 |
| — | Renamed to ChickAA · 别鸡较 | ✅ Done | 1.7.0 |
| — | Test report run 3 fixes (F1–F10) | ✅ Done | 1.8.0 |
| — | New-trip flood guard + Flagged folder | ✅ Done | 1.9.0 |
| — | Supporter extras (recap, export, receipts, early access), referral after first expense, faster reloads, FX precision | ✅ Done | 1.10.0 |
| — | Keep perks visible during payment outages, wait for complete reports, round recap averages and resolve Windows build paths. | Implemented | 1.10.2 |
| — | Supporter preview for on-device English and simplified Chinese receipt scanning with optional photo sharing. | Implemented | 1.11.0 |
| — | Split items among selected people and allocate taxes, tips and discounts to the cent. | Implemented | 1.12.0 |
| — | Search and filter expenses, repeat a purchase with today’s date and review possible duplicates. | Implemented | 1.13.0 |
| — | Download a paginated PDF directly, compare spending days and see your share by category. | Implemented | 1.14.0 |
| — | Set a trip budget in Settings. Track remaining spend, prepare settlement reminders and see pending referrals. | Implemented | 1.15.0 |
| — | Review scanned fields, choose shared receipt items, queue expenses offline and use English quick entry, templates and daily repeats. | Included in 1.20 | 1.16.0 |
| — | Add guests, pair balances by mutual agreement, save groups, track shared cash, flag expenses and review changes. | Included in 1.20 | 1.17.0 |
| — | Record partial and mid-trip payments, credit foreign payments, generate personal PayNow QR codes, open WhatsApp reminders and attach proof. | Included in 1.20 | 1.18.0 |
| — | Track personal budgets and foreign cash, estimate spending, apply card fees and review annual totals. | Included in 1.20 | 1.19.0 |
| — | Compare free and Supporter access, choose Simplified Chinese, add covers, import Splitwise CSV, share recap images and opt into device lock and alerts. Linked login requires provider setup. | Included in 1.20 | 1.20.0 |

## 1 · Foundation + PWA shell
Project setup, brand (ChickAA / 别鸡较 and the chick icon), installable app with icons and iPhone launch screens, offline app shell, update prompt, install instructions, security headers, Docker, automated tests and CI.

## 2 · Accounts and trips
Sign-up without email or phone, recovery codes, log in/out, password reset, trips with base currency, members, invite links with QR codes, expiry and usage limits, and the join flow. The server is woken in the background when the app opens.

## 3 · Financial engine
The shared calculation core: exact whole-cent money, exchange-rate conversion, cent-perfect rounding, all split methods, multiple payers and balances. It's covered by thousands of randomised tests that check every cent reconciles.

## 4 · Expenses
Add, edit and delete expenses in any of 17 currencies (daily rate, trip-fixed rate or your own), every split method, several payers, live per-person preview, duplicate-safe saving, change history, balances, and the trip dashboard. Also: owner can delete a fully settled trip, and profile photos shrunk to a few KB.

## 5 · Settle up
The fewest-transfers plan (proven minimum for up to 20 people with something owing), live preview, finishing a trip (locks expenses and saves the plan), reopening a trip.

## 6 · Transfer tracking (MVP)
*I've sent it* (payer), *Got it* / *Not received* (recipient), cancel (owner), progress, transfer history, "All settled" state and the trip summary.

## 7 · Offline viewing
Trips, expenses, balances, who owes who and the settle-up plan viewable with no signal, with a "last updated" time. Trips are downloaded in the background. Changes are disabled offline. The offline copy is per user and wiped on log out.

## 8 · Release
Security and financial-integrity review ([SECURITY.md](SECURITY.md)) with hardening: request-size limits, trusted client IPs for rate limiting, settle-up plans independently re-verified before saving, overflow guard, session and rate-limit cleanup. Final technical docs: architecture as built, deploy, testing, known limitations.

**To reach 1.0.0:** run the real-phone checklist in [TESTING.md](TESTING.md) on an iPhone and an Android phone (installed app). That's the one step that can't be automated.
