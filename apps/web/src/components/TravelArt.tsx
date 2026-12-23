import { Plane } from 'lucide-react';
import { Logo } from './Logo.tsx';

/** Decorative luggage illustration. All shapes ship with the offline shell. */
export function TravelArt({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 500 400" className={className}>
      <defs>
        <linearGradient id="shell" x2=".65" y2="1">
          <stop stopColor="#ffc165" />
          <stop offset=".46" stopColor="#ff8336" />
          <stop offset="1" stopColor="#ea4710" />
        </linearGradient>
        <linearGradient id="rim" x2=".2" y2="1">
          <stop stopColor="#ff9332" />
          <stop offset="1" stopColor="#b73009" />
        </linearGradient>
        <radialGradient id="ground">
          <stop stopColor="#772700" stopOpacity=".26" />
          <stop offset="1" stopColor="#772700" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="250" cy="202" r="165" fill="#ffad57" opacity=".16" />
      <ellipse cx="250" cy="364" rx="165" ry="22" fill="url(#ground)" />
      <path d="M66 236C-4 171 102 102 117 153S17 139 188 94Q330 60 400 90"
        fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="6 10" strokeLinecap="round" opacity=".55" />
      <g transform="translate(398 52) rotate(23 30 30)">
        <Plane size={62} strokeWidth={1.25} fill="currentColor" />
      </g>
      <g transform="rotate(-10 242 230)">
        <path d="M206 146V49H278V146" stroke="#90929c" strokeWidth="11" fill="none" />
        <rect x="196" y="39" width="92" height="24" rx="10" fill="#31303a" />
        {[163, 305].map((x) => <rect key={x} x={x} y="314" width="25" height="38" rx="12" fill="#31303a" />)}
        <rect x="122" y="120" width="238" height="210" rx="36" fill="url(#rim)" />
        <rect x="133" y="119" width="219" height="211" rx="35" fill="#682d21" />
        <rect x="142" y="119" width="223" height="210" rx="35" fill="url(#shell)" />
        <rect x="148" y="125" width="211" height="197" rx="31" stroke="#ffdb91" strokeOpacity=".55" strokeWidth="3" fill="none" />
        {[172, 203, 234, 265, 296, 327].map((x) => (
          <g key={x}>
            <rect x={x} y="149" width="13" height="149" rx="7" fill="#a53208" opacity=".21" />
            <rect x={x + 3} y="152" width="11" height="147" rx="6" fill="#ffcf76" opacity=".52" />
          </g>
        ))}
        <g transform="translate(165 174) rotate(-6)">
          <rect x="-6" y="-5" width="102" height="102" rx="25" fill="#8d2d09" opacity=".3" />
          <rect x="-6" y="-7" width="102" height="102" rx="25" fill="white" />
          <svg width="90" height="90"><Logo className="size-full" title="" /></svg>
        </g>
      </g>
      <g transform="translate(277 242) rotate(13)">
        <rect y="5" width="168" height="87" rx="12" fill="#652819" opacity=".15" />
        <rect width="168" height="87" rx="12" fill="#fffdf6" />
        <path d="M118 0V87" stroke="#d0c7bb" strokeDasharray="5 4" strokeWidth="2" />
        <Plane x={15} y={12} size={28} color="#da4a0a" />
        <path d="M52 26H99M20 55H99M20 69H69" stroke="#323441" strokeLinecap="round" strokeWidth="6" />
        {[132, 136, 142, 150, 154].map((x, i) =>
          <path key={x} d={`M${x} 15v57`} stroke="#323441" strokeWidth={i === 2 ? 5 : 2} />
        )}
      </g>
    </svg>
  );
}
