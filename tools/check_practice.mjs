// Generates every ESAT question family many times and checks the output is well formed.
// node tools/check_practice.mjs [samples]
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../web/practice.js', import.meta.url), 'utf8');
new Function(src)();
const P = globalThis.Practice, N = Number(process.argv[2]) || 400;
let bad = 0;
for (const f of P.FAMILIES) {
  for (let i = 0; i < N; i++) {
    const q = P.question(f, i * 7919 + 13), all = [q.q, q.sol, ...q.opts].join(' | ');
    const why = q.opts.length !== 5 ? 'not 5 options' : new Set(q.opts).size !== 5 ? 'duplicate options'
      : !(q.ans >= 0 && q.ans < 5) ? 'bad answer index' : /NaN|undefined|Infinity|null|\[object/.test(all) ? 'bad value' : '';
    if (why) { bad++; if (bad < 15) console.log(`${f.id} seed ${i}: ${why}\n  ${q.q}\n  ${q.opts.join(' / ')}`); }
  }
}
const ids = new Set(P.FAMILIES.map(f => f.id));
console.log(`${P.FAMILIES.length} families (${ids.size} unique ids), ${P.FAMILIES.length * N} questions, ${bad} problems`);
if (process.argv[3] === 'show') for (const f of P.FAMILIES) { const q = P.question(f, 42); console.log(`\n[${f.mod} ${f.id}] ${q.q}\n  ${q.opts.map((o, i) => (i === q.ans ? '*' : ' ') + 'ABCDE'[i] + ' ' + o).join('   ')}\n  -> ${q.sol}`); }
process.exit(bad ? 1 : 0);
