/* Practice: ESAT question generators, olympiad and past-paper catalogues, and the daily maths list.
   Shared by the PC app (web/) and the phone app (mobile/). No dependencies, no DOM.

   Data it reads and writes in data.json:
     practice: [{ id, date, at, src, ref, title, topic?, result, secs?, note? }]
       src    'esat' | 'bmo' | 'madas' | 'review' | 'other'
       result 'right' | 'part' | 'wrong' | 'skip'
     scores entries from the Past papers page carry  paper: '<group>/<year>/<paper>'  and  mins
     settings.daily: { review, esat, bmo, madas } daily targets
*/
(function (root) {
  'use strict';

  /* ---------- small helpers ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  const isoDate = t => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  function rng(seed) {                                 /* mulberry32 */
    let a = typeof seed === 'number' ? seed >>> 0 : hash(String(seed));
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  const int = (r, a, b) => a + Math.floor(r() * (b - a + 1));
  const pick = (r, list) => list[Math.floor(r() * list.length)];
  function shuffle(r, list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
  const round = (x, dp = 6) => Math.round(x * 10 ** dp) / 10 ** dp;
  const MINUS = '−';
  /* 12, 2.5, −3 (proper minus sign) */
  const num = x => { const v = round(x, 4); return (v < 0 ? MINUS : '') + String(Math.abs(v)); };
  /* exact fraction n/d, reduced: "3/4", "−5/2", "7" */
  function frac(n, d = 1) {
    if (d < 0) { n = -n; d = -d; }
    const g = gcd(n, d); n /= g; d /= g;
    return d === 1 ? num(n) : `${n < 0 ? MINUS : ''}${Math.abs(n)}/${d}`;
  }
  /* k√n simplified: surd(1, 12) -> "2√3", surd(1, 16) -> "4" */
  function surd(k, n) {
    let out = 1, inside = n;
    for (let f = 2; f * f <= inside; f++) while (inside % (f * f) === 0) { inside /= f * f; out *= f; }
    const c = k * out;
    if (inside === 1) return num(c);
    return `${c === 1 ? '' : c === -1 ? MINUS : num(c)}√${inside}`;
  }
  const SUP = { '-': '⁻', '−': '⁻', '+': '⁺', '(': '⁽', ')': '⁾', x: 'ˣ', n: 'ⁿ', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const sup = n => String(n).split('').map(c => SUP[c] || c).join('');
  /* a + b√q with tidy signs */
  function surdSum(a, b, q) {
    if (!b) return num(a);
    const s = Math.abs(b) === 1 ? `√${q}` : `${Math.abs(b)}√${q}`;
    if (!a) return (b < 0 ? MINUS : '') + s;
    return `${num(a)} ${b < 0 ? MINUS : '+'} ${s}`;
  }
  /* polynomial terms -> "x² − 6x + 4" */
  function poly(terms) {
    let out = '';
    for (const [c, p] of terms) {
      if (!c) continue;
      const a = Math.abs(c), v = p === 0 ? String(a) : `${a === 1 ? '' : a}${p === 1 ? 'x' : `x${sup(p)}`}`;
      out += out ? ` ${c < 0 ? MINUS : '+'} ${v}` : `${c < 0 ? MINUS : ''}${v}`;
    }
    return out || '0';
  }
  const signed = c => (c < 0 ? ` ${MINUS} ${Math.abs(c)}` : ` + ${c}`);

  /* Build a 5-option multiple choice: correct first, then distinct wrong answers, then fillers. */
  function mcq(r, correct, wrong, filler) {
    const seen = new Set([correct]), opts = [correct];
    for (const w of wrong) if (w != null && !seen.has(String(w))) { seen.add(String(w)); opts.push(String(w)); if (opts.length === 5) break; }
    let guard = 0;
    while (opts.length < 5 && filler && guard++ < 60) { const w = String(filler(r)); if (!seen.has(w)) { seen.add(w); opts.push(w); } }
    const order = shuffle(r, opts.map((o, i) => i));
    return { opts: order.map(i => opts[i]), ans: order.indexOf(0) };
  }
  const near = (x, fmt = num) => r => fmt(x + pick(r, [-3, -2, -1, 1, 2, 3, 4]) * (Math.abs(x) >= 20 ? Math.max(1, Math.round(Math.abs(x) / 10)) : 1));
  const pct = v => (v === 0 ? 'No change' : `${num(Math.abs(v))}% ${v > 0 ? 'increase' : 'decrease'}`);
  const money = v => `£${Number.isInteger(round(v, 6)) ? round(v, 6) : round(v, 2).toFixed(2)}`;

  /* ---------- ESAT question families ----------
     Each gen(r) returns { q, opts, ans, sol } with fresh numbers. Questions are no-calculator, like the real test.
     topic is the ESAT topic key in curriculum/esat.json, so attempts feed back into that topic. */
  const T = (unit, topic) => `esat/${unit}/${topic}`;
  const FAMILIES = [
    /* ===== Mathematics 1 ===== */
    { id: 'pct-change', mod: 'M1', topic: T('m1/ratio', 'percent-change'), name: 'Successive percentage change',
      gen(r) {
        const a = pick(r, [10, 20, 25, 30, 40, 50, 60]), b = pick(r, [10, 20, 25, 40, 50]);
        const v = ((100 + a) * (100 - b) - 10000) / 100;
        return { q: `A price rises by ${a}%, and then the new price falls by ${b}%. What is the overall percentage change?`,
          ...mcq(r, pct(v), [pct(a - b), pct(-v), pct(a - b + a * b / 100), pct(a + b)], near(v, pct)),
          sol: `Multipliers: ${(100 + a) / 100} × ${(100 - b) / 100} = ${round((100 + a) * (100 - b) / 10000)}, so ${pct(v).toLowerCase()}. Percentages of different amounts don't just add.` };
      } },
    { id: 'reverse-pct', mod: 'M1', topic: T('m1/ratio', 'percent-change'), name: 'Reverse percentage',
      gen(r) {
        const p = pick(r, [5, 10, 15, 20, 25, 30, 40]), P = 20 * int(r, 2, 20), N = P * (100 + p) / 100;
        return { q: `After a ${p}% increase, a bike costs £${N}. What did it cost before the increase?`,
          ...mcq(r, money(P), [money(N * (100 - p) / 100), money(N - p), money(N / (1 - p / 100)), money(P - 20)], near(P, money)),
          sol: `£${N} is ${100 + p}% of the old price, so old price = ${N} ÷ ${(100 + p) / 100} = £${P}. Taking ${p}% off £${N} is the classic trap.` };
      } },
    { id: 'ratio-share', mod: 'M1', topic: T('m1/ratio', 'ratio'), name: 'Sharing in a ratio',
      gen(r) {
        const [a, b] = pick(r, [[3, 2], [5, 3], [4, 1], [7, 4], [5, 2], [9, 5], [7, 3]]), k = int(r, 3, 15), d = k * (a - b);
        return { q: `Some money is shared between Ali and Ben in the ratio ${a} : ${b}. Ali gets £${d} more than Ben. How much money was shared?`,
          ...mcq(r, money(k * (a + b)), [money(d * (a + b)), money(k * a), money(d * a / b), money(k * (a + b) + d)], near(k * (a + b), money)),
          sol: `The difference is ${a - b} part${a - b > 1 ? 's' : ''} = £${d}, so 1 part = £${k}. Total = ${a + b} parts = £${k * (a + b)}.` };
      } },
    { id: 'inverse-prop', mod: 'M1', topic: T('m1/ratio', 'proportion'), name: 'Inverse proportion',
      gen(r) {
        const X = int(r, 1, 3), m = pick(r, [2, 3]), Y = 36 * int(r, 1, 4), X2 = X * m;
        return { q: `y is inversely proportional to x². When x = ${X}, y = ${Y}. Find y when x = ${X2}.`,
          ...mcq(r, num(Y / (m * m)), [num(Y / m), num(Y * m * m), num(Y * m), num(Y / (2 * m))], near(Y / (m * m))),
          sol: `y = k/x², k = ${Y} × ${X * X} = ${Y * X * X}. At x = ${X2}: y = ${Y * X * X}/${X2 * X2} = ${num(Y / (m * m))}. Multiplying x by ${m} divides y by ${m * m}.` };
      } },
    { id: 'similar-volume', mod: 'M1', topic: T('m1/geometry', 'similarity'), name: 'Similar solids',
      gen(r) {
        const [a, b] = pick(r, [[1, 2], [2, 3], [1, 3], [3, 4], [2, 5]]), k = int(r, 1, 5);
        return { q: `Two mathematically similar cylinders have surface areas in the ratio ${a * a} : ${b * b}. The smaller one has volume ${a ** 3 * k} cm³. What is the volume of the larger one?`,
          ...mcq(r, `${b ** 3 * k} cm³`, [`${a * b * b * k} cm³`, `${a * a * b * k} cm³`, `${b ** 3 * k * a} cm³`, `${(b ** 3 - a ** 3) * k} cm³`], r2 => `${b ** 3 * k + int(r2, 1, 9) * k} cm³`),
          sol: `Area ratio ${a * a} : ${b * b} → length ratio ${a} : ${b} → volume ratio ${a ** 3} : ${b ** 3}. ${a ** 3 * k} × ${b ** 3}/${a ** 3} = ${b ** 3 * k} cm³.` };
      } },
    { id: 'std-form', mod: 'M1', topic: T('m1/number', 'standard-form'), name: 'Standard form',
      gen(r) {
        const a = pick(r, [1.5, 2, 2.5, 3, 4, 5, 6, 8, 1.2]), b = pick(r, [2, 3, 4, 5, 6, 8, 2.5]), m = int(r, -6, 9), n = int(r, -8, 7);
        let p = round(a * b), e = m + n;
        while (p >= 10) { p = round(p / 10); e++; }
        const sf = (c, x) => `${num(c)} × 10${sup(x)}`;
        return { q: `Work out (${sf(a, m)}) × (${sf(b, n)}), giving your answer in standard form.`,
          ...mcq(r, sf(p, e), [sf(p, e - 1), sf(p, e + 1), sf(round(a * b), m + n === e ? e + 1 : m + n), sf(p, m * n)], r2 => sf(p, e + int(r2, -3, 3))),
          sol: `${num(a)} × ${num(b)} = ${num(a * b)}, and 10${sup(m)} × 10${sup(n)} = 10${sup(m + n)}. Adjust to standard form: ${sf(p, e)}.` };
      } },
    { id: 'surd-expand', mod: 'M1', topic: T('m1/number', 'surds'), name: 'Expanding surds',
      gen(r) {
        const q = pick(r, [2, 3, 5, 6, 7]), p = int(r, 1, 6); let s = int(r, 1, 6); if (s === p) s = p + 1;
        return { q: `Expand and simplify (${p} + √${q})(${s} ${MINUS} √${q}).`,
          ...mcq(r, surdSum(p * s - q, s - p, q), [surdSum(p * s + q, s - p, q), surdSum(p * s - q, p - s, q), num(p * s - q), surdSum(p * s + q, p + s, q)], r2 => surdSum(p * s - q + int(r2, -3, 3), s - p, q)),
          sol: `${p}×${s} − ${p}√${q} + ${s}√${q} − (√${q})² = ${p * s} − ${q} + ${s - p}√${q} = ${surdSum(p * s - q, s - p, q)}.` };
      } },
    { id: 'prob-no-replace', mod: 'M1', topic: T('m1/probability', 'combined'), name: 'Without replacement',
      gen(r) {
        const R = int(r, 2, 7), B = int(r, 2, 7), n = R + B;
        return { q: `A bag has ${R} red and ${B} blue counters. Two are taken at random without replacement. What is the probability they are the same colour?`,
          ...mcq(r, frac(R * (R - 1) + B * (B - 1), n * (n - 1)), [frac(R * R + B * B, n * n), frac(2 * R * B, n * (n - 1)), frac(R * (R - 1), n * (n - 1)), frac(R * (R - 1) + B * (B - 1), n * n)], r2 => frac(int(r2, 1, n * (n - 1) - 1), n * (n - 1))),
          sol: `P(RR) + P(BB) = (${R}/${n})(${R - 1}/${n - 1}) + (${B}/${n})(${B - 1}/${n - 1}) = ${R * (R - 1) + B * (B - 1)}/${n * (n - 1)} = ${frac(R * (R - 1) + B * (B - 1), n * (n - 1))}.` };
      } },
    { id: 'mean-remove', mod: 'M1', topic: T('m1/statistics', 'averages'), name: 'Changing a mean',
      gen(r) {
        let n, m2, x, total, g = 0;
        do { n = int(r, 5, 12); m2 = int(r, 8, 30); x = int(r, 1, 60); total = m2 * (n - 1) + x; } while (total % n && g++ < 200);
        const m = total / n;
        return { q: `${n} numbers have a mean of ${num(m)}. One number, ${x}, is removed. What is the mean of the remaining numbers?`,
          ...mcq(r, num(m2), [num(round((total - x) / n, 2)), num(m - x / n), num(m2 + 1), num(m2 - 1)], near(m2)),
          sol: `Total = ${n} × ${num(m)} = ${total}. Remove ${x}: ${total - x}, over ${n - 1} numbers → ${num(m2)}.` };
      } },
    { id: 'sector', mod: 'M1', topic: T('m1/geometry', 'area-volume'), name: 'Sector perimeter',
      gen(r) {
        const t = pick(r, [30, 40, 45, 60, 72, 90, 120, 135, 150]), rad = pick(r, [3, 4, 5, 6, 8, 9, 10, 12]);
        const pi = c => (c === '1' ? 'π' : `${c}π`), k = frac(t * rad, 180);
        return { q: `A sector of a circle has radius ${rad} cm and angle ${t}°. What is its perimeter?`,
          ...mcq(r, `${2 * rad} + ${pi(k)} cm`, [`${pi(k)} cm`, `${rad} + ${pi(k)} cm`, `${2 * rad} + ${pi(frac(t * rad * rad, 360))} cm`, `${2 * rad} + ${pi(frac(t * rad, 90))} cm`], r2 => `${2 * rad} + ${pi(frac(t * rad + 180 * int(r2, 1, 3), 180))} cm`),
          sol: `Arc = (${t}/360) × 2π × ${rad} = ${pi(k)}. Perimeter = arc + two radii = ${2 * rad} + ${pi(k)} cm.` };
      } },
    { id: 'index-solve', mod: 'M1', topic: T('m1/number', 'indices'), name: 'Index equation',
      gen(r) {
        const [a, p, q] = pick(r, [[2, 3, 2], [2, 2, 1], [2, 3, 1], [2, 4, 3], [2, 4, 2], [3, 3, 2], [3, 2, 1], [3, 3, 1], [5, 2, 1]]), k = pick(r, [1, 2, 3, -1, -2]);
        const x = frac(q * k, p - q);
        return { q: `Solve ${a ** p}${sup('x')} = ${a ** q}${sup(`(x${k < 0 ? '−' : '+'}${Math.abs(k)})`)}.`,
          ...mcq(r, `x = ${x}`, [`x = ${num(k)}`, `x = ${num(q * k)}`, `x = ${frac(p * k, p - q)}`, `x = ${frac(-q * k, p - q)}`], r2 => `x = ${frac(q * k + int(r2, 1, 4), p - q)}`),
          sol: `Write both as powers of ${a}: ${a}${sup(`${p}x`)} = ${a}${sup(`${q}x${k < 0 ? '-' : '+'}${Math.abs(q * k)}`)}. So ${p}x = ${q}x ${k < 0 ? MINUS : '+'} ${Math.abs(q * k)}, x = ${x}.` };
      } },
    { id: 'cuboid-diag', mod: 'M1', topic: T('m1/geometry', 'pythagoras-trig'), name: '3D Pythagoras',
      gen(r) {
        const [a, b, c, d] = pick(r, [[1, 2, 2, 3], [2, 3, 6, 7], [1, 4, 8, 9], [4, 4, 7, 9], [2, 6, 9, 11], [6, 6, 7, 11], [2, 10, 11, 15], [3, 4, 12, 13]]), k = pick(r, [1, 1, 2, 3]);
        return { q: `A cuboid measures ${a * k} cm by ${b * k} cm by ${c * k} cm. How long is the diagonal from one corner to the opposite corner?`,
          ...mcq(r, `${d * k} cm`, [`${(a + b + c) * k} cm`, `${surd(k, a * a + b * b)} cm`, `${surd(k, b * b + c * c)} cm`, `${(d + 1) * k} cm`], r2 => `${d * k + int(r2, -4, 4)} cm`),
          sol: `d² = ${a * k}² + ${b * k}² + ${c * k}² = ${(a * a + b * b + c * c) * k * k}, so d = ${d * k} cm.` };
      } },
    { id: 'avg-speed', mod: 'M1', topic: T('m1/units', 'compound'), name: 'Average speed',
      gen(r) {
        const [u, v] = pick(r, [[30, 60], [40, 60], [20, 30], [60, 90], [12, 24], [10, 15], [30, 70], [40, 120], [45, 90]]);
        const ans = 2 * u * v / (u + v);
        return { q: `A cyclist rides from A to B at ${u} km/h and straight back at ${v} km/h. What is the average speed for the whole trip?`,
          ...mcq(r, `${num(ans)} km/h`, [`${num((u + v) / 2)} km/h`, `${num(u * v / (u + v))} km/h`, `${num(v - u)} km/h`, `${num(ans + 2)} km/h`], r2 => `${num(ans + int(r2, -6, 6))} km/h`),
          sol: `Take a distance d each way. Time = d/${u} + d/${v}. Average = 2d ÷ time = 2×${u}×${v}/(${u}+${v}) = ${num(ans)} km/h, not the mean of the speeds.` };
      } },
    { id: 'simultaneous', mod: 'M1', topic: T('m1/algebra', 'simultaneous'), name: 'Simultaneous equations',
      gen(r) {
        let x, y, a, b, d, e, g = 0;
        do { x = int(r, -4, 6); y = int(r, -4, 6); a = int(r, 1, 5); b = int(r, 1, 5); d = int(r, 1, 5); e = int(r, 1, 5); } while ((a * -e - b * d === 0 || x === y) && g++ < 50);
        return { q: `${a === 1 ? '' : a}x + ${b === 1 ? '' : b}y = ${num(a * x + b * y)} and ${d === 1 ? '' : d}x ${MINUS} ${e === 1 ? '' : e}y = ${num(d * x - e * y)}. What is x ${MINUS} y?`,
          ...mcq(r, num(x - y), [num(x + y), num(y - x), num(x * y), num(x - y + 2)], near(x - y)),
          sol: `Eliminate one variable: x = ${num(x)}, y = ${num(y)}. So x − y = ${num(x - y)}. Check both equations.` };
      } },
    { id: 'venn-cond', mod: 'M1', topic: T('m1/probability', 'conditional'), name: 'Conditional probability',
      gen(r) {
        const both = int(r, 2, 9), onlyF = int(r, 3, 15), onlyG = int(r, 3, 15), neither = int(r, 2, 12);
        const N = both + onlyF + onlyG + neither, F = both + onlyF, G = both + onlyG;
        return { q: `In a group of ${N} students, ${F} study French, ${G} study German and ${neither} study neither. A student who studies German is picked at random. What is the probability they also study French?`,
          ...mcq(r, frac(both, G), [frac(both, N), frac(both, F), frac(G, N), frac(F, N)], r2 => frac(int(r2, 1, G - 1), G)),
          sol: `Both = ${F} + ${G} + ${neither} − ${N} = ${both}. Given German (${G} students): ${both}/${G} = ${frac(both, G)}.` };
      } },
    { id: 'quad-turning', mod: 'M1', topic: T('m1/algebra', 'quadratics'), name: 'Turning point',
      gen(r) {
        const h = int(r, -6, 6) || 2, k = int(r, -9, 9), b = -2 * h, c = h * h + k;
        const pt = (x, y) => `(${num(x)}, ${num(y)})`;
        return { q: `What are the coordinates of the turning point of y = ${poly([[1, 2], [b, 1], [c, 0]])}?`,
          ...mcq(r, pt(h, k), [pt(-h, k), pt(h, -k), pt(b, c), pt(-h, c)], r2 => pt(h + int(r2, -2, 2), k + int(r2, -3, 3))),
          sol: `Complete the square: (x ${h < 0 ? '+' : '−'} ${Math.abs(h)})² ${k < 0 ? '−' : '+'} ${Math.abs(k)}. Turning point ${pt(h, k)}.` };
      } },

    /* ===== Mathematics 2 ===== */
    { id: 'discriminant', mod: 'M2', topic: T('m2/algebra-functions', 'discriminant'), name: 'Discriminant',
      gen(r) {
        const c = int(r, 2, 7), none = r() < 0.6, B = 2 * c;
        const inside = `${MINUS}${B} < k < ${B}`, outside = `k < ${MINUS}${B} or k > ${B}`;
        return { q: `For which values of k does x² + kx + ${c * c} = 0 have ${none ? 'no real roots' : 'two distinct real roots'}?`,
          ...mcq(r, none ? inside : outside, [none ? outside : inside, `${MINUS}${c} < k < ${c}`, `${MINUS}${B} ≤ k ≤ ${B}`, `k < ${MINUS}${c} or k > ${c}`, `${MINUS}${4 * c * c} < k < ${4 * c * c}`]),
          sol: `Discriminant k² − 4(${c * c}) = k² − ${4 * c * c}. ${none ? `No real roots: k² < ${4 * c * c}, so ${inside}.` : `Two roots: k² > ${4 * c * c}, so ${outside}.`}` };
      } },
    { id: 'log-eq', mod: 'M2', topic: T('m2/exp-log', 'laws'), name: 'Log equation',
      gen(r) {
        const [a, x, d, n] = pick(r, [[2, 4, 2, 3], [2, 8, 6, 4], [2, 8, 4, 5], [2, 16, 12, 6], [2, 16, 8, 7], [2, 2, 1, 1], [3, 9, 6, 3], [3, 27, 24, 4], [2, 4, 3, 2], [3, 3, 2, 1]]);
        const other = d - x;
        return { q: `Solve log${sub(a)}x + log${sub(a)}(x ${MINUS} ${d}) = ${n}.`,
          ...mcq(r, `x = ${x}`, [`x = ${x} or x = ${num(other)}`, `x = ${num(other)}`, `x = ${num(x - d)}`, `x = ${num(a ** n / 2)}`], r2 => `x = ${x + int(r2, 1, 5)}`),
          sol: `log${sub(a)}[x(x − ${d})] = ${n} → x² − ${d}x − ${a ** n} = 0 → (x − ${x})(x + ${-other}) = 0. x = ${num(other)} is rejected (log of a negative), so x = ${x}.` };
      } },
    { id: 'stationary', mod: 'M2', topic: T('m2/differentiation', 'stationary'), name: 'Stationary point',
      gen(r) {
        const p = int(r, 1, 4), q = int(r, -6, 10), max = r() < 0.5;
        const v = max ? 2 * p ** 3 + q : -2 * p ** 3 + q;
        return { q: `What is the y-coordinate of the local ${max ? 'maximum' : 'minimum'} of y = ${poly([[1, 3], [-3 * p * p, 1], [q, 0]])}?`,
          ...mcq(r, num(v), [num(-v + 2 * q), num(q), num(max ? p ** 3 + q : -(p ** 3) + q), num(max ? 4 * p ** 3 + q : -4 * p ** 3 + q)], near(v)),
          sol: `dy/dx = 3x² − ${3 * p * p} = 0 → x = ±${p}. y'' = 6x, so the ${max ? 'maximum' : 'minimum'} is at x = ${max ? MINUS : ''}${p}: y = ${num(v)}.` };
      } },
    { id: 'definite', mod: 'M2', topic: T('m2/integration', 'integrals'), name: 'Definite integral',
      gen(r) {
        const b = pick(r, [1, 2, 3, 4]), a = pick(r, [3, 6, 9]), c = pick(r, [-4, -2, 2, 4, 6]);
        const v = a * b ** 3 / 3 + c * b * b / 2;
        return { q: `Evaluate ∫ from 0 to ${b} of (${poly([[a, 2], [c, 1]])}) dx.`,
          ...mcq(r, num(v), [num(a * b ** 3 + c * b * b), num(2 * a * b + c), num(a * b ** 3 / 2 + c * b * b), num(v + c)], near(v)),
          sol: `[${a / 3 === 1 ? '' : a / 3}x³ ${c < 0 ? '−' : '+'} ${Math.abs(c / 2) === 1 ? '' : Math.abs(c / 2)}x²] from 0 to ${b} = ${num(a * b ** 3 / 3)} ${c < 0 ? '−' : '+'} ${num(Math.abs(c * b * b / 2))} = ${num(v)}.` };
      } },
    { id: 'ap-sum', mod: 'M2', topic: T('m2/sequences-series', 'arithmetic'), name: 'Arithmetic series',
      gen(r) {
        const a = int(r, -5, 12), d = pick(r, [2, 3, 4, 5, -2, -3]), n = pick(r, [10, 12, 15, 20, 24]);
        const S = n / 2 * (2 * a + (n - 1) * d);
        return { q: `An arithmetic series has first term ${num(a)} and common difference ${num(d)}. What is the sum of the first ${n} terms?`,
          ...mcq(r, num(S), [num(n / 2 * (2 * a + n * d)), num(a + (n - 1) * d), num(n / 2 * (a + (n - 1) * d)), num(n * (a + (n - 1) * d))], near(S)),
          sol: `S = n/2 (2a + (n − 1)d) = ${n / 2} × (${2 * a} + ${(n - 1) * d}) = ${num(S)}.` };
      } },
    { id: 'gp-sum', mod: 'M2', topic: T('m2/sequences-series', 'geometric'), name: 'Geometric series',
      gen(r) {
        const a = int(r, 1, 6), ratio = pick(r, [2, 3, 2]), n = int(r, 4, ratio === 3 ? 6 : 8);
        const S = a * (ratio ** n - 1) / (ratio - 1);
        return { q: `Find the sum of the first ${n} terms of the geometric series ${a} + ${a * ratio} + ${a * ratio * ratio} + …`,
          ...mcq(r, num(S), [num(a * ratio ** (n - 1)), num(a * (ratio ** (n + 1) - 1) / (ratio - 1)), num(a * (ratio ** n - 1)), num(a * (ratio ** (n - 1) - 1) / (ratio - 1))], near(S)),
          sol: `S = a(rⁿ − 1)/(r − 1) = ${a}(${ratio}${sup(n)} − 1)/${ratio - 1} = ${num(S)}.` };
      } },
    { id: 'binomial', mod: 'M2', topic: T('m2/sequences-series', 'binomial'), name: 'Binomial coefficient',
      gen(r) {
        const n = int(r, 4, 7), k = int(r, 1, 3), a = int(r, 1, 3), b = pick(r, [1, 2, 3, -1, -2]);
        const C = (N, K) => { let c = 1; for (let i = 0; i < K; i++) c = c * (N - i) / (i + 1); return c; };
        const v = C(n, k) * a ** (n - k) * b ** k;
        return { q: `What is the coefficient of x${sup(k === 1 ? '' : k)} in the expansion of (${a} ${b < 0 ? MINUS : '+'} ${Math.abs(b) === 1 ? '' : Math.abs(b)}x)${sup(n)}?`,
          ...mcq(r, num(v), [num(C(n, k) * b ** k), num(C(n, k) * a ** k * b ** (n - k)), num(a ** (n - k) * b ** k), num(-v)], near(v)),
          sol: `Term = ${n}C${k} × ${a}${sup(n - k)} × (${Math.abs(b) === 1 ? (b < 0 ? MINUS : '') : num(b)}x)${sup(k)} = ${C(n, k)} × ${a ** (n - k)} × ${num(b ** k)} = ${num(v)}.` };
      } },
    { id: 'trig-count', mod: 'M2', topic: T('m2/trigonometry', 'equations'), name: 'Counting trig solutions',
      gen(r) {
        const k = int(r, 1, 4), fn = pick(r, ['sin', 'cos']), c = pick(r, ['1/2', `${MINUS}1/2`, '√3/2', '1/3', '1']);
        const v = c === '1' ? k : 2 * k;
        return { q: `How many solutions does ${fn}(${k === 1 ? '' : k}x) = ${c} have for 0° ≤ x < 360°?`,
          ...mcq(r, String(v), [String(c === '1' ? 2 * k : k), String(2 * v), String(v + 1), String(Math.max(1, v - 1)), String(4 * k)], r2 => String(int(r2, 0, 12))),
          sol: c === '1' ? `${fn} = 1 once per cycle, and ${fn}(${k}x) has ${k} cycle${k > 1 ? 's' : ''} in 0°–360°: ${v} solutions.`
            : `${fn}(θ) = ${c} twice per cycle, and ${fn}(${k}x) completes ${k} cycle${k > 1 ? 's' : ''} for x in [0°, 360°): ${v} solutions.` };
      } },
    { id: 'circle-radius', mod: 'M2', topic: T('m2/coordinate-geometry', 'circles'), name: 'Circle from its equation',
      gen(r) {
        let g, f, rad, c, guard = 0;
        do { g = int(r, -5, 5); f = int(r, -5, 5); rad = int(r, 2, 8); c = g * g + f * f - rad * rad; } while ((!g && !f) && guard++ < 20);
        const eq = `x² + y²${g ? signed(-2 * g).replace(/(\d+)$/, '$1x') : ''}${f ? signed(-2 * f).replace(/(\d+)$/, '$1y') : ''}${c ? signed(c) : ''} = 0`;
        return { q: `A circle has equation ${eq}. What is its radius?`,
          ...mcq(r, String(rad), [sqOrNull(g * g + f * f + c), String(rad * rad), sqOrNull(4 * g * g + 4 * f * f - c), String(rad + 1), String(rad - 1 || rad + 2)], r2 => String(rad + int(r2, -3, 3))),
          sol: `Complete the square: (x ${g < 0 ? '+' : '−'} ${Math.abs(g)})² + (y ${f < 0 ? '+' : '−'} ${Math.abs(f)})² = ${g * g} + ${f * f} ${c < 0 ? '+' : '−'} ${Math.abs(c)} = ${rad * rad}. Radius ${rad}, centre (${num(g)}, ${num(f)}).` };
      } },
    { id: 'tangent', mod: 'M2', topic: T('m2/differentiation', 'tangents'), name: 'Tangent intercept',
      gen(r) {
        const b = int(r, -5, 5), c = int(r, -6, 8), p = pick(r, [-3, -2, -1, 1, 2, 3, 4]);
        const v = c - p * p;
        return { q: `The tangent to y = ${poly([[1, 2], [b, 1], [c, 0]])} at x = ${num(p)} crosses the y-axis at (0, k). What is k?`,
          ...mcq(r, num(v), [num(c + p * p), num(p * p + b * p + c), num(c - 2 * p * p), num(c)], near(v)),
          sol: `Gradient 2(${num(p)}) ${b < 0 ? '−' : '+'} ${Math.abs(b)} = ${num(2 * p + b)}, point (${num(p)}, ${num(p * p + b * p + c)}). y-intercept = ${num(p * p + b * p + c)} − ${num(2 * p + b)}×${num(p)} = ${num(v)}.` };
      } },
    { id: 'area-curve', mod: 'M2', topic: T('m2/integration', 'area'), name: 'Area under a curve',
      gen(r) {
        const a = int(r, 2, 6);
        return { q: `What is the area enclosed between the curve y = x(${a} ${MINUS} x) and the x-axis?`,
          ...mcq(r, frac(a ** 3, 6), [frac(a ** 3, 3), frac(a ** 3, 2), frac(a * a, 2), frac(a ** 3, 12)], r2 => frac(a ** 3 + int(r2, 1, 12), 6)),
          sol: `Roots 0 and ${a}. ∫₀^${a} (${a}x − x²) dx = ${a}·${a}²/2 − ${a}³/3 = ${frac(a ** 3, 6)}.` };
      } },
    { id: 'transform', mod: 'M2', topic: T('m2/graphs', 'transformations'), name: 'Transforming a point',
      gen(r) {
        const p = int(r, -4, 5), q = int(r, -4, 6), A = pick(r, [2, 3, -1, -2]), h = pick(r, [-3, -2, -1, 1, 2, 3]), v = pick(r, [-3, -1, 1, 2, 4]);
        const pt = (x, y) => `(${num(x)}, ${num(y)})`;
        const fx = `${A === -1 ? MINUS : A < 0 ? MINUS + -A : A}f(x ${h < 0 ? '+' : MINUS} ${Math.abs(h)})${signed(v)}`;
        return { q: `The point (${num(p)}, ${num(q)}) lies on y = f(x). Which point must lie on y = ${fx}?`,
          ...mcq(r, pt(p + h, A * q + v), [pt(p - h, A * q + v), pt(p + h, A * (q + v)), pt(p - h, A * q - v), pt(p + h, q + v)], r2 => pt(p + h, A * q + v + int(r2, -3, 3))),
          sol: `x − ${num(h)} inside shifts right by ${num(h)}: x → ${num(p + h)}. Outside: stretch by ${num(A)}, then shift ${num(v)}: y → ${num(A)}×${num(q)} ${v < 0 ? '−' : '+'} ${Math.abs(v)} = ${num(A * q + v)}.` };
      } },

    /* ===== Physics (g = 10 m s⁻², no calculator) ===== */
    { id: 'drop', mod: 'PH', topic: T('physics/mechanics', 'kinematics'), name: 'Falling object',
      gen(r) {
        const t = int(r, 1, 6), h = 5 * t * t, askT = r() < 0.5;
        return askT
          ? { q: `A stone is dropped from rest from a height of ${h} m. Ignoring air resistance, how long does it take to reach the ground? (g = 10 m s⁻²)`,
            ...mcq(r, `${t} s`, [`${2 * t} s`, `${num(t / 2)} s`, `${num(h / 10)} s`, `${surd(1, h)} s`], r2 => `${t + int(r2, 1, 4)} s`),
            sol: `s = ½gt² → ${h} = 5t² → t² = ${t * t}, t = ${t} s.` }
          : { q: `A stone is dropped from rest from a height of ${h} m. Ignoring air resistance, how fast is it moving when it hits the ground? (g = 10 m s⁻²)`,
            ...mcq(r, `${10 * t} m s⁻¹`, [`${5 * t} m s⁻¹`, `${20 * t} m s⁻¹`, `${2 * h} m s⁻¹`, `${surd(1, 10 * h)} m s⁻¹`], r2 => `${10 * t + 5 * int(r2, 1, 3)} m s⁻¹`),
            sol: `v² = 2gh = 20 × ${h} = ${20 * h}, v = ${10 * t} m s⁻¹.` };
      } },
    { id: 'projectile', mod: 'PH', topic: T('physics/mechanics', 'kinematics'), name: 'Horizontal projectile',
      gen(r) {
        const t = int(r, 1, 5), h = 5 * t * t, v = pick(r, [4, 5, 6, 8, 10, 12, 15, 20]);
        return { q: `A ball is thrown horizontally at ${v} m s⁻¹ from the top of a cliff ${h} m high. How far from the foot of the cliff does it land? (g = 10 m s⁻², no air resistance)`,
          ...mcq(r, `${v * t} m`, [`${num(v * t / 2)} m`, `${2 * v * t} m`, `${v * h / 10} m`, `${v * h} m`], r2 => `${v * t + int(r2, 1, 9)} m`),
          sol: `Vertical: ${h} = 5t² → t = ${t} s. Horizontal speed is constant: ${v} × ${t} = ${v * t} m.` };
      } },
    { id: 'energy-speed', mod: 'PH', topic: T('physics/mechanics', 'energy'), name: 'Energy to speed',
      gen(r) {
        const [h, v] = pick(r, [[0.8, 4], [1.8, 6], [3.2, 8], [5, 10], [7.2, 12], [12.8, 16], [20, 20], [45, 30]]), m = pick(r, [0.5, 2, 3, 4]);
        return { q: `A ${num(m)} kg block slides from rest down a frictionless slope, dropping a vertical height of ${num(h)} m. What is its speed at the bottom? (g = 10 m s⁻²)`,
          ...mcq(r, `${v} m s⁻¹`, [`${num(20 * h)} m s⁻¹`, `${num(v / 2)} m s⁻¹`, `${num(round(v / Math.SQRT2, 1))} m s⁻¹`, `${num(10 * h)} m s⁻¹`], r2 => `${v + 2 * int(r2, 1, 4)} m s⁻¹`),
          sol: `mgh = ½mv² so the mass cancels: v² = 2gh = ${num(20 * h)}, v = ${v} m s⁻¹.` };
      } },
    { id: 'motor-power', mod: 'PH', topic: T('physics/mechanics', 'energy'), name: 'Efficiency and power',
      gen(r) {
        let m, h, t, e, out, g = 0;
        do { m = pick(r, [2, 4, 5, 10, 20, 50]); h = pick(r, [2, 3, 5, 6, 10, 12]); t = pick(r, [2, 4, 5, 10, 20]); e = pick(r, [20, 25, 40, 50, 80]); out = m * 10 * h / t; }
        while ((!Number.isInteger(out) || (out * 100) % e) && g++ < 200);
        const inP = out * 100 / e;
        return { q: `A motor lifts a ${m} kg load through ${h} m at constant speed in ${t} s. The motor is ${e}% efficient. What is its input power? (g = 10 N/kg)`,
          ...mcq(r, `${num(inP)} W`, [`${num(out)} W`, `${num(out * e / 100)} W`, `${num(m * 10 * h)} W`, `${num(inP * t)} W`], r2 => `${num(inP + 10 * int(r2, 1, 5))} W`),
          sol: `Useful power = mgh/t = ${m * 10 * h}/${t} = ${num(out)} W. Input = useful ÷ ${e / 100} = ${num(inP)} W.` };
      } },
    { id: 'circuit', mod: 'PH', topic: T('physics/electricity', 'series-parallel'), name: 'Series-parallel circuit',
      gen(r) {
        const [r2, r3] = pick(r, [[6, 3], [4, 4], [12, 6], [10, 10], [20, 5], [12, 4], [6, 6], [30, 6], [8, 8]]), r1 = int(r, 1, 10);
        const R = r1 + r2 * r3 / (r2 + r3), I = pick(r, [0.5, 1, 1.5, 2, 3]), V = I * R;
        return { q: `A ${r1} Ω resistor is in series with a ${r2} Ω and a ${r3} Ω resistor connected in parallel. The battery provides ${num(V)} V. What current flows through the ${r1} Ω resistor?`,
          ...mcq(r, `${num(I)} A`, [`${num(round(V / (r1 + r2 + r3), 2))} A`, `${num(round(V / r1, 2))} A`, `${num(round(V / (r1 + r2), 2))} A`, `${num(I * 2)} A`], r2_ => `${num(I + 0.5 * int(r2_, 1, 4))} A`),
          sol: `Parallel pair: ${r2}×${r3}/(${r2}+${r3}) = ${num(r2 * r3 / (r2 + r3))} Ω. Total ${num(R)} Ω. I = ${num(V)}/${num(R)} = ${num(I)} A, and all of it passes through the ${r1} Ω resistor.` };
      } },
    { id: 'charge-energy', mod: 'PH', topic: T('physics/electricity', 'power'), name: 'Energy from current',
      gen(r) {
        const I = pick(r, [0.5, 2, 3, 4, 5]), V = pick(r, [6, 12, 20, 24, 230]), t = pick(r, [2, 5, 10, 15]);
        const E = V * I * t * 60;
        return { q: `A current of ${num(I)} A flows through a heater connected to ${V} V for ${t} minutes. How much energy is transferred?`,
          ...mcq(r, `${num(E / 1000)} kJ`, [`${num(V * I * t / 1000)} kJ`, `${num(I * t * 60 / 1000)} kJ`, `${num(V * I * t * 3600 / 1000)} kJ`, `${num(E / 100)} kJ`], r2 => `${num(E / 1000 + int(r2, 1, 6))} kJ`),
          sol: `E = VIt = ${V} × ${num(I)} × ${t * 60} s = ${num(E)} J = ${num(E / 1000)} kJ. Minutes must become seconds.` };
      } },
    { id: 'half-life', mod: 'PH', topic: T('physics/radioactivity', 'half-life'), name: 'Half-life',
      gen(r) {
        const n = int(r, 2, 5), A0 = 2 ** n * pick(r, [25, 50, 75, 100, 125]), T = pick(r, [2, 3, 5, 6, 8]);
        return { q: `A sample has an activity of ${A0} Bq. Its half-life is ${T} hours. What is its activity after ${n * T} hours?`,
          ...mcq(r, `${A0 / 2 ** n} Bq`, [`${num(A0 / (2 * n))} Bq`, `${A0 / 2 ** (n - 1)} Bq`, `${A0 / 2 ** (n + 1)} Bq`, `${A0 - A0 / 2 ** n} Bq`], r2 => `${A0 / 2 ** n + 5 * int(r2, 1, 6)} Bq`),
          sol: `${n * T} h is ${n} half-lives: ${A0} ÷ 2${sup(n)} = ${A0 / 2 ** n} Bq.` };
      } },
    { id: 'momentum', mod: 'PH', topic: T('physics/mechanics', 'forces'), name: 'Momentum collision',
      gen(r) {
        let m1, m2, u, v, g = 0;
        do { m1 = pick(r, [1, 2, 3, 4, 5, 6]); m2 = pick(r, [1, 2, 3, 4, 6, 9]); u = pick(r, [2, 3, 4, 5, 6, 8, 10, 12]); v = m1 * u / (m1 + m2); } while (!Number.isInteger(v * 2) && g++ < 100);
        return { q: `A ${m1} kg trolley moving at ${u} m s⁻¹ hits a stationary ${m2} kg trolley and they stick together. What is their speed just after?`,
          ...mcq(r, `${num(v)} m s⁻¹`, [`${num(u / 2)} m s⁻¹`, `${num(round(m1 * u / m2, 2))} m s⁻¹`, `${num(u)} m s⁻¹`, `${num(round((m1 + m2) * u / m1, 2))} m s⁻¹`], r2 => `${num(v + 0.5 * int(r2, 1, 5))} m s⁻¹`),
          sol: `Momentum is conserved: ${m1} × ${u} = (${m1} + ${m2})v, so v = ${m1 * u}/${m1 + m2} = ${num(v)} m s⁻¹. (Kinetic energy is not conserved here.)` };
      } },
    { id: 'wave', mod: 'PH', topic: T('physics/waves', 'properties'), name: 'Wave equation',
      gen(r) {
        const [f, lam] = pick(r, [[0.5, 68], [0.85, 40], [1.7, 20], [3.4, 10], [6.8, 5], [0.34, 100], [1.36, 25]]);
        return { q: `Sound travels at 340 m s⁻¹ in air. What is the wavelength of a ${num(f)} kHz sound wave?`,
          ...mcq(r, `${lam} cm`, [`${lam * 10} cm`, `${num(lam / 10)} cm`, `${num(round(f * 1000 / 340 * 100, 2))} cm`, `${lam * 100} cm`], r2 => `${lam + int(r2, 1, 9)} cm`),
          sol: `λ = v/f = 340/${num(f * 1000)} = ${num(lam / 100)} m = ${lam} cm. Convert kHz to Hz first.` };
      } },
    { id: 'shc', mod: 'PH', topic: T('physics/thermal', 'heat-capacity'), name: 'Heating water',
      gen(r) {
        let m, dT, P, t, g = 0;
        do { m = pick(r, [0.5, 1, 1.5, 2]); dT = pick(r, [20, 25, 40, 50, 60, 80]); P = pick(r, [1000, 1200, 1500, 2000, 2100, 2400, 3000]); t = m * 4200 * dT / P; } while (!Number.isInteger(t) && g++ < 200);
        return { q: `A ${P} W kettle heats ${num(m)} kg of water by ${dT} °C. Water's specific heat capacity is 4200 J kg⁻¹ K⁻¹. Assuming no energy is lost, how long does it take?`,
          ...mcq(r, `${t} s`, [`${num(m * 4200 * dT)} s`, `${num(round(m * 4200 * (dT + 273) / P, 0))} s`, `${num(round(t / 60, 1))} s`, `${2 * t} s`], r2 => `${t + 10 * int(r2, 1, 9)} s`),
          sol: `E = mcΔT = ${num(m)} × 4200 × ${dT} = ${num(m * 4200 * dT)} J. t = E/P = ${t} s. A change of ${dT} °C is a change of ${dT} K.` };
      } },
    { id: 'pressure-depth', mod: 'PH', topic: T('physics/matter', 'pressure'), name: 'Pressure at depth',
      gen(r) {
        const h = pick(r, [2, 3, 5, 8, 10, 15, 20, 30]), total = r() < 0.5;
        const ans = total ? 100 + 10 * h : 10 * h;
        return { q: `Water has density 1000 kg m⁻³. ${total ? 'Atmospheric pressure is 100 kPa. What is the total pressure' : 'What is the pressure due to the water alone'} at a depth of ${h} m? (g = 10 N/kg)`,
          ...mcq(r, `${ans} kPa`, [`${total ? 10 * h : 100 + 10 * h} kPa`, `${100 * h} kPa`, `${total ? 100 + h : h} kPa`, `${ans * 10} kPa`], r2 => `${ans + 5 * int(r2, 1, 6)} kPa`),
          sol: `p = ρgh = 1000 × 10 × ${h} = ${10 * h * 1000} Pa = ${10 * h} kPa${total ? `, plus 100 kPa from the air = ${ans} kPa` : ''}.` };
      } },
    { id: 'transformer', mod: 'PH', topic: T('physics/magnetism', 'transformers'), name: 'Transformer',
      gen(r) {
        const [Np, Ns] = pick(r, [[200, 50], [100, 400], [500, 25], [60, 1200], [400, 100], [50, 250]]), Vp = pick(r, [12, 20, 40, 230, 240]), askI = r() < 0.4;
        if (askI) {
          const Ip = pick(r, [0.5, 1, 2, 4, 5]), Is = Ip * Np / Ns;
          return { q: `An ideal transformer has ${Np} turns on the primary coil and ${Ns} on the secondary. The primary current is ${num(Ip)} A. What is the secondary current?`,
            ...mcq(r, `${num(Is)} A`, [`${num(Ip * Ns / Np)} A`, `${num(Ip)} A`, `${num(Is * 2)} A`, `${num(round(Is / 4, 3))} A`], r2 => `${num(Is + int(r2, 1, 5))} A`),
            sol: `Ideal: power in = power out, so Is = Ip × Np/Ns = ${num(Ip)} × ${Np}/${Ns} = ${num(Is)} A. Current goes the opposite way to voltage.` };
        }
        const Vs = Vp * Ns / Np;
        return { q: `A transformer has ${Np} turns on the primary coil and ${Ns} on the secondary. The primary voltage is ${Vp} V. What is the secondary voltage?`,
          ...mcq(r, `${num(Vs)} V`, [`${num(Vp * Np / Ns)} V`, `${Vp} V`, `${num(Vs * 2)} V`, `${num(Vp + Ns - Np > 0 ? Vp + Ns - Np : Vs / 2)} V`], r2 => `${num(Vs + int(r2, 1, 9))} V`),
          sol: `Vs/Vp = Ns/Np, so Vs = ${Vp} × ${Ns}/${Np} = ${num(Vs)} V.` };
      } },
    { id: 'moments', mod: 'PH', topic: T('physics/mechanics', 'forces'), name: 'Moments on a beam',
      gen(r) {
        let L, W, F, d, R, g = 0;
        do { L = pick(r, [2, 4, 5, 6, 8, 10]); W = pick(r, [20, 40, 60, 100, 200]); F = pick(r, [10, 30, 50, 60, 100, 150]); d = int(r, 1, L - 1); R = (W * L / 2 + F * d) / L; } while (!Number.isInteger(R * 2) && g++ < 200);
        return { q: `A uniform ${L} m beam of weight ${W} N rests on supports at each end. A ${F} N load sits ${d} m from the left end. What is the upward force from the right-hand support?`,
          ...mcq(r, `${num(R)} N`, [`${num(W + F - R)} N`, `${num((W + F) / 2)} N`, `${num(W / 2 + F)} N`, `${num(round(F * d / L, 2))} N`], r2 => `${num(R + 5 * int(r2, 1, 6))} N`),
          sol: `Moments about the left support: R × ${L} = ${W} × ${L / 2} + ${F} × ${d} = ${W * L / 2 + F * d}, so R = ${num(R)} N.` };
      } },
    { id: 'hooke', mod: 'PH', topic: T('physics/mechanics', 'extension'), name: 'Elastic energy',
      gen(r) {
        const k = pick(r, [50, 80, 100, 200, 400, 500]), xc = pick(r, [2, 4, 5, 10, 20]), x = xc / 100;
        const E = 0.5 * k * x * x;
        return { q: `A spring with spring constant ${k} N m⁻¹ is stretched by ${xc} cm, within its limit of proportionality. How much elastic potential energy does it store?`,
          ...mcq(r, `${num(round(E, 4))} J`, [`${num(0.5 * k * xc * xc)} J`, `${num(round(k * x * x, 4))} J`, `${num(round(k * x, 4))} J`, `${num(round(0.5 * k * x, 4))} J`], r2 => `${num(round(E * int(r2, 2, 5), 4))} J`),
          sol: `E = ½kx² with x in metres: ½ × ${k} × ${num(x)}² = ${num(round(E, 4))} J.` };
      } },
    { id: 'gas-law', mod: 'PH', topic: T('physics/matter', 'gases'), name: 'Gas pressure and temperature',
      gen(r) {
        const [T1, T2] = pick(r, [[27, 127], [27, 327], [127, 27], [77, 427], [27, -73], [-73, 127], [327, 27]]), p1 = pick(r, [100, 120, 150, 200, 300]);
        const K = t => t + 273, p2 = p1 * K(T2) / K(T1);
        return { q: `A fixed mass of gas in a sealed rigid container is at ${p1} kPa and ${T1 < 0 ? MINUS : ''}${Math.abs(T1)} °C. It is heated or cooled to ${T2 < 0 ? MINUS : ''}${Math.abs(T2)} °C. What is its new pressure?`,
          ...mcq(r, `${num(p2)} kPa`, [`${T1 > 0 && T2 > 0 ? num(round(p1 * T2 / T1, 1)) : num(p1 * 2)} kPa`, `${p1} kPa`, `${num(round(p1 * K(T1) / K(T2), 1))} kPa`, `${num(p2 + p1)} kPa`], r2 => `${num(p2 + 25 * int(r2, 1, 4))} kPa`),
          sol: `Constant volume: p/T is constant with T in kelvin. ${p1} × ${K(T2)}/${K(T1)} = ${num(p2)} kPa.` };
      } },
    { id: 'density-units', mod: 'PH', topic: T('physics/matter', 'density'), name: 'Density and units',
      gen(r) {
        const V = pick(r, [20, 25, 40, 50, 80, 125]), rho = pick(r, [0.8, 1.2, 2.7, 7.8, 8.9, 11.3]), m = round(V * rho, 3);
        return { q: `A metal block has a mass of ${num(m)} g and a volume of ${V} cm³. What is its density in kg m⁻³?`,
          ...mcq(r, `${num(rho * 1000)} kg m⁻³`, [`${num(rho)} kg m⁻³`, `${num(rho * 100)} kg m⁻³`, `${num(rho * 1e6)} kg m⁻³`, `${num(round(V / m * 1000, 1))} kg m⁻³`]),
          sol: `ρ = m/V = ${num(m)}/${V} = ${num(rho)} g cm⁻³. 1 g cm⁻³ = 1000 kg m⁻³, so ${num(rho * 1000)} kg m⁻³.` };
      } },
  ];
  function sqOrNull(v) { return v > 0 && Math.sqrt(v) % 1 !== 0 ? surd(1, v) : v > 0 ? String(Math.sqrt(v)) : null; }
  function sub(n) { return String(n).split('').map(c => '₀₁₂₃₄₅₆₇₈₉'[c]).join(''); }

  const MODULES = { M1: 'Maths 1', M2: 'Maths 2', PH: 'Physics' };
  const PACE = 89;                                     /* ESAT: 27 questions in 40 minutes */

  /* Pick a family, weighted towards weak ESAT topics: red ×3, due ×2.5, amber ×2, unrated ×1.5, green ×0.6,
     and away from families just seen. state(topicKey) -> { rag, due }. */
  function chooseFamily({ mod = 'mix', state = () => ({}), recent = [], seed = Date.now() } = {}) {
    const r = rng(seed);
    const list = FAMILIES.filter(f => mod === 'mix' || f.mod === mod);
    const weights = list.map(f => {
      const s = state(f.topic) || {};
      let w = s.due ? 2.5 : s.rag === 'red' ? 3 : s.rag === 'amber' ? 2 : s.rag === 'green' ? 0.6 : 1.5;
      const seen = recent.indexOf(f.id);
      if (seen >= 0) w *= seen < 3 ? 0.05 : 0.4;
      return w;
    });
    let x = r() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) { x -= weights[i]; if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function question(family, seed = Date.now()) {
    const f = typeof family === 'string' ? FAMILIES.find(x => x.id === family) : family;
    const out = f.gen(rng(seed));
    return { ...out, family: f.id, mod: f.mod, topic: f.topic, name: f.name, seed, letters: 'ABCDE' };
  }

  /* ---------- reference problems: BMO and MadAsMaths ----------
     One specific question at a time, with a direct link to its paper. The pick comes from the
     practice log, so it stays put between visits and is the same on the PC and the phone, until
     you finish it or ask for a new one (logged as a skip). Order: a seeded shuffle that leans
     towards the easier end first (BMO says earlier questions tend to be easier), mixing in harder
     ones as you go. Solved questions never come back; skipped or stuck ones return after 3 weeks. */
  const BMO1_URL = 'https://ukmt.org.uk/competition-papers/jsf/jet-engine:free-past-papers/tax/challenge-type:78/#free-past-paper-anchor';
  const BMO2_URL = 'https://ukmt.org.uk/competition-papers/jsf/jet-engine:free-past-papers/tax/challenge-type:79/#free-past-paper-anchor';
  const UK = 'https://ukmt.org.uk/wp-content/uploads/';
  /* question papers, from UKMT's free past papers page (checked Dec 2026; their 2018 Round 2 link points at Round 1, so it is left out) */
  const BMO1_PDF = {
    2026: '2026/11/BMO1_Paper_2026.pdf', 2025: '2025/11/BMO1_Paper_2025.pdf', 2024: '2024/11/BMO1-2024-Paper-1.pdf', 2023: '2023/12/BMO1-2023-Paper.pdf',
    2022: '2023/08/BMO1-2022-Paper-.pdf', 2021: '2023/08/BMO1-2021-Paper.pdf', 2020: '2023/08/BMO1_paper_2020-1.pdf', 2019: '2023/08/bmo1-2020-1.pdf', 2018: '2023/08/bmo1-2018.pdf',
  };
  const BMO2_PDF = {   /* Round 2 is sat in January: keyed by the year it was sat */
    2026: '2026/01/BMO2_Paper_2026.pdf', 2025: '2025/01/BMO2_2025_Paper.pdf', 2024: '2024/06/BMO2-2024-Question-Paper.pdf', 2023: '2023/08/BMO2-2023-Paper.pdf',
    2022: '2023/08/BMO2-2022-Paper.pdf', 2021: '2023/08/bmo2-2021-question-paper.pdf', 2020: '2023/08/bmo2-2020.pdf', 2019: '2023/08/bmo2-2019.pdf',
  };
  const MADAS_SP_URL = 'https://www.madasmaths.com/archive_iygb_practice_papers_sp_practice_papers.html';
  const MADAS_SPX_URL = 'https://www.madasmaths.com/archive_iygb_practice_papers_spx_practice_papers.html';
  const MADAS_PDF = (kind, L) => `https://www.madasmaths.com/archive/iygb_practice_papers/${kind}_practice_papers/${kind}_${L}.pdf`;
  const YEARS = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => b - i);
  const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

  const BMO = [];
  for (const [y, f] of Object.entries(BMO1_PDF)) for (let q = 1; q <= 6; q++) {
    BMO.push({ ref: `bmo1/${y}/${q}`, src: 'bmo', title: `BMO1 ${y} Q${q}`, paper: `BMO Round 1 · ${y}`, q, of: 6,
      sub: q <= 2 ? 'Round 1, an easier question' : q <= 4 ? 'Round 1, middle of the paper' : 'Round 1, a hard one', pace: 'About 35 minutes each in the real thing (3½ hours for 6).',
      url: UK + f, page: BMO1_URL, band: q <= 2 ? 0 : q <= 4 ? 1 : 2 });
  }
  for (const [y, f] of Object.entries(BMO2_PDF)) for (let q = 1; q <= 4; q++) {
    BMO.push({ ref: `bmo2/${y}/${q}`, src: 'bmo', title: `BMO2 ${y} Q${q}`, paper: `BMO Round 2 · ${y}`, q, of: 4,
      sub: 'Round 2, invitation level', pace: 'About 50 minutes each in the real thing (3½ hours for 4).', url: UK + f, page: BMO2_URL, band: q <= 2 ? 2.5 : 3.5 });
  }
  /* MadAsMaths Special Papers: A-level Maths and Further Maths content, far harder than exam questions. 20 questions per paper. */
  const MADAS = [];
  for (const [kind, name, page, extra] of [['sp', 'Special Paper', MADAS_SP_URL, 0], ['spx', 'Extension Paper', MADAS_SPX_URL, 1]]) {
    for (const L of LETTERS) for (let q = 1; q <= 20; q++) {
      MADAS.push({ ref: `madas/${kind}-${L}/${q}`, src: 'madas', title: `MadAsMaths ${kind.toUpperCase()}-${L.toUpperCase()} Q${q}`, paper: `MadAsMaths ${name} ${L.toUpperCase()}`, q, of: 20,
        sub: kind === 'sp' ? 'A-level content, exam questions turned up a notch' : 'Extension paper, A-level and Further Maths content',
        pace: 'No set time. Give it a real go, 10 to 25 minutes, before looking anything up.', url: MADAS_PDF(kind, L), page, band: (q <= 7 ? 0 : q <= 14 ? 1 : 2) + extra });
    }
  }
  const BANK = { bmo: BMO, madas: MADAS };
  /* fixed shuffle per source: easier bands lead, with neighbouring bands mixed in */
  const ORDER = {};
  for (const [src, list] of Object.entries(BANK)) {
    const r = rng(`order-${src}-v1`);
    ORDER[src] = list.map(x => ({ x, k: x.band + r() * 1.6 })).sort((a, b) => a.k - b.k).map(o => o.x);
  }
  const REST_DAYS = 21;
  function nextRefs(data, src, n = 2, now = Date.now()) {
    const solved = new Set(), recent = new Set(), since = isoDate(now - REST_DAYS * 864e5);
    for (const p of data.practice || []) {
      if (p.src !== src) continue;
      if (p.result === 'right') solved.add(p.ref);
      else if (p.date >= since) recent.add(p.ref);
    }
    return ORDER[src].filter(x => !solved.has(x.ref) && !recent.has(x.ref)).slice(0, n);
  }
  const currentRef = (data, src) => nextRefs(data, src, 1)[0] || null;
  const refInfo = ref => BMO.find(x => x.ref === ref) || MADAS.find(x => x.ref === ref) || null;

  /* ---------- past papers ---------- */
  const PMT_MATHS = 'https://www.physicsandmathstutor.com/maths-revision/a-level-edexcel/papers/';
  const PMT_FURTHER = 'https://www.physicsandmathstutor.com/maths-revision/a-level-edexcel/papers-further/';
  const PMT_PHYS = n => `https://www.physicsandmathstutor.com/past-papers/a-level-physics/ocr-a-paper-${n}/`;
  const ESAT_PREP = 'https://esat-tmua.ac.uk/esat-preparation-materials/';
  const PAT_URL = 'https://www.physics.ox.ac.uk/study/undergraduates/how-apply/engineering-and-science-admissions-test-esat/pat-past-papers';
  const PAPERS = [
    { id: 'maths', name: 'A-level Maths', board: 'Edexcel 9MA0', subject: 'maths', color: '#9b8aff',
      years: ['2025', '2024', '2023', '2022', 'Oct 2021', 'Oct 2020', '2019', '2018'],
      papers: [{ id: 'P1', name: 'Paper 1 · Pure', max: 100, url: PMT_MATHS }, { id: 'P2', name: 'Paper 2 · Pure', max: 100, url: PMT_MATHS }, { id: 'P3', name: 'Paper 3 · Stats & Mech', max: 100, url: PMT_MATHS }] },
    { id: 'further', name: 'Further Maths', board: 'Edexcel 9FM0', subject: 'further', color: '#ff7ac6',
      years: ['2025', '2024', '2023', '2022', '2021', '2020', '2019'],
      papers: [{ id: 'CP1', name: 'Core Pure 1', max: 75, url: PMT_FURTHER }, { id: 'CP2', name: 'Core Pure 2', max: 75, url: PMT_FURTHER }, { id: 'FM1', name: 'Further Mechanics 1', max: 75, url: PMT_FURTHER }, { id: 'D1', name: 'Decision 1', max: 75, url: PMT_FURTHER }] },
    { id: 'physics', name: 'A-level Physics', board: 'OCR A H556', subject: 'physics', color: '#4dc3ff',
      years: ['2025', '2024', '2023', '2022', 'Nov 2021', 'Nov 2020', '2019', '2018', '2017'],
      papers: [{ id: 'P1', name: 'Paper 1 · Modelling', max: 100, url: PMT_PHYS(1) }, { id: 'P2', name: 'Paper 2 · Exploring', max: 100, url: PMT_PHYS(2) }, { id: 'P3', name: 'Paper 3 · Unified', max: 70, url: PMT_PHYS(3) }] },
    { id: 'engaa', name: 'ENGAA (ESAT practice)', board: 'Cambridge Section 1, used before ESAT', subject: 'esat', color: '#ff9f43',
      note: 'Old Cambridge engineering papers with ESAT-style questions. Enter the total for the part you sat.',
      years: ['2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016'],
      papers: [{ id: 'S1', name: 'Section 1', max: 40, url: ESAP() }] },
    { id: 'nsaa', name: 'NSAA (ESAT practice)', board: 'Cambridge Section 1, used before ESAT', subject: 'esat', color: '#ffb871',
      note: 'Do the maths and physics parts. Enter the total for what you sat.',
      years: ['2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016'],
      papers: [{ id: 'S1', name: 'Section 1 (maths + physics)', max: 40, url: ESAP() }] },
    { id: 'esat', name: 'ESAT practice tests', board: 'UAT-UK, via Pearson VUE', subject: 'esat', color: '#ff9f43',
      note: '27 questions in 40 minutes per module.',
      years: ['Practice 1', 'Practice 2', 'Specimen'],
      papers: [{ id: 'M1', name: 'Maths 1', max: 27, url: 'https://esat-tmua.ac.uk/prepare/' }, { id: 'M2', name: 'Maths 2', max: 27, url: 'https://esat-tmua.ac.uk/prepare/' }, { id: 'PH', name: 'Physics', max: 27, url: 'https://esat-tmua.ac.uk/prepare/' }] },
    { id: 'pat', name: 'Oxford PAT', board: 'Physics Aptitude Test (retired 2024)', subject: 'other', color: '#5ae6c8',
      note: 'Oxford now uses ESAT, but old PAT papers are excellent harder maths and physics practice.',
      years: YEARS(2009, 2023).map(String), papers: [{ id: 'PAT', name: 'Paper', max: 100, url: PAT_URL }] },
    { id: 'bmo', name: 'BMO', board: 'UKMT British Mathematical Olympiad', subject: 'other', color: '#c8ff4d',
      note: 'Each question is marked out of 10. Round 2 is sat in the January after Round 1.',
      years: YEARS(2018, 2026).map(String), papers: [{ id: 'R1', name: 'Round 1', max: 60, url: BMO1_URL }, { id: 'R2', name: 'Round 2', max: 40, url: BMO2_URL }],
      links: Object.fromEntries([...Object.entries(BMO1_PDF).map(([y, f]) => [`${y}/R1`, UK + f]), ...Object.entries(BMO2_PDF).map(([y, f]) => [`${y}/R2`, UK + f])]) },
  ];
  function ESAP() { return ESAT_PREP; }
  const paperKey = (g, y, p) => `${g}/${y}/${p}`;
  function paperInfo(key) {
    const [g, y, p] = String(key || '').split('/');
    const group = PAPERS.find(x => x.id === g), paper = group && group.papers.find(x => x.id === p);
    return group && paper && group.years.includes(y)
      ? { group, paper, year: y, title: `${group.name} ${y} ${paper.name}`, url: (group.links && group.links[`${y}/${p}`]) || paper.url } : null;
  }
  const paperAttempts = (data, key) => (data.scores || []).filter(s => s.paper === key).sort((a, b) => (a.date < b.date ? -1 : 1));

  /* ---------- daily maths list ---------- */
  const DEFAULT_TARGETS = { review: 10, esat: 2, bmo: 2, madas: 2 };
  const targets = data => ({ ...DEFAULT_TARGETS, ...((data.settings && data.settings.daily) || {}) });
  /* 10 review questions is standard. A backlog adds half the overdue topics beyond 10, up to 25. */
  function reviewTarget(base, due) { return due > base ? Math.min(25, base + Math.ceil((due - base) / 2)) : base; }

  function daily(data, { today = isoDate(Date.now()), dueCount = 0 } = {}) {
    const t = targets(data), done = { review: 0, esat: 0, bmo: 0, madas: 0 };
    for (const p of data.practice || []) if (p.date === today && p.result !== 'skip' && p.src in done) done[p.src]++;
    let rated = 0;
    for (const v of Object.values(data.topics || {})) if (v && v.reviewedAt && isoDate(v.reviewedAt) === today) rated++;
    const reviewGoal = reviewTarget(t.review, dueCount);
    const items = [
      { id: 'review', label: 'Review questions', sub: dueCount > t.review ? `${dueCount} topics due, so a bigger set today` : 'Questions on due and weak topics', target: reviewGoal, done: done.review + rated, extra: { rated, tallied: done.review } },
      { id: 'esat', label: 'ESAT questions', sub: 'Timed, no calculator', target: t.esat, done: done.esat },
      { id: 'bmo', label: 'BMO problems', sub: nextRefs(data, 'bmo', 1).map(x => x.title).join('') || 'Olympiad', target: t.bmo, done: done.bmo },
      { id: 'madas', label: 'MadAsMaths', sub: nextRefs(data, 'madas', 1).map(x => x.title).join('') || 'Hard A-level', target: t.madas, done: done.madas },
    ].filter(x => x.target > 0);
    items.forEach(x => { x.left = Math.max(0, x.target - x.done); x.complete = x.left === 0; });
    return { items, left: items.reduce((a, x) => a + x.left, 0), complete: items.every(x => x.complete) };
  }
  /* Days in a row with the whole list done (today counts once finished). */
  function dailyStreak(data, dueFor = () => 0) {
    let n = 0;
    const d = new Date();
    for (let i = 0; i < 400; i++) {
      const iso = isoDate(d - i * 864e5), res = daily(data, { today: iso, dueCount: dueFor(iso) });
      if (res.complete) n++; else if (i > 0) break;
    }
    return n;
  }

  /* ---------- stats ---------- */
  function stats(data, { days = 30, src = 'esat' } = {}) {
    const since = isoDate(Date.now() - days * 864e5);
    const list = (data.practice || []).filter(p => p.src === src && p.date >= since && p.result !== 'skip');
    const by = {};
    for (const p of list) {
      const k = src === 'esat' ? (p.mod || 'M1') : p.src;
      const b = by[k] = by[k] || { n: 0, right: 0, secs: 0, timed: 0 };
      b.n++; if (p.result === 'right') b.right++;
      if (p.secs) { b.secs += p.secs; b.timed++; }
    }
    const topics = {};
    for (const p of list) if (p.topic) { const t = topics[p.topic] = topics[p.topic] || { n: 0, right: 0 }; t.n++; if (p.result === 'right') t.right++; }
    return { n: list.length, right: list.filter(p => p.result === 'right').length, by, topics };
  }

  const SOURCES = {
    esat: { label: 'ESAT', color: '#ff9f43' },
    bmo: { label: 'BMO', color: '#c8ff4d' },
    madas: { label: 'MadAsMaths', color: '#5ae6c8' },
    review: { label: 'Review', color: '#9b8aff' },
    other: { label: 'Other', color: '#8a93a8' },
  };
  const RESULTS = { right: 'Solved', part: 'Partly', wrong: 'Stuck', skip: 'Skipped' };

  root.Practice = {
    FAMILIES, MODULES, PACE, SOURCES, RESULTS, PAPERS, BANK, DEFAULT_TARGETS,
    rng, chooseFamily, question, nextRefs, currentRef, refInfo, paperKey, paperInfo, paperAttempts,
    targets, reviewTarget, daily, dailyStreak, stats, isoDate,
  };
})(typeof window !== 'undefined' ? window : globalThis);
