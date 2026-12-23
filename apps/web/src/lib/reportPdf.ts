import { PDFDocument } from 'pdf-lib';

export type ReportGroup = { title: string; rows: string[] };

/** Canvas preserves the device's glyph fallback for CJK, currency symbols and emoji. */
export async function reportBytes(title: string, groups: ReportGroup[]) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const canvas = document.createElement('canvas');
  canvas.width = 1190;
  canvas.height = 1684;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Use Print to save this report instead.');
  let y = 0;
  function start() {
    ctx!.fillStyle = '#fff';
    ctx!.fillRect(0, 0, 1190, 1684);
    ctx!.fillStyle = '#9c3a12';
    ctx!.font = 'bold 24px sans-serif';
    ctx!.fillText('ChickAA   /   Trip summary', 72, 78);
    ctx!.fillText(String(pdf.getPageCount() + 1), 1070, 78);
    ctx!.font = 'bold 42px sans-serif';
    ctx!.fillStyle = '#252122';
    ctx!.fillText(title, 72, 148, 1040);
    y = 180;
  }
  async function finish() {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
    if (!blob) throw new Error('Use Print to save this report instead.');
    const image = await pdf.embedJpg(await blob.arrayBuffer());
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  start();
  for (const group of groups) {
    if (!group.rows.length) continue;
    const heading = (continued = false) => {
      ctx.fillStyle = '#fff2e4';
      ctx.fillRect(64, y, 1062, 58);
      ctx.fillStyle = '#78330d';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(group.title + (continued ? ' (continued)' : ''), 82, y + 38);
      y += 65;
      ctx.font = '24px sans-serif';
      ctx.fillStyle = '#252122';
    };
    if (y > 1440) {
      await finish();
      start();
    }
    heading();
    for (const row of group.rows) {
      const lines: string[] = [];
      let line = '';
      for (const ch of row) {
        if (ctx.measureText(line + ch).width > 1020) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
      lines.push(line);
      if (y + lines.length * 36 + 16 > 1590 && lines.length < 34) {
        await finish();
        start();
        heading(true);
      }
      for (const text of lines) {
        if (y > 1550) {
          await finish();
          start();
          heading(true);
        }
        ctx.fillText(text, 82, y + 29);
        y += 36;
      }
      y += 12;
      ctx.fillStyle = '#e8e3df';
      ctx.fillRect(72, y - 5, 1040, 1);
      ctx.fillStyle = '#252122';
    }
    y += 24;
  }
  await finish();
  return new Uint8Array(await pdf.save());
}
export async function downloadReport(name:string,title:string,groups:ReportGroup[]){
  const url = URL.createObjectURL(new Blob([await reportBytes(title,groups)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
