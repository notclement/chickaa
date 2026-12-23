import { copyFileSync, mkdirSync } from 'node:fs';
const dir = 'public/ocr';
mkdirSync(dir, { recursive: true });
for (const lang of ['eng', 'chi_sim']) {
  const name = lang + '.traineddata.gz';
  copyFileSync('node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + name, dir + '/' + name);
}
copyFileSync('node_modules/tesseract.js/dist/worker.min.js', dir + '/worker.min.js');
copyFileSync('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', dir + '/core.wasm.js');
