import { zipSync, strToU8 } from 'fflate';
import { api } from '../api/client.ts';
import type { Expense, SettlementResponse } from '@chickaa/contracts';
import { reportBytes, type ReportGroup } from './reportPdf.ts';
import { recapBlob } from '../components/RecapImage.tsx';
import { toCsv, type TripStats } from './tripStats.ts';

export async function tripArchive(
  id: string,
  name: string,
  stats: TripStats,
  currency: string,
  expenses: Expense[],
  groups: ReportGroup[],
  csv: string,
  balances: string,
  plan: SettlementResponse,
) {
  const meta = await api<{ pages: { id: string; page: number }[]; proofs: string[]; history: unknown }>(
    '/trips/' + id + '/archive',
  );
  const files: Record<string, Uint8Array> = {
    'expenses.csv': strToU8(csv),
    'balances.csv': strToU8(balances),
    'rates.csv': strToU8(
      toCsv([
        ['Expense ID', 'Date', 'Description', 'From', 'To', 'Rate'],
        ...expenses.map((e) => [
          e.id,
          e.expenseDate,
          e.description,
          e.currency,
          currency,
          e.currency === currency ? '1' : e.rate,
        ]),
      ]),
    ),
    'settlements.json': strToU8(JSON.stringify({ current: plan, history: meta.history, amountUnits: 'minor' }, null, 2)),
    'summary.pdf': await reportBytes(name, groups),
    'recap.png': new Uint8Array(await (await recapBlob(name, stats, currency)).arrayBuffer()),
  };
  let size = Object.values(files).reduce((n, b) => n + b.length, 0);
  async function photo(path: string, file: string) {
    const r = await fetch('/api/v1/' + path, { cache: 'no-store' });
    const mime = r.headers.get('content-type')?.split(';')[0];
    if (!r.ok || !mime || !/^image\/(jpeg|webp|png)$/.test(mime))
      throw Error('Couldn’t download a photo. Refresh the trip and try again.');
    const bytes = new Uint8Array(await r.arrayBuffer());
    size += bytes.length;
    if (size > 120 * 1024 * 1024) throw Error('Archive exceeds 120 MB. Download reports separately.');
    files[file + '.' + mime.slice(6)] = bytes;
  }
  for (const e of expenses) if (e.receiptVersion) await photo('expenses/' + e.id + '/receipt', 'receipts/' + e.id + '-1');
  for (const p of meta.pages) await photo('expenses/' + p.id + '/receipt/' + p.page, 'receipts/' + p.id + '-' + p.page);
  for (const s of meta.proofs) await photo('settlements/' + s + '/proof', 'payments/' + s);
  return new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' });
}
