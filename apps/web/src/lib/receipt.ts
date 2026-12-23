import { CURRENCY_CODES, CURRENCIES, formatAmount, type CurrencyCode } from '@chickaa/core';
import { tryParseAmount } from './money.ts';

export interface Scan {
  category?:import('@chickaa/contracts').ExpenseCategory;
  description?: string;
  amount?: string;
  currency?: CurrencyCode;
  date?: string;
  lines: { name: string; amount: string }[];
  charges: string[];
  fees?:string[];
}

function detectCurrency(text: string) {
  const tokens: string[] = text.toUpperCase().match(/\b[A-Z]{3}(?![A-Z])/g) ?? [];
  const found = new Set(CURRENCY_CODES.filter((code) => tokens.includes(code)));
  for (const code of CURRENCY_CODES) {
    const symbol = CURRENCIES[code].symbol;
    if (symbol !== '¥' && symbol !== 'RM' && symbol !== 'Rp' && text.includes(symbol) && !(code === 'SGD' && text.includes('US$')))
      found.add(code);
  }
  if (/\bRM\s*\d/i.test(text)) found.add('MYR');
  if (/\bRp\.?\s*\d/i.test(text)) found.add('IDR');
  if(/\b(?:JPY|YEN)\b|円/.test(text.toUpperCase()))found.add('JPY');
  if(/\bRMB\b|人民币/i.test(text))found.add('CNY');
  return found.size === 1 ? [...found][0] : undefined;
}

function receiptDate(text: string) {
  const iso = text.match(/\b(20\d\d)[./-](\d\d?)[./-](\d\d?)\b/);
  const local = text.match(/\b(\d\d?)[./-](\d\d?)[./-](20\d\d)\b/);
  const parts = iso ? iso.slice(1) : local && Number(local[1]) > 12 ? [local[3], local[2], local[1]] : [];
  if (!parts.length) return;
  const day = parts.map((n) => n!.padStart(2, '0')).join('-');
  const date = new Date(day);
  if (!isNaN(+date) && date.toISOString().startsWith(day)) return day;
}

export function parseReceipt(text: string, fallback: CurrencyCode): Scan {
  const rows = text
    .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '')
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean);
  const currency = detectCurrency(text);
  const cur = currency ?? fallback;
  const merchant = rows.find(r=>/^(merchant|store|商户|商家)\s*[:：]/i.test(r))?.replace(/^[^:：]+[:：]\s*/,'');
  const description = merchant?.slice(0,80) || rows.find((r) => /[\p{L}]{2}/u.test(r) && !/\b(receipt|invoice|total|tax|gst|tel)\b|^\d|合计/i.test(r))?.slice(0, 80);
  const result: Scan = { description, currency, date: receiptDate(text), lines: [], charges: [] };
  const totals = new Set<string>();
  const fees=['','','',''];
  const seen=new Set<number>();
  for (const row of rows) {
    const match = row.match(/([\d][\d.,]*)\s*(?:[A-Z]{3})?$/);
    if (!match || !match.index) continue;
    const label = row.slice(0, match.index).trim();
    if (/[-−(]\s*(?:[A-Z$]+)?\s*$/i.test(label) || /refund|change|cash|tendered|balance brought|找零|退款/i.test(label)) continue;
    let raw = match[1]!;
    if (/^\d{1,3}(,\d{3})+(\.\d{2})?$/.test(raw)) raw = raw.replaceAll(',', '');
    else if (/^\d{1,3}(\.\d{3})+(,\d{2})?$/.test(raw)) raw = raw.replaceAll('.', '').replace(',', '.');
    const value = tryParseAmount(raw, cur);
    if (!value) continue;
    const amount = formatAmount(value, cur).replaceAll(',', '');
    if (/sub\s*total|小计|小計/i.test(label)) continue;
    if (/\b(total|amount due|amount payable|net payable)\b|合计|总计|实付|總計|应付/i.test(label) && !/tax|gst|vat|discount|saving/i.test(label))
      totals.add(amount);
    else if (/\b(tax|gst|vat|tip|service|svc|discount|voucher)\b|服务费|折扣|消费税/i.test(label)) {
      result.charges.push(row);
      const i=/service|svc|服务费/i.test(label)?1:/tip/i.test(label)?2:/discount|voucher|折扣/i.test(label)?3:0;
      fees[i]=seen.has(i)||/incl|含税/i.test(label)?'':amount;
      seen.add(i);
    }
    else if (
      row !== description && !/^merchant|^store:|商户|商家/i.test(row) &&
      /[\p{L}]/u.test(label) &&
      !/\b(date|time|card|tel|order|invoice|receipt)\b|[/:]\d/i.test(label) &&
      (CURRENCIES[cur].decimals === 0 || /[.,]\d\d$/.test(raw))
    )
      result.lines.push({ name: label.slice(0, 60), amount });
  }
  if (currency && totals.size === 1 && !/refund|退款/i.test(text)) result.amount = [...totals][0];
  if(currency&&seen.size)result.fees=fees;
  return result;
}

export async function recognize(file: File, chinese: boolean, signal: AbortSignal) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const root = location.origin + '/ocr';
  const worker = await createWorker(chinese ? 'eng+chi_sim' : 'eng', OEM.LSTM_ONLY, {
    workerPath: root + '/worker.min.js',
    corePath: root + '/core.wasm.js',
    langPath: root,
    workerBlobURL: false,
    errorHandler: () => {},
  });
  const stop = () => {
    void worker.terminate();
  };
  signal.addEventListener('abort', stop);
  try {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    return (await worker.recognize(file)).data.text;
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
