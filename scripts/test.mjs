// bundles and runs the simulation: npm test -- 300, with randomly changed content: npm test -- mess 300
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
await build({ entryPoints: ['test/sim.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/test/sim.js', logLevel: 'warning', sourcemap: true });
process.exit(spawnSync(process.execPath, ['--enable-source-maps', 'dist/test/sim.js', ...(process.argv[2] === 'mess' ? [] : ['run']), ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1);
