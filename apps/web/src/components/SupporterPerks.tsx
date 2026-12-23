import { ChartPie, FileDown, Heart, Image, ScanLine, Utensils, type LucideIcon } from 'lucide-react';

/** What being a 💛 Supporter gives you. Keep in step with docs/FEATURES.md. */
const PERKS: { icon: LucideIcon; title: string; detail: string; how: string }[] = [
  {
    icon: Heart,
    title: 'Supporter badge',
    detail: 'Shown next to your name on your account.',
    how: 'Shown next to your name on your account.',
  },
  {
    icon: ChartPie,
    title: 'Trip recap',
    detail: 'Charts of spending by category, person and day, plus fun facts.',
    how: 'Open a trip → Trip recap.',
  },
  {
    icon: FileDown,
    title: 'Export trips',
    detail: 'Download a trip as a spreadsheet (CSV) or a PDF summary.',
    how: 'Open a trip → Export → Download PDF or choose a spreadsheet.',
  },
  {
    icon: Image,
    title: 'Receipt photos',
    detail: 'Attach a photo of the receipt to an expense you added, so everyone can see it.',
    how: 'Open an expense you added → 📷 Add receipt photo.',
  },
  {
    icon: Utensils,
    title:'Itemised splits · free for everyone',
    detail:'Assign dishes and distribute tax, tips and discounts. Scanning can suggest items for you.',
    how:'Open an expense form → Split by item. Check each line and apply the shares.',
  },
  {
    icon: ScanLine,
    title: 'Early access · Scan receipts',
    detail: 'Read a receipt on your device and review the suggested expense details.',
    how: 'Add or edit an expense → Scan receipt. Select the fields to apply, then review and save.',
  },
];

/** `mine`: the person is already a Supporter, so list what they have and how to use it (no sales pitch). */
export function SupporterPerks({ mine = false }: { mine?: boolean }) {
  return (
    <div data-testid="supporter-perks">
      <h2 className="text-lg font-bold">{mine ? 'Your Supporter extras' : 'What Supporters get'}</h2>
      <ul className="mt-2 divide-y divide-ink-900/10">
        {PERKS.map((p) => (
          <li key={p.title} className="flex gap-3 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-tangerine-100 text-tangerine-700" aria-hidden>
              <p.icon size={19} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{p.title}</div>
              <p className="text-sm text-ink-700">{mine ? p.how : p.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {!mine && (
        <p className="mt-3 text-xs text-ink-500">
          Everything else (trips, expenses, balances, settling up) stays free for everyone, with no limits. Supporters keep the extras for as long as they’re a
          Supporter; lifetime Supporters keep them for good.
        </p>
      )}
    </div>
  );
}
