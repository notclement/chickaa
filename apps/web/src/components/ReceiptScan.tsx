import {tr} from '../lib/language.ts';
import { useEffect, useRef, useState } from 'react';
import { parseReceipt, recognize, type Scan } from '../lib/receipt.ts';
import { Button, Card, FormError } from '../ui/index.tsx';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';

type Fields = Pick<Scan, 'amount' | 'currency' | 'description' | 'date'>;
export function ReceiptScan({
  current,
  onApply,
  hasPhoto,
}: {
  current: Required<Fields>;
  onApply: (fields: Scan, photo?: File) => void;
  hasPhoto: boolean;
}) {
  const [photo, setPhoto] = useState<File>();
  const [url, setUrl] = useState('');
  const [chinese, setChinese] = useState(false);
  const [share, setShare] = useState(false);
  const [scan, setScan] = useState<Scan>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Fields>({});
  const latest = useRef(current);
  latest.current = current;
  const task = useRef<AbortController | null>(null);
  useUnsavedChanges(!!photo);
  useEffect(() => {
    if (!photo) return;
    const src = URL.createObjectURL(photo);
    setUrl(src);
    return () => {
      URL.revokeObjectURL(src);
      task.current?.abort();
    };
  }, [photo]);
  async function pick(file?: File) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024 || !file.type.startsWith('image/')) return setError('Choose an image up to 20 MB.');
    setError('');
    setPhoto(file);
    setShare(false);
    const ac = new AbortController();
    task.current = ac;
    const timeout = setTimeout(() => {
      if (ac.signal.aborted || task.current !== ac) return;
      ac.abort();
      setPhoto(undefined);
      setError('Scan timed out. Try a smaller image or enter the expense manually.');
    }, 60000);
    ac.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const text = await recognize(file, chinese, ac.signal);
      if (ac.signal.aborted) return;
      const result = parseReceipt(text, current.currency);
      setScan(result);
      setSelected({
        description: latest.current.description ? undefined : result.description,
        amount: !latest.current.amount && result.currency === latest.current.currency ? result.amount : undefined,
      });
    } catch {
      if (!ac.signal.aborted) {
        setPhoto(undefined);
        setError('Couldn’t read the receipt. Try a clear JPEG or enter it manually.');
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  function clear() {
    task.current?.abort();
    setPhoto(undefined);
    setUrl('');
    setScan(undefined);
    setShare(false);
  }
  return (
    <Card className="mb-4">
      {!photo ? (
        <>
          <p className="text-sm font-bold">{tr("Scan receipt · Supporter preview")}</p>
          <p className="mt-1 text-xs text-ink-700">Read on this device. The first scan downloads the reader. Review before saving.</p>
          <label className="flex gap-2 py-2 text-sm">
            <input type="checkbox" checked={chinese} onChange={(e) => setChinese(e.target.checked)} /> Include simplified Chinese
          </label>
          <div className="flex gap-2">
            {['Take photo', 'Choose image'].map((title, i) => (
              <label key={title} className="flex-1 cursor-pointer rounded-xl bg-cream p-3 text-center text-sm font-bold focus-within:ring-2">
                {title}
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture={i === 0 ? 'environment' : undefined}
                  onChange={(e) => {
                    void pick(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            ))}
          </div>
        </>
      ) : (
        <>
          {url && <img src={url} alt="Receipt preview" className="mx-auto max-h-64 rounded-xl" />}
          {!scan ? (
            <p role="status" className="py-3">
              Reading receipt…
            </p>
          ) : (
            <>
              <p className="mt-3 font-bold">Review suggested fields</p>
            {!scan.currency && <p className="text-sm text-owes">Currency unclear. Check the currency and enter the amount manually.</p>}
            {scan.currency && scan.currency !== current.currency && <p className="text-sm text-owes">Different currency detected. Check both amount and currency.</p>}
              {(['description', 'amount', 'currency', 'date'] as const).map((key) => (
                <label key={key} className="flex items-center gap-2 border-b border-ink-900/10 py-3 text-sm">
                  <input
                    type="checkbox"
                    disabled={!scan[key]}
                    checked={!!selected[key]}
                    onChange={(e) => setSelected({ ...selected, [key]: e.target.checked ? scan[key] : undefined })}
                  />
                  <span className="min-w-0 break-words">
                    <b className="capitalize">{key}</b> {current[key] || 'Blank'} → {scan[key] || 'Check manually'}
                  </span>
                </label>
              ))}
              {scan.charges.map((row, i) => (
                <p className="text-sm" key={i}>
                  {row}
                </p>
              ))}
              <label className="flex gap-2 py-3 text-sm">
                <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
                {hasPhoto ? 'Replace the existing photo' : 'Attach photo'} on save. Everyone in this trip can see it.
              </label>
              <Button
                type="button"
                block
                onClick={() => {
                  onApply({ ...selected, lines: scan.lines, charges: scan.charges, fees: scan.fees }, share ? photo : undefined);
                  clear();
                }}
              >
                {tr("Apply selected fields")}
              </Button>
            </>
          )}
          <Button type="button" variant="ghost" block onClick={clear}>
            {tr("Cancel scan")}
          </Button>
        </>
      )}
      <FormError message={error} />
    </Card>
  );
}
