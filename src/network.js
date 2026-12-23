// The live network: runs the simulation clock, draws the map and tells what happens.
import { loadSim, EVT, ERR, ROLE, REGIONS, FLAG } from './sim.js';
import { crc16, dissect, OPT } from './frame.js';
import { SCENARIOS } from './scenarios.js';
import { showChunk } from './inspector.js';

const $ = (id) => document.getElementById(id);
const COLOR = { data: '#c9470f', ack: '#0b6e69', hello: '#83938a', courier: '#6a4bb0', sync: '#2463a8', attack: '#b3202c' };
const ATTACKER = { x: 1.0, y: 0.75 };
const ROLES = ['Node', 'Relay', 'Repeater', 'Courier'];
const DOES = ['Sends, receives, and forwards for the others.', 'Forwards along the routes. Sends nothing of its own.', 'Repeats every valid chunk once. Knows no routes and opens nothing.', 'Belongs to both networks and carries messages from one to the other.'];
const LOG_MAX = 300;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const text = (b) => new TextDecoder().decode(b);
export const nameOf = (i) => i === -1 ? 'everyone' : i == null ? 'unknown' : i < 26 ? String.fromCharCode(65 + i) : `N${i}`;

let sim, scene, nodes = [], range = 1, speed = 1, paused = false, last = 0, carry = 0;
let waves = [], marks = [], hot = null, picked = 0, drag = null, lastRaw = null, lastTx = null, pending = null, box, follow = true;

export async function startNetwork() {
  const response = await fetch(`${import.meta.env.BASE_URL}arisr.wasm`);
  sim = await loadSim(await response.arrayBuffer());
  for (const s of SCENARIOS) $('scenarios').append(el('button', { type: 'button', textContent: s.title, id: `s-${s.id}`, onclick: () => load(s) }));
  REGIONS.forEach((r, i) => $('region').append(el('option', { value: i, textContent: r })));
  for (let s = 7; s <= 12; s++) $('sf').append(el('option', { value: s, textContent: `LoRa SF${s}` }));
  $('sf').append(el('option', { value: 0, textContent: 'FSK, no LoRa' }));
  $('region').onchange = $('sf').onchange = $('restart').onclick = () => load(scene);
  $('speed').onchange = () => { speed = +$('speed').value; };
  $('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Continue' : 'Pause'; };
  $('hellos').onchange = () => $('log').classList.toggle('all', $('hellos').checked);
  $('send').onsubmit = (e) => { e.preventDefault(); send(); };
  $('replay').onclick = () => attack(false);
  $('tamper').onclick = () => attack(true);
  for (const b of document.querySelectorAll('[data-scene]')) b.onclick = () => { load(SCENARIOS.find((s) => s.id === b.dataset.scene)); picked = +b.dataset.node; showNode(); $('network').scrollIntoView(); };
  bindMap();
  load(SCENARIOS[0]);
  requestAnimationFrame(frame);
}

function load(s) {
  scene = s; waves = []; marks = []; lastRaw = lastTx = pending = hot = null; picked = 0; follow = true;
  sim.reset({ seed: 3, sf: +$('sf').value, region: +$('region').value || 0, helloMs: s.helloMs });
  range = sim.range();
  nodes = s.nodes.map((v) => ({ ...v, on: true }));
  nodes.forEach((v) => sim.add(v.x * range, v.y * range, v.role, v.net, v.net2));
  for (const b of $('scenarios').children) b.setAttribute('aria-pressed', b.id === `s-${s.id}`);
  $('about').textContent = s.about;
  $('attack').hidden = !s.attack;
  $('text').value = s.text;
  const talks = nodes.map((v, i) => i).filter((i) => nodes[i].role === ROLE.NODE || nodes[i].role === ROLE.COURIER);
  $('from').replaceChildren(...talks.map((i) => el('option', { value: i, textContent: nameOf(i) })));
  $('to').replaceChildren(...talks.map((i) => el('option', { value: i, textContent: nameOf(i) })), el('option', { value: -1, textContent: 'Everyone' }));
  $('from').value = s.send[0]; $('to').value = s.send[1];
  $('speed').value = speed = s.speed;
  $('log').replaceChildren(); $('result').textContent = '';
  // Discovery takes about a minute: it has already happened when the scene opens
  const warm = s.warmup ?? 60000;
  for (let t = 0; t < warm; t += 500) { s.tick?.(sim, sim.now(), nodes, range); sim.step(500); }
  sim.events();
  const xs = nodes.map((v) => v.x), ys = nodes.map((v) => v.y);
  if (s.attack) ys.push(ATTACKER.y);
  box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  $('rangeinfo').textContent = `typical range ${(range / 1000).toFixed(range < 1000 ? 2 : 1)} km, ${sim.airtime(+$('sf').value, +$('region').value, 60)} ms for 60 bytes`;
  note(`The ${nodes.length} nodes have discovered each other`);
  send();
  showNode();
}

/* ---- actions ---- */

function send() {
  const from = +$('from').value, to = +$('to').value, body = $('text').value;
  if (from === to) return say('Choose two different nodes');
  if (!body) return say('Write a message first');
  if (!nodes[from].on) return say(`${nameOf(from)} is switched off`);
  const far = to >= 0 && nodes[to].net !== nodes[from].net && nodes[from].role !== ROLE.COURIER;
  const h = far ? sim.sendCourier(from, to, nodes[to].net, body) : sim.send(from, to, body, to < 0 ? 0 : FLAG.RELIABLE);
  if (h < 0) return say(-h === 17 ? `${nameOf(from)} is still busy with other messages` : `Not sent: ${ERR[-h] ?? 'error ' + -h}`);
  pending = { h, from, to, t: sim.now(), far };
  follow = true;
  hot = null;
  say(far ? 'Waiting for the courier to pass' : 'Sending');
  note(`${nameOf(from)} sends "${short(body)}" to ${nameOf(to)}${far ? ', in another network' : ''}`);
}

function attack(change) {
  if (!lastRaw) return say('Nothing recorded yet: send a message first');
  const raw = lastRaw.slice(), f = dissect(raw), victim = +$('to').value;
  if (victim < 0) return say('Choose one node as destination');
  if (change) {                                                  // a careful attacker also corrects the CRC
    raw[f.payloadAt + (Math.random() * f.payloadLen | 0)] ^= 1 << (Math.random() * 8 | 0);
    const from = f.fields.find((x) => x.name === 'CRCH').end, at = f.fields.find((x) => x.name === 'CRCD').start, c = crc16(raw.subarray(from, at));
    raw[at] = c >> 8; raw[at + 1] = c & 255;
  }
  const before = sim.stats(victim);
  waves.push({ ...ATTACKER, kind: 'attack', t0: sim.now(), ms: 120 });
  sim.inject(victim, raw);
  const after = sim.stats(victim), ev = sim.events();
  handle(ev, true);
  const taken = ev.some((e) => e.type === EVT.MESSAGE);
  const why = after.auth_fail > before.auth_fail ? 'the authentication tag does not match'
    : ev.some((e) => e.type === EVT.DROP) ? ERR[ev.find((e) => e.type === EVT.DROP).err] : 'it had already received that chunk';
  note(taken ? `${nameOf(victim)} ACCEPTED the attacker's chunk` : `${nameOf(victim)} rejects the ${change ? 'altered' : 'replayed'} chunk: ${why}`, taken ? 'bad' : 'good', raw, 'attack');
}

/* ---- events in plain words ---- */

const say = (s) => { $('result').textContent = s; };
const short = (s) => s.length > 40 ? s.slice(0, 40) + '…' : s;
const clock = (t) => { const s = t / 1000; return s < 3600 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${(s / 3600).toFixed(1)} h`; };

function note(message, cls = '', raw = null, by = null) {
  const log = $('log'), item = el('li', {}, el('time', { textContent: clock(sim.now()) }));
  if (raw) {
    const chunk = raw.slice(), show = () => { for (const o of log.querySelectorAll('[aria-current]')) o.removeAttribute('aria-current'); item.setAttribute('aria-current', 'true'); inspect(chunk, by); };
    item.append(el('button', { type: 'button', textContent: message, className: cls, onclick: () => { follow = false; show(); $('chunk').scrollIntoView(); } }));
    if (follow || by === 'attack') show();
  } else item.append(el('span', { textContent: message, className: cls }));
  log.prepend(item);
  while (log.children.length > LOG_MAX) log.lastChild.remove();
}

function inspect(raw, by) {
  const f = dissect(raw), at = [f.destNode, f.originNode].find((i) => i >= 0 && nodes[i] && nodes[i].role !== ROLE.REPEATER) ?? 0;
  showChunk(raw, (r) => sim.open(at, r, nodes[at].role === ROLE.COURIER ? 2 : 1), nameOf, by === 'attack');
}

function handle(events, quiet = false) {
  for (const e of events) {
    if (e.type === EVT.TX_START) {
      const f = dissect(e.raw), kind = OPT[f.opt];
      waves.push({ x: nodes[e.node].x, y: nodes[e.node].y, node: e.node, to: f.hasNext ? f.nextNode : -1, kind, t0: e.t, ms: e.handle });
      if (kind === 'hello') { if ($('hellos').checked) note(`${nameOf(e.node)} announces itself and its routes`, '', e.raw); continue; }
      if (kind === 'data' && f.destNode === +$('to').value) lastRaw = e.raw;
      const own = f.originNode === e.node, what = kind === 'sync' ? `${f.ack ? 'question' : 'answer'} about freshness for ${nameOf(f.destNode)}` : kind === 'ack' ? `acknowledgement for ${nameOf(f.destNode)}` : kind === 'courier' && f.destNode < 0 ? 'message for a courier' : `message for ${nameOf(f.destNode)}`;
      const key = `${e.node}/${f.origin}/${f.counter}/${f.attempt}`;
      if (nodes.length <= 12 || own) note(`${nameOf(e.node)} ${lastTx?.has(key) ? 'repeats' : own ? 'transmits' : 'forwards'} the ${what}${f.hasNext && f.nextNode !== f.destNode ? ` through ${nameOf(f.nextNode)}` : ''}`, '', e.raw);
      (lastTx ??= new Set()).add(key);
      if (lastTx.size > 500) lastTx = new Set();
    } else if (e.type === EVT.COLLISION && nodes.length <= 12) marks.push({ node: e.node, t: performance.now(), good: false });
    else if (e.type === EVT.MESSAGE) {
      marks.push({ node: e.node, t: performance.now(), good: true });
      note(`${nameOf(e.node)} receives "${short(text(e.raw))}" from ${nameOf(e.peer)}`, 'good');
      if (pending && e.node === pending.to) say(`Delivered in ${clock(e.t - pending.t)} min`.replace(/^Delivered in 0:0?([\d.]+) min/, 'Delivered in $1 s'));
      if (pending && pending.to < 0) say('Received by the network');
    } else if (e.type === EVT.COURIER) note(`${nameOf(e.node)} takes custody of the message and will deliver it`, 'good');
    else if (e.type === EVT.RETRY && !quiet) note(`${nameOf(e.node)} got no acknowledgement and will try again`);
    else if (e.type === EVT.FAILED) { note(`${nameOf(e.node)} gives up: no answer from ${nameOf(e.peer)}`, 'bad'); if (pending?.h === e.handle && pending.from === e.node) say('Not delivered'); }
  }
}

/* ---- selected node ---- */

function showNode() {
  const v = nodes[picked], s = sim.stats(picked), dl = el('dl');
  const to = +$('to').value, path = to >= 0 && to !== picked ? sim.route(picked, to) : null;
  const rows = [['Chunks sent', s.tx], ['Chunks received', s.rx], ['Forwarded for others', s.forwarded], ['Messages delivered', s.delivered], ['Rejected as forged', s.auth_fail], ['Time on air', `${(s.airtime_ms / 1000).toFixed(1)} s`]];
  for (const [k, x] of rows) dl.append(el('dt', { textContent: k }), el('dd', { textContent: x }));
  const box = $('node');
  if (!box.firstChild || box.dataset.for !== `${scene.id}${picked}`) {
    box.dataset.for = `${scene.id}${picked}`;
    box.replaceChildren(el('h3'), el('p'), el('div'), el('button', { type: 'button', onclick: () => { const w = nodes[picked]; w.on = !w.on; sim.power(picked, w.on); note(`${nameOf(picked)} is switched ${w.on ? 'on' : 'off'}`, w.on ? '' : 'bad'); showNode(); } }));
  }
  const [h, p, d, b] = box.children;
  h.textContent = `${nameOf(picked)}, ${ROLES[v.role].toLowerCase()}`;
  const does = v.role === ROLE.REPEATER ? '' : ' ' + (path ? `Route to ${nameOf(to)}: ${path.map(nameOf).join(' – ')}` : to >= 0 && to !== picked && nodes[to].net === v.net ? `No route to ${nameOf(to)}.` : 'Drag it to move it.');
  p.textContent = !v.on ? 'Switched off.' : DOES[v.role] + does;
  d.replaceChildren(dl);
  b.textContent = v.on ? 'Switch off' : 'Switch on';
}

/* ---- map ---- */

function view() {
  const c = $('map'), w = c.clientWidth, h = c.clientHeight, m = Math.min(70, w * 0.12);
  const k = Math.min((w - 2 * m) / Math.max(box.x1 - box.x0, 0.5), (h - 2 * m - 20) / Math.max(box.y1 - box.y0, 0.5), 330);
  return { k, x: (x) => w / 2 + (x - (box.x0 + box.x1) / 2) * k, y: (y) => h / 2 + (y - (box.y0 + box.y1) / 2) * k, w, h };
}

function bindMap() {
  const c = $('map');
  const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const near = ([px, py]) => { const v = view(); let best = -1, d = 26; nodes.forEach((n, i) => { const q = Math.hypot(v.x(n.x) - px, v.y(n.y) - py); if (q < d) { d = q; best = i; } }); return best; };
  c.onpointerdown = (e) => { const i = near(at(e)); if (i < 0) return; picked = i; drag = i; c.setPointerCapture(e.pointerId); showNode(); };
  c.onpointermove = (e) => {
    const p = at(e);
    c.style.cursor = drag !== null ? 'grabbing' : near(p) >= 0 ? 'grab' : '';
    if (drag === null) return;
    const v = view(), n = nodes[drag];
    n.x = (Math.max(12, Math.min(v.w - 12, p[0])) - v.w / 2) / v.k + (box.x0 + box.x1) / 2;
    n.y = (Math.max(12, Math.min(v.h - 12, p[1])) - v.h / 2) / v.k + (box.y0 + box.y1) / 2;
    sim.move(drag, n.x * range, n.y * range);
  };
  c.onpointerup = c.onpointercancel = () => { drag = null; };
}

function draw(now) {
  const c = $('map'), dpr = devicePixelRatio || 1, v = view(), g = c.getContext('2d');
  if (c.width !== Math.round(v.w * dpr) || c.height !== Math.round(v.h * dpr)) { c.width = Math.round(v.w * dpr); c.height = Math.round(v.h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, v.w, v.h);
  const t = sim.now() + carry, small = nodes.length > 20, R = small ? 6 : 13;

  // who can hear whom
  g.strokeStyle = '#8b978a';
  for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
    const A = nodes[a], B = nodes[b], d = Math.hypot(A.x - B.x, A.y - B.y);
    if (d > 1 || !A.on || !B.on || !(A.net === B.net || A.role === ROLE.COURIER || B.role === ROLE.COURIER)) continue;
    g.globalAlpha = (1 - d * 0.75) * (small ? 0.35 : 0.6); g.lineWidth = 1;
    g.beginPath(); g.moveTo(v.x(A.x), v.y(A.y)); g.lineTo(v.x(B.x), v.y(B.y)); g.stroke();
  }
  // route in use
  const to = +$('to').value, path = to >= 0 ? sim.route(+$('from').value, to) : null;
  if (path) {
    g.globalAlpha = 0.9; g.strokeStyle = '#1c2b2a'; g.lineWidth = 2; g.setLineDash([2, 6]); g.lineCap = 'round';
    g.beginPath(); path.forEach((i, k) => g[k ? 'lineTo' : 'moveTo'](v.x(nodes[i].x), v.y(nodes[i].y))); g.stroke(); g.setLineDash([]);
  }
  // transmissions
  waves = waves.filter((w) => t < w.t0 + w.ms * 1.6);
  for (const w of waves) {
    const p = Math.max(0, (t - w.t0) / w.ms), x = v.x(w.x), y = v.y(w.y), col = COLOR[w.kind] ?? COLOR.data, fade = p > 1 ? 1 - (p - 1) / 0.6 : 1;
    g.fillStyle = g.strokeStyle = col;
    const r = (w.kind === 'attack' ? 0.6 : 1) * v.k * Math.min(1, 0.15 + p);
    g.globalAlpha = 0.09 * fade; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.globalAlpha = 0.7 * fade; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    if (w.to >= 0 && nodes[w.to]) {
      const q = Math.min(1, p), X = v.x(nodes[w.to].x), Y = v.y(nodes[w.to].y);
      g.globalAlpha = fade; g.lineWidth = 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (X - x) * q, y + (Y - y) * q); g.stroke();
    }
  }
  g.globalAlpha = 1;
  // nodes
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 13px system-ui, sans-serif';
  nodes.forEach((n, i) => {
    const x = v.x(n.x), y = v.y(n.y), ends = i === +$('from').value || i === to;
    const fill = !n.on ? '#c9cbbf' : n.role === ROLE.COURIER ? '#6a4bb0' : n.net === 1 ? '#2463a8' : n.role === ROLE.NODE ? '#1c2b2a' : '#fbfaf6';
    g.beginPath();
    if (n.role === ROLE.RELAY) g.rect(x - R, y - R, 2 * R, 2 * R);
    else if (n.role === ROLE.REPEATER) { g.moveTo(x, y - R * 1.35); g.lineTo(x + R * 1.35, y); g.lineTo(x, y + R * 1.35); g.lineTo(x - R * 1.35, y); g.closePath(); }
    else g.arc(x, y, R, 0, 7);
    g.fillStyle = fill; g.fill(); g.lineWidth = 2; g.strokeStyle = n.on ? '#1c2b2a' : '#8b978a'; g.stroke();
    if (i === picked || (small && ends)) { g.beginPath(); g.arc(x, y, R + 6, 0, 7); g.strokeStyle = i === picked ? '#e08a3c' : '#1c2b2a'; g.lineWidth = 2.5; g.stroke(); }
    if (!small) { g.fillStyle = !n.on ? '#55645f' : fill === '#fbfaf6' ? '#1c2b2a' : '#fff'; g.fillText(nameOf(i), x, y + 0.5); }
    else if (ends || i === picked) { g.fillStyle = '#1c2b2a'; g.fillText(nameOf(i), x, y - R - 14); }
  });
  if (scene.attack) {
    const x = v.x(ATTACKER.x), y = v.y(ATTACKER.y);
    g.beginPath(); g.moveTo(x, y - 13); g.lineTo(x + 13, y + 10); g.lineTo(x - 13, y + 10); g.closePath(); g.fillStyle = COLOR.attack; g.fill();
    g.font = '600 13px system-ui, sans-serif'; g.fillText('attacker', x, y + 24);
  }
  marks = marks.filter((m) => now - m.t < 900);
  for (const m of marks) {
    const p = (now - m.t) / 900, x = v.x(nodes[m.node].x), y = v.y(nodes[m.node].y);
    g.globalAlpha = 1 - p; g.lineWidth = 3; g.strokeStyle = m.good ? '#0a8a5a' : '#b3202c';
    if (m.good) { g.beginPath(); g.arc(x, y, R + 4 + p * 26, 0, 7); g.stroke(); }
    else { const q = R + 5; g.beginPath(); g.moveTo(x + q - 4, y - q - 4); g.lineTo(x + q + 4, y - q + 4); g.moveTo(x + q + 4, y - q - 4); g.lineTo(x + q - 4, y - q + 4); g.stroke(); }
  }
  g.globalAlpha = 1;
  $('clock').textContent = clock(sim.now());
}

let shown = 0;
function frame(now) {
  const dt = Math.min(100, now - last); last = now;
  if (!paused && !document.hidden) {
    carry += dt * speed;
    for (let n = Math.floor(carry); n > 0;) { const s = Math.min(n, 200); scene.tick?.(sim, sim.now(), nodes, range); sim.step(s); n -= s; carry -= s; handle(sim.events()); }
  }
  draw(now);
  if (now - shown > 400) { shown = now; showNode(); }
  requestAnimationFrame(frame);
}
