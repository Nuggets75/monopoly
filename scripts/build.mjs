// bundles the browser pages and the server into dist/
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'dist'), pub = join(out, 'public');
// one id per build: the server tells a browser that still runs an older page to reload
const BUILD = JSON.stringify(`${JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version}-${Date.now().toString(36)}`);
rmSync(pub, { recursive: true, force: true });
mkdirSync(join(pub, 'fonts'), { recursive: true });
const web = { bundle: true, format: 'esm', target: 'es2022', minify: true, sourcemap: true, jsx: 'automatic', jsxImportSource: 'preact', define: { __BUILD__: BUILD }, logLevel: 'warning' };
await build({ ...web, entryPoints: [join(root, 'client/main.tsx')], outfile: join(pub, 'client.js') });
await build({ ...web, entryPoints: [join(root, 'client/admin.tsx')], outfile: join(pub, 'admin.js') });
for (const f of ['index.html', 'admin.html', 'style.css', 'icon.svg']) cpSync(join(root, 'client', f), join(pub, f));
cpSync(join(root, 'client/sounds'), join(pub, 'sounds'), { recursive: true });
// the player pieces are modelled in code (tokens/) and written out as files
await build({ entryPoints: [join(root, 'tokens/build.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: join(out, 'tokens.mjs'), logLevel: 'warning' });
execFileSync(process.execPath, [join(out, 'tokens.mjs'), join(pub, 'pieces')], { stdio: 'inherit' });
const font = (pkg, name) => cpSync(join(root, 'node_modules/@fontsource', pkg, 'files', `${name}.woff2`), join(pub, 'fonts', `${name}.woff2`));
for (const w of [400, 500, 600, 700, 900]) { font('jost', `jost-latin-${w}-normal`); font('jost', `jost-latin-ext-${w}-normal`); }
font('passion-one', 'passion-one-latin-400-normal');
font('yellowtail', 'yellowtail-latin-400-normal');
await build({ entryPoints: [join(root, 'server/main.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['ws'], define: { __BUILD__: BUILD }, outfile: join(out, 'server.js'), sourcemap: true, logLevel: 'warning' });
for (const f of readdirSync(pub)) if (/\.(js|css|svg|html)$/.test(f)) writeFileSync(join(pub, f + '.gz'), gzipSync(readFileSync(join(pub, f)), { level: 9 }));
console.log('built', BUILD);
