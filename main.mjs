// Top-10 word frequency, built for least CPU:
// - one buffer read of /input/<id>.in, one write of /output/<id>.out
//   (stdin/stdout only as a local fallback when /input is absent)
// - single byte-level scan that hashes each word as it goes, with no
//   per-word string allocation and no per-word function calls
// - words of 1-3 letters counted in a direct base-27 array
// - longer words in an open-addressing hash table keyed by (hash, length)
//   with an exact byte compare on every match, so hash collisions (even
//   crafted ones) never merge distinct words; native compare for long words
// - table grows by rehashing if distinct words exceed the initial sizing
// - partial top-10 selection: count descending, then word ascending
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

let buf;
let outPath = null;
try {
  const name = readdirSync('/input').find((f) => f.endsWith('.in'));
  if (name) {
    buf = readFileSync('/input/' + name);
    outPath = '/output/' + name.slice(0, -3) + '.out';
  }
} catch {}
if (!buf) buf = readFileSync(0);

const n = buf.length;
let cap = 1024;
while (cap < n / 6 && cap < 524288) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap).fill(-1);
let lens = new Int32Array(cap);
let counts = new Uint32Array(cap);
let hashes = new Int32Array(cap);
let occ = new Int32Array(cap);
let occN = 0;

const short = new Uint32Array(19683); // base-27 codes for len 1..3
const shortStart = new Int32Array(19683);
const shortUsed = [];

function grow() {
  const oldStarts = starts, oldLens = lens, oldCounts = counts,
    oldHashes = hashes, oldOcc = occ, oldOccN = occN;
  cap <<= 1;
  mask = cap - 1;
  starts = new Int32Array(cap).fill(-1);
  lens = new Int32Array(cap);
  counts = new Uint32Array(cap);
  hashes = new Int32Array(cap);
  occ = new Int32Array(cap);
  occN = 0;
  for (let j = 0; j < oldOccN; j++) {
    const o = oldOcc[j];
    const h = oldHashes[o];
    let slot = (h ^ (h >>> 16)) & mask;
    while (starts[slot] >= 0) slot = (slot + 1) & mask;
    starts[slot] = oldStarts[o];
    lens[slot] = oldLens[o];
    counts[slot] = oldCounts[o];
    hashes[slot] = h;
    occ[occN++] = slot;
  }
}

let i = 0;
while (i < n) {
  let c = buf[i];
  if (c < 97 || c > 122) { i++; continue; }
  const s = i;
  let h = 0;
  while (i < n) {
    c = buf[i];
    if (c < 97 || c > 122) break;
    h = ((h << 5) + h) ^ c;
    i++;
  }
  const len = i - s;
  if (len <= 3) {
    let code = buf[s] - 96;
    if (len > 1) code = code * 27 + (buf[s + 1] - 96);
    if (len > 2) code = code * 27 + (buf[s + 2] - 96);
    if (short[code] === 0) { shortUsed.push(code); shortStart[code] = s; }
    short[code]++;
    continue;
  }
  let slot = (h ^ (h >>> 16)) & mask;
  for (;;) {
    const st = starts[slot];
    if (st < 0) {
      if (occN + 1 > cap * 0.8) {
        grow();
        slot = (h ^ (h >>> 16)) & mask;
        continue;
      }
      starts[slot] = s; lens[slot] = len; counts[slot] = 1; hashes[slot] = h;
      occ[occN++] = slot;
      break;
    }
    if (hashes[slot] === h && lens[slot] === len) {
      let eq;
      if (len > 24) {
        eq = buf.compare(buf, s, i, st, st + len) === 0;
      } else {
        eq = true;
        for (let k = 0; k < len; k++) {
          if (buf[st + k] !== buf[s + k]) { eq = false; break; }
        }
      }
      if (eq) { counts[slot]++; break; }
    }
    slot = (slot + 1) & mask;
  }
}

// Lexicographic byte compare of buf[s1, s1+l1) vs buf[s2, s2+l2).
function cmpWord(s1, l1, s2, l2) {
  const m = l1 < l2 ? l1 : l2;
  for (let k = 0; k < m; k++) {
    const d = buf[s1 + k] - buf[s2 + k];
    if (d) return d;
  }
  return l1 - l2;
}

const topS = new Int32Array(10);
const topL = new Int32Array(10);
const topC = new Uint32Array(10);
let topN = 0;
function consider(s, len, c) {
  if (topN === 10 &&
      (c < topC[9] || (c === topC[9] && cmpWord(s, len, topS[9], topL[9]) > 0))) {
    return;
  }
  let k = topN < 10 ? topN : 9;
  while (k > 0 &&
         (c > topC[k - 1] ||
          (c === topC[k - 1] && cmpWord(s, len, topS[k - 1], topL[k - 1]) < 0))) {
    topS[k] = topS[k - 1]; topL[k] = topL[k - 1]; topC[k] = topC[k - 1];
    k--;
  }
  topS[k] = s; topL[k] = len; topC[k] = c;
  if (topN < 10) topN++;
}
for (let j = 0; j < occN; j++) {
  const slot = occ[j];
  consider(starts[slot], lens[slot], counts[slot]);
}
for (const code of shortUsed) {
  consider(shortStart[code], code < 27 ? 1 : code < 729 ? 2 : 3, short[code]);
}

let out = '';
for (let k = 0; k < topN; k++) {
  out += buf.toString('latin1', topS[k], topS[k] + topL[k]) + ' ' + topC[k] + '\n';
}
if (outPath) writeFileSync(outPath, out);
else process.stdout.write(out);
