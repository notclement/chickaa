import { tr } from '../lib/language.ts';
import { ChartPie, FileDown, Heart, Image, ScanLine, CalendarDays, Users, Wallet, Plane, type LucideIcon } from 'lucide-react';

/** What being a 💛 Supporter gives you. Keep in step with docs/FEATURES.md. */
const PERKS: { icon: LucideIcon; title: string; detail: string; how: string }[] = [
  {
    icon: Heart,
    title: tr('Supporter badge'),
    detail: 'Shown next to your name on your account.',
    how: 'Shown next to your name on your account.',
  },
  {
    icon: ChartPie,
    title: tr('Trip recap'),
    detail: 'Charts of spending by category, person and day, plus fun facts.',
    how: 'Open a trip → Trip recap.',
  },
  {
    icon: FileDown,
    title: tr('Export trips'),
    detail: 'Download a trip as a spreadsheet (CSV) or a PDF summary.',
    how: 'Open a trip → Export → Download PDF or choose a spreadsheet.',
  },
  {
    icon: Image,
    title: tr('Receipt photos'),
    detail: 'Attach a photo of the receipt to an expense you added, so everyone can see it.',
    how: 'Open an expense you added → 📷 Add receipt photo.',
  },
  {
    icon: CalendarDays,
    title: tr('Faster expense entry'),
    detail: 'Describe an equal split in English, save templates and schedule daily repeats on this device.',
    how: 'Add expense → Quick entry, templates & repeats.',
  },
  {
    icon: Users,
    title: tr('Group shortcuts & proof of payment'),
    detail: 'Create reusable groups and attach payment screenshots. Everyone can use saved groups and recipients can view proof.',
    how: 'Group tools → Saved groups. For screenshots, open Payment options after finishing a trip.',
  },
  {
    icon: Plane,
    title: tr('Trip covers, imports & recap images'),
    detail: 'Trip owners can upload cover photos and import single-payer Splitwise CSV files. Share a recap as an image.',
    how: 'Open the trip → Cover photo & Splitwise import, or Trip recap → Share recap image.',
  },
  {
    icon: Wallet,
    title: tr('Travel insights'),
    detail: 'See a trip spending forecast, track foreign cash and total your spending by year.',
    how: 'Trip → Daily targets & personal cash. My trips → Annual spending.',
  },
  {
    icon: ScanLine,
    title: tr('Early access · Scan receipts'),
    detail: 'Read a receipt on your device and review the suggested expense details.',
    how: 'Add or edit an expense → Scan receipt. Select the fields to apply, then review and save.',
  },
];

/** `mine`: the person is already a Supporter, so list what they have and how to use it (no sales pitch). */
export function SupporterPerks({ mine = false }: { mine?: boolean }) {
  return (
    <div data-testid="supporter-perks">
      <h2 className="text-lg font-bold">{tr('Free for everyone')}</h2>
      <ul className="my-3 list-disc space-y-2 pl-5 text-sm text-ink-700">
        <li>{tr('Trips, guests, couples and shared wallet')}</li>
        <li>{tr('Currency conversion, card markups, itemised splits and collaborative receipt claiming')}</li>
        <li>{tr('Offline entry, activity, expense flags, personal budgets and daily targets')}</li>
        <li>{tr('PayNow QR, WhatsApp reminders, partial and mid-trip payments in different currencies')}</li>
        <li>{tr('Device lock, language choice and optional expense alerts')}</li>
      </ul>
      <h2 className="text-lg font-bold">{mine ? tr('Your Supporter extras') : tr('What Supporters get')}</h2>
      <ul className="mt-2 divide-y divide-ink-900/10">
        {PERKS.map((p) => (
          <li key={p.title} className="flex gap-3 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-tangerine-100 text-tangerine-700" aria-hidden>
              <p.icon size={19} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{p.title}</div>
              <p className="text-sm text-ink-700">{tr(mine ? p.how : p.detail)}</p>
            </div>
          </li>
        ))}
      </ul>
      {!mine && (
        <p className="mt-3 text-xs text-ink-500">
          {tr(
            'A referral unlocks the same extras for a limited time. A one-time contribution unlocks them for life. Your friends can join and settle up for free.',
          )}
        </p>
      )}
    </div>
  );
}
