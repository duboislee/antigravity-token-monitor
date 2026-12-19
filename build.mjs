import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const result = await esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'app.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: 'es2020',
});

const bundleCode = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = fs.readFileSync(path.join(__dirname, 'src', 'template.html'), 'utf8');
const html = template.replace('__APP_BUNDLE__', () => bundleCode);

const outPath = path.join(__dirname, 'ui', 'dashboard.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Built ${outPath} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
