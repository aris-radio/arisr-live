// Thin wrapper around arisr.wasm: the same C code as the firmware, with a simulated radio.
export const ROLE = { NODE: 0, RELAY: 1, REPEATER: 2, COURIER: 3 };
export const REGIONS = ['EU868', 'EU433', 'US915', 'AU915', 'AS923', 'IN865', 'KR920', 'EU869'];
export const EVT = {
  TX: 0, RX: 1, DROP: 2, FORWARD: 3, DELIVERED: 4, ACKED: 5, RETRY: 6, SENT: 7, FAILED: 8, PEER: 9, ROUTE: 10, COURIER: 11,
  TX_START: 100, TX_END: 101, COLLISION: 102, MESSAGE: 103,
};
export const STATS = ['tx', 'rx', 'forwarded', 'delivered', 'retries', 'failed', 'dropped', 'foreign', 'auth_fail', 'replay', 'airtime_ms'];
export const ERR = {
  1: 'generic error', 2: 'other network ID', 3: 'bad network signature', 4: 'header CRC', 5: 'data CRC', 6: 'invalid argument',
  7: 'bad padding', 8: 'cannot decrypt', 9: 'bad end mark', 10: 'too large', 11: 'no origin', 12: 'no destination', 13: 'truncated',
  14: 'unknown version', 15: 'authentication failed', 16: 'replayed chunk', 17: 'no resources', 18: 'not allowed for this role',
};
const FIELDS = ['t', 'type', 'node', 'peer', 'net', 'handle', 'err', 'opt', 'seq', 'id', 'ttl', 'attempt', 'snr', 'len'];
const RING = 1024, URGENT = 2, RELIABLE = 1;
export const FLAG = { RELIABLE, URGENT };

export async function loadSim(source) {
  const { instance } = await WebAssembly.instantiate(source, {});
  const x = instance.exports;
  x._initialize?.();
  const bytes = (at, n) => new Uint8Array(x.memory.buffer, at, n);
  const put = (data) => { const b = typeof data === 'string' ? new TextEncoder().encode(data) : data; bytes(x.web_buf(), 1024).set(b); return b.length; };
  let read = 0;

  return {
    exports: x,
    reset({ seed = 1, sf = 7, region = 0, pathLoss = 2.9, helloMs = 15000 } = {}) { x.sim_reset(seed, sf, region, Math.round(pathLoss * 100), helloMs); read = 0; },
    add: (px, py, role = 0, netA = 0, netB = 1, relay = true) => x.sim_add(Math.round(px), Math.round(py), role, netA, netB, relay ? 1 : 0),
    move: (i, px, py) => x.sim_move(i, Math.round(px), Math.round(py)),
    power: (i, on) => x.sim_power(i, on ? 1 : 0),
    step: (ms) => x.sim_step(ms),
    now: () => x.sim_now(),
    range: () => x.sim_range_m(),
    send(from, to, data, flags = RELIABLE) { const n = put(data); return x.sim_send(from, to, x.web_buf(), n, flags); },
    sendMulti(from, tos, data, flags = RELIABLE) {
      const n = put(data), at = x.web_buf() + 1024;
      new Int32Array(x.memory.buffer, at, tos.length).set(tos);
      return x.sim_send_multi(from, at, tos.length, x.web_buf(), n, flags);
    },
    sendCourier(from, to, net, data) { const n = put(data); return x.sim_send_courier(from, to, net, x.web_buf(), n); },
    inject(node, raw) { const n = put(raw); x.sim_inject(node, x.web_buf(), n); },
    next: (node, dst) => x.sim_route_next(node, dst),
    metric: (node, dst) => x.sim_route_metric(node, dst),
    airtime: (sf, region, len) => x.web_airtime_ms(sf, region, len),
    stats: (node) => Object.fromEntries(STATS.map((s, i) => [s, x.sim_stat(node, i) >>> 0])),
    route(from, to) {
      const path = [from];
      for (let at = from; at !== to && path.length < 17;) { at = x.sim_route_next(at, to); if (at < 0 || path.includes(at)) return null; path.push(at); }
      return path[path.length - 1] === to ? path : null;
    },
    /** Decrypts a chunk with the keys that a node holds. */
    open(node, raw, nets = 1) {
      let err = 0;
      for (let k = 0; k < nets; k++) {
        const n = put(raw);
        err = x.web_open(node, k, n);
        if (!err) { const at = x.web_plain_at(); return { err: 0, at, data: bytes(x.web_buf() + at, x.web_plain_len()).slice() }; }
      }
      return { err };
    },
    /** Events since the last call. */
    events() {
      const total = x.sim_event_count(), out = [];
      if (total - read > RING) read = total - RING;
      for (; read < total; read++) {
        const at = x.sim_event(read), v = new Int32Array(x.memory.buffer, at, FIELDS.length), e = { n: read };
        FIELDS.forEach((f, i) => { e[f] = v[i]; });
        if (e.type === EVT.TX_START || e.type === EVT.MESSAGE) e.raw = bytes(at + FIELDS.length * 4, Math.min(e.len, 256)).slice();
        out.push(e);
      }
      return out;
    },
  };
}
