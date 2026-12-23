import Papa from 'papaparse';
import { formatAmount, parseAmount, isCurrencyCode } from '@chickaa/core';
import type { CreateExpenseRequest, Member } from '@chickaa/contracts';

export function readSplitwise(text: string, members: Pick<Member, 'userId' | 'displayName'>[]) {
  const file = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy', delimiter: ',' });
  const [columns, ...rows] = file.data;
  if (
    file.errors.length ||
    columns
      ?.slice(0, 5)
      .map((x) => x.trim().toLowerCase())
      .join() !== 'date,description,category,cost,currency' ||
    columns.length < 7
  )
    throw Error('Expected Splitwise columns Date, Description, Category, Cost, Currency and member names.');
  const ids = columns.slice(5).map((col) => {
    const matches = members.filter((m) => m.displayName.replace(/ \(guest\)$/, '').toLowerCase() === col.trim().toLowerCase());
    if (matches.length !== 1) throw Error('Add or rename a member to match ' + col + ' exactly once.');
    return matches[0]!.userId;
  });
  if (new Set(ids).size !== ids.length) throw Error('Duplicate member columns.');
  const result: Omit<CreateExpenseRequest, 'clientId'>[] = [];
  for (const [i, row] of rows.entries()) {
    const [date, description, category, total, cur, ...values] = row.map((v) => v.trim());
    if (!date && /total balance/i.test(description ?? '')) continue;
    const fail = Error(
      'Check row ' +
        (i + 2) +
        '. Use single-payer expenses, matching currencies and balanced shares. Remove payment rows before importing.',
    );
    if (
      !description ||
      description.length > 80 ||
      !date ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !cur ||
      !isCurrencyCode(cur) ||
      !total ||
      values.length !== ids.length ||
      /payment|settlement/i.test(category ?? '')
    )
      throw fail;
    const cost = parseAmount(total, cur);
    const net = values.map((v) =>
      !v || /^0(\.0+)?$/.test(v) ? 0n : (v.startsWith('-') ? -1n : 1n) * parseAmount(v.replace(/^[-+]/, ''), cur),
    );
    const payer = net.findIndex((n) => n > 0n);
    if (net.filter((n) => n > 0n).length !== 1 || net[payer]! > cost || net.reduce((s, n) => s + n, 0n) !== 0n) throw fail;
    const fmt = (n: bigint) => formatAmount(n, cur).replaceAll(',', '');
    const amounts = ids
      .map((userId, j) => ({ userId, n: (j === payer ? cost : 0n) - net[j]! }))
      .filter((x) => x.n > 0n)
      .map((x) => ({ userId: x.userId, amount: fmt(x.n) }));
    result.push({
      description,
      expenseDate: date,
      currency: cur,
      amount: fmt(cost),
      payers: [{ userId: ids[payer]!, amount: fmt(cost) }],
      split: { type: 'exact', amounts },
      notes: 'Splitwise import · ' + category,
    });
  }
  if (!result.length || result.length > 100) throw Error('Select a file containing 1 to 100 expenses.');
  return result;
}
