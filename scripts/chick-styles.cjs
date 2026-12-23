// Regenerate the optional install icons after updating favicon.svg.
const fs = require('node:fs'),
  { chromium } = require('@playwright/test');
const outfits = {
  lagoon: [
    '#197970',
    '<path d="M89 169 Q128 23 260 45 Q396 49 420 171Z" fill="#173257"/><path d="M70 161 Q248 110 443 162 L436 185 Q250 150 79 185Z" fill="#fff"/><path d="M256 68v55m-25-35h50m-55 14q31 49 60 0" stroke="#ffd36b" stroke-width="11" fill="none"/><path d="M256 399l-56-30v66zm0 0 56-30v66z" fill="#173257"/>',
  ],
  berry: [
    '#813f74',
    '<path d="M112 167 Q102 15 248 41 Q392 28 405 157Z" fill="#d21d57"/><circle cx="238" cy="48" r="39" fill="#fff"/><path d="M118 161 Q260 106 399 156" stroke="#fff0e9" stroke-width="47" stroke-linecap="round" fill="none"/><path d="M149 384 Q260 429 370 380" stroke="#d21d57" stroke-width="54" stroke-linecap="round" fill="none"/>',
  ],
  sunset: [
    '#f96d31',
    '<path d="M114 221h284" stroke="#28203a" stroke-width="19"/><path d="M126 213h111q-7 111-102 49zm146 0h111l-9 49q-84 59-102-49" fill="#28203a"/><path d="M151 250l24-23m127 25 25-25" stroke="white" stroke-width="11" stroke-linecap="round"/>',
  ],
};
(async () => {
  const root = 'apps/web/public/',
    b = await chromium.launch({ channel: 'msedge' });
  try {
    const p = await b.newPage({ viewport: { width: 512, height: 512 } });
    for (const [name, [color, art]] of Object.entries(outfits)) {
      const logo = fs
        .readFileSync(root + 'favicon.svg', 'utf8')
        .replace('#FF7A3D', color)
        .replace('</g></svg>', art + '</g></svg>');
      const manifest = JSON.parse(fs.readFileSync('apps/web/dist/manifest.webmanifest', 'utf8'));
      manifest.theme_color = color;
      manifest.icons = [];
      for (const n of [192, 512]) {
        const src = '/icons/' + name + '-' + n + '.png';
        await p.setContent('<style>body{margin:0}svg{width:' + n + 'px}</style>' + logo);
        await p.locator('svg').screenshot({ path: root + src, omitBackground: true });
        manifest.icons.push({ src, sizes: n + 'x' + n, type: 'image/png', purpose: 'any' });
      }
      fs.writeFileSync(root + name + '.webmanifest', JSON.stringify(manifest));
    }
  } finally {
    await b.close();
  }
})();
