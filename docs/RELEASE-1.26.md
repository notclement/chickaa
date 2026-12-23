# ChickAA 1.22–1.26

[Download the comparison poster](../apps/web/public/ChickAA-Features.pdf)

| Feature | Free | Supporter |
| --- | --- | --- |
| On-device scans, local repeats, exports and existing planning tools | ✓ | ✓ |
| Photos per expense | 1, or 5 in a sponsored trip | 5 |
| Sponsor a trip and share scan credits | — | ✓ |
| Cloud backup and server schedules | — | ✓ |
| Starter DeepSeek scans | 0 | 20 once with lifetime |
| Additional 50 scans | S$2 | S$2 |

## 1.22 · Shared storage and cloud backup

An active Supporter automatically sponsors trips they own. Everyone can add up to five photos per expense they can edit. Existing pages stay readable if sponsorship ends.

Under Account, enable cloud backup on the first device. Restore on another device before editing. Sync checks for local changes every five seconds while open and pulls updates at launch and focus. Reopen a screen to see updated settings. Conflicting changes pause sync. Choose which copy to keep before restoring or backing up again. The 512 KB request limit covers templates, personal budgets, cash, savings, packing lists, country, rates, theme and language. Device locks, sessions, queued expenses and local repeats stay on the device. Restore and deletion remain available after expiry.

## 1.23 · Scheduled expenses

Choose an end date in Quick entry and opt into server scheduling for up to 90 more entries. Schedules reuse the original split. The worker checks Singapore dates hourly and catches up on startup if the host sleeps. Review paused schedules or cancel remaining dates from the trip. Local scheduling remains free.

## 1.24 · Optional DeepSeek receipt review

Keep DEEPSEEK_API_KEY in the API service environment. The first production startup on Render with a configured key runs a synthetic cafe receipt through the same DeepSeek Flash reader. Cloud scans and pack requests stay hidden until the check passes. A failed check can retry on a later startup after one hour. GET /api/v1/scans/availability reports the stored check and timestamp. A pass requires two items and SGD 8.50. This is a release check, not continuous monitoring.

Only the optional cloud action sends a compressed photo to DeepSeek after confirmation. Crop private information first. Check translated items, category, dates, totals and charges before saving. Attaching a photo for trip members is a separate choice. ChickAA stores credit activity separately from receipt attachments. Failed reads return the credit. A successful read costs one credit even if discarded.

## 1.25 · Trip archive

Select Export → Download trip ZIP. The browser combines CSV files, exchange rates, a PDF, recap image, settlement history, receipt photos and permitted payment screenshots. Only payer and recipient can retrieve proof. Keep the ZIP private. The browser caps archive contents at 120 MB.

## 1.26 · Scan credits

Lifetime Supporter costs S$5 once and includes a single grant of 20 scans. Referral months exclude starter credits. Owners can set a spending limit per trip. Limits draw from the same balance and do not reserve credits. Zero disables sharing.

Anyone can request 50 more scans through Telegram. Verify the S$2 transfer, then use Credit 50 scans on the matching admin user and enter its unique transaction reference. The S$5 lifetime QR is separate. Duplicate payment references are rejected.

Automated payment chasing and a trip assistant are excluded.
