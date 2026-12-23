// Decoder of the ARISR v3 outer structure, written from the specification and independent from the C code.
export const OPT = ['data', 'ack', 'hello', 'courier', 'sync', 'admin', 'typed'];
const SEC = ['none (CRC only)', 'AES-128-GCM'];

export function crc16(b) {
  let c = 0xffff;
  for (const v of b) { c ^= v << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? (c << 1 ^ 0x1021) & 0xffff : c << 1 & 0xffff; }
  return c;
}
export const hex = (b, sep = '') => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(sep);
/** Index of a simulated node from its address, -1 for broadcast, null for others. */
export function nodeOf(mac) {
  if (mac.every((v) => v === 255)) return -1;
  return mac[0] === 2 && mac[1] === 0x41 && mac[2] === 0x52 && mac[3] === 0x49 ? mac[4] << 8 | mac[5] : null;
}

/** Splits a chunk into fields. Never throws: returns { error } if the bytes are not a v3 chunk. */
export function dissect(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.length), fields = [];
  let at = 0;
  const take = (name, kind, n, value, note) => { const f = { name, kind, start: at, end: at + n, value, note }; fields.push(f); at += n; return f; };
  if (raw.length < 36) return { error: 'too short', fields };
  const c1 = dv.getUint32(8);
  const f = {
    ver: c1 >>> 28, extra: c1 >>> 20 & 255, opt: c1 >>> 17 & 7, relayed: c1 >>> 16 & 1, seq: c1 >>> 10 & 63, ack: c1 >>> 9 & 1, more: c1 >>> 8 & 1,
    id: c1 >>> 1 & 127, mh: c1 & 1,
  };
  if (f.ver !== 3) return { error: `version ${f.ver}`, fields };
  const head = 24 + 6 * f.extra + (f.relayed ? 6 : 0);
  if (raw.length < head + 12) return { error: 'too short', fields };
  const c2 = dv.getUint32(head), dl = (c2 >>> 24) * 8;
  Object.assign(f, { dl, sec: c2 >>> 18 & 7, ttl: c2 >>> 14 & 15, attempt: c2 >>> 11 & 7, urgent: c2 >>> 10 & 1, hasNext: c2 >>> 9 & 1, pad: c2 >>> 6 & 7 });
  if (raw.length !== head + 4 + 2 + dl + 2 + 4) return { error: 'length does not match', fields };
  const mac = (o) => raw.subarray(o, o + 6);

  take('ID', 'id', 4, hex(raw.subarray(0, 4)), 'Network identifier');
  take('ARIS', 'sig', 4, hex(raw.subarray(4, 8)), '"ARIS" shifted by a byte derived from the network key: discards foreign traffic before any decryption');
  take('CTRL', 'ctrl', 4, `v${f.ver}, ${OPT[f.opt] ?? f.opt}, message ${f.id}, chunk ${f.seq}${f.more ? ', more follow' : ''}${f.ack ? ', wants ACK' : ''}`, 'Version, kind, fragment number, message number');
  f.origin = take('O', 'addr', 6, hex(mac(12), ':'), 'Origin').value; f.originNode = nodeOf(mac(12));
  f.dest = take('D', 'addr', 6, hex(mac(18), ':'), 'Destination').value; f.destNode = nodeOf(mac(18));
  f.extraNodes = [];
  for (let i = 0; i < f.extra; i++) { f.extraNodes.push(nodeOf(mac(at))); take(`X${i + 1}`, 'addr', 6, hex(mac(at), ':'), 'Additional destination'); }
  if (f.relayed) { f.relayNode = nodeOf(mac(at)); take('R', 'hop', 6, hex(mac(at), ':'), 'Relay that repeated the chunk; changes at every hop'); }
  take('CTRL2', 'ctrl', 4, `${dl} bytes of data, ${SEC[f.sec] ?? 'security ' + f.sec}, ${f.ttl} hops left, attempt ${f.attempt + 1}${f.urgent ? ', urgent' : ''}`, 'Data length, security, hop limit, attempt');
  f.crcHead = crc16(raw.subarray(0, at)) === dv.getUint16(at);
  take('CRCH', 'crc', 2, f.crcHead ? 'correct' : 'WRONG', 'CRC-16 of the header');
  const data = at, meta = (f.hasNext ? 6 : 0) + 4 + (f.sec ? 8 : 0);
  if (dl < meta + f.pad) return { error: 'data too short', fields };
  if (f.hasNext) { f.nextNode = nodeOf(mac(at)); take('NEXT', 'hop', 6, hex(mac(at), ':'), 'Only this neighbour forwards the chunk'); }
  f.counter = take('CTR', 'ctr', 4, dv.getUint32(at), 'Never repeats for one origin: makes the encryption nonce unique and exposes replays').value;
  const n = dl - meta - f.pad;
  f.payloadAt = at; f.payloadLen = n;
  if (n) take('PAYLOAD', 'data', n, `${n} bytes${f.sec ? ', encrypted' : ''}`, 'Message or fragment');
  if (f.sec) take('TAG', 'tag', 8, hex(raw.subarray(at, at + 8)), 'Proves that neither the content nor the header changed on the way');
  if (f.pad) take('PAD', 'pad', f.pad, `${f.pad} bytes`, 'Completes a multiple of 8');
  f.crcData = crc16(raw.subarray(data, data + dl)) === dv.getUint16(at);
  take('CRCD', 'crc', 2, f.crcData ? 'correct' : 'WRONG', 'CRC-16 of the data');
  take('ID', 'id', 4, hex(raw.subarray(at, at + 4)), 'End mark');
  return { ...f, fields };
}
