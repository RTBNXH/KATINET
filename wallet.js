/* KAT Wallet library — TEST VERSION (regtest). No external dependencies.
 *
 * Pure-JS implementation, written for the KAT platform test stack:
 *   SHA-256 / SHA-512 / RIPEMD-160 / HMAC / PBKDF2 (sync, no SubtleCrypto),
 *   secp256k1 (BigInt, Jacobian), ECDSA RFC6979, Schnorr BIP340,
 *   BIP39 (12-word), BIP32, BIP84 bech32 + BIP86 taproot addresses,
 *   bech32/bech32m + base58check, PSBT v0 build/parse/sign/finalize,
 *   BIP143 (P2WPKH) and BIP341 (P2TR key-path) sighashes,
 *   coin selection with protected-UTXO exclusion (inscriptions/runes),
 *   AES-GCM + PBKDF2 vault via SubtleCrypto (async, browser + Node 19+).
 *
 * Loadable in the browser (window.KatWallet) and in Node (module.exports)
 * so the exact code the page runs is what the unit/e2e tests exercise.
 *
 * Canonical derivation (KAT-WALLET-DERIVATION-SPEC.md): mainnet HRP "kat"
 * coin type 3001'; testnet "tkat" / regtest "bcrt" coin type 1'. BIP84
 * P2WPKH is the default receive/storage address; BIP86 Taproot is the
 * inscription/hot address. This test stack runs regtest, so the Wallet
 * default network is regtest. Nothing here has been audited; do not use
 * for real funds.
 */
(function (global) {
'use strict';

/* ================= byte utilities ================= */
const enc = new TextEncoder();
function utf8(s) { return enc.encode(s); }
function bytesToHex(b) { let s = ''; for (const x of b) s += x.toString(16).padStart(2, '0'); return s; }
function hexToBytes(h) {
  if (h.length % 2) throw new Error('odd hex length');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
function concatBytes(...arrs) {
  let n = 0; for (const a of arrs) n += a.length;
  const out = new Uint8Array(n); let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}
function eqBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
function u32le(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b; }
function u32be(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, false); return b; }
function u64le(n) { // n: BigInt or number (satoshis)
  let v = BigInt(n); const b = new Uint8Array(8);
  for (let i = 0; i < 8; i++) { b[i] = Number(v & 0xffn); v >>= 8n; }
  return b;
}
function varint(n) {
  n = BigInt(n);
  if (n < 0xfdn) return new Uint8Array([Number(n)]);
  if (n <= 0xffffn) { const b = new Uint8Array(3); b[0] = 0xfd; b[1] = Number(n & 0xffn); b[2] = Number((n >> 8n) & 0xffn); return b; }
  if (n <= 0xffffffffn) return concatBytes(new Uint8Array([0xfe]), u32le(Number(n)));
  return concatBytes(new Uint8Array([0xff]), u64le(n));
}
function bigIntToBytes(v, len) {
  const out = new Uint8Array(len);
  for (let i = len - 1; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n; }
  if (v !== 0n) throw new Error('integer overflow');
  return out;
}
function bytesToBigInt(b) { let v = 0n; for (const x of b) v = (v << 8n) | BigInt(x); return v; }
function randomBytes(n) {
  const b = new Uint8Array(n);
  (global.crypto || require('crypto').webcrypto).getRandomValues(b);
  return b;
}

/* ================= SHA-256 / SHA-512 =================
 * Round constants are DERIVED at load time from their mathematical
 * definition (fractional parts of cube roots / square roots of the first
 * primes) instead of being typed from memory — a typo'd constant table is
 * the classic hand-rolled-crypto bug. Verified against FIPS vectors in tests. */
function firstPrimes(n) {
  const ps = []; let c = 2;
  while (ps.length < n) {
    let prime = true;
    for (const p of ps) { if (p * p > c) break; if (c % p === 0) { prime = false; break; } }
    if (prime) ps.push(c);
    c++;
  }
  return ps;
}
function isqrt(n) { // floor sqrt of BigInt
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  let y = (x + n / x) >> 1n;
  while (y < x) { x = y; y = (x + n / x) >> 1n; }
  return x;
}
function icbrt(n) { // floor cube root of BigInt
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 3));
  let y = (2n * x + n / (x * x)) / 3n;
  while (y < x) { x = y; y = (2n * x + n / (x * x)) / 3n; }
  while (x * x * x > n) x--;
  while ((x + 1n) ** 3n <= n) x++;
  return x;
}
// frac(root(p)) * 2^bits, as BigInt
function fracSqrt(p, bits) { return isqrt(BigInt(p) << BigInt(2 * bits)) & ((1n << BigInt(bits)) - 1n); }
function fracCbrt(p, bits) { return icbrt(BigInt(p) << BigInt(3 * bits)) & ((1n << BigInt(bits)) - 1n); }

const PRIMES = firstPrimes(80);
const SHA256_H0 = PRIMES.slice(0, 8).map(p => Number(fracSqrt(p, 32)));
const SHA256_K = PRIMES.slice(0, 64).map(p => Number(fracCbrt(p, 32)));
const SHA512_H0 = PRIMES.slice(0, 8).map(p => fracSqrt(p, 64));
const SHA512_K = PRIMES.slice(0, 80).map(p => fracCbrt(p, 64));
const M64 = (1n << 64n) - 1n;

function sha256(msg) {
  const H = SHA256_H0.slice();
  const bitLen = msg.length * 8;
  const padded = new Uint8Array((((msg.length + 9 + 63) >> 6) << 6));
  padded.set(msg); padded[msg.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, bitLen >>> 0, false);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 4294967296), false);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32); const odv = new DataView(out.buffer);
  H.forEach((x, i) => odv.setUint32(i * 4, x, false));
  return out;
}
function sha256d(msg) { return sha256(sha256(msg)); }

function sha512(msg) {
  const H = SHA512_H0.slice();
  const bitLen = BigInt(msg.length) * 8n;
  const total = ((msg.length + 17 + 127) >> 7) << 7;
  const padded = new Uint8Array(total);
  padded.set(msg); padded[msg.length] = 0x80;
  for (let i = 0; i < 8; i++) padded[total - 1 - i] = Number((bitLen >> BigInt(8 * i)) & 0xffn);
  const w = new Array(80);
  const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
  for (let off = 0; off < total; off += 128) {
    for (let i = 0; i < 16; i++) w[i] = bytesToBigInt(padded.subarray(off + i * 8, off + i * 8 + 8));
    for (let i = 16; i < 80; i++) {
      const s0 = rotr(w[i - 15], 1) ^ rotr(w[i - 15], 8) ^ (w[i - 15] >> 7n);
      const s1 = rotr(w[i - 2], 19) ^ rotr(w[i - 2], 61) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M64;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 80; i++) {
      const S1 = rotr(e, 14) ^ rotr(e, 18) ^ rotr(e, 41);
      const ch = (e & f) ^ ((~e & M64) & g);
      const t1 = (h + S1 + ch + SHA512_K[i] + w[i]) & M64;
      const S0 = rotr(a, 28) ^ rotr(a, 34) ^ rotr(a, 39);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) & M64;
      h = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
    }
    H[0] = (H[0] + a) & M64; H[1] = (H[1] + b) & M64; H[2] = (H[2] + c) & M64; H[3] = (H[3] + d) & M64;
    H[4] = (H[4] + e) & M64; H[5] = (H[5] + f) & M64; H[6] = (H[6] + g) & M64; H[7] = (H[7] + h) & M64;
  }
  const out = new Uint8Array(64);
  H.forEach((x, i) => out.set(bigIntToBytes(x, 8), i * 8));
  return out;
}

function hmac(hashFn, blockSize, key, msg) {
  if (key.length > blockSize) key = hashFn(key);
  const k = new Uint8Array(blockSize); k.set(key);
  const ipad = k.map(x => x ^ 0x36), opad = k.map(x => x ^ 0x5c);
  return hashFn(concatBytes(opad, hashFn(concatBytes(ipad, msg))));
}
const hmacSha256 = (key, msg) => hmac(sha256, 64, key, msg);
const hmacSha512 = (key, msg) => hmac(sha512, 128, key, msg);
function pbkdf2Sha512(password, salt, iterations, dkLen) {
  const out = [];
  for (let block = 1; out.length * 64 < dkLen; block++) {
    let u = hmacSha512(password, concatBytes(salt, u32be(block)));
    const t = Uint8Array.from(u);
    for (let i = 1; i < iterations; i++) {
      u = hmacSha512(password, u);
      for (let j = 0; j < 64; j++) t[j] ^= u[j];
    }
    out.push(t);
  }
  return concatBytes(...out).subarray(0, dkLen);
}

/* ================= RIPEMD-160 ================= */
function ripemd160(msg) {
  const RL = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8,
    3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12,1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2,
    4,0,5,9,7,12,2,10,14,1,3,8,11,6,15,13];
  const RR = [5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12,6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2,
    15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13,8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14,
    12,15,10,4,1,5,8,7,6,2,13,14,0,3,9,11];
  const SL = [11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8,7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12,
    11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5,11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12,
    9,15,5,11,6,8,13,12,5,12,13,14,11,8,5,6];
  const SR = [8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6,9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11,
    9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5,15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8,
    8,5,12,9,12,5,14,6,8,13,6,5,15,13,11,11];
  const KL = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
  const KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];
  const f = (j, x, y, z) =>
    j < 16 ? x ^ y ^ z :
    j < 32 ? (x & y) | (~x & z) :
    j < 48 ? (x | ~y) ^ z :
    j < 64 ? (x & z) | (y & ~z) : x ^ (y | ~z);
  const rol = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const bitLen = msg.length * 8;
  const total = ((msg.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(total);
  padded.set(msg); padded[msg.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(total - 8, bitLen >>> 0, true);
  dv.setUint32(total - 4, Math.floor(bitLen / 4294967296), true);
  for (let off = 0; off < total; off += 64) {
    const X = [];
    for (let i = 0; i < 16; i++) X.push(dv.getUint32(off + i * 4, true));
    let al = h0, bl = h1, cl = h2, dl = h3, el = h4;
    let ar = h0, br = h1, cr = h2, dr = h3, er = h4;
    for (let j = 0; j < 80; j++) {
      let t = (rol((al + f(j, bl, cl, dl) + X[RL[j]] + KL[j >> 4]) >>> 0, SL[j]) + el) >>> 0;
      al = el; el = dl; dl = rol(cl, 10); cl = bl; bl = t;
      t = (rol((ar + f(79 - j, br, cr, dr) + X[RR[j]] + KR[j >> 4]) >>> 0, SR[j]) + er) >>> 0;
      ar = er; er = dr; dr = rol(cr, 10); cr = br; br = t;
    }
    const t = (h1 + cl + dr) >>> 0;
    h1 = (h2 + dl + er) >>> 0;
    h2 = (h3 + el + ar) >>> 0;
    h3 = (h4 + al + br) >>> 0;
    h4 = (h0 + bl + cr) >>> 0;
    h0 = t;
  }
  const out = new Uint8Array(20); const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((x, i) => odv.setUint32(i * 4, x, true));
  return out;
}
const hash160 = b => ripemd160(sha256(b));

/* ================= secp256k1 ================= */
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = {
  x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
};
const mod = (a, m = P) => ((a % m) + m) % m;
function modPow(a, e, m = P) {
  let r = 1n; a = mod(a, m);
  while (e > 0n) { if (e & 1n) r = (r * a) % m; a = (a * a) % m; e >>= 1n; }
  return r;
}
const modInv = (a, m = P) => modPow(a, m - 2n, m); // m prime (P and N both prime)

// Jacobian points {X,Y,Z}; Z=0 is infinity.
const INF = { X: 0n, Y: 1n, Z: 0n };
function jacDouble(pt) {
  if (pt.Z === 0n || pt.Y === 0n) return INF;
  const Y2 = mod(pt.Y * pt.Y), S = mod(4n * pt.X * Y2), M = mod(3n * pt.X * pt.X);
  const X = mod(M * M - 2n * S);
  const Y = mod(M * (S - X) - 8n * Y2 * Y2);
  const Z = mod(2n * pt.Y * pt.Z);
  return { X, Y, Z };
}
function jacAdd(p1, p2) {
  if (p1.Z === 0n) return p2;
  if (p2.Z === 0n) return p1;
  const Z1Z1 = mod(p1.Z * p1.Z), Z2Z2 = mod(p2.Z * p2.Z);
  const U1 = mod(p1.X * Z2Z2), U2 = mod(p2.X * Z1Z1);
  const S1 = mod(p1.Y * p2.Z * Z2Z2), S2 = mod(p2.Y * p1.Z * Z1Z1);
  if (U1 === U2) return S1 === S2 ? jacDouble(p1) : INF;
  const H = mod(U2 - U1), I = mod(4n * H * H), J = mod(H * I), r = mod(2n * (S2 - S1)), V = mod(U1 * I);
  const X = mod(r * r - J - 2n * V);
  const Y = mod(r * (V - X) - 2n * S1 * J);
  const Z = mod(mod((p1.Z + p2.Z) ** 2n - Z1Z1 - Z2Z2) * H);
  return { X, Y, Z };
}
function jacToAffine(pt) {
  if (pt.Z === 0n) return null;
  const zi = modInv(pt.Z), zi2 = mod(zi * zi);
  return { x: mod(pt.X * zi2), y: mod(pt.Y * zi2 * zi) };
}
function pointMul(k, pt = G) {
  k = mod(k, N);
  if (k === 0n) return null;
  let result = INF, addend = { X: pt.x, Y: pt.y, Z: 1n };
  while (k > 0n) {
    if (k & 1n) result = jacAdd(result, addend);
    addend = jacDouble(addend);
    k >>= 1n;
  }
  return jacToAffine(result);
}
function pointAdd(a, b) {
  if (!a) return b; if (!b) return a;
  return jacToAffine(jacAdd({ X: a.x, Y: a.y, Z: 1n }, { X: b.x, Y: b.y, Z: 1n }));
}
function pubkeyPoint(privBytes) { return pointMul(bytesToBigInt(privBytes)); }
function compressPub(pt) {
  return concatBytes(new Uint8Array([pt.y & 1n ? 0x03 : 0x02]), bigIntToBytes(pt.x, 32));
}
function parsePub(b) {
  if (b.length === 33) {
    const x = bytesToBigInt(b.subarray(1));
    const y = liftX(x, b[0] === 0x03);
    if (!y) throw new Error('invalid pubkey');
    return { x, y };
  }
  if (b.length === 65 && b[0] === 0x04)
    return { x: bytesToBigInt(b.subarray(1, 33)), y: bytesToBigInt(b.subarray(33, 65)) };
  throw new Error('bad pubkey length');
}
function liftX(x, odd) {
  if (x >= P) return null;
  const y2 = mod(x ** 3n + 7n);
  let y = modPow(y2, (P + 1n) / 4n);
  if (mod(y * y) !== y2) return null;
  if ((y & 1n) === 1n !== !!odd) y = P - y;
  return y;
}

/* ECDSA (RFC6979 deterministic, low-S) */
function ecdsaSign(privBytes, msgHash) {
  const d = bytesToBigInt(privBytes);
  const z = mod(bytesToBigInt(msgHash), N);
  // RFC6979 with HMAC-SHA256
  const bx = concatBytes(bigIntToBytes(d, 32), bigIntToBytes(z, 32));
  let v = new Uint8Array(32).fill(0x01), k = new Uint8Array(32).fill(0x00);
  k = hmacSha256(k, concatBytes(v, new Uint8Array([0]), bx));
  v = hmacSha256(k, v);
  k = hmacSha256(k, concatBytes(v, new Uint8Array([1]), bx));
  v = hmacSha256(k, v);
  for (;;) {
    v = hmacSha256(k, v);
    const cand = bytesToBigInt(v);
    if (cand >= 1n && cand < N) {
      const R = pointMul(cand);
      const r = mod(R.x, N);
      if (r !== 0n) {
        let s = mod(modInv(cand, N) * mod(z + r * d, N), N);
        if (s !== 0n) {
          if (s > N / 2n) s = N - s;
          return { r, s };
        }
      }
    }
    k = hmacSha256(k, concatBytes(v, new Uint8Array([0])));
    v = hmacSha256(k, v);
  }
}
function derSig({ r, s }) {
  const encInt = v => {
    let b = bigIntToBytes(v, 32);
    let i = 0; while (i < 31 && b[i] === 0 && !(b[i + 1] & 0x80)) i++;
    b = b.subarray(i);
    if (b[0] & 0x80) b = concatBytes(new Uint8Array([0]), b);
    return concatBytes(new Uint8Array([0x02, b.length]), b);
  };
  const body = concatBytes(encInt(r), encInt(s));
  return concatBytes(new Uint8Array([0x30, body.length]), body);
}

/* Schnorr BIP340 */
function taggedHash(tag, msg) {
  const t = sha256(utf8(tag));
  return sha256(concatBytes(t, t, msg));
}
function schnorrSign(privBytes, msg32, auxRand) {
  let d0 = bytesToBigInt(privBytes);
  if (d0 === 0n || d0 >= N) throw new Error('bad secret key');
  const Pt = pointMul(d0);
  const d = (Pt.y & 1n) ? N - d0 : d0;
  const aux = auxRand || randomBytes(32);
  const t = bigIntToBytes(d, 32).map((x, i) => x ^ taggedHash('BIP0340/aux', aux)[i]);
  const rand = taggedHash('BIP0340/nonce', concatBytes(t, bigIntToBytes(Pt.x, 32), msg32));
  const k0 = mod(bytesToBigInt(rand), N);
  if (k0 === 0n) throw new Error('nonce failure');
  const R = pointMul(k0);
  const k = (R.y & 1n) ? N - k0 : k0;
  const e = mod(bytesToBigInt(taggedHash('BIP0340/challenge',
    concatBytes(bigIntToBytes(R.x, 32), bigIntToBytes(Pt.x, 32), msg32))), N);
  const sig = concatBytes(bigIntToBytes(R.x, 32), bigIntToBytes(mod(k + e * d, N), 32));
  if (!schnorrVerify(bigIntToBytes(Pt.x, 32), msg32, sig)) throw new Error('schnorr self-verify failed');
  return sig;
}
function schnorrVerify(pubXOnly, msg32, sig) {
  try {
    const px = bytesToBigInt(pubXOnly), rx = bytesToBigInt(sig.subarray(0, 32));
    const s = bytesToBigInt(sig.subarray(32, 64));
    if (px >= P || rx >= P || s >= N) return false;
    const py = liftX(px, false); if (py === null) return false;
    const e = mod(bytesToBigInt(taggedHash('BIP0340/challenge',
      concatBytes(sig.subarray(0, 32), pubXOnly, msg32))), N);
    // R = s*G - e*P
    const sG = pointMul(s);
    const eP = pointMul(e, { x: px, y: py });
    const R = pointAdd(sG, eP ? { x: eP.x, y: P - eP.y } : null);
    return !!R && (R.y & 1n) === 0n && R.x === rx;
  } catch (_) { return false; }
}

/* ================= bech32 / bech32m (BIP173/BIP350) ================= */
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0;
}
function hrpExpand(hrp) {
  const out = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}
function convertBits(data, from, to, pad) {
  let acc = 0, bits = 0; const out = []; const maxv = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); }
  }
  if (pad) { if (bits) out.push((acc << (to - bits)) & maxv); }
  else if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
  return out;
}
function segwitAddressEncode(hrp, version, program) {
  const data = [version, ...convertBits(program, 8, 5, true)];
  const const_ = version === 0 ? 1 : 0x2bc830a3;
  const pm = bech32Polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ const_;
  const checksum = [];
  for (let i = 0; i < 6; i++) checksum.push((pm >> (5 * (5 - i))) & 31);
  return hrp + '1' + [...data, ...checksum].map(d => BECH32_CHARSET[d]).join('');
}
function segwitAddressDecode(addr) {
  if (addr.length < 8 || addr.length > 90) throw new Error('bad address length');
  if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) throw new Error('mixed case address');
  const a = addr.toLowerCase();
  const pos = a.lastIndexOf('1');
  if (pos < 1) throw new Error('no bech32 separator');
  const hrp = a.slice(0, pos);
  const dataPart = a.slice(pos + 1);
  const data = [];
  for (const c of dataPart) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v === -1) throw new Error('bad bech32 character');
    data.push(v);
  }
  if (data.length < 6) throw new Error('address too short');
  const pm = bech32Polymod([...hrpExpand(hrp), ...data]);
  const version = data[0];
  const expected = version === 0 ? 1 : 0x2bc830a3;
  if (pm !== expected) throw new Error('bad bech32 checksum (or wrong bech32/bech32m variant for version)');
  const program = convertBits(data.slice(1, -6), 5, 8, false);
  if (!program || program.length < 2 || program.length > 40) throw new Error('bad witness program');
  if (version === 0 && program.length !== 20 && program.length !== 32) throw new Error('bad v0 program length');
  return { hrp, version, program: Uint8Array.from(program) };
}

/* ================= base58check (legacy destinations) ================= */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58checkDecode(s) {
  let v = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i === -1) throw new Error('bad base58 character');
    v = v * 58n + BigInt(i);
  }
  let leading = 0; while (leading < s.length && s[leading] === '1') leading++;
  let body = v === 0n ? new Uint8Array(0) : bigIntToBytes(v, Math.ceil(v.toString(16).length / 2));
  body = concatBytes(new Uint8Array(leading), body);
  if (body.length < 5) throw new Error('base58check too short');
  const payload = body.subarray(0, -4), check = body.subarray(-4);
  if (!eqBytes(sha256d(payload).subarray(0, 4), check)) throw new Error('bad base58check checksum');
  return payload; // version byte + hash160
}
function base58checkEncode(payload) {
  const full = concatBytes(payload, sha256d(payload).subarray(0, 4));
  let v = bytesToBigInt(full), out = '';
  while (v > 0n) { out = B58[Number(v % 58n)] + out; v /= 58n; }
  for (const b of full) { if (b === 0) out = '1' + out; else break; }
  return out;
}

/* address -> scriptPubKey, and script classification */
function addressToScript(addr) {
  if (/^(bc|tb|bcrt|kat|tkat)1/i.test(addr)) {
    const { version, program } = segwitAddressDecode(addr);
    const op = version === 0 ? 0x00 : 0x50 + version;
    return concatBytes(new Uint8Array([op, program.length]), program);
  }
  const payload = base58checkDecode(addr);
  const ver = payload[0], hash = payload.subarray(1);
  if (hash.length !== 20) throw new Error('bad legacy address');
  if (ver === 0x00 || ver === 0x6f) // P2PKH mainnet/testnet-regtest
    return concatBytes(new Uint8Array([0x76, 0xa9, 0x14]), hash, new Uint8Array([0x88, 0xac]));
  if (ver === 0x05 || ver === 0xc4) // P2SH
    return concatBytes(new Uint8Array([0xa9, 0x14]), hash, new Uint8Array([0x87]));
  throw new Error('unknown address version byte 0x' + ver.toString(16));
}
function scriptType(script) {
  if (script.length === 22 && script[0] === 0x00 && script[1] === 0x14) return 'p2wpkh';
  if (script.length === 34 && script[0] === 0x00 && script[1] === 0x20) return 'p2wsh';
  if (script.length === 34 && script[0] === 0x51 && script[1] === 0x20) return 'p2tr';
  if (script.length === 25 && script[0] === 0x76 && script[1] === 0xa9) return 'p2pkh';
  if (script.length === 23 && script[0] === 0xa9) return 'p2sh';
  return 'unknown';
}
function scriptToAddress(script, hrp = 'bcrt') {
  const t = scriptType(script);
  if (t === 'p2wpkh' || t === 'p2wsh') return segwitAddressEncode(hrp, 0, script.subarray(2));
  if (t === 'p2tr') return segwitAddressEncode(hrp, 1, script.subarray(2));
  if (t === 'p2pkh') return base58checkEncode(concatBytes(new Uint8Array([hrp === 'bc' ? 0x00 : 0x6f]), script.subarray(3, 23)));
  if (t === 'p2sh') return base58checkEncode(concatBytes(new Uint8Array([hrp === 'bc' ? 0x05 : 0xc4]), script.subarray(2, 22)));
  return null;
}

/* ================= BIP39 ================= */
/* Standard English wordlist (2048 words). Embedded verbatim; integrity is
 * checked in tests (count, sorted, unique 4-letter prefixes, and the
 * published all-zero / 0x7f / 0x80 / 0xff entropy vectors). */
const WORDLIST = "abandon ability able about above absent absorb abstract absurd abuse access accident account accuse achieve acid acoustic acquire across act action actor actress actual adapt add addict address adjust admit adult advance advice aerobic affair afford afraid again age agent agree ahead aim air airport aisle alarm album alcohol alert alien all alley allow almost alone alpha already also alter always amateur amazing among amount amused analyst anchor ancient anger angle angry animal ankle announce annual another answer antenna antique anxiety any apart apology appear apple approve april arch arctic area arena argue arm armed armor army around arrange arrest arrive arrow art artefact artist artwork ask aspect assault asset assist assume asthma athlete atom attack attend attitude attract auction audit august aunt author auto autumn average avocado avoid awake aware away awesome awful awkward axis baby bachelor bacon badge bag balance balcony ball bamboo banana banner bar barely bargain barrel base basic basket battle beach bean beauty because become beef before begin behave behind believe below belt bench benefit best betray better between beyond bicycle bid bike bind biology bird birth bitter black blade blame blanket blast bleak bless blind blood blossom blouse blue blur blush board boat body boil bomb bone bonus book boost border boring borrow boss bottom bounce box boy bracket brain brand brass brave bread breeze brick bridge brief bright bring brisk broccoli broken bronze broom brother brown brush bubble buddy budget buffalo build bulb bulk bullet bundle bunker burden burger burst bus business busy butter buyer buzz cabbage cabin cable cactus cage cake call calm camera camp can canal cancel candy cannon canoe canvas canyon capable capital captain car carbon card cargo carpet carry cart case cash casino castle casual cat catalog catch category cattle caught cause caution cave ceiling celery cement census century cereal certain chair chalk champion change chaos chapter charge chase chat cheap check cheese chef cherry chest chicken chief child chimney choice choose chronic chuckle chunk churn cigar cinnamon circle citizen city civil claim clap clarify claw clay clean clerk clever click client cliff climb clinic clip clock clog close cloth cloud clown club clump cluster clutch coach coast coconut code coffee coil coin collect color column combine come comfort comic common company concert conduct confirm congress connect consider control convince cook cool copper copy coral core corn correct cost cotton couch country couple course cousin cover coyote crack cradle craft cram crane crash crater crawl crazy cream credit creek crew cricket crime crisp critic crop cross crouch crowd crucial cruel cruise crumble crunch crush cry crystal cube culture cup cupboard curious current curtain curve cushion custom cute cycle dad damage damp dance danger daring dash daughter dawn day deal debate debris decade december decide decline decorate decrease deer defense define defy degree delay deliver demand demise denial dentist deny depart depend deposit depth deputy derive describe desert design desk despair destroy detail detect develop device devote diagram dial diamond diary dice diesel diet differ digital dignity dilemma dinner dinosaur direct dirt disagree discover disease dish dismiss disorder display distance divert divide divorce dizzy doctor document dog doll dolphin domain donate donkey donor door dose double dove draft dragon drama drastic draw dream dress drift drill drink drip drive drop drum dry duck dumb dune during dust dutch duty dwarf dynamic eager eagle early earn earth easily east easy echo ecology economy edge edit educate effort egg eight either elbow elder electric elegant element elephant elevator elite else embark embody embrace emerge emotion employ empower empty enable enact end endless endorse enemy energy enforce engage engine enhance enjoy enlist enough enrich enroll ensure enter entire entry envelope episode equal equip era erase erode erosion error erupt escape essay essence estate eternal ethics evidence evil evoke evolve exact example excess exchange excite exclude excuse execute exercise exhaust exhibit exile exist exit exotic expand expect expire explain expose express extend extra eye eyebrow fabric face faculty fade faint faith fall false fame family famous fan fancy fantasy farm fashion fat fatal father fatigue fault favorite feature february federal fee feed feel female fence festival fetch fever few fiber fiction field figure file film filter final find fine finger finish fire firm first fiscal fish fit fitness fix flag flame flash flat flavor flee flight flip float flock floor flower fluid flush fly foam focus fog foil fold follow food foot force forest forget fork fortune forum forward fossil foster found fox fragile frame frequent fresh friend fringe frog front frost frown frozen fruit fuel fun funny furnace fury future gadget gain galaxy gallery game gap garage garbage garden garlic garment gas gasp gate gather gauge gaze general genius genre gentle genuine gesture ghost giant gift giggle ginger giraffe girl give glad glance glare glass glide glimpse globe gloom glory glove glow glue goat goddess gold good goose gorilla gospel gossip govern gown grab grace grain grant grape grass gravity great green grid grief grit grocery group grow grunt guard guess guide guilt guitar gun gym habit hair half hammer hamster hand happy harbor hard harsh harvest hat have hawk hazard head health heart heavy hedgehog height hello helmet help hen hero hidden high hill hint hip hire history hobby hockey hold hole holiday hollow home honey hood hope horn horror horse hospital host hotel hour hover hub huge human humble humor hundred hungry hunt hurdle hurry hurt husband hybrid ice icon idea identify idle ignore ill illegal illness image imitate immense immune impact impose improve impulse inch include income increase index indicate indoor industry infant inflict inform inhale inherit initial inject injury inmate inner innocent input inquiry insane insect inside inspire install intact interest into invest invite involve iron island isolate issue item ivory jacket jaguar jar jazz jealous jeans jelly jewel job join joke journey joy judge juice jump jungle junior junk just kangaroo keen keep ketchup key kick kid kidney kind kingdom kiss kit kitchen kite kitten kiwi knee knife knock know lab label labor ladder lady lake lamp language laptop large later latin laugh laundry lava law lawn lawsuit layer lazy leader leaf learn leave lecture left leg legal legend leisure lemon lend length lens leopard lesson letter level liar liberty library license life lift light like limb limit link lion liquid list little live lizard load loan lobster local lock logic lonely long loop lottery loud lounge love loyal lucky luggage lumber lunar lunch luxury lyrics machine mad magic magnet maid mail main major make mammal man manage mandate mango mansion manual maple marble march margin marine market marriage mask mass master match material math matrix matter maximum maze meadow mean measure meat mechanic medal media melody melt member memory mention menu mercy merge merit merry mesh message metal method middle midnight milk million mimic mind minimum minor minute miracle mirror misery miss mistake mix mixed mixture mobile model modify mom moment monitor monkey monster month moon moral more morning mosquito mother motion motor mountain mouse move movie much muffin mule multiply muscle museum mushroom music must mutual myself mystery myth naive name napkin narrow nasty nation nature near neck need negative neglect neither nephew nerve nest net network neutral never news next nice night noble noise nominee noodle normal north nose notable note nothing notice novel now nuclear number nurse nut oak obey object oblige obscure observe obtain obvious occur ocean october odor off offer office often oil okay old olive olympic omit once one onion online only open opera opinion oppose option orange orbit orchard order ordinary organ orient original orphan ostrich other outdoor outer output outside oval oven over own owner oxygen oyster ozone pact paddle page pair palace palm panda panel panic panther paper parade parent park parrot party pass patch path patient patrol pattern pause pave payment peace peanut pear peasant pelican pen penalty pencil people pepper perfect permit person pet phone photo phrase physical piano picnic picture piece pig pigeon pill pilot pink pioneer pipe pistol pitch pizza place planet plastic plate play please pledge pluck plug plunge poem poet point polar pole police pond pony pool popular portion position possible post potato pottery poverty powder power practice praise predict prefer prepare present pretty prevent price pride primary print priority prison private prize problem process produce profit program project promote proof property prosper protect proud provide public pudding pull pulp pulse pumpkin punch pupil puppy purchase purity purpose purse push put puzzle pyramid quality quantum quarter question quick quit quiz quote rabbit raccoon race rack radar radio rail rain raise rally ramp ranch random range rapid rare rate rather raven raw razor ready real reason rebel rebuild recall receive recipe record recycle reduce reflect reform refuse region regret regular reject relax release relief rely remain remember remind remove render renew rent reopen repair repeat replace report require rescue resemble resist resource response result retire retreat return reunion reveal review reward rhythm rib ribbon rice rich ride ridge rifle right rigid ring riot ripple risk ritual rival river road roast robot robust rocket romance roof rookie room rose rotate rough round route royal rubber rude rug rule run runway rural sad saddle sadness safe sail salad salmon salon salt salute same sample sand satisfy satoshi sauce sausage save say scale scan scare scatter scene scheme school science scissors scorpion scout scrap screen script scrub sea search season seat second secret section security seed seek segment select sell seminar senior sense sentence series service session settle setup seven shadow shaft shallow share shed shell sheriff shield shift shine ship shiver shock shoe shoot shop short shoulder shove shrimp shrug shuffle shy sibling sick side siege sight sign silent silk silly silver similar simple since sing siren sister situate six size skate sketch ski skill skin skirt skull slab slam sleep slender slice slide slight slim slogan slot slow slush small smart smile smoke smooth snack snake snap sniff snow soap soccer social sock soda soft solar soldier solid solution solve someone song soon sorry sort soul sound soup source south space spare spatial spawn speak special speed spell spend sphere spice spider spike spin spirit split spoil sponsor spoon sport spot spray spread spring spy square squeeze squirrel stable stadium staff stage stairs stamp stand start state stay steak steel stem step stereo stick still sting stock stomach stone stool story stove strategy street strike strong struggle student stuff stumble style subject submit subway success such sudden suffer sugar suggest suit summer sun sunny sunset super supply supreme sure surface surge surprise surround survey suspect sustain swallow swamp swap swarm swear sweet swift swim swing switch sword symbol symptom syrup system table tackle tag tail talent talk tank tape target task taste tattoo taxi teach team tell ten tenant tennis tent term test text thank that theme then theory there they thing this thought three thrive throw thumb thunder ticket tide tiger tilt timber time tiny tip tired tissue title toast tobacco today toddler toe together toilet token tomato tomorrow tone tongue tonight tool tooth top topic topple torch tornado tortoise toss total tourist toward tower town toy track trade traffic tragic train transfer trap trash travel tray treat tree trend trial tribe trick trigger trim trip trophy trouble truck true truly trumpet trust truth try tube tuition tumble tuna tunnel turkey turn turtle twelve twenty twice twin twist two type typical ugly umbrella unable unaware uncle uncover under undo unfair unfold unhappy uniform unique unit universe unknown unlock until unusual unveil update upgrade uphold upon upper upset urban urge usage use used useful useless usual utility vacant vacuum vague valid valley valve van vanish vapor various vast vault vehicle velvet vendor venture venue verb verify version very vessel veteran viable vibrant vicious victory video view village vintage violin virtual virus visa visit visual vital vivid vocal voice void volcano volume vote voyage wage wagon wait walk wall walnut want warfare warm warrior wash wasp waste water wave way wealth weapon wear weasel weather web wedding weekend weird welcome west wet whale what wheat wheel when where whip whisper wide width wife wild will win window wine wing wink winner winter wire wisdom wise wish witness wolf woman wonder wood wool word work world worry worth wrap wreck wrestle wrist write wrong yard year yellow you young youth zebra zero zone zoo".split(' ');
const WORD_INDEX = new Map(WORDLIST.map((w, i) => [w, i]));

function entropyToMnemonic(entropy) {
  if (![16, 20, 24, 28, 32].includes(entropy.length)) throw new Error('bad entropy length');
  const csBits = entropy.length * 8 / 32;
  const cs = sha256(entropy)[0] >> (8 - csBits);
  let bits = (bytesToBigInt(entropy) << BigInt(csBits)) | BigInt(cs);
  const n = (entropy.length * 8 + csBits) / 11;
  const words = [];
  for (let i = n - 1; i >= 0; i--) { words.unshift(WORDLIST[Number(bits & 0x7ffn)]); bits >>= 11n; }
  return words.join(' ');
}
function generateMnemonic(wordCount = 12) {
  if (wordCount !== 12 && wordCount !== 24)
    throw new Error('word count must be 12 or 24');
  return entropyToMnemonic(randomBytes(wordCount === 24 ? 32 : 16));
}
function validateMnemonic(mnemonic) {
  const words = mnemonic.trim().toLowerCase().split(/\s+/);
  if (![12, 15, 18, 21, 24].includes(words.length)) return { valid: false, error: 'word count must be 12/15/18/21/24' };
  let bits = 0n;
  for (const w of words) {
    if (!WORD_INDEX.has(w)) return { valid: false, error: 'word not in BIP39 list: ' + w };
    bits = (bits << 11n) | BigInt(WORD_INDEX.get(w));
  }
  const csBits = words.length / 3;
  const entBits = words.length * 11 - csBits;
  const entropy = bigIntToBytes(bits >> BigInt(csBits), entBits / 8);
  const expected = sha256(entropy)[0] >> (8 - csBits);
  if (Number(bits & ((1n << BigInt(csBits)) - 1n)) !== expected)
    return { valid: false, error: 'checksum mismatch — a word is wrong or out of order' };
  return { valid: true, entropy };
}
function mnemonicToSeed(mnemonic, passphrase = '') {
  const norm = s => s.normalize('NFKD');
  return pbkdf2Sha512(utf8(norm(mnemonic.trim().toLowerCase().split(/\s+/).join(' '))),
    utf8(norm('mnemonic' + passphrase)), 2048, 64);
}

/* ---- onboarding confirmation (Ivan spec 2026-12-10) ----
 * After the backup step the words leave the screen; the user proves the
 * backup by entering exactly 3 randomly chosen word positions. */
function pickConfirmPositions(wordCount, count = 3) {
  if (!Number.isInteger(wordCount) || wordCount < count)
    throw new Error('not enough words to confirm');
  const chosen = new Set();
  while (chosen.size < count) {
    const b = randomBytes(2);
    chosen.add(((b[0] << 8) | b[1]) % wordCount);
  }
  return [...chosen].sort((a, b) => a - b); // 0-based positions
}
function checkConfirmWords(mnemonic, positions, answers) {
  const words = mnemonic.trim().toLowerCase().split(/\s+/);
  if (!Array.isArray(positions) || !Array.isArray(answers) ||
      positions.length !== answers.length || positions.length === 0) return false;
  return positions.every((pos, i) =>
    Number.isInteger(pos) && pos >= 0 && pos < words.length &&
    String(answers[i]).trim().toLowerCase() === words[pos]);
}

/* ---- single private-key import (WIF or 64-char hex) ---- */
function parsePrivateKey(input) {
  if (input instanceof Uint8Array) {
    if (input.length !== 32) throw new Error('private key must be 32 bytes');
    const k = bytesToBigInt(input);
    if (k === 0n || k >= N) throw new Error('private key out of range');
    return { priv: Uint8Array.from(input), compressed: true, format: 'bytes' };
  }
  const str = String(input).trim();
  let priv, compressed = true, format;
  if (/^[0-9a-fA-F]{64}$/.test(str)) {
    priv = hexToBytes(str); format = 'hex';
  } else {
    const payload = base58checkDecode(str); // throws on bad checksum/chars
    const version = payload[0];
    if (version !== 0xef && version !== 0x80)
      throw new Error('not a WIF private key (bad version byte)');
    if (payload.length === 34 && payload[33] === 0x01) {
      priv = payload.subarray(1, 33); compressed = true;
    } else if (payload.length === 33) {
      priv = payload.subarray(1, 33); compressed = false;
    } else throw new Error('not a WIF private key (bad length)');
    format = 'wif';
  }
  const k = bytesToBigInt(priv);
  if (k === 0n || k >= N) throw new Error('private key out of range');
  return { priv: Uint8Array.from(priv), compressed, format };
}
function privateKeyToWif(priv, { testnet = true } = {}) {
  const { priv: key } = parsePrivateKey(priv);
  return base58checkEncode(concatBytes(
    new Uint8Array([testnet ? 0xef : 0x80]), key, new Uint8Array([0x01])));
}

/* ================= BIP32 ================= */
class HDNode {
  constructor({ priv = null, pub = null, chainCode, depth = 0, parentFp = new Uint8Array(4), childNum = 0 }) {
    this.priv = priv; // Uint8Array(32) or null
    this.pubPoint = pub || (priv ? pubkeyPoint(priv) : null);
    this.chainCode = chainCode;
    this.depth = depth; this.parentFp = parentFp; this.childNum = childNum;
  }
  get pubCompressed() { return compressPub(this.pubPoint); }
  get fingerprint() { return hash160(this.pubCompressed).subarray(0, 4); }
  static fromSeed(seed) {
    const I = hmacSha512(utf8('Bitcoin seed'), seed);
    return new HDNode({ priv: I.subarray(0, 32), chainCode: I.subarray(32) });
  }
  deriveChild(index) {
    const hardened = index >= 0x80000000;
    let data;
    if (hardened) {
      if (!this.priv) throw new Error('cannot hardened-derive from public key');
      data = concatBytes(new Uint8Array([0]), this.priv, u32be(index));
    } else {
      data = concatBytes(this.pubCompressed, u32be(index));
    }
    const I = hmacSha512(this.chainCode, data);
    const il = bytesToBigInt(I.subarray(0, 32));
    if (il >= N) throw new Error('invalid child (IL >= n) — retry next index');
    const common = { chainCode: I.subarray(32), depth: this.depth + 1, parentFp: this.fingerprint, childNum: index };
    if (this.priv) {
      const child = mod(bytesToBigInt(this.priv) + il, N);
      if (child === 0n) throw new Error('invalid child (zero key)');
      return new HDNode({ priv: bigIntToBytes(child, 32), ...common });
    }
    const pt = pointAdd(pointMul(il), this.pubPoint);
    if (!pt) throw new Error('invalid child (infinity)');
    return new HDNode({ pub: pt, ...common });
  }
  derivePath(path) { // "m/84'/1'/0'/0/0" or relative "0/0"
    let node = this;
    const parts = path.split('/').filter(p => p !== '' && p !== 'm');
    for (const p of parts) {
      const hard = p.endsWith("'") || p.endsWith('h');
      const idx = parseInt(p, 10);
      if (Number.isNaN(idx) || idx < 0 || idx >= 0x80000000) throw new Error('bad path element: ' + p);
      node = node.deriveChild(hard ? idx + 0x80000000 : idx);
    }
    return node;
  }
  neutered() {
    return new HDNode({ pub: this.pubPoint, chainCode: this.chainCode, depth: this.depth, parentFp: this.parentFp, childNum: this.childNum });
  }
  toXpub(testnet = true) {
    const version = testnet ? 0x043587cf : 0x0488b21e;
    const payload = concatBytes(u32be(version), new Uint8Array([this.depth]),
      this.parentFp, u32be(this.childNum), this.chainCode, this.pubCompressed);
    return base58checkEncode(payload);
  }
  toXprv(testnet = true) {
    if (!this.priv) throw new Error('no private key');
    const version = testnet ? 0x04358394 : 0x0488ade4;
    const payload = concatBytes(u32be(version), new Uint8Array([this.depth]),
      this.parentFp, u32be(this.childNum), this.chainCode,
      concatBytes(new Uint8Array([0]), this.priv));
    return base58checkEncode(payload);
  }
}

/* ================= addresses (BIP84 / BIP86) ================= */
function p2wpkhAddress(node, hrp = 'bcrt') {
  return segwitAddressEncode(hrp, 0, hash160(node.pubCompressed));
}
/* BIP341 taproot output key for a key-path-only internal key (no script tree). */
function taprootOutputKey(internalPubPoint) {
  const internalX = bigIntToBytes(internalPubPoint.x, 32);
  const tweak = bytesToBigInt(taggedHash('TapTweak', internalX));
  if (tweak >= N) throw new Error('tweak out of range');
  const evenInternal = (internalPubPoint.y & 1n) ? { x: internalPubPoint.x, y: P - internalPubPoint.y } : internalPubPoint;
  const Q = pointAdd(evenInternal, pointMul(tweak));
  return { outputPoint: Q, outputX: bigIntToBytes(Q.x, 32), tweak, internalX };
}
function p2trAddress(node, hrp = 'bcrt') {
  return segwitAddressEncode(hrp, 1, taprootOutputKey(node.pubPoint).outputX);
}
/* Tweaked signing key for P2TR key-path spend (BIP341/BIP86). */
function taprootSigningKey(node) {
  let d = bytesToBigInt(node.priv);
  if (node.pubPoint.y & 1n) d = N - d; // internal key must be even-Y
  const { tweak, outputPoint } = taprootOutputKey(node.pubPoint);
  let tweaked = mod(d + tweak, N);
  if (outputPoint.y & 1n) tweaked = N - tweaked; // Schnorr signs for even-Y output key
  return bigIntToBytes(tweaked, 32);
}

/* ================= transactions ================= */
/* tx = { version, locktime,
 *        inputs:  [{ txid (display hex), vout, sequence, scriptSig, witness: [Uint8Array] }],
 *        outputs: [{ value (sats, number), script (Uint8Array) }] } */
function serializeTx(tx, withWitness = true) {
  const hasWitness = withWitness && tx.inputs.some(i => i.witness && i.witness.length);
  const parts = [u32le(tx.version)];
  if (hasWitness) parts.push(new Uint8Array([0x00, 0x01]));
  parts.push(varint(tx.inputs.length));
  for (const inp of tx.inputs) {
    parts.push(hexToBytes(inp.txid).reverse(), u32le(inp.vout));
    const ss = inp.scriptSig || new Uint8Array(0);
    parts.push(varint(ss.length), ss, u32le(inp.sequence ?? 0xfffffffd));
  }
  parts.push(varint(tx.outputs.length));
  for (const out of tx.outputs) parts.push(u64le(out.value), varint(out.script.length), out.script);
  if (hasWitness) {
    for (const inp of tx.inputs) {
      const w = inp.witness || [];
      parts.push(varint(w.length));
      for (const item of w) parts.push(varint(item.length), item);
    }
  }
  parts.push(u32le(tx.locktime ?? 0));
  return concatBytes(...parts);
}
function txidOf(tx) { return bytesToHex(sha256d(serializeTx(tx, false)).reverse()); }
function txVsize(tx) {
  const total = serializeTx(tx, true).length;
  const stripped = serializeTx(tx, false).length;
  return Math.ceil((stripped * 3 + total) / 4);
}
class Reader {
  constructor(bytes) { this.b = bytes; this.o = 0; }
  read(n) { const r = this.b.subarray(this.o, this.o + n); if (r.length < n) throw new Error('unexpected EOF'); this.o += n; return r; }
  u8() { return this.read(1)[0]; }
  u32le() { return new DataView(this.read(4).buffer, this.b.byteOffset + this.o - 4, 4).getUint32(0, true); }
  u64leNum() { let v = 0n; const b = this.read(8); for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return Number(v); }
  varint() {
    const first = this.u8();
    if (first < 0xfd) return first;
    if (first === 0xfd) { const b = this.read(2); return b[0] | (b[1] << 8); }
    if (first === 0xfe) return this.u32le();
    return this.u64leNum();
  }
  varBytes() { return this.read(this.varint()); }
  get done() { return this.o >= this.b.length; }
}
function parseTx(bytes) {
  const r = new Reader(bytes);
  const version = r.u32le();
  let hasWitness = false;
  if (r.b[r.o] === 0x00 && r.b[r.o + 1] === 0x01) { hasWitness = true; r.o += 2; }
  const nIn = r.varint(); const inputs = [];
  for (let i = 0; i < nIn; i++) {
    const txid = bytesToHex(Uint8Array.from(r.read(32)).reverse());
    const vout = r.u32le();
    const scriptSig = Uint8Array.from(r.varBytes());
    const sequence = r.u32le();
    inputs.push({ txid, vout, scriptSig, sequence, witness: [] });
  }
  const nOut = r.varint(); const outputs = [];
  for (let i = 0; i < nOut; i++) {
    const value = r.u64leNum();
    const script = Uint8Array.from(r.varBytes());
    outputs.push({ value, script });
  }
  if (hasWitness) {
    for (const inp of inputs) {
      const n = r.varint();
      for (let i = 0; i < n; i++) inp.witness.push(Uint8Array.from(r.varBytes()));
    }
  }
  const locktime = r.u32le();
  return { version, locktime, inputs, outputs };
}

/* ================= sighashes ================= */
function sighashBip143(tx, inputIndex, scriptCode, amountSats, hashType = 0x01) {
  /* STEP 7: full BIP143 hash types (ALL/NONE/SINGLE, optional
   * ANYONECANPAY 0x80). Marketplace listings sign 0x83
   * (SINGLE|ANYONECANPAY): only this input + the output at the same
   * index are committed, so a buyer can add inputs/outputs around it. */
  const base = hashType & 0x1f;
  if (![0x01, 0x02, 0x03].includes(base) || (hashType & ~0x9f) !== 0)
    throw new Error('unsupported BIP143 hashType 0x' + hashType.toString(16));
  const anyoneCanPay = !!(hashType & 0x80);
  const zero32 = new Uint8Array(32);
  const hashPrevouts = anyoneCanPay ? zero32 : sha256d(concatBytes(...tx.inputs.map(i =>
    concatBytes(hexToBytes(i.txid).reverse(), u32le(i.vout)))));
  const hashSequence = (anyoneCanPay || base === 0x02 || base === 0x03) ? zero32
    : sha256d(concatBytes(...tx.inputs.map(i => u32le(i.sequence ?? 0xfffffffd))));
  let hashOutputs;
  if (base === 0x01) {
    hashOutputs = sha256d(concatBytes(...tx.outputs.map(o =>
      concatBytes(u64le(o.value), varint(o.script.length), o.script))));
  } else if (base === 0x03 && inputIndex < tx.outputs.length) {
    const o = tx.outputs[inputIndex];
    hashOutputs = sha256d(concatBytes(u64le(o.value), varint(o.script.length), o.script));
  } else hashOutputs = zero32; // NONE, or SINGLE with no matching output (legacy rule)
  const inp = tx.inputs[inputIndex];
  const preimage = concatBytes(
    u32le(tx.version), hashPrevouts, hashSequence,
    hexToBytes(inp.txid).reverse(), u32le(inp.vout),
    varint(scriptCode.length), scriptCode,
    u64le(amountSats), u32le(inp.sequence ?? 0xfffffffd),
    hashOutputs, u32le(tx.locktime ?? 0), u32le(hashType));
  return sha256d(preimage);
}
/* BIP341 key-path, no annex. prevouts: [{value, script}] for ALL inputs.
 * STEP 7: hash types DEFAULT(0x00)/ALL/NONE/SINGLE + optional
 * ANYONECANPAY. With ANYONECANPAY the prevout/amount/script/sequence
 * hashes are replaced by this input's own outpoint+amount+script+
 * sequence; with SINGLE only sha256(output[inputIndex]) is committed.
 * That is exactly what a 0x83 marketplace listing signature commits to. */
function sighashBip341(tx, inputIndex, prevouts, hashType = 0x00) {
  if (![0x00, 0x01, 0x02, 0x03, 0x81, 0x82, 0x83].includes(hashType))
    throw new Error('unsupported BIP341 hashType 0x' + hashType.toString(16));
  if (prevouts.length !== tx.inputs.length) throw new Error('BIP341 needs every prevout amount+script');
  const base = hashType & 0x03;
  const anyoneCanPay = !!(hashType & 0x80);
  if (base === 0x03 && inputIndex >= tx.outputs.length)
    throw new Error('SIGHASH_SINGLE needs an output at the input index (' + inputIndex + ')');
  const parts = [
    new Uint8Array([0x00]), // epoch
    new Uint8Array([hashType]),
    u32le(tx.version), u32le(tx.locktime ?? 0),
  ];
  if (!anyoneCanPay) {
    parts.push(
      sha256(concatBytes(...tx.inputs.map(i =>
        concatBytes(hexToBytes(i.txid).reverse(), u32le(i.vout))))),
      sha256(concatBytes(...prevouts.map(p => u64le(p.value)))),
      sha256(concatBytes(...prevouts.map(p =>
        concatBytes(varint(p.script.length), p.script)))),
      sha256(concatBytes(...tx.inputs.map(i => u32le(i.sequence ?? 0xfffffffd)))));
  }
  if (base !== 0x02 && base !== 0x03) { // DEFAULT/ALL commit to all outputs
    parts.push(sha256(concatBytes(...tx.outputs.map(o =>
      concatBytes(u64le(o.value), varint(o.script.length), o.script)))));
  }
  parts.push(new Uint8Array([0x00])); // spend_type: no annex, key-path
  if (anyoneCanPay) {
    const inp = tx.inputs[inputIndex], prev = prevouts[inputIndex];
    parts.push(
      hexToBytes(inp.txid).reverse(), u32le(inp.vout),
      u64le(prev.value),
      varint(prev.script.length), prev.script,
      u32le(inp.sequence ?? 0xfffffffd));
  } else {
    parts.push(u32le(inputIndex));
  }
  if (base === 0x03) {
    const o = tx.outputs[inputIndex];
    parts.push(sha256(concatBytes(u64le(o.value), varint(o.script.length), o.script)));
  }
  return taggedHash('TapSighash', concatBytes(...parts));
}

/* ================= PSBT v0 (BIP174) ================= */
const PSBT_MAGIC = hexToBytes('70736274ff');
function psbtMapSerialize(map) { // Map<hexKey, Uint8Array>
  const parts = [];
  for (const [kHex, v] of map) {
    const k = hexToBytes(kHex);
    parts.push(varint(k.length), k, varint(v.length), v);
  }
  parts.push(new Uint8Array([0x00]));
  return concatBytes(...parts);
}
function psbtMapParse(r) {
  const map = new Map();
  for (;;) {
    const kLen = r.varint();
    if (kLen === 0) break;
    const k = r.read(kLen);
    const v = r.varBytes();
    map.set(bytesToHex(k), Uint8Array.from(v));
  }
  return map;
}
/* psbt = { tx (unsigned), global: Map, inputs: [Map], outputs: [Map] }
 * Per-input metadata we set: 01 witnessUtxo, 02 partialSig<pubkey>,
 * 03 sighashType, 06 bip32Derivation<pubkey>, 13 tapKeySig, 17 tapInternalKey.
 * Unknown keys are preserved verbatim through parse/serialize. */
function serializePsbt(psbt) {
  const global = new Map(psbt.global);
  global.set('00', serializeTx({ ...psbt.tx, inputs: psbt.tx.inputs.map(i => ({ ...i, witness: [], scriptSig: new Uint8Array(0) })) }, false));
  return concatBytes(PSBT_MAGIC, psbtMapSerialize(global),
    ...psbt.inputs.map(psbtMapSerialize), ...psbt.outputs.map(psbtMapSerialize));
}
function parsePsbt(bytes) {
  const r = new Reader(bytes);
  if (!eqBytes(r.read(5), PSBT_MAGIC)) throw new Error('bad PSBT magic');
  const global = psbtMapParse(r);
  const unsigned = global.get('00');
  if (!unsigned) throw new Error('PSBT missing unsigned tx');
  const tx = parseTx(unsigned);
  const inputs = tx.inputs.map(() => psbtMapParse(r));
  const outputs = tx.outputs.map(() => psbtMapParse(r));
  return { tx, global, inputs, outputs };
}
const psbtToBase64 = psbt => {
  const b = serializePsbt(psbt);
  if (typeof Buffer !== 'undefined') return Buffer.from(b).toString('base64');
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
const psbtFromBase64 = b64 => parsePsbt(typeof Buffer !== 'undefined'
  ? Uint8Array.from(Buffer.from(b64, 'base64'))
  : Uint8Array.from(atob(b64), c => c.charCodeAt(0)));

/* Build an unsigned PSBT.
 * inputs: [{txid, vout, value, script, path?, pubkey?, internalKey?}]
 * outputs: [{value, script}] (already includes change if any) */
function buildPsbt({ inputs, outputs, locktime = 0 }) {
  const tx = {
    version: 2, locktime,
    inputs: inputs.map(i => ({ txid: i.txid, vout: i.vout, sequence: 0xfffffffd, scriptSig: new Uint8Array(0), witness: [] })),
    outputs: outputs.map(o => ({ value: o.value, script: o.script })),
  };
  const psbtInputs = inputs.map(i => {
    const m = new Map();
    m.set('01', concatBytes(u64le(i.value), varint(i.script.length), i.script)); // witnessUtxo
    if (scriptType(i.script) === 'p2tr' && i.internalKey) m.set('17', i.internalKey);
    return m;
  });
  return { tx, global: new Map(), inputs: psbtInputs, outputs: outputs.map(() => new Map()) };
}
function psbtWitnessUtxo(psbt, i) {
  const raw = psbt.inputs[i].get('01');
  if (!raw) throw new Error('PSBT input ' + i + ' missing witness UTXO');
  const r = new Reader(raw);
  const value = r.u64leNum();
  const script = Uint8Array.from(r.varBytes());
  return { value, script };
}
/* Sign every input we hold a key for. keyForInput(i, utxo) -> HDNode|null
 * (or {node, sighashType}). STEP 7: per-input sighash types via
 * opts.sighashTypes[i] / opts.sighashType / the {node,sighashType} form;
 * defaults preserve step-3 behavior (P2WPKH 0x01, P2TR 0x00). Whenever a
 * sighash type is explicitly requested, the BIP174 sighashType field
 * (input key 0x03, uint32 LE) is written into the PSBT. Taproot sigs
 * with hashType != 0x00 carry the hash-type byte appended (65 bytes). */
function signPsbt(psbt, keyForInput, opts = {}) {
  const prevouts = psbt.tx.inputs.map((_, i) => psbtWitnessUtxo(psbt, i));
  psbt.tx.inputs.forEach((inp, i) => {
    let node = keyForInput(i, prevouts[i]);
    let requested = (opts.sighashTypes && opts.sighashTypes[i] !== undefined)
      ? opts.sighashTypes[i] : opts.sighashType;
    if (node && !node.priv && node.node) { // {node, sighashType} form
      if (node.sighashType !== undefined) requested = node.sighashType;
      node = node.node;
    }
    if (!node || !node.priv) return;
    const type = scriptType(prevouts[i].script);
    if (type === 'p2wpkh') {
      const hashType = requested !== undefined ? requested : 0x01;
      const pkh = prevouts[i].script.subarray(2, 22);
      if (!eqBytes(hash160(node.pubCompressed), pkh)) throw new Error('key does not match p2wpkh input ' + i);
      const scriptCode = concatBytes(new Uint8Array([0x76, 0xa9, 0x14]), pkh, new Uint8Array([0x88, 0xac]));
      const hash = sighashBip143(psbt.tx, i, scriptCode, prevouts[i].value, hashType);
      const sig = concatBytes(derSig(ecdsaSign(node.priv, hash)), new Uint8Array([hashType]));
      psbt.inputs[i].set('02' + bytesToHex(node.pubCompressed), sig);
      if (requested !== undefined) psbt.inputs[i].set('03', u32le(hashType));
    } else if (type === 'p2tr') {
      const hashType = requested !== undefined ? requested : 0x00;
      const { outputX, internalX } = taprootOutputKey(node.pubPoint);
      if (!eqBytes(outputX, prevouts[i].script.subarray(2, 34))) throw new Error('key does not match p2tr input ' + i);
      psbt.inputs[i].set('17', internalX);
      const hash = sighashBip341(psbt.tx, i, prevouts, hashType);
      const sig = schnorrSign(taprootSigningKey(node), hash);
      psbt.inputs[i].set('13', hashType === 0x00 ? sig
        : concatBytes(sig, new Uint8Array([hashType])));
      if (requested !== undefined) psbt.inputs[i].set('03', u32le(hashType));
    } else {
      throw new Error('cannot sign input type ' + type + ' (only p2wpkh/p2tr key-path)');
    }
  });
  return psbt;
}
/* Finalize: move signatures into witnesses, return {tx, hex, txid}. */
function finalizePsbt(psbt) {
  const tx = JSON.parse(JSON.stringify({ version: psbt.tx.version, locktime: psbt.tx.locktime,
    inputs: psbt.tx.inputs.map(i => ({ txid: i.txid, vout: i.vout, sequence: i.sequence })),
    outputs: psbt.tx.outputs.map(o => ({ value: o.value, script: bytesToHex(o.script) })) }));
  tx.inputs = tx.inputs.map(i => ({ ...i, scriptSig: new Uint8Array(0), witness: [] }));
  tx.outputs = tx.outputs.map(o => ({ value: o.value, script: hexToBytes(o.script) }));
  psbt.inputs.forEach((m, i) => {
    const utxo = psbtWitnessUtxo(psbt, i);
    const type = scriptType(utxo.script);
    if (type === 'p2wpkh') {
      for (const [k, v] of m) {
        if (k.startsWith('02') && k.length === 2 + 66) {
          tx.inputs[i].witness = [v, hexToBytes(k.slice(2))];
          return;
        }
      }
      throw new Error('input ' + i + ' unsigned (no partial sig)');
    } else if (type === 'p2tr') {
      const sig = m.get('13');
      if (!sig) throw new Error('input ' + i + ' unsigned (no taproot key sig)');
      tx.inputs[i].witness = [sig];
    } else throw new Error('cannot finalize input type ' + type);
  });
  const hex = bytesToHex(serializeTx(tx, true));
  return { tx, hex, txid: txidOf(tx), vsize: txVsize(tx) };
}

/* ================= coin selection (protected-UTXO aware) ================= */
/* A UTXO is protected if its outpoint is in `protectedSet`
 * ("txid:vout" strings) OR the UTXO object itself is flagged
 * (protected / inscription / rune fields from the asset indexer, step 4).
 * Protected UTXOs are NEVER selected — spending one would move/lose the
 * inscription or rune riding on it. This is the UniSat-style rule. */
function isProtected(utxo, protectedSet) {
  if (utxo.protected || utxo.inscription || utxo.inscriptions || utxo.rune || utxo.runes) return true;
  return !!(protectedSet && protectedSet.has(utxo.txid + ':' + utxo.vout));
}
const INPUT_VBYTES = { p2wpkh: 68, p2tr: 58, p2pkh: 148, p2sh: 91, unknown: 68 };
const OUTPUT_VBYTES = { p2wpkh: 31, p2tr: 43, p2wsh: 43, p2pkh: 34, p2sh: 32, unknown: 34 };
function estimateVsize(inputTypes, outputTypes) {
  let v = 11; // version+locktime+counts+marker/flag allowance
  for (const t of inputTypes) v += INPUT_VBYTES[t] ?? 68;
  for (const t of outputTypes) v += OUTPUT_VBYTES[t] ?? 34;
  return v;
}
/* Greedy largest-first. Returns {selected, fee, change, vsize} or throws
 * with an honest insufficient-funds message that names protected exclusion. */
function selectCoins(utxos, targetSats, feeRateSatVb, opts = {}) {
  const protectedSet = opts.protectedSet || new Set();
  const changeType = opts.changeType || 'p2wpkh';
  const destType = opts.destType || 'p2wpkh';
  const spendable = utxos.filter(u => !isProtected(u, protectedSet))
    .slice().sort((a, b) => b.value - a.value);
  const protectedCount = utxos.length - spendable.length;
  const selected = [];
  let total = 0;
  for (const u of spendable) {
    selected.push(u); total += u.value;
    const inTypes = selected.map(s => s.type || 'p2wpkh');
    const vsizeWithChange = estimateVsize(inTypes, [destType, changeType]);
    const feeWithChange = Math.ceil(vsizeWithChange * feeRateSatVb);
    const change = total - targetSats - feeWithChange;
    if (change >= 546) return { selected, fee: feeWithChange, change, vsize: vsizeWithChange, protectedExcluded: protectedCount };
    const vsizeNoChange = estimateVsize(inTypes, [destType]);
    const feeNoChange = Math.ceil(vsizeNoChange * feeRateSatVb);
    if (total >= targetSats + feeNoChange) {
      // Dust change folds into the fee.
      return { selected, fee: total - targetSats, change: 0, vsize: vsizeNoChange, protectedExcluded: protectedCount };
    }
  }
  const avail = spendable.reduce((s, u) => s + u.value, 0);
  throw new Error('insufficient spendable funds: have ' + avail + ' sats spendable' +
    (protectedCount ? ' (' + protectedCount + ' protected UTXO(s) excluded — inscriptions/runes are never spent)' : '') +
    ', need ' + targetSats + ' sats + fee');
}

/* ================= networks (canonical, see derivation spec) ================= */
const NETWORKS = {
  katMain:    { id: 'katMain',    label: 'KAT Mainnet',  hrp: 'kat',  coinType: 3001 },
  katTest:    { id: 'katTest',    label: 'KAT Testnet',  hrp: 'tkat', coinType: 1 },
  katRegtest: { id: 'katRegtest', label: 'KAT Regtest',  hrp: 'bcrt', coinType: 1 },
};

/* ================= Wallet ================= */
class Wallet {
  // network: 'katMain' | 'katTest' | 'katRegtest' (canonical HRP + coin
  // type). Explicit hrp/coinType still override for test vectors.
  constructor({ mnemonic = null, seed = null, privateKey = null, network = null, hrp = null, coinType = null, passphrase = '' }) {
    const net = network ? NETWORKS[network] : null;
    if (network && !net) throw new Error('unknown network: ' + network);
    this.network = net ? net.id : null;
    this.hrp = hrp || (net ? net.hrp : 'bcrt');
    this.coinType = coinType !== null && coinType !== undefined ? coinType : (net ? net.coinType : 1);
    this._cache = new Map();
    this.singleNode = null;
    if (privateKey !== null && privateKey !== undefined) {
      // Imported single key: one key behind both the bech32 and taproot
      // addresses (no HD tree, no change branch of its own).
      const { priv } = parsePrivateKey(privateKey);
      this.singleNode = new HDNode({ priv, chainCode: new Uint8Array(32) });
      this.master = null;
      return;
    }
    if (mnemonic) {
      const v = validateMnemonic(mnemonic);
      if (!v.valid) throw new Error('invalid mnemonic: ' + v.error);
      this.mnemonic = mnemonic.trim().toLowerCase().split(/\s+/).join(' ');
      seed = mnemonicToSeed(this.mnemonic, passphrase || '');
    }
    if (!seed) throw new Error('Wallet needs mnemonic, seed or privateKey');
    this.master = HDNode.fromSeed(seed);
  }
  static create(opts = {}) { return new Wallet({ mnemonic: generateMnemonic(), ...opts }); }
  accountNode(purpose, account = 0, coinType = this.coinType) { // m/purpose'/coin'/account'
    const key = `acct${purpose}/${coinType}/${account}`;
    if (!this._cache.has(key))
      this._cache.set(key, this.master.derivePath(`m/${purpose}'/${coinType}'/${account}'`));
    return this._cache.get(key);
  }
  nodeAt(purpose, change, index, account = 0, coinType = this.coinType) {
    const key = `${purpose}/${coinType}/${account}/${change}/${index}`;
    if (!this._cache.has(key))
      this._cache.set(key, this.accountNode(purpose, account, coinType)
        .deriveChild(change).deriveChild(index));
    return this._cache.get(key);
  }
  /* Derive the node for an explicit standard path m/purpose'/coin'/account'/change/index.
   * Used to sign UTXOs found by the import scan on non-canonical paths. */
  nodeForPath(path) {
    const m = /^m\/(\d+)'\/(\d+)'\/(\d+)'\/([01])\/(\d+)$/.exec(String(path || ''));
    if (!m) return null;
    return this.nodeAt(Number(m[1]), Number(m[4]), Number(m[5]), Number(m[3]), Number(m[2]));
  }
  /* address book entry: {address, type, purpose, coinType, account, change, index, path, node}
   * opts: {account, coinType, purpose} — defaults are canonical for the network
   * (testnet coin 1', BIP84 P2WPKH / BIP86 Taproot, account 0'). Non-default
   * opts exist ONLY for the read-only import scan of other KAT surfaces. */
  addressEntry(type, change = 0, index = 0, opts = {}) {
    const purpose = opts.purpose !== undefined ? opts.purpose : (type === 'p2tr' ? 86 : 84);
    const coinType = opts.coinType !== undefined ? opts.coinType : this.coinType;
    const account = opts.account !== undefined ? opts.account : 0;
    if (this.singleNode) {
      const node = this.singleNode;
      return {
        address: type === 'p2tr' ? p2trAddress(node, this.hrp) : p2wpkhAddress(node, this.hrp),
        type, purpose, coinType, account: 0, change: 0, index: 0,
        path: 'imported private key',
        node,
      };
    }
    const node = this.nodeAt(purpose, change, index, account, coinType);
    return {
      address: type === 'p2tr' ? p2trAddress(node, this.hrp) : p2wpkhAddress(node, this.hrp),
      type, purpose, coinType, account, change, index,
      path: `m/${purpose}'/${coinType}'/${account}'/${change}/${index}`,
      node,
    };
  }
  addresses(count = 1) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(this.addressEntry('p2wpkh', 0, i), this.addressEntry('p2tr', 0, i));
    return out;
  }
  /* Find our key for a scriptPubKey. Explicit utxo.path (from the import
   * scan) derives directly; otherwise canonical first, then the legacy
   * coin types other KAT surfaces used (3001' on testnet, placeholder
   * 314', BTC 0'), accounts 0-2. Bounded so a foreign UTXO fails closed. */
  keyForScript(script, scanCount = 20, path = null) {
    const type = scriptType(script);
    if (type !== 'p2wpkh' && type !== 'p2tr') return null;
    if (this.singleNode)
      return eqBytes(addressToScript(this.addressEntry(type).address), script)
        ? this.singleNode : null;
    if (path) {
      const node = this.nodeForPath(path);
      if (node) {
        const addr = type === 'p2tr' ? p2trAddress(node, this.hrp) : p2wpkhAddress(node, this.hrp);
        if (eqBytes(addressToScript(addr), script)) return node;
      }
      return null; // a claimed path that does not match is never guessed around
    }
    const coinTypes = [...new Set([this.coinType, 3001, 314, 0, 1])];
    for (const coinType of coinTypes) {
      const accounts = coinType === this.coinType ? [0, 1, 2, 3, 4] : [0, 1, 2];
      for (const account of accounts) {
        for (const change of [0, 1]) {
          const limit = (coinType === this.coinType && account === 0) ? scanCount : Math.min(scanCount, 5);
          for (let i = 0; i < limit; i++) {
            const e = this.addressEntry(type, change, i, { account, coinType });
            if (eqBytes(addressToScript(e.address), script)) return e.node;
          }
        }
      }
    }
    return null;
  }
  /* Build + sign + finalize a send. utxos: [{txid,vout,value,address,type}]
   * from the indexer, for any of our addresses. Returns finalize result
   * plus {fee, change, selected, psbtBase64}. */
  buildSend({ utxos, toAddress, amountSats, feeRateSatVb = 1, protectedSet = new Set(), changeType = 'p2wpkh' }) {
    const destScript = addressToScript(toAddress);
    const sel = selectCoins(utxos, amountSats, feeRateSatVb, {
      protectedSet, changeType, destType: scriptType(destScript),
    });
    const inputs = sel.selected.map(u => {
      const script = u.script ? (typeof u.script === 'string' ? hexToBytes(u.script) : u.script)
        : addressToScript(u.address);
      const node = this.keyForScript(script, 20, u.path || null);
      if (!node) throw new Error('UTXO ' + u.txid + ':' + u.vout + ' is not ours (no derived key matches)');
      return { txid: u.txid, vout: u.vout, value: u.value, script, node,
        internalKey: scriptType(script) === 'p2tr' ? taprootOutputKey(node.pubPoint).internalX : null };
    });
    const outputs = [{ value: amountSats, script: destScript }];
    let changeAddress = null;
    if (sel.change > 0) {
      changeAddress = this.addressEntry(changeType, 1, 0).address;
      outputs.push({ value: sel.change, script: addressToScript(changeAddress) });
    }
    const psbt = buildPsbt({ inputs, outputs });
    const psbtBase64 = psbtToBase64(psbt); // unsigned, as a marketplace would hand around
    signPsbt(psbt, i => inputs[i].node);
    const fin = finalizePsbt(psbt);
    return { ...fin, fee: sel.fee, change: sel.change, changeAddress,
      selected: sel.selected, protectedExcluded: sel.protectedExcluded, psbtBase64 };
  }
}

/* ================= import scan plan (read-only) =================
 * An imported seed may hold testnet funds on a path this wallet does not
 * use by default: another account, a higher address index (gap), the
 * mainnet coin type 3001' used on testnet by older KAT surfaces, the
 * stale placeholder 314', BTC coin 0', or BIP44/49 purposes. The scan
 * checks balances read-only, in tiers, and reports the exact path where
 * funds were found. Canonical stays testnet coin 1' BIP84/86 — legacy
 * paths are discovery only, never new receive addresses.
 * Tier A: canonical accounts 0-4, gap index 0-19 on account 0.
 * Tier B: legacy coin types 3001'/314'/0', BIP84/86, accounts 0-2.
 * Tier C: BIP44/49 purposes (bech32 encoding of those keys), coin 1'/3001'.
 * A BIP39 passphrase changes the seed itself: no path scan can find
 * passphrase funds without the passphrase, so import asks for it. */
function derivationScanPlan() {
  const out = [], seen = new Set();
  const add = (tier, purpose, coinType, account, change, index) => {
    const type = purpose === 86 || (purpose === 44 && change === 2) ? 'p2tr' : 'p2wpkh';
    const ch = change === 2 ? 0 : change;
    const path = `m/${purpose}'/${coinType}'/${account}'/${ch}/${index}`;
    const key = type + '|' + path;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ tier, purpose, coinType, account, change: ch, index, type, path,
      canonical: coinType === 1 && (purpose === 84 || purpose === 86) });
  };
  // Tier A — canonical testnet
  for (const purpose of [84, 86])
    for (const change of [0, 1])
      for (let i = 0; i < 20; i++) add('A', purpose, 1, 0, change, i);
  for (let account = 1; account <= 4; account++)
    for (const purpose of [84, 86]) {
      for (let i = 0; i < 5; i++) add('A', purpose, 1, account, 0, i);
      add('A', purpose, 1, account, 1, 0);
    }
  // Tier B — legacy coin types on testnet HRP
  for (const coinType of [3001, 314, 0])
    for (let account = 0; account <= 2; account++)
      for (const purpose of [84, 86]) {
        for (let i = 0; i < 5; i++) add('B', purpose, coinType, account, 0, i);
        add('B', purpose, coinType, account, 1, 0);
      }
  // Tier C — legacy purposes: 44'/49' payment keys, 44' Taproot keys
  for (const coinType of [1, 3001])
    for (let account = 0; account <= 2; account++) {
      for (const purpose of [44, 49]) {
        for (let i = 0; i < 5; i++) add('C', purpose, coinType, account, 0, i);
        add('C', purpose, coinType, account, 1, 0);
      }
      for (let i = 0; i < 5; i++) add('C', 44, coinType, account, 2, i); // p2tr, change 0
    }
  return out;
}
function scanPathLabel(d) {
  const bits = [];
  if (d.coinType === 3001) bits.push("mainnet coin type 3001' used on testnet");
  else if (d.coinType === 314) bits.push("stale placeholder coin type 314'");
  else if (d.coinType === 0) bits.push("Bitcoin coin type 0'");
  else bits.push("testnet coin type 1'");
  bits.push(d.purpose === 84 ? 'BIP84' : d.purpose === 86 ? 'BIP86 Taproot'
    : 'BIP' + d.purpose + ' purpose');
  bits.push('account ' + d.account + "'", d.change ? 'change branch' : 'receive branch',
    'index ' + d.index);
  return bits.join(' · ');
}

/* ================= vault (SubtleCrypto AES-GCM + PBKDF2) =================
 * Browser localStorage holds only this ciphertext blob. The mnemonic is
 * never stored in plaintext. Async because SubtleCrypto is async. */
// Canonical KDF (derivation spec §3): PBKDF2-HMAC-SHA256 600k. Decrypt
// honours the stored iteration count, so older 210k vaults still unlock.
const VAULT_ITERATIONS = 600000;
function subtle() {
  const c = global.crypto || (typeof require !== 'undefined' ? require('crypto').webcrypto : null);
  if (!c || !c.subtle) throw new Error('SubtleCrypto unavailable (needs secure context or Node 19+)');
  return c;
}
async function vaultEncrypt(mnemonic, password) {
  const c = subtle();
  const salt = randomBytes(16), iv = randomBytes(12);
  const keyMaterial = await c.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  const key = await c.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: VAULT_ITERATIONS, hash: 'SHA-256' },
    keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(mnemonic)));
  const b64 = b => typeof Buffer !== 'undefined' ? Buffer.from(b).toString('base64')
    : btoa(String.fromCharCode(...b));
  return { v: 1, kdf: 'PBKDF2-SHA256', iterations: VAULT_ITERATIONS,
    salt: b64(salt), iv: b64(iv), ciphertext: b64(ct) };
}
async function vaultDecrypt(vault, password) {
  const c = subtle();
  const unb64 = s => typeof Buffer !== 'undefined' ? Uint8Array.from(Buffer.from(s, 'base64'))
    : Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
  const keyMaterial = await c.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  const key = await c.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(vault.salt), iterations: vault.iterations, hash: 'SHA-256' },
    keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    const pt = await c.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, key, unb64(vault.ciphertext));
    return new TextDecoder().decode(pt);
  } catch (_) { throw new Error('wrong password (vault decryption failed)'); }
}

/* ================= STEP 5: inscriptions + runes (additive) =================
 * Ord envelope + taproot script-path commit/reveal, runestone encoder/
 * decoder, rune-name validation, etching/mint tx builders. Encoding
 * matches assets/testtools.py (step 4 reference) byte-for-byte where the
 * two overlap; verified in site/tests/test-inscribe.js against vectors
 * generated by that Python code. Keys never leave the caller: every
 * builder signs locally with the wallet's own derived node. */

function pushData(data) {
  if (data.length === 0) return new Uint8Array([0x00]);
  if (data.length <= 75) return concatBytes(new Uint8Array([data.length]), data);
  if (data.length <= 255) return concatBytes(new Uint8Array([0x4c, data.length]), data);
  if (data.length <= 65535)
    return concatBytes(new Uint8Array([0x4d, data.length & 0xff, data.length >> 8]), data);
  return concatBytes(new Uint8Array([0x4e]), u32le(data.length), data);
}
function toBytes(v, label) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (typeof v === 'string') return utf8(v);
  throw new Error((label || 'value') + ' must be a string or Uint8Array');
}
function xonlyOfNode(node) { return bigIntToBytes(node.pubPoint.x, 32); }

/* Ord envelope tapscript:
 *   <xonly pubkey> OP_CHECKSIG OP_FALSE OP_IF "ord"
 *     [push(0x01) push(content-type)] [push(0x02) push(pointer LE)]
 *     [push(0x03) push(parent)] [push(0x05) push(metadata)]
 *     [push(0x07) push(metaprotocol)]
 *     push(0x00) <body chunks of <=520 bytes>
 *   OP_ENDIF
 * Field order matches testtools.inscription_script. */
function inscriptionScript({ node = null, xonlyPubkey = null, contentType = null,
                             body = new Uint8Array(0), pointer = null,
                             parent = null, metadata = null, metaprotocol = null }) {
  const xonly = xonlyPubkey
    ? (typeof xonlyPubkey === 'string' ? hexToBytes(xonlyPubkey) : xonlyPubkey)
    : (node ? xonlyOfNode(node) : null);
  if (!xonly || xonly.length !== 32) throw new Error('inscriptionScript needs a node or 32-byte xonlyPubkey');
  const bodyBytes = toBytes(body, 'inscription body');
  const parts = [pushData(xonly), new Uint8Array([0xac, 0x00, 0x63]), pushData(utf8('ord'))];
  if (contentType !== null && contentType !== undefined && contentType !== '')
    parts.push(pushData(new Uint8Array([0x01])), pushData(utf8(String(contentType))));
  if (pointer !== null && pointer !== undefined) {
    if (!Number.isSafeInteger(pointer) || pointer < 0) throw new Error('pointer must be a non-negative integer');
    let v = BigInt(pointer); const pb = [];
    do { pb.push(Number(v & 0xffn)); v >>= 8n; } while (v > 0n);
    parts.push(pushData(new Uint8Array([0x02])), pushData(Uint8Array.from(pb)));
  }
  if (parent) parts.push(pushData(new Uint8Array([0x03])), pushData(toBytes(parent, 'parent')));
  if (metadata) parts.push(pushData(new Uint8Array([0x05])), pushData(toBytes(metadata, 'metadata')));
  if (metaprotocol) parts.push(pushData(new Uint8Array([0x07])), pushData(toBytes(metaprotocol, 'metaprotocol')));
  parts.push(pushData(new Uint8Array([0x00]))); // body tag
  if (bodyBytes.length === 0) parts.push(pushData(new Uint8Array(0)));
  for (let i = 0; i < bodyBytes.length; i += 520)
    parts.push(pushData(bodyBytes.subarray(i, i + 520)));
  parts.push(new Uint8Array([0x68])); // OP_ENDIF
  return concatBytes(...parts);
}

function tapLeafHash(leafScript) {
  return taggedHash('TapLeaf', concatBytes(new Uint8Array([0xc0]), varint(leafScript.length), leafScript));
}
/* Single-leaf tapscript tree commit output (BIP341). The internal key is
 * the wallet's BIP86 node; its x-only key also sits in the envelope
 * script, so the reveal is signed with that same key (script-path). */
function taprootScriptPathCommit({ node = null, xonlyPubkey = null, leafScript, hrp = 'bcrt' }) {
  const internalX = xonlyPubkey
    ? (typeof xonlyPubkey === 'string' ? hexToBytes(xonlyPubkey) : xonlyPubkey)
    : (node ? xonlyOfNode(node) : null);
  if (!internalX || internalX.length !== 32) throw new Error('taprootScriptPathCommit needs a node or 32-byte xonlyPubkey');
  if (!leafScript || !leafScript.length) throw new Error('taprootScriptPathCommit needs a leafScript');
  const leafHash = tapLeafHash(leafScript);
  const tweak = bytesToBigInt(taggedHash('TapTweak', concatBytes(internalX, leafHash)));
  if (tweak >= N) throw new Error('taproot tweak out of range');
  const internalY = liftX(bytesToBigInt(internalX), false); // even-Y internal key
  if (internalY === null) throw new Error('internal key x is not on the curve');
  const Q = pointAdd({ x: bytesToBigInt(internalX), y: internalY }, pointMul(tweak));
  const outputX = bigIntToBytes(Q.x, 32);
  const parity = Number(Q.y & 1n);
  return {
    address: segwitAddressEncode(hrp, 1, outputX),
    script: concatBytes(new Uint8Array([0x51, 0x20]), outputX),
    scriptPubKey: concatBytes(new Uint8Array([0x51, 0x20]), outputX),
    controlBlock: concatBytes(new Uint8Array([0xc0 | parity]), internalX),
    outputX, internalX, leafHash, merkleRoot: leafHash, parity,
  };
}

/* BIP341 script-path sighash, SIGHASH_DEFAULT/ALL, no annex.
 * spend_type = ext_flag(1)<<1 | annex(0) = 2; extension = leaf hash,
 * key version 0x00, codesep position 0xffffffff (no OP_CODESEPARATOR). */
function sighashBip341ScriptPath(tx, inputIndex, prevouts, leafScript, hashType = 0x00) {
  if (hashType !== 0x00 && hashType !== 0x01) throw new Error('only SIGHASH_DEFAULT/ALL supported for BIP341');
  if (prevouts.length !== tx.inputs.length) throw new Error('BIP341 needs every prevout amount+script');
  const shaPrevouts = sha256(concatBytes(...tx.inputs.map(i =>
    concatBytes(hexToBytes(i.txid).reverse(), u32le(i.vout)))));
  const shaAmounts = sha256(concatBytes(...prevouts.map(p => u64le(p.value))));
  const shaScripts = sha256(concatBytes(...prevouts.map(p =>
    concatBytes(varint(p.script.length), p.script))));
  const shaSequences = sha256(concatBytes(...tx.inputs.map(i => u32le(i.sequence ?? 0xfffffffd))));
  const shaOutputs = sha256(concatBytes(...tx.outputs.map(o =>
    concatBytes(u64le(o.value), varint(o.script.length), o.script))));
  const msg = concatBytes(
    new Uint8Array([0x00]), new Uint8Array([hashType]),
    u32le(tx.version), u32le(tx.locktime ?? 0),
    shaPrevouts, shaAmounts, shaScripts, shaSequences, shaOutputs,
    new Uint8Array([0x02]), // spend_type: script-path, no annex
    u32le(inputIndex),
    tapLeafHash(leafScript),
    new Uint8Array([0x00]), // key version
    u32le(0xffffffff));     // codesep position
  return taggedHash('TapSighash', msg);
}

/* Plan an inscription: envelope, commit address, and exact reveal cost.
 * commitAmount = postage (sats that end up carrying the inscription)
 *              + reveal fee at the chosen rate. The commit tx must fund
 * exactly commitAmount to the commit address. */
function inscriptionPlan({ node, contentType = 'text/plain;charset=utf-8', body,
                           recipientAddress, feeRateSatVb = 1, postage = 1000, hrp = 'bcrt' }) {
  if (!node || !node.priv) throw new Error('inscriptionPlan needs the signing node');
  if (!(feeRateSatVb > 0)) throw new Error('fee rate must be positive');
  if (!Number.isSafeInteger(postage) || postage < 546)
    throw new Error('postage must be at least 546 sats (dust-safe for any recipient type)');
  const bodyBytes = toBytes(body, 'inscription body');
  const leafScript = inscriptionScript({ node, contentType, body: bodyBytes });
  const commit = taprootScriptPathCommit({ node, leafScript, hrp });
  const recipientScript = addressToScript(recipientAddress);
  // Exact reveal vsize with a dummy 64-byte signature in the witness.
  const dummy = { version: 2, locktime: 0,
    inputs: [{ txid: '00'.repeat(32), vout: 0, sequence: 0xfffffffd,
               scriptSig: new Uint8Array(0),
               witness: [new Uint8Array(64), leafScript, commit.controlBlock] }],
    outputs: [{ value: postage, script: recipientScript }] };
  const revealVsize = txVsize(dummy);
  const revealFee = Math.ceil(revealVsize * feeRateSatVb);
  return { leafScript, commitAddress: commit.address, commitScript: commit.script,
    controlBlock: commit.controlBlock, internalX: commit.internalX,
    contentType, bodyLength: bodyBytes.length, recipientAddress, recipientScript,
    postage, feeRateSatVb, revealVsize, revealFee,
    commitAmount: postage + revealFee };
}

/* Build + sign the reveal tx spending the commit output (script-path). */
function buildRevealTx({ plan, commitTxid, commitVout = 0, commitValue, node }) {
  if (!plan || !commitTxid || !node || !node.priv) throw new Error('buildRevealTx needs plan, commitTxid and node');
  if (commitValue < plan.postage + plan.revealFee)
    throw new Error('commit output ' + commitValue + ' sats cannot fund postage ' +
      plan.postage + ' + reveal fee ' + plan.revealFee);
  // The envelope's first push must be this node's x-only key.
  if (plan.leafScript[0] !== 0x20 || !eqBytes(plan.leafScript.subarray(1, 33), xonlyOfNode(node)))
    throw new Error('reveal signing key does not match the envelope pubkey');
  const tx = { version: 2, locktime: 0,
    inputs: [{ txid: commitTxid, vout: commitVout, sequence: 0xfffffffd,
               scriptSig: new Uint8Array(0), witness: [] }],
    outputs: [{ value: plan.postage, script: plan.recipientScript }] };
  const sighash = sighashBip341ScriptPath(tx, 0,
    [{ value: commitValue, script: plan.commitScript }], plan.leafScript, 0x00);
  const sig = schnorrSign(node.priv, sighash);
  tx.inputs[0].witness = [sig, plan.leafScript, plan.controlBlock];
  const hex = bytesToHex(serializeTx(tx, true));
  return { tx, hex, txid: txidOf(tx), vsize: txVsize(tx),
           fee: commitValue - plan.postage, postage: plan.postage };
}

/* Wallet-level inscription: plan -> commit tx from clean (non-protected)
 * UTXOs via buildSend -> signed reveal. Broadcast commit first, then
 * reveal (both may sit in the mempool together). */
Wallet.prototype.buildInscription = function ({ utxos, contentType = 'text/plain;charset=utf-8',
    body, recipientAddress = null, feeRateSatVb = 1, protectedSet = new Set(), postage = 1000 }) {
  const node = this.addressEntry('p2tr', 0, 0).node;
  const recipient = recipientAddress || this.addressEntry('p2tr', 0, 0).address;
  const plan = inscriptionPlan({ node, contentType, body, recipientAddress: recipient,
    feeRateSatVb, postage, hrp: this.hrp });
  const commit = this.buildSend({ utxos, toAddress: plan.commitAddress,
    amountSats: plan.commitAmount, feeRateSatVb, protectedSet, changeType: 'p2wpkh' });
  const reveal = buildRevealTx({ plan, commitTxid: commit.txid, commitVout: 0,
    commitValue: plan.commitAmount, node });
  return { plan, commit, reveal, commitAddress: plan.commitAddress,
    inscriptionId: reveal.txid + 'i0', recipientAddress: recipient,
    postage: plan.postage, revealFee: reveal.fee, revealVsize: reveal.vsize,
    commitFee: commit.fee, totalFee: commit.fee + reveal.fee,
    totalCost: commit.fee + reveal.fee + plan.postage,
    protectedExcluded: commit.protectedExcluded };
};

/* ---------------- runes: LEB128, names, runestone ---------------- */
const U128_MAX = (1n << 128n) - 1n;
function toU128(value, label) {
  let v;
  if (typeof value === 'bigint') v = value;
  else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value))
      throw new Error(label + ' must be an exact integer (use a string/BigInt beyond 2^53)');
    v = BigInt(value);
  } else if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value.trim())) v = BigInt(value.trim());
  else throw new Error(label + ' must be a non-negative integer');
  if (v < 0n) throw new Error(label + ' must not be negative');
  if (v > U128_MAX) throw new Error(label + ' exceeds u128');
  return v;
}
function leb128Encode(value) {
  let v = toU128(value, 'LEB128 value');
  const out = [];
  for (;;) {
    const b = Number(v & 0x7fn); v >>= 7n;
    if (v === 0n) { out.push(b); break; }
    out.push(b | 0x80);
  }
  return Uint8Array.from(out);
}
function leb128Decode(bytes) {
  const ints = []; let i = 0;
  while (i < bytes.length) {
    let value = 0n, shift = 0;
    for (;;) {
      if (i >= bytes.length) throw new Error('truncated LEB128');
      const b = bytes[i++];
      if (shift === 126 && b > 3) throw new Error('LEB128 overflows u128');
      value |= BigInt(b & 0x7f) << BigInt(shift);
      if (!(b & 0x80)) break;
      shift += 7;
      if (shift > 126) throw new Error('LEB128 overflows u128');
    }
    ints.push(value);
  }
  return ints;
}

/* Rune names: 1-26 letters A-Z, optional spacers (•, U+2022) between
 * letters — never leading, trailing or doubled. Spacers bitmask: bit i
 * set means a spacer follows letter i (0-indexed from the left), exactly
 * as the step-4 indexer decodes it. */
function runeNameEncode(name) { // unspaced A-Z -> u128 value (A=0, Z=25, AA=26)
  let x = 0n;
  for (const c of name) x = x * 26n + BigInt(c.charCodeAt(0) - 64); // A->1 .. Z->26
  return x - 1n;
}
function runeNameDecode(value) {
  let x = toU128(value, 'rune name value') + 1n;
  const chars = [];
  while (x > 0n) { x -= 1n; chars.unshift(String.fromCharCode(65 + Number(x % 26n))); x /= 26n; }
  return chars.join('');
}
function spacedRuneName(name, spacers) {
  let out = '';
  for (let i = 0; i < name.length; i++) {
    out += name[i];
    if (i < name.length - 1 && ((spacers >> i) & 1)) out += '•';
  }
  return out;
}
function validateRuneName(input) {
  const bad = error => ({ valid: false, error });
  if (typeof input !== 'string') return bad('rune name must be text');
  const s = input.trim();
  if (!s) return bad('rune name is empty');
  if (s.startsWith('•') || s.endsWith('•')) return bad('spacer (•) cannot lead or trail the name');
  if (s.includes('••')) return bad('spacers (•) cannot be doubled');
  for (const c of s) {
    if (c === '•') continue;
    if (c < 'A' || c > 'Z')
      return bad('only uppercase A-Z and spacers (•) are allowed — bad character "' + c + '"');
  }
  const name = s.replace(/•/g, '');
  if (name.length < 1 || name.length > 26)
    return bad('rune name must be 1-26 letters (this is ' + name.length + ')');
  let spacers = 0, letterIndex = -1;
  for (const c of s) {
    if (c === '•') spacers |= (1 << letterIndex);
    else letterIndex++;
  }
  return { valid: true, name, spacedName: s, spacers,
           nameValue: runeNameEncode(name), letters: name.length };
}
function parseRuneName(input) {
  const v = validateRuneName(input);
  if (!v.valid) throw new Error('invalid rune name: ' + v.error);
  return v;
}
function formatRuneAmount(amount, divisibility = 0) {
  const v = toU128(amount, 'rune amount');
  if (!divisibility) return v.toString();
  const s = v.toString().padStart(divisibility + 1, '0');
  const whole = s.slice(0, -divisibility), frac = s.slice(-divisibility).replace(/0+$/, '');
  return frac ? whole + '.' + frac : whole;
}

/* Normalize + validate an etching spec. Amounts become BigInt.
 * etching: {name (spaced ok), divisibility 0-38, symbol (1 codepoint),
 *           premine, turbo, terms: {cap, amount, heightStart, heightEnd,
 *           offsetStart, offsetEnd} | null} */
function normalizeEtching(etching) {
  if (!etching || typeof etching !== 'object') throw new Error('etching spec required');
  const parsed = parseRuneName(etching.name);
  // A pre-normalized etching carries name unspaced + spacers separately;
  // honor that so normalizeEtching(encodeRunestone) round-trips spacers.
  let spacers = parsed.spacers;
  if (etching.spacers !== null && etching.spacers !== undefined) {
    if (!Number.isSafeInteger(etching.spacers) || etching.spacers < 0)
      throw new Error('spacers must be a non-negative bitmask');
    if (parsed.spacers && etching.spacers !== parsed.spacers)
      throw new Error('spacers bitmask does not match the spaced name');
    if (etching.spacers >> Math.max(parsed.name.length - 1, 0))
      throw new Error('spacers bitmask has bits beyond the name length');
    spacers = etching.spacers;
  }
  const divisibility = etching.divisibility ?? 0;
  if (!Number.isSafeInteger(divisibility) || divisibility < 0 || divisibility > 38)
    throw new Error('divisibility must be an integer 0-38');
  let symbol = etching.symbol ?? null;
  if (symbol === '') symbol = null;
  if (symbol !== null) {
    if (typeof symbol !== 'string' || [...symbol].length !== 1)
      throw new Error('symbol must be a single character');
    const cp = symbol.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) throw new Error('symbol must not be a surrogate codepoint');
  }
  const premine = toU128(etching.premine ?? 0, 'premine');
  let terms = etching.terms ?? null;
  if (!terms && (etching.cap !== undefined || etching.amount !== undefined))
    terms = { cap: etching.cap, amount: etching.amount,
      heightStart: etching.heightStart, heightEnd: etching.heightEnd,
      offsetStart: etching.offsetStart, offsetEnd: etching.offsetEnd };
  let normTerms = null;
  if (terms) {
    const cap = toU128(terms.cap ?? 0, 'mint cap');
    const amount = toU128(terms.amount ?? 0, 'amount per mint');
    if (cap === 0n) throw new Error('mint terms need a cap greater than zero');
    if (amount === 0n) throw new Error('mint terms need an amount per mint greater than zero');
    const optHeight = (v, label) => {
      if (v === null || v === undefined || v === '') return null;
      if (!Number.isSafeInteger(v) || v < 0) throw new Error(label + ' must be a non-negative integer height/offset');
      return v;
    };
    normTerms = { cap, amount,
      heightStart: optHeight(terms.heightStart, 'height start'),
      heightEnd: optHeight(terms.heightEnd, 'height end'),
      offsetStart: optHeight(terms.offsetStart, 'offset start'),
      offsetEnd: optHeight(terms.offsetEnd, 'offset end') };
    if (normTerms.heightStart !== null && normTerms.heightEnd !== null &&
        normTerms.heightStart >= normTerms.heightEnd)
      throw new Error('height start must be before height end (end is exclusive)');
    if (normTerms.offsetStart !== null && normTerms.offsetEnd !== null &&
        normTerms.offsetStart >= normTerms.offsetEnd)
      throw new Error('offset start must be before offset end (end is exclusive)');
    if (premine + cap * amount > U128_MAX)
      throw new Error('premine + cap × amount exceeds u128 supply');
  }
  return { name: parsed.name, spacedName: spacedRuneName(parsed.name, spacers), spacers,
    nameValue: parsed.nameValue, divisibility, symbol, premine,
    terms: normTerms, turbo: !!etching.turbo };
}

/* Runestone script: OP_RETURN OP_13 <pushes of LEB128 payload>.
 * Tags (ord / step-4 indexer): flags 2, rune 4, divisibility 1,
 * spacers 3, symbol 5, premine 6, cap 8, amount 10, height start 12,
 * height end 14, offset start 16, offset end 18, mint 20 (twice:
 * block, tx), pointer 22, body 0 then edicts (delta-encoded ids).
 * Field order matches the step-4 seed etching. */
function encodeRunestone({ etching = null, mint = null, edicts = [], pointer = null } = {}) {
  const ints = [];
  let normEtching = null;
  if (etching) {
    normEtching = normalizeEtching(etching);
    const flags = 1 | (normEtching.terms ? 2 : 0) | (normEtching.turbo ? 4 : 0);
    ints.push(2n, BigInt(flags), 4n, normEtching.nameValue);
    if (normEtching.divisibility) ints.push(1n, BigInt(normEtching.divisibility));
    if (normEtching.spacers) ints.push(3n, BigInt(normEtching.spacers));
    if (normEtching.symbol) ints.push(5n, BigInt(normEtching.symbol.codePointAt(0)));
    if (normEtching.premine > 0n) ints.push(6n, normEtching.premine);
    if (normEtching.terms) {
      const t = normEtching.terms;
      ints.push(8n, t.cap, 10n, t.amount);
      if (t.heightStart !== null) ints.push(12n, BigInt(t.heightStart));
      if (t.heightEnd !== null) ints.push(14n, BigInt(t.heightEnd));
      if (t.offsetStart !== null) ints.push(16n, BigInt(t.offsetStart));
      if (t.offsetEnd !== null) ints.push(18n, BigInt(t.offsetEnd));
    }
  }
  if (mint !== null && mint !== undefined) {
    const m = parseRuneId(mint);
    ints.push(20n, BigInt(m.block), 20n, BigInt(m.tx));
  }
  if (pointer !== null && pointer !== undefined) {
    if (!Number.isSafeInteger(pointer) || pointer < 0) throw new Error('pointer must be a non-negative output index');
    ints.push(22n, BigInt(pointer));
  }
  if (edicts && edicts.length) {
    const sorted = edicts.map(e => {
      const id = (e.block !== undefined && e.tx !== undefined)
        ? { block: e.block, tx: e.tx } : parseRuneId(e.runeId ?? e.id);
      if (!Number.isSafeInteger(e.output) || e.output < 0)
        throw new Error('edict output must be a non-negative output index');
      return { block: id.block, tx: id.tx,
               amount: toU128(e.amount ?? 0, 'edict amount'), output: e.output };
    }).sort((a, b) => a.block - b.block || a.tx - b.tx);
    ints.push(0n); // body tag
    let block = 0, tx = 0;
    for (const e of sorted) {
      const dBlock = e.block - block;
      const dTx = dBlock === 0 ? e.tx - tx : e.tx;
      ints.push(BigInt(dBlock), BigInt(dTx), e.amount, BigInt(e.output));
      block = e.block; tx = e.tx;
    }
  }
  if (!ints.length) throw new Error('empty runestone (nothing to encode)');
  const payload = concatBytes(...ints.map(leb128Encode));
  const parts = [new Uint8Array([0x6a, 0x5d])]; // OP_RETURN OP_13
  for (let i = 0; i < payload.length; i += 520)
    parts.push(pushData(payload.subarray(i, i + 520)));
  return concatBytes(...parts);
}
function parseRuneId(id) {
  if (id && typeof id === 'object' && Number.isSafeInteger(id.block) && Number.isSafeInteger(id.tx))
    return { block: id.block, tx: id.tx };
  const m = /^([0-9]+):([0-9]+)$/.exec(String(id).trim());
  if (!m) throw new Error('rune id must look like "block:tx" (got "' + id + '")');
  return { block: Number(m[1]), tx: Number(m[2]) };
}
/* Decode a runestone script back into fields/edicts (round-trip checks).
 * Lenient like the step-4 indexer (e.g. non-canonical LEB128 accepted). */
function decodeRunestone(script) {
  if (!script || script.length < 2 || script[0] !== 0x6a || script[1] !== 0x5d)
    throw new Error('not a runestone script (needs OP_RETURN OP_13)');
  const pushes = []; let i = 2;
  while (i < script.length) {
    const op = script[i++];
    let len;
    if (op === 0x00) len = 0;
    else if (op <= 75) len = op;
    else if (op === 0x4c) len = script[i++];
    else if (op === 0x4d) { len = script[i] | (script[i + 1] << 8); i += 2; }
    else if (op === 0x4e) { len = script[i] | (script[i + 1] << 8) | (script[i + 2] << 16) | (script[i + 3] << 24); i += 4; }
    else throw new Error('runestone payload must be data pushes only');
    if (i + len > script.length) throw new Error('runestone push overruns script');
    pushes.push(script.subarray(i, i + len)); i += len;
  }
  const ints = leb128Decode(concatBytes(...pushes));
  const fields = {}; const edicts = [];
  let k = 0;
  while (k < ints.length) {
    const tag = Number(ints[k++]);
    if (tag === 0) {
      const rest = ints.slice(k);
      if (rest.length % 4 !== 0) throw new Error('edict body is not a multiple of 4 integers');
      let block = 0, tx = 0;
      for (let j = 0; j < rest.length; j += 4) {
        const dBlock = Number(rest[j]), dTx = Number(rest[j + 1]);
        block += dBlock; tx = dBlock === 0 ? tx + dTx : dTx;
        edicts.push({ block, tx, runeId: block + ':' + tx,
                      amount: rest[j + 2], output: Number(rest[j + 3]) });
      }
      break;
    }
    if (k >= ints.length) throw new Error('runestone field tag ' + tag + ' has no value');
    (fields[tag] = fields[tag] || []).push(ints[k++]);
  }
  const one = tag => (fields[tag] ? fields[tag][0] : null);
  const flags = one(2) !== null ? Number(one(2)) : 0;
  let etching = null;
  if (flags & 1) {
    const name = one(4) !== null ? runeNameDecode(one(4)) : null;
    const spacers = one(3) !== null ? Number(one(3)) : 0;
    etching = { name, spacedName: name ? spacedRuneName(name, spacers) : null, spacers,
      divisibility: one(1) !== null ? Number(one(1)) : 0,
      symbol: one(5) !== null ? String.fromCodePoint(Number(one(5))) : null,
      premine: one(6) ?? 0n, turbo: !!(flags & 4),
      terms: (flags & 2) ? { cap: one(8), amount: one(10),
        heightStart: one(12) !== null ? Number(one(12)) : null,
        heightEnd: one(14) !== null ? Number(one(14)) : null,
        offsetStart: one(16) !== null ? Number(one(16)) : null,
        offsetEnd: one(18) !== null ? Number(one(18)) : null } : null };
  }
  const mintVals = fields[20] || [];
  return { fields, edicts, flags, etching,
    mint: mintVals.length === 2
      ? { block: Number(mintVals[0]), tx: Number(mintVals[1]),
          runeId: Number(mintVals[0]) + ':' + Number(mintVals[1]) } : null,
    pointer: one(22) !== null ? Number(one(22)) : null };
}

/* Coin selection for an arbitrary output set (runestone OP_RETURN output
 * included at its real size). Same protected-UTXO rule as selectCoins. */
function selectCoinsForOutputs(utxos, outputs, feeRateSatVb, opts = {}) {
  const protectedSet = opts.protectedSet || new Set();
  const changeType = opts.changeType || 'p2wpkh';
  const spendable = utxos.filter(u => !isProtected(u, protectedSet))
    .slice().sort((a, b) => b.value - a.value);
  const protectedCount = utxos.length - spendable.length;
  const target = outputs.reduce((s, o) => s + o.value, 0);
  const outVbytes = outputs.reduce((s, o) => s + 8 + varint(o.script.length).length + o.script.length, 0);
  const changeVbytes = 8 + 1 + (changeType === 'p2tr' ? 34 : 22);
  const selected = []; let total = 0;
  for (const u of spendable) {
    selected.push(u); total += u.value;
    const inVbytes = selected.reduce((s, x) => s + (INPUT_VBYTES[x.type || 'p2wpkh'] ?? 68), 0);
    const overhead = 4 + 2 + varint(selected.length).length + 4;
    const vsizeWithChange = overhead + varint(outputs.length + 1).length + inVbytes + outVbytes + changeVbytes;
    const feeWithChange = Math.ceil(vsizeWithChange * feeRateSatVb);
    const change = total - target - feeWithChange;
    if (change >= 546)
      return { selected, fee: feeWithChange, change, vsize: vsizeWithChange, protectedExcluded: protectedCount };
    const vsizeNoChange = overhead + varint(outputs.length).length + inVbytes + outVbytes;
    const feeNoChange = Math.ceil(vsizeNoChange * feeRateSatVb);
    if (total >= target + feeNoChange)
      return { selected, fee: total - target, change: 0, vsize: vsizeNoChange, protectedExcluded: protectedCount };
  }
  const avail = spendable.reduce((s, u) => s + u.value, 0);
  throw new Error('insufficient spendable funds: have ' + avail + ' sats spendable' +
    (protectedCount ? ' (' + protectedCount + ' protected UTXO(s) excluded — inscriptions/runes are never spent)' : '') +
    ', need ' + target + ' sats + fee');
}

/* Build + sign a tx paying the given outputs (+ change), from clean UTXOs. */
Wallet.prototype.buildOutputsTx = function ({ utxos, outputs, feeRateSatVb = 1,
    protectedSet = new Set(), changeType = 'p2wpkh' }) {
  const sel = selectCoinsForOutputs(utxos, outputs, feeRateSatVb, { protectedSet, changeType });
  const inputs = sel.selected.map(u => {
    const script = u.script ? (typeof u.script === 'string' ? hexToBytes(u.script) : u.script)
      : addressToScript(u.address);
    const node = this.keyForScript(script, 20, u.path || null);
    if (!node) throw new Error('UTXO ' + u.txid + ':' + u.vout + ' is not ours (no derived key matches)');
    return { txid: u.txid, vout: u.vout, value: u.value, script, node,
      internalKey: scriptType(script) === 'p2tr' ? taprootOutputKey(node.pubPoint).internalX : null };
  });
  const outs = outputs.map(o => ({ value: o.value, script: o.script }));
  let changeAddress = null;
  if (sel.change > 0) {
    changeAddress = this.addressEntry(changeType, 1, 0).address;
    outs.push({ value: sel.change, script: addressToScript(changeAddress) });
  }
  const psbt = buildPsbt({ inputs, outputs: outs });
  signPsbt(psbt, i => inputs[i].node);
  const fin = finalizePsbt(psbt);
  return { ...fin, fee: sel.fee, change: sel.change, changeAddress,
    selected: sel.selected, protectedExcluded: sel.protectedExcluded };
};

/* Etch a rune in ONE tx (runestone OP_RETURN + premine output + change),
 * matching the step-4 seed. NOTE: real ord requires a name commitment
 * revealed >=6 blocks later; the test indexer does not enforce that —
 * the main version must. Pointer=1 sends premine to the recipient output. */
Wallet.prototype.buildEtchRune = function ({ utxos, etching, recipientAddress = null,
    outputValue = 10000, feeRateSatVb = 1, protectedSet = new Set() }) {
  const norm = normalizeEtching(etching);
  const recipient = recipientAddress || this.addressEntry('p2wpkh', 0, 0).address;
  if (!Number.isSafeInteger(outputValue) || outputValue < 546)
    throw new Error('rune output value must be at least 546 sats');
  const script = encodeRunestone({ etching: norm, pointer: 1 });
  const tx = this.buildOutputsTx({ utxos, feeRateSatVb, protectedSet, outputs: [
    { value: 0, script },
    { value: outputValue, script: addressToScript(recipient) },
  ] });
  return { ...tx, etching: norm, recipientAddress: recipient, outputValue,
    runestoneScript: bytesToHex(script) };
};

/* Mint an open rune: runestone mint field + pointer to the recipient
 * output (default own bech32, as in the step-4 seed mint). */
Wallet.prototype.buildMintRune = function ({ utxos, runeId, recipientAddress = null,
    outputValue = 10000, feeRateSatVb = 1, protectedSet = new Set() }) {
  const id = parseRuneId(runeId);
  const recipient = recipientAddress || this.addressEntry('p2wpkh', 0, 0).address;
  if (!Number.isSafeInteger(outputValue) || outputValue < 546)
    throw new Error('rune output value must be at least 546 sats');
  const script = encodeRunestone({ mint: id, pointer: 1 });
  const tx = this.buildOutputsTx({ utxos, feeRateSatVb, protectedSet, outputs: [
    { value: 0, script },
    { value: outputValue, script: addressToScript(recipient) },
  ] });
  return { ...tx, runeId: id.block + ':' + id.tx, recipientAddress: recipient,
    outputValue, runestoneScript: bytesToHex(script) };
};

/* ================= STEP 7: marketplace (additive) =================
 * Non-custodial PSBT model (research report §7): the seller signs ONE
 * input (the asset UTXO) with SIGHASH_SINGLE|ANYONECANPAY (0x83),
 * committing only to "output at my input's index pays me the price".
 * The buyer builds the settlement around it:
 *
 *   inputs:  [0]=buyer dummy (clean)  [1]=seller asset UTXO (0x83)
 *            [2..]=buyer payment UTXO(s) (clean)
 *   outputs: [0]=asset to buyer, value = dummy + asset-UTXO value, so
 *                the inscribed sat (at dummyValue+offset) lands inside
 *            [1]=price to seller (EXACTLY the seller's signed output)
 *            [2]=marketplace fee (0.5% default, buyer pays on top)
 *            [..]=optional voluntary royalty, runestone (rune lots:
 *                edict allocates the lot to output 0; placed after the
 *                payment output so the seller's SINGLE index is intact),
 *                change to buyer
 *
 * Buyer signs their own inputs SIGHASH_ALL/DEFAULT; the order-book
 * combiner verifies everything and broadcasts. The seller signature is
 * a bearer instrument while the asset UTXO is unspent — delisting is
 * off-chain only (documented in the UI and STEP7-STATUS.md). */

const SIGHASH_ALL = 0x01, SIGHASH_NONE = 0x02, SIGHASH_SINGLE = 0x03;
const SIGHASH_ANYONECANPAY = 0x80;
const SIGHASH_SINGLE_ANYONECANPAY = 0x83;
const MARKET_FEE_BPS = 50; // 0.5%
function marketFeeSats(priceSats, feeBps = MARKET_FEE_BPS) {
  if (!Number.isSafeInteger(priceSats) || priceSats <= 0) throw new Error('price must be positive sats');
  return Math.ceil(priceSats * feeBps / 10000);
}
function psbtSighashType(psbt, i) {
  const raw = psbt.inputs[i] && psbt.inputs[i].get('03');
  if (!raw || raw.length !== 4) return null;
  return new DataView(raw.buffer, raw.byteOffset, 4).getUint32(0, true);
}
/* ECDSA verify (DER sig, compressed pubkey) — for message signing and
 * offline checks of 0x83 P2WPKH listing signatures. */
function parseDerSig(der) {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error('bad DER sig');
  let o = 2;
  const readInt = () => {
    if (der[o++] !== 0x02) throw new Error('bad DER int');
    const len = der[o++];
    const v = bytesToBigInt(der.subarray(o, o + len)); o += len;
    return v;
  };
  const r = readInt(), s = readInt();
  if (o !== der.length) throw new Error('trailing DER bytes');
  return { r, s };
}
function ecdsaVerify(pubCompressed, msgHash, der) {
  try {
    const { r, s } = parseDerSig(der);
    if (r <= 0n || r >= N || s <= 0n || s >= N) return false;
    const pt = parsePub(pubCompressed);
    const z = mod(bytesToBigInt(msgHash), N);
    const w = modInv(s, N);
    const u1 = mod(z * w, N), u2 = mod(r * w, N);
    const R = pointAdd(pointMul(u1), pointMul(u2, pt));
    return !!R && mod(R.x, N) === r;
  } catch (_) { return false; }
}

/* Message signing for marketplace auth (delist). Test-grade scheme,
 * defined here and mirrored in market/market.py: digest =
 * sha256("KAT-MARKET-MESSAGE\n" + message). P2TR: Schnorr with the
 * tweaked key, verified against the output key in the address.
 * P2WPKH: ECDSA, pubkey supplied and checked against the address hash.
 * This proves key control for an address; it is NOT BIP322. */
function marketMessageDigest(message) {
  return sha256(utf8('KAT-MARKET-MESSAGE\n' + message));
}
Wallet.prototype.signMessageForAddress = function (message, address) {
  const script = addressToScript(address);
  const node = this.keyForScript(script);
  if (!node) throw new Error('no derived key matches address ' + address);
  const digest = marketMessageDigest(message);
  const type = scriptType(script);
  if (type === 'p2tr') {
    return { address, message, scheme: 'schnorr-tweaked',
      pubkey: bytesToHex(taprootOutputKey(node.pubPoint).outputX),
      signature: bytesToHex(schnorrSign(taprootSigningKey(node), digest)) };
  }
  if (type === 'p2wpkh') {
    return { address, message, scheme: 'ecdsa',
      pubkey: bytesToHex(node.pubCompressed),
      signature: bytesToHex(derSig(ecdsaSign(node.priv, digest))) };
  }
  throw new Error('cannot sign messages for address type ' + type);
};
function verifyMessageForAddress({ message, address, signature, pubkey }) {
  try {
    const script = addressToScript(address);
    const digest = marketMessageDigest(message);
    const sig = hexToBytes(signature);
    if (scriptType(script) === 'p2tr') {
      return eqBytes(hexToBytes(pubkey), script.subarray(2, 34)) &&
        schnorrVerify(script.subarray(2, 34), digest, sig);
    }
    if (scriptType(script) === 'p2wpkh') {
      const pub = hexToBytes(pubkey);
      return eqBytes(hash160(pub), script.subarray(2, 22)) &&
        ecdsaVerify(pub, digest, sig);
    }
    return false;
  } catch (_) { return false; }
}

/* Build + sign a listing PSBT: input0 = asset UTXO, output0 = price to
 * seller, signed 0x83. utxo: {txid, vout, value, address}. */
Wallet.prototype.buildListingPsbt = function ({ utxo, priceSats, sellerAddress }) {
  if (!utxo || !utxo.txid || !Number.isSafeInteger(utxo.value))
    throw new Error('listing needs the asset UTXO {txid, vout, value, address}');
  if (!Number.isSafeInteger(priceSats) || priceSats < 546)
    throw new Error('price must be at least 546 sats (dust-safe payment output)');
  const seller = sellerAddress || utxo.address;
  const script = utxo.script
    ? (typeof utxo.script === 'string' ? hexToBytes(utxo.script) : utxo.script)
    : addressToScript(utxo.address);
  const node = this.keyForScript(script);
  if (!node) throw new Error('asset UTXO ' + utxo.txid + ':' + utxo.vout +
    ' is not ours (no derived key matches its address)');
  const psbt = buildPsbt({
    inputs: [{ txid: utxo.txid, vout: utxo.vout, value: utxo.value, script,
      internalKey: scriptType(script) === 'p2tr' ? taprootOutputKey(node.pubPoint).internalX : null }],
    outputs: [{ value: priceSats, script: addressToScript(seller) }],
  });
  signPsbt(psbt, () => node, { sighashTypes: [SIGHASH_SINGLE_ANYONECANPAY] });
  return { psbt, psbtBase64: psbtToBase64(psbt), priceSats, sellerAddress: seller,
    outpoint: utxo.txid + ':' + utxo.vout, assetValue: utxo.value,
    sighashType: SIGHASH_SINGLE_ANYONECANPAY };
};

/* Parse a listing (API shape or camelCase) into the pieces a buy needs. */
function parseListing(listing) {
  const priceSats = listing.price_sats ?? listing.priceSats;
  const sellerAddress = listing.seller_address ?? listing.sellerAddress;
  const psbtB64 = listing.psbt ?? listing.psbtBase64;
  if (!psbtB64) throw new Error('listing has no PSBT');
  const psbt = psbtFromBase64(psbtB64);
  if (psbt.tx.inputs.length !== 1 || psbt.tx.outputs.length !== 1)
    throw new Error('listing PSBT must have exactly 1 input and 1 output');
  const assetUtxo = psbtWitnessUtxo(psbt, 0);
  const payment = psbt.tx.outputs[0];
  if (priceSats !== undefined && payment.value !== priceSats)
    throw new Error('listing price ' + priceSats + ' != PSBT payment output ' + payment.value);
  if (sellerAddress && !eqBytes(payment.script, addressToScript(sellerAddress)))
    throw new Error('listing PSBT payment output does not pay the seller address');
  if (psbtSighashType(psbt, 0) !== SIGHASH_SINGLE_ANYONECANPAY)
    throw new Error('listing PSBT input 0 is not signed SIGHASH_SINGLE|ANYONECANPAY (0x83)');
  return { psbt, priceSats: payment.value, sellerAddress,
    assetInput: { txid: psbt.tx.inputs[0].txid, vout: psbt.tx.inputs[0].vout,
      value: assetUtxo.value, script: assetUtxo.script },
    paymentOutput: payment,
    kind: listing.kind || 'inscription',
    runeId: listing.rune_id ?? listing.runeId ?? null,
    runeAmount: listing.rune_amount ?? listing.runeAmount ?? listing.amount ?? null };
}

/* Build + sign the buyer side of a purchase. Clean UTXOs only for the
 * dummy + payment (protected asset UTXOs are never selected). Needs at
 * least TWO clean UTXOs (dummy + payment); throws err.code =
 * 'NEEDS_SPLIT' when the buyer has fewer (UI offers buildSplitTx). */
Wallet.prototype.buildBuyPsbt = function ({ listing, utxos, protectedSet = new Set(),
    feeAddress, feeBps = MARKET_FEE_BPS, feeRateSatVb = 1,
    buyerAddress = null, changeAddress = null,
    royaltySats = 0, royaltyAddress = null }) {
  const L = parseListing(listing);
  if (!feeAddress) throw new Error('buy needs the marketplace fee address (GET /api/market/status)');
  const feeSats = marketFeeSats(L.priceSats, feeBps);
  if (!Number.isSafeInteger(royaltySats) || royaltySats < 0 || (royaltySats > 0 && royaltySats < 546))
    throw new Error('royalty must be 0 or at least 546 sats');
  if (royaltySats > 0 && !royaltyAddress) throw new Error('royalty needs a recipient address');
  const assetDest = buyerAddress ||
    this.addressEntry(L.kind === 'rune' ? 'p2wpkh' : 'p2tr', 0, 0).address;
  const changeDest = changeAddress || this.addressEntry('p2wpkh', 1, 0).address;
  const clean = (utxos || []).filter(u => !isProtected(u, protectedSet))
    .slice().sort((a, b) => a.value - b.value);
  if (clean.length < 2) {
    const e = new Error('buying needs at least 2 clean UTXOs (a dummy + payment); you have ' +
      clean.length + ' clean UTXO(s). Split one UTXO into two (auto-split) or use the faucet, then retry.');
    e.code = 'NEEDS_SPLIT';
    throw e;
  }
  const dummy = clean[0]; // smallest clean UTXO rides in front of the asset
  const rest = clean.slice(1).sort((a, b) => b.value - a.value);
  const need = L.priceSats + feeSats + royaltySats; // funded by payment inputs
  const runestoneScript = L.kind === 'rune'
    ? encodeRunestone({ edicts: [{ runeId: L.runeId, amount: L.runeAmount, output: 0 }], pointer: 0 })
    : null;
  if (L.kind === 'rune' && (!L.runeId || !L.runeAmount))
    throw new Error('rune listing needs rune_id and rune_amount');
  const scriptOf = u => u.script
    ? (typeof u.script === 'string' ? hexToBytes(u.script) : u.script)
    : addressToScript(u.address);
  const typeOf = u => u.type || scriptType(scriptOf(u));
  /* Select payment UTXOs until price+fee+royalty+network fee is covered. */
  const payment = [];
  let paymentTotal = 0, networkFee = 0, change = 0;
  for (const u of rest) {
    payment.push(u); paymentTotal += u.value;
    const inTypes = [typeOf(dummy), scriptType(L.assetInput.script), ...payment.map(typeOf)];
    const outScripts = [addressToScript(assetDest), L.paymentOutput.script,
      addressToScript(feeAddress),
      ...(royaltySats ? [addressToScript(royaltyAddress)] : []),
      ...(runestoneScript ? [runestoneScript] : []),
      addressToScript(changeDest)];
    const vsize = 11 + inTypes.reduce((s, t) => s + (INPUT_VBYTES[t] ?? 68), 0) +
      outScripts.reduce((s, sc) => s + 8 + varint(sc.length).length + sc.length, 0);
    networkFee = Math.ceil(vsize * feeRateSatVb);
    change = paymentTotal - need - networkFee;
    if (change >= 546) break;
    if (paymentTotal >= need + networkFee) { change = 0; break; } // dust change folds into fee
  }
  if (paymentTotal < need + networkFee)
    throw new Error('insufficient clean funds to buy: payment UTXOs total ' + paymentTotal +
      ' sats, need price ' + L.priceSats + ' + marketplace fee ' + feeSats +
      (royaltySats ? ' + royalty ' + royaltySats : '') + ' + network fee ~' + networkFee +
      ' sats (protected asset UTXOs are never spent)');
  if (change > 0 && change < 546) { networkFee += change; change = 0; }
  const nodeOf = u => {
    const node = this.keyForScript(scriptOf(u));
    if (!node) throw new Error('UTXO ' + u.txid + ':' + u.vout + ' is not ours');
    return node;
  };
  const inputs = [
    { txid: dummy.txid, vout: dummy.vout, value: dummy.value, script: scriptOf(dummy),
      internalKey: typeOf(dummy) === 'p2tr' ? taprootOutputKey(nodeOf(dummy).pubPoint).internalX : null },
    { txid: L.assetInput.txid, vout: L.assetInput.vout, value: L.assetInput.value,
      script: L.assetInput.script },
    ...payment.map(u => ({ txid: u.txid, vout: u.vout, value: u.value, script: scriptOf(u),
      internalKey: typeOf(u) === 'p2tr' ? taprootOutputKey(nodeOf(u).pubPoint).internalX : null })),
  ];
  const assetOutputValue = dummy.value + L.assetInput.value;
  const outputs = [
    { value: assetOutputValue, script: addressToScript(assetDest) },
    { value: L.paymentOutput.value, script: L.paymentOutput.script },
    { value: feeSats, script: addressToScript(feeAddress) },
  ];
  if (royaltySats) outputs.push({ value: royaltySats, script: addressToScript(royaltyAddress) });
  if (runestoneScript) outputs.push({ value: 0, script: runestoneScript });
  if (change > 0) outputs.push({ value: change, script: addressToScript(changeDest) });
  const psbt = buildPsbt({ inputs, outputs });
  /* Carry the seller's 0x83 signature (and its PSBT fields) to input 1. */
  for (const [k, v] of L.psbt.inputs[0]) {
    if (k === '01') continue; // witnessUtxo already set from the listing
    psbt.inputs[1].set(k, v);
  }
  const buyerNodes = [nodeOf(dummy), null, ...payment.map(nodeOf)];
  signPsbt(psbt, i => buyerNodes[i]); // buyer inputs: SIGHASH_ALL/DEFAULT
  return { psbt, psbtBase64: psbtToBase64(psbt), dummy, paymentSelected: payment,
    priceSats: L.priceSats, feeSats, royaltySats, networkFee, change,
    assetOutputValue, buyerAddress: assetDest, changeAddress: changeDest,
    kind: L.kind, runeId: L.runeId, runeAmount: L.runeAmount };
};

/* Auto-split: turn the largest clean UTXO into dummy + payment UTXOs
 * (send-to-self, 2 outputs) so a one-UTXO buyer can buy. Broadcast,
 * wait for confirmation, then buildBuyPsbt. */
Wallet.prototype.buildSplitTx = function ({ utxos, protectedSet = new Set(),
    feeRateSatVb = 1, dummySats = 10000 }) {
  const clean = (utxos || []).filter(u => !isProtected(u, protectedSet))
    .slice().sort((a, b) => b.value - a.value);
  if (!clean.length) throw new Error('no clean UTXO to split (use the faucet first)');
  const src = clean[0];
  if (!Number.isSafeInteger(dummySats) || dummySats < 546)
    throw new Error('dummy amount must be at least 546 sats');
  const script = src.script
    ? (typeof src.script === 'string' ? hexToBytes(src.script) : src.script)
    : addressToScript(src.address);
  const node = this.keyForScript(script);
  if (!node) throw new Error('UTXO ' + src.txid + ':' + src.vout + ' is not ours');
  const dummyAddr = this.addressEntry('p2tr', 0, 0).address;
  const paymentAddr = this.addressEntry('p2wpkh', 0, 0).address;
  const vsize = estimateVsize([scriptType(script)], ['p2tr', 'p2wpkh']);
  const fee = Math.ceil(vsize * feeRateSatVb);
  const remainder = src.value - dummySats - fee;
  if (remainder < 546)
    throw new Error('largest clean UTXO (' + src.value + ' sats) is too small to split into a ' +
      dummySats + '-sat dummy + payment remainder + fee');
  const psbt = buildPsbt({
    inputs: [{ txid: src.txid, vout: src.vout, value: src.value, script,
      internalKey: scriptType(script) === 'p2tr' ? taprootOutputKey(node.pubPoint).internalX : null }],
    outputs: [
      { value: dummySats, script: addressToScript(dummyAddr) },
      { value: remainder, script: addressToScript(paymentAddr) },
    ],
  });
  signPsbt(psbt, () => node);
  const fin = finalizePsbt(psbt);
  return { ...fin, fee, dummySats, remainderSats: remainder,
    dummyAddress: dummyAddr, paymentAddress: paymentAddr, selected: [src] };
};

/* Rune split: carve an exact-size lot UTXO out of a rune-bearing UTXO
 * before listing (edict allocates `amount` to the lot output, pointer
 * sends the remainder to the remainder output). Clean UTXOs fund the
 * output values + fee; the rune UTXO itself is input 0. */
Wallet.prototype.buildRuneSplit = function ({ runeUtxo, runeId, amount, totalAmount,
    utxos, protectedSet = new Set(), feeRateSatVb = 1,
    lotAddress = null, remainderAddress = null, lotValue = 10000, remainderValue = 10000 }) {
  const amt = toU128(amount, 'lot amount'), total = toU128(totalAmount, 'total amount');
  if (amt === 0n || amt >= total)
    throw new Error('lot amount must be between 1 and total-1 (' + total + ') base units');
  if (!runeUtxo || !runeUtxo.address) throw new Error('rune split needs the rune UTXO {txid,vout,value,address}');
  const lotAddr = lotAddress || this.addressEntry('p2wpkh', 0, 0).address;
  const remAddr = remainderAddress || this.addressEntry('p2wpkh', 0, 0).address;
  const changeAddr = this.addressEntry('p2wpkh', 1, 0).address;
  const runestoneScript = encodeRunestone({
    edicts: [{ runeId, amount: amt, output: 1 }], pointer: 2 });
  const outputs = [
    { value: 0, script: runestoneScript },
    { value: lotValue, script: addressToScript(lotAddr) },
    { value: remainderValue, script: addressToScript(remAddr) },
  ];
  const runeScript = addressToScript(runeUtxo.address);
  const runeNode = this.keyForScript(runeScript);
  if (!runeNode) throw new Error('rune UTXO is not ours (no derived key matches)');
  const clean = (utxos || []).filter(u =>
    !isProtected(u, protectedSet) && !(u.txid === runeUtxo.txid && u.vout === runeUtxo.vout))
    .slice().sort((a, b) => b.value - a.value);
  const scriptOf = u => u.script
    ? (typeof u.script === 'string' ? hexToBytes(u.script) : u.script)
    : addressToScript(u.address);
  const selected = [];
  let totalIn = runeUtxo.value, fee = 0, change = 0;
  const outTotal = lotValue + remainderValue;
  for (const u of clean) {
    selected.push(u); totalIn += u.value;
    const inTypes = [scriptType(runeScript), ...selected.map(u2 => u2.type || scriptType(scriptOf(u2)))];
    const vsize = 11 + inTypes.reduce((s, t) => s + (INPUT_VBYTES[t] ?? 68), 0) +
      outputs.reduce((s, o) => s + 8 + varint(o.script.length).length + o.script.length, 0) + 31;
    fee = Math.ceil(vsize * feeRateSatVb);
    change = totalIn - outTotal - fee;
    if (change >= 546) break;
    if (totalIn >= outTotal + fee) { change = 0; break; }
  }
  if (totalIn < outTotal + fee)
    throw new Error('insufficient clean funds for rune split outputs + fee');
  if (change > 0 && change < 546) { fee += change; change = 0; }
  const outs = change > 0
    ? [...outputs, { value: change, script: addressToScript(changeAddr) }] : outputs;
  const inputs = [
    { txid: runeUtxo.txid, vout: runeUtxo.vout, value: runeUtxo.value, script: runeScript,
      internalKey: scriptType(runeScript) === 'p2tr' ? taprootOutputKey(runeNode.pubPoint).internalX : null },
    ...selected.map(u => {
      const node = this.keyForScript(scriptOf(u));
      if (!node) throw new Error('UTXO ' + u.txid + ':' + u.vout + ' is not ours');
      return { txid: u.txid, vout: u.vout, value: u.value, script: scriptOf(u),
        internalKey: scriptType(scriptOf(u)) === 'p2tr' ? taprootOutputKey(node.pubPoint).internalX : null,
        _node: node };
    }),
  ];
  const psbt = buildPsbt({ inputs, outputs: outs });
  const nodes = [runeNode, ...inputs.slice(1).map(i => i._node)];
  signPsbt(psbt, i => nodes[i]);
  const fin = finalizePsbt(psbt);
  return { ...fin, fee, change, lotAmount: amt, remainderAmount: total - amt,
    lotAddress: lotAddr, remainderAddress: remAddr, lotVout: 1, remainderVout: 2,
    selected };
};


const KatWallet = {
  // hashes
  sha256, sha256d, sha512, ripemd160, hash160, hmacSha256, hmacSha512, pbkdf2Sha512, taggedHash,
  // secp256k1 / signatures
  pointMul, pointAdd, pubkeyPoint, compressPub, parsePub, ecdsaSign, derSig, schnorrSign, schnorrVerify,
  // encodings
  segwitAddressEncode, segwitAddressDecode, base58checkEncode, base58checkDecode,
  addressToScript, scriptToAddress, scriptType,
  // BIP39/32/84/86
  WORDLIST, entropyToMnemonic, generateMnemonic, validateMnemonic, mnemonicToSeed,
  pickConfirmPositions, checkConfirmWords, parsePrivateKey, privateKeyToWif,
  HDNode, p2wpkhAddress, p2trAddress, taprootOutputKey, taprootSigningKey,
  // tx / PSBT / selection
  serializeTx, parseTx, txidOf, txVsize, sighashBip143, sighashBip341,
  buildPsbt, parsePsbt, serializePsbt, psbtToBase64, psbtFromBase64,
  signPsbt, finalizePsbt, selectCoins, isProtected, estimateVsize,
  // wallet + vault
  Wallet, NETWORKS, VAULT_ITERATIONS, vaultEncrypt, vaultDecrypt,
  derivationScanPlan, scanPathLabel,
  // step 5: inscriptions + runes
  pushData, inscriptionScript, tapLeafHash, taprootScriptPathCommit,
  sighashBip341ScriptPath, inscriptionPlan, buildRevealTx,
  leb128Encode, leb128Decode, runeNameEncode, runeNameDecode, spacedRuneName,
  validateRuneName, parseRuneName, formatRuneAmount, normalizeEtching,
  encodeRunestone, decodeRunestone, parseRuneId, selectCoinsForOutputs,
  // step 7: marketplace
  SIGHASH_ALL, SIGHASH_NONE, SIGHASH_SINGLE, SIGHASH_ANYONECANPAY,
  SIGHASH_SINGLE_ANYONECANPAY, MARKET_FEE_BPS, marketFeeSats,
  psbtSighashType, psbtWitnessUtxo, parseDerSig, ecdsaVerify,
  marketMessageDigest, verifyMessageForAddress, parseListing,
  // utils
  bytesToHex, hexToBytes, concatBytes, eqBytes, utf8, randomBytes,
};
if (typeof module !== 'undefined' && module.exports) module.exports = KatWallet;
global.KatWallet = KatWallet;
})(typeof window !== 'undefined' ? window : globalThis);
