import { useState, useLayoutEffect } from 'react';
import { Card } from '../ui/index.tsx';
export const styles = { classic: 'Original', lagoon: 'Sailor', berry: 'Snow day', sunset: 'Beach' };
type Style = keyof typeof styles;
function read(): Style {
  try {
    const s = localStorage.getItem('chickaa.style');
    if (s && Object.hasOwn(styles, s)) return s as Style;
  } catch {}
  return 'classic';
}
export function useStyle() {
  const [style, set] = useState(read);
  useLayoutEffect(() => {
    const change = () => set(read());
    window.addEventListener('chick-style', change);
    window.addEventListener('storage', change);
    return () => {
      window.removeEventListener('chick-style', change);
      window.removeEventListener('storage', change);
    };
  }, []);
  return style;
}
export function Appearance() {
  const style = useStyle();
  useLayoutEffect(() => {
    document.documentElement.dataset.chick = style;
    const custom = style !== 'classic';
    for (const el of document.querySelectorAll<HTMLLinkElement>(
      'link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]',
    )) {
      el.dataset.original ??= el.getAttribute('href') ?? '';
      el.dataset.type ??= el.type;
      el.href = custom
        ? el.rel === 'manifest'
          ? '/' + style + '.webmanifest'
          : '/icons/' + style + '-192.png'
        : el.dataset.original;
      if (el.rel === 'icon') el.type = custom ? 'image/png' : el.dataset.type;
    }
  }, [style]);
  return null;
}
export function StylePicker() {
  const style = useStyle(),
    [msg, set] = useState('');
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-bold">Theme, mascot & app icon</summary>
        <div className="my-3 grid grid-cols-2 gap-2">
          {Object.entries(styles).map(([id, title]) => (
            <button
              key={id}
              aria-pressed={id === style}
              className="rounded-2xl bg-cream p-3 text-sm aria-pressed:ring-2 aria-pressed:ring-tangerine-600"
              onClick={() => {
                try {
                  localStorage.setItem('chickaa.style', id);
                  window.dispatchEvent(new Event('chick-style'));
                  set('Style saved on this device.');
                } catch {
                  set('Device storage unavailable.');
                }
              }}
            >
              <img alt="" className="mx-auto mb-2 size-14" src={'/icons/' + (id === 'classic' ? 'icon' : id) + '-192.png'} />
              {title}
            </button>
          ))}
        </div>
        <p className="text-sm">
          Choose a look before installing. Home screen icons depend on your browser and may stay unchanged after installation.
        </p>
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}
