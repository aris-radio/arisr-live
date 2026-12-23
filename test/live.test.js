import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSim, EVT, REGIONS } from '../src/sim.js';
import { dissect, hex } from '../src/frame.js';
import { SCENARIOS } from '../src/scenarios.js';

const wasm = readFileSync(new URL('../public/arisr.wasm', import.meta.url));
const text = (b) => new TextDecoder().decode(b);

async function start(s, region = 0, sf = 7) {
  const sim = await loadSim(wasm);
  sim.reset({ seed: 3, region, sf, helloMs: s.helloMs });
  const range = sim.range(), nodes = s.nodes.map((v) => ({ ...v }));
  nodes.forEach((v, i) => assert.equal(sim.add(v.x * range, v.y * range, v.role, v.net, v.net2), i));
  const run = (ms) => { const out = []; for (let t = 0; t < ms; t += 100) { s.tick?.(sim, sim.now(), nodes, range); sim.step(100); out.push(...sim.events()); } return out; };
  run(s.warmup ?? 60000);
  return { sim, run, range };
}

for (const s of SCENARIOS) for (const [sf, radio] of [[7, 'LoRa'], [0, 'FSK']]) {
  test(`scenario "${s.title}" delivers its message with ${radio}`, async () => {
    const { sim, run } = await start(s, 0, sf);
    const h = s.courierNet !== undefined ? sim.sendCourier(...s.send, s.courierNet, s.text) : sim.send(...s.send, s.text);
    assert.ok(h >= 0, `send returned ${h}`);
    const ev = run(s.courierNet !== undefined ? 400000 : 60000);
    const got = ev.filter((e) => e.type === EVT.MESSAGE && e.node === s.send[1]);
    assert.equal(got.length, 1);
    assert.equal(text(got[0].raw), s.text);
  });
}

test('the page and the C code read every chunk the same way', async () => {
  const { sim, run } = await start(SCENARIOS[0]);
  sim.send(0, 6, 'x'.repeat(400));
  sim.sendMulti(0, [4, 6], 'two', 3);
  const tx = run(60000).filter((e) => e.type === EVT.TX_START);
  let opened = 0;
  for (const e of tx) {
    const f = dissect(e.raw), c = sim.open(e.node, e.raw);
    assert.equal(f.error, undefined);
    assert.ok(f.crcHead && f.crcData);
    assert.equal(f.fields.at(-1).end, e.raw.length);
    assert.equal(c.err, 0);
    if (f.payloadLen) { assert.equal(c.data.length, f.payloadLen); assert.equal(c.at, f.payloadAt); opened++; }
  }
  assert.ok(opened > 5 && new Set(tx.map((e) => dissect(e.raw).opt)).size === 3, 'data, ack and hello seen');
  assert.ok(tx.some((e) => dissect(e.raw).extra === 1));
});

test('EU869, the last region of the list, is in the C code too', async () => {
  const { sim, run, range } = await start(SCENARIOS[0], REGIONS.indexOf('EU869'));
  assert.ok(range > (await start(SCENARIOS[0])).range, 'more power reaches further');
  sim.send(0, 6, 'far');
  assert.ok(run(60000).some((e) => e.type === EVT.MESSAGE && e.node === 6));
});

test('replayed and altered chunks are rejected', async () => {
  const { sim, run } = await start(SCENARIOS[3]);
  sim.send(0, 2, 'Open the gate');
  const raw = run(20000).filter((e) => e.type === EVT.TX_START && dissect(e.raw).opt === 0).at(-1).raw;
  const before = sim.stats(2);
  sim.inject(2, raw);
  const bad = raw.slice(), f = dissect(raw);
  bad[f.payloadAt] ^= 1;
  const { crc16 } = await import('../src/frame.js'), d = f.fields.find((x) => x.name === 'CRCD'), from = f.fields.find((x) => x.name === 'CRCH').end;
  const c = crc16(bad.subarray(from, d.start)); bad[d.start] = c >> 8; bad[d.start + 1] = c & 255;
  sim.inject(2, bad);
  const ev = run(5000), after = sim.stats(2);
  assert.equal(ev.filter((e) => e.type === EVT.MESSAGE).length, 0);
  assert.equal(after.auth_fail, before.auth_fail + 1);
  assert.equal(sim.open(2, bad).err, 15);
});

test('garbage never breaks the decoder', () => {
  let s = 1; const r = () => (s = s * 48271 % 2147483647);
  for (let i = 0; i < 20000; i++) { const b = new Uint8Array(r() % 256).map(() => r()); if (b.length > 8) b[8] = 0x30 | b[8] & 15; dissect(b); }
  assert.ok(hex([1, 255]) === '01ff');
});
