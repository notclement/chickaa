# ChickAA 1.16 through 1.20

**Historical release.** See [current access and features](RELEASE-1.21.md) for the expanded free tier.

Compare access from the welcome screen before creating an account, or visit the Supporter page from Account. A qualifying referral provides temporary access to the same extras as a lifetime contribution. Access follows each member's account.

| Version | Everyone | Supporter extras |
| --- | --- | --- |
| 1.16 | Enter an itemised receipt, let others choose items, queue expenses offline | Scan and review suggested receipt fields, attach photos, use English quick entry, templates and daily repeats |
| 1.17 | Add guests as owner, choose a mutual partner, use saved groups, log shared cash, flag expenses and review recent changes | Create reusable groups within a trip |
| 1.18 | Generate a personal SGD PayNow QR as recipient, open a WhatsApp reminder, record partial or mid-trip payments and credit a payment received in another currency | Upload a payment screenshot for a transfer on a finished trip |
| 1.19 | Set a personal budget, check daily allowances and apply a card fee to a rate | Forecast spending, log foreign cash, review annual personal totals by currency |
| 1.20 | Select English or Simplified Chinese, enable device verification or opt into new expense alerts, link configured login providers | Add covers and import Splitwise CSV as trip owner, share a recap image, use recap charts and CSV or PDF export |

## Using the tools

- **Shared receipt**. Start in Add expense. Share one item list per trip at a time. Members choose items from the trip page. The creator reviews and saves. If selections change during review, reload the current draft. Scanning is a preview and needs human review.
- **Offline and repeat entries**. Open the trip online first. Queued entries only appear in shared totals after sync. Daily repeats run on this device with up to 90 scheduled entries. Open the app online to catch up. Logging out or clearing site data removes local entries, schedules, templates and private budget and cash data. Each hostname has separate browser storage.
- **Group tools**. Guest identities belong to one trip. A couple opts in by selecting each other. The first person to join handles their combined net balance. Individual spending remains separate. Wallet entries track cash independently of debts. A flag pauses finishing until its author or the owner resolves it.
- **Settlement**. Pay outside ChickAA. Check the payee and amount in the banking app. The recipient records the amount actually received and the agreed credit in trip currency. The owner can record receipt for a guest. Only the transfer parties can view proof. WhatsApp opens a draft for you to send.
- **Import**. Match participant names to members and review single-payer expenses before importing. Import up to 100 at once. If interrupted, check what saved before retrying. Payments and ambiguous rows need manual review.
- **Device features**. The screen lock uses device verification and does not encrypt local storage. Push requires permission and a compatible installed app or browser. Alerts omit names and amounts. Some secondary text and errors remain in English.

## Deployment

Apply database migrations 0015–0018 before serving the new app. Keep a database backup. For rollback use the previous application build while retaining the additive tables and columns. Older builds cannot account for new partial payments and couples, so pause writes during rollback and reconcile affected trips before resuming.

Google and Apple are individually hidden until configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET or APPLE_CLIENT_ID and APPLE_CLIENT_SECRET on Render. Rotate the Apple client secret JWT before expiry. Register each enabled callback for each intended origin, for example https://chickaa.com/api/v1/identity/google/callback and https://split.clement.sg/api/v1/identity/apple/callback. Existing users link accounts with their password in Account before using provider login. Keep credentials out of source control.

After deployment check the health endpoint, both HTTPS origins and the access comparison. With test accounts, verify provider linking and unlinking, device verification after hiding and reopening, and a push between two opted-in devices. Check an SGD code in a banking app without sending money.
