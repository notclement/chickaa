import { tr } from '../lib/language.ts';
import { useState } from 'react';
import { Button } from '../ui/index.tsx';
import { money } from '../lib/money.ts';
import type { TripStats } from '../lib/tripStats.ts';
import { CATEGORY } from '../lib/categories.ts';

export function RecapImage({ name, stats, currency }: { name: string; stats: TripStats; currency: string }) {
  const [style, pick] = useState('Classic');
  const [error, setError] = useState('');
  const share = async () => {
    try {
      const blob = await recapBlob(name, stats, currency, style);
      const file = new File([blob], 'ChickAA.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError('Unable to create image on this device.');
    }
  };
  return (
    <>
      <label className="block py-2 text-sm">
        Image template{' '}
        <select className="rounded-xl bg-cream p-2" value={style} onChange={(e) => pick(e.target.value)}>
          {['Classic', 'Sunset story', 'Lagoon story'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <Button variant="secondary" onClick={share}>
        {tr('Share recap image')}
      </Button>
      <p className="text-xs">{error || 'Includes trip name, total and top categories. No member names.'}</p>
    </>
  );
}

export async function recapBlob(name: string, stats: TripStats, currency: string, style = 'Classic') {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  const story = style !== 'Classic';
  canvas.height = story ? 1920 : 1200;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = style === 'Lagoon story' ? '#d0f6f0' : style === 'Sunset story' ? '#ffdfca' : '#fff6ea';
  ctx.fillRect(0, 0, 1080, canvas.height);
  if (story) {
    ctx.fillStyle = style === 'Lagoon story' ? '#9ce0d5' : '#ffb788';
    for (const [x, y] of [
      [100, 30],
      [990, 1830],
    ]) {
      ctx.beginPath();
      ctx.arc(x!, y!, 280, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.translate(0, 360);
  }
  const text = (s: string, y: number, size = 42, color = '#202126') => {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + size + 'px system-ui';
    ctx.fillText(s, 76, y, 928);
  };
  text('ChickAA   ·   别鸡较', 110, 40, '#ac3906');
  text(name, 260, 78);
  text(currency + ' ' + money(stats.total, currency), 405, 90, '#ac3906');
  text(stats.count + ' expenses across ' + stats.days + ' spending days', 475);
  stats.byCategory.slice(0, 5).forEach((row, i) => {
    const y = 600 + i * 108;
    text(CATEGORY[row.category].label + '    ' + money(row.total, currency), y, 36);
    ctx.fillStyle = '#ff7a3d';
    ctx.fillRect(76, y + 20, Number((row.total * 928n) / stats.total), 16);
  });
  text('chickaa.com', 1140, 32);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw Error();
  return blob;
}
