// Run every rooms test: npm test (in rooms/) or npm run test:rooms (in the repo root).
// Each test file runs in its own Node process, so one failure doesn't hide the rest.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'run.mjs' && f !== 'd1-local.mjs').sort();
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--no-warnings', path.join(dir, f)], { encoding: 'utf8' });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${f}`);
  if (!ok) console.log((r.stdout + r.stderr).trim().split('\n').slice(0, 15).map((l) => '      ' + l).join('\n'));
}
console.log(`\n${files.length - failed}/${files.length} test files passed`);
process.exit(failed ? 1 : 0);
