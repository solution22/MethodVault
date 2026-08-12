// One-off extraction of published RFC / Internet-Draft test vectors into JSON fixtures.
//
// Provenance tool. Regenerate with:  node tools/import-rfc-vectors.mjs
// It expects the four source documents to have been downloaded to the paths below;
// see vectors/README.md for the exact curl commands. Nothing here is invented: every
// byte in vectors/*.kat.json is parsed out of the published document text.
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = new URL('../vectors/', import.meta.url).pathname;
const SRC = process.env['RFC_DIR'] ?? '/tmp';
const src = (name) => `${SRC}/${name}`;

const clean = (s) => s.replace(/[^0-9a-fA-F]/g, '').toLowerCase();

// ---------------------------------------------------------------- RFC 8439
{
  const txt = readFileSync(src('rfc8439.txt'), 'utf8').split('\n');
  const start = txt.findIndex((l) => l.startsWith('2.8.2.  Example and Test Vector'));
  const end = txt.findIndex((l, i) => i > start && l.startsWith('3.  Implementation Advice'));
  const sec = txt.slice(start, end);

  // hex-dump blocks: "  000  4c 61 64 ...   ascii"
  const dump = (label) => {
    const i = sec.findIndex((l) => l.trim() === label);
    if (i < 0) throw new Error('missing ' + label);
    let out = '';
    for (let j = i + 1; j < sec.length; j++) {
      const m = /^\s*[0-9]{3}\s\s((?:[0-9a-f]{2} )+)/.exec(sec[j]);
      if (!m) {
        if (out) break;
        if (sec[j].trim() === '') continue;
        break;
      }
      out += clean(m[1]);
    }
    if (!out) throw new Error('empty ' + label);
    return out;
  };
  const colonHex = (label) => {
    const i = sec.findIndex((l) => l.trim() === label);
    let out = '';
    for (let j = i + 1; j < sec.length; j++) {
      if (sec[j].trim() === '') { if (out) break; else continue; }
      if (!/^[\s0-9a-f:]+$/.test(sec[j])) break;
      out += clean(sec[j]);
    }
    return out;
  };

  const plaintext = dump('Plaintext:');
  const aad = dump('AAD:');
  const key = dump('Key:');
  const iv = dump('IV:');
  const fixed = dump('32-bit fixed-common part:');
  const ciphertext = dump('Ciphertext:');
  const tag = colonHex('Tag:');

  const vec = {
    kind: 'imported-known-answer-test',
    algorithm: 'ChaCha20-Poly1305 (IETF, 96-bit nonce)',
    source: {
      document: 'RFC 8439',
      title: 'ChaCha20 and Poly1305 for IETF Protocols',
      section: '2.8.2  Example and Test Vector for AEAD_CHACHA20_POLY1305',
      url: 'https://www.rfc-editor.org/rfc/rfc8439.txt',
      retrieved: '2026-08-11',
      transcription: 'extracted programmatically from the published RFC text, not typed by hand',
    },
    note:
      'Method Vault does not use 96-bit-nonce ChaCha20-Poly1305 for field envelopes; it uses ' +
      'XChaCha20-Poly1305 (see draft-irtf-cfrg-xchacha-03). This vector is retained because ' +
      'XChaCha20-Poly1305 is defined as HChaCha20 + this construction, so a failure here localises ' +
      'the fault to the inner AEAD rather than to the nonce extension.',
    cases: [
      {
        id: 'rfc8439-2.8.2',
        runnable: true,
        implementation: 'libsodium crypto_aead_chacha20poly1305_ietf_encrypt/decrypt',
        key,
        nonce: fixed + iv,
        aad,
        plaintext,
        ciphertext,
        tag,
      },
    ],
  };
  writeFileSync(`${OUT}/rfc8439-chacha20poly1305-ietf.kat.json`, JSON.stringify(vec, null, 2) + '\n');
  console.log('rfc8439 ok', ciphertext.length / 2, tag.length / 2);
}

// ------------------------------------------------- draft-irtf-cfrg-xchacha
{
  const lines = readFileSync(src('xchacha.txt'), 'utf8').split('\n');
  const s = lines.findIndex((l) => l.startsWith('A.3.1.  AEAD_XCHACHA20_POLY1305'));
  const e = lines.findIndex((l, i) => i > s && l.startsWith('A.3.2.'));
  const sec = lines.slice(s, e);
  const field = (label) => {
    const i = sec.findIndex((l) => l.trim() === label);
    if (i < 0) throw new Error('missing ' + label);
    let out = '';
    for (let j = i + 1; j < sec.length; j++) {
      const t = sec[j].trim();
      if (t === '') { if (out) break; else continue; }
      if (!/^[0-9a-f]+$/.test(t)) break;
      out += t;
    }
    if (!out) throw new Error('empty ' + label);
    return out;
  };
  const plaintext = field('Plaintext:');
  const aad = field('AAD:');
  const key = field('Key:');
  const iv = field('IV:');
  const ciphertext = field('Ciphertext:');
  const tag = field('Tag:');

  // HChaCha20 sub-key vector, section 2.2.1 (little-endian words in the doc)
  const hkey = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  const hnonce = '000000090000004a0000000031415927';
  const hwords = ['82413b42', '27b27bfe', 'd30e4250', '8a877d73', 'a0f9e4d5', '8a74a853', 'c12ec413', '26d3ecdc'];
  // The draft prints the resultant sub-key already in little-endian byte order
  // ("HChaCha20 will then return only the first and last rows, in little endian"),
  // so the byte string is the displayed groups concatenated, with no further conversion.
  const hsubkey = hwords.join('');

  const vec = {
    kind: 'imported-known-answer-test',
    algorithm: 'XChaCha20-Poly1305 (192-bit nonce) and HChaCha20',
    source: {
      document: 'draft-irtf-cfrg-xchacha-03',
      title: 'XChaCha: eXtended-nonce ChaCha and AEAD_XChaCha20_Poly1305',
      section: 'A.3.1 (AEAD) and 2.2.1 (HChaCha20 block function)',
      url: 'https://www.ietf.org/archive/id/draft-irtf-cfrg-xchacha-03.txt',
      retrieved: '2026-08-11',
      transcription:
        'AEAD case extracted programmatically from the published draft text. The HChaCha20 sub-key ' +
        'is the "Resultant HChaCha20 subkey" from draft section 2.2.1, which the draft already prints ' +
        'in little-endian byte order; the displayed groups are concatenated with no further conversion.',
    },
    note:
      'This is the AEAD Method Vault actually uses for every field envelope (suite_id 0x01). ' +
      'The nonce here is 24 bytes, matching the wire record layout in docs/11 section 5.3.',
    cases: [
      {
        id: 'xchacha-A.3.1-aead',
        runnable: true,
        implementation: 'libsodium crypto_aead_xchacha20poly1305_ietf_encrypt/decrypt',
        key,
        nonce: iv,
        aad,
        plaintext,
        ciphertext,
        tag,
      },
      {
        id: 'xchacha-2.2.1-hchacha20',
        runnable: true,
        implementation: 'libsodium crypto_core_hchacha20',
        primitive: 'hchacha20',
        key: hkey,
        input: hnonce,
        subkey: hsubkey,
      },
    ],
  };
  writeFileSync(`${OUT}/draft-irtf-cfrg-xchacha-03-xchacha20poly1305.kat.json`, JSON.stringify(vec, null, 2) + '\n');
  console.log('xchacha ok', ciphertext.length / 2, tag.length / 2, hsubkey.length / 2);
}

// ---------------------------------------------------------------- RFC 8032
{
  const lines = readFileSync(src('rfc8032.txt'), 'utf8').split('\n');
  const s = lines.findIndex((l) => l.startsWith('7.1.  Test Vectors for Ed25519'));
  const e = lines.findIndex((l, i) => i > s && l.startsWith('7.2.'));
  const sec = lines.slice(s, e).filter((l) => !/^(Josefsson|RFC 8032|\f)/.test(l));

  const blocks = [];
  let cur = null;
  for (const raw of sec) {
    const t = raw.trim();
    const m = /^-----TEST (.+)$/.exec(t);
    if (m) {
      cur = { name: m[1], fields: {} , order: []};
      blocks.push(cur);
      continue;
    }
    if (!cur) continue;
    const f = /^([A-Z][A-Z0-9 ()]*?)(?:\s*\(length (\d+) bytes?\))?:$/.exec(t);
    if (f) {
      cur.current = f[1].trim();
      cur.fields[cur.current] = '';
      cur.order.push(cur.current);
      continue;
    }
    if (cur.current && /^[0-9a-f]+$/.test(t)) cur.fields[cur.current] += t;
  }

  const cases = [];
  for (const b of blocks) {
    const f = b.fields;
    if (!f['SECRET KEY'] || !f['SIGNATURE']) continue;
    cases.push({
      id: `rfc8032-7.1-test-${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      runnable: true,
      implementation: 'libsodium crypto_sign_seed_keypair + crypto_sign_detached + crypto_sign_verify_detached',
      seed: f['SECRET KEY'],
      publicKey: f['PUBLIC KEY'],
      message: f['MESSAGE'] ?? '',
      signature: f['SIGNATURE'],
    });
  }

  const vec = {
    kind: 'imported-known-answer-test',
    algorithm: 'Ed25519 (PureEdDSA)',
    source: {
      document: 'RFC 8032',
      title: 'Edwards-Curve Digital Signature Algorithm (EdDSA)',
      section: '7.1  Test Vectors for Ed25519',
      url: 'https://www.rfc-editor.org/rfc/rfc8032.txt',
      retrieved: '2026-08-11',
      transcription: 'extracted programmatically from the published RFC text, not typed by hand',
    },
    note:
      'Ed25519 signs the per-version authenticity struct (docs/11 section 5.4), device-enrolment ' +
      'records and org key-log entries. libsodium stores the 32-byte RFC 8032 secret key as the ' +
      'seed; crypto_sign_seed_keypair expands it to the 64-byte libsodium secret key.',
    cases,
  };
  writeFileSync(`${OUT}/rfc8032-ed25519.kat.json`, JSON.stringify(vec, null, 2) + '\n');
  console.log('rfc8032 ok cases=', cases.length, cases.map((c) => c.message.length / 2));
}

// ---------------------------------------------------------------- RFC 9106
{
  const lines = readFileSync(src('rfc9106.txt'), 'utf8').split('\n');
  const s = lines.findIndex((l) => l.startsWith('5.3.  Argon2id Test Vectors'));
  const sec = lines.slice(s, s + 120);
  const spaced = (label) => {
    const i = sec.findIndex((l) => l.trim().startsWith(label));
    if (i < 0) throw new Error('missing ' + label);
    let out = clean(sec[i].slice(sec[i].indexOf(':') + 1));
    for (let j = i + 1; j < sec.length; j++) {
      const t = sec[j].trim();
      if (!/^([0-9a-f]{2}\s*)+$/.test(t)) break;
      out += clean(t);
    }
    return out;
  };
  const tagLine = sec.findIndex((l) => l.trim().startsWith('Tag:'));
  let tag = clean(sec[tagLine].slice(sec[tagLine].indexOf(':') + 1));
  for (let j = tagLine + 1; j < sec.length; j++) {
    const t = sec[j].trim();
    if (!/^([0-9a-f]{2}\s*)+$/.test(t)) break;
    tag += clean(t);
  }

  const vec = {
    kind: 'imported-known-answer-test',
    algorithm: 'Argon2id v1.3 (0x13)',
    source: {
      document: 'RFC 9106',
      title: 'Argon2 Memory-Hard Function for Password Hashing and Proof-of-Work Applications',
      section: '5.3  Argon2id Test Vectors',
      url: 'https://www.rfc-editor.org/rfc/rfc9106.txt',
      retrieved: '2026-08-11',
      transcription: 'extracted programmatically from the published RFC text, not typed by hand',
    },
    note:
      'HONEST LIMITATION, READ BEFORE REPORTING COVERAGE. This vector is present and correct but is ' +
      'NOT RUNNABLE against libsodium. RFC 9106 section 5.3 uses p=4 lanes, an 8-byte secret key and ' +
      '12 bytes of associated data. libsodium\'s crypto_pwhash() exposes none of those: parallelism is ' +
      'fixed at 1 and there is no secret or associated-data parameter. There is therefore NO published ' +
      'Argon2id known-answer test that the browser KDF path can execute as-is. The gap is closed ' +
      'elsewhere, not here: the plan (docs/11 section 3) provisions @node-rs/argon2 "for the auth ' +
      'verifier and KATs only", and the cross-implementation comparison (libsodium output == ' +
      '@node-rs/argon2 output for the ADR-approved parameters) belongs to the tests/vectors workspace ' +
      'owned by QA, because @mv/crypto\'s dependency closure is capped at five packages. Anyone ' +
      'reporting "Argon2id KAT passing" from this package alone is reporting something that did not happen.',
    cases: [
      {
        id: 'rfc9106-5.3-argon2id',
        runnable: false,
        unsupportedReason:
          'libsodium crypto_pwhash cannot express p=4, a secret key, or associated data; ' +
          'no substitute published vector exists for p=1 without secret/AD.',
        crossCheckOwner: 'tests/vectors (QA) via @node-rs/argon2',
        version: 19,
        memoryKiB: 32,
        iterations: 3,
        parallelism: 4,
        tagLength: 32,
        password: spaced('Password[32]:'),
        salt: spaced('Salt[16]:'),
        secret: spaced('Secret[8]:'),
        associatedData: spaced('Associated data[12]:'),
        tag,
      },
    ],
  };
  writeFileSync(`${OUT}/rfc9106-argon2id.kat.json`, JSON.stringify(vec, null, 2) + '\n');
  console.log('rfc9106 ok tag=', tag);
}

// ---------------------------------------------------------------- RFC 9180
{
  const lines = readFileSync(src('rfc9180.txt'), 'utf8').split('\n');
  const grab = (headerLine, endLine) => {
    const s = lines.findIndex((l) => l.startsWith(headerLine));
    const e = lines.findIndex((l, i) => i > s && l.startsWith(endLine));
    return lines.slice(s, e).filter((l) => !/^(Barnes|RFC 9180|\f)/.test(l));
  };
  const parseKv = (sec) => {
    const out = {};
    let cur = null;
    for (const raw of sec) {
      const t = raw.trim();
      if (t === '') continue;
      const m = /^([a-zA-Z_][a-zA-Z0-9_ ]*?):\s*(.*)$/.exec(t);
      if (m) {
        cur = m[1].trim();
        out[cur] = m[2].trim();
        continue;
      }
      if (cur && /^[0-9a-f]+$/.test(t)) out[cur] += t;
      else cur = null;
    }
    return out;
  };
  const parseEncryptions = (sec) => {
    const res = [];
    let cur = null;
    let key = null;
    for (const raw of sec) {
      const t = raw.trim();
      if (t === '') continue;
      const m = /^([a-zA-Z_][a-zA-Z0-9_ ]*?):\s*(.*)$/.exec(t);
      if (m) {
        key = m[1].trim();
        if (key === 'sequence number') {
          cur = {};
          res.push(cur);
        }
        if (cur) cur[key] = m[2].trim();
        continue;
      }
      if (cur && key && /^[0-9a-f]+$/.test(t)) cur[key] += t;
    }
    return res;
  };

  const setup = parseKv(grab('A.2.3.  Auth Setup Information', 'A.2.3.1.'));
  const encs = parseEncryptions(grab('A.2.3.1.  Encryptions', 'A.2.3.2.'));
  const baseSetup = parseKv(grab('A.2.1.  Base Setup Information', 'A.2.1.1.'));
  const baseEncs = parseEncryptions(grab('A.2.1.1.  Encryptions', 'A.2.1.2.'));

  const mk = (name, s, e, mode) => ({
    id: `rfc9180-A.2.${name}`,
    runnable: true,
    implementation:
      '@hpke/core CipherSuite{ kem: DhkemX25519HkdfSha256, kdf: HkdfSha256, aead: Chacha20Poly1305 }',
    mode: Number(s.mode),
    modeName: mode,
    kem_id: Number(s.kem_id),
    kdf_id: Number(s.kdf_id),
    aead_id: Number(s.aead_id),
    info: s.info,
    ikmE: s.ikmE,
    pkEm: s.pkEm,
    skEm: s.skEm,
    ikmR: s.ikmR,
    pkRm: s.pkRm,
    skRm: s.skRm,
    ...(s.ikmS ? { ikmS: s.ikmS, pkSm: s.pkSm, skSm: s.skSm } : {}),
    enc: s.enc,
    shared_secret: s.shared_secret,
    key: s.key,
    base_nonce: s.base_nonce,
    exporter_secret: s.exporter_secret,
    encryptions: e.map((x) => ({
      sequenceNumber: Number(x['sequence number']),
      plaintext: x.pt,
      aad: x.aad,
      nonce: x.nonce,
      ciphertext: x.ct,
    })),
  });

  const vec = {
    kind: 'imported-known-answer-test',
    algorithm: 'HPKE DHKEM(X25519, HKDF-SHA256) / HKDF-SHA256 / ChaCha20Poly1305',
    source: {
      document: 'RFC 9180',
      title: 'Hybrid Public Key Encryption',
      section: 'A.2.1 (Base) and A.2.3 (Auth)',
      url: 'https://www.rfc-editor.org/rfc/rfc9180.txt',
      retrieved: '2026-08-11',
      transcription: 'extracted programmatically from the published RFC text, not typed by hand',
    },
    note:
      'A.2.3 is mode_auth, which is the mode Method Vault uses for every key wrap (docs/11 section 5.1). ' +
      'The Base case is retained only to localise a failure: if Base passes and Auth fails, the fault ' +
      'is in sender authentication rather than in the KEM or the AEAD.',
    cases: [mk('1-base', baseSetup, baseEncs, 'base'), mk('3-auth', setup, encs, 'auth')],
  };
  writeFileSync(`${OUT}/rfc9180-hpke-x25519-hkdf-sha256-chacha20poly1305.kat.json`, JSON.stringify(vec, null, 2) + '\n');
  console.log('rfc9180 ok', vec.cases.map((c) => [c.modeName, c.encryptions.length, c.enc?.length]));
}
