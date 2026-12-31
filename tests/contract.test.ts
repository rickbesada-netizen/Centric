// Every call the app makes must match a function in cloud/setup.sql, argument for argument.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
const sql = readFileSync('cloud/setup.sql', 'utf8'), fns: Record<string, { all: string[]; must: string[] }> = {};
for (const m of sql.matchAll(/function public\.(hm_\w+)\(([^)]*)\)/g)) {
  const a = m[2].split(',').map(x => x.trim()).filter(Boolean);
  fns[m[1]] = { all: a.map(x => x.split(' ')[0]), must: a.filter(x => !/ default /.test(x)).map(x => x.split(' ')[0]) };
}
const code = ['App.tsx', ...readdirSync('src').filter(f => f !== 'demo.ts').map(f => `src/${f}`)].map(f => readFileSync(f, 'utf8')).join('\n');
test('app calls match the database', () => {
  let n = 0;
  for (const m of code.matchAll(/(?:rpc(?:<[^(]*>)?|act)\('(hm_\w+)'(?:, \{([^\n]*))?/g)) {
    const f = fns[m[1]]; assert.ok(f, `${m[1]} is not in the database`); n++;
    const own = (m[2] ?? '').split(/(?:rpc|act)[<(]/)[0], used = [...own.matchAll(/\b(p_\w+|p):/g)].map(x => x[1]);
    for (const u of used) assert.ok(f.all.includes(u), `${m[1]} has no ${u}`);
    for (const r of f.must) assert.ok(used.includes(r), `${m[1]} needs ${r}`);
  }
  assert.ok(n >= 20, `only found ${n} calls`);
  for (const f of Object.keys(fns)) assert.ok(code.includes(`'${f}'`), `${f} is never used`);
});
