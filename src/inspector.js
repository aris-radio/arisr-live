// Shows the bytes of a chunk and what each one means.
import { dissect } from './frame.js';
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let withKey = true;

export function showChunk(raw, open, nameOf, forged = false) {
  const box = document.getElementById('inspector'), f = dissect(raw);
  const bytes = el('div', { className: 'hex' }), body = el('tbody'), names = { O: f.originNode, D: f.destNode, R: f.relayNode, NEXT: f.nextNode };
  const link = (i, on) => { for (const q of box.querySelectorAll(`[data-i="${i}"]`)) q.classList.toggle('on', on); };
  f.fields.forEach((x, i) => {
    const hover = (e) => { e.dataset.i = i; e.dataset.kind = x.kind; e.onmouseenter = () => link(i, true); e.onmouseleave = () => link(i, false); return e; };
    for (let k = x.start; k < x.end; k++) bytes.append(hover(el('span', { textContent: raw[k].toString(16).padStart(2, '0'), title: x.name })));
    const who = x.name in names ? names[x.name] : x.name[0] === 'X' ? f.extraNodes[+x.name.slice(1) - 1] : undefined;
    body.append(hover(el('tr', {}, el('td', { textContent: x.name }), el('td', { textContent: who !== undefined ? `${nameOf(who)}  ${x.value}` : x.value }), el('td', { textContent: x.note }))));
  });
  const plain = el('div', { className: 'plain', role: 'status' }), key = el('input', { type: 'checkbox', checked: withKey });
  const reveal = () => {
    withKey = key.checked;
    if (!f.payloadLen) { plain.textContent = 'This chunk carries no content.'; return; }
    if (!withKey) { plain.textContent = `Unreadable: ${Array.from(raw.subarray(f.payloadAt, f.payloadAt + Math.min(f.payloadLen, 48)), (v) => v >= 32 && v < 127 ? String.fromCharCode(v) : '·').join('')}`; return; }
    const o = open(raw);
    if (o.err) plain.textContent = o.err === 15 || forged ? 'Rejected: the chunk was altered, so the authentication tag does not match.' : `Cannot be opened (error ${o.err}).`;
    else if (f.opt === 2) plain.textContent = `Role, position and ${o.data[12]} known route${o.data[12] === 1 ? '' : 's'}`;
    else if (f.opt === 1) plain.textContent = `Confirms chunk ${f.seq} of message ${f.id}`;
    else if (f.opt === 4) plain.textContent = f.ack ? 'Asks whether that message is new or a recording' : 'Says which messages are really on their way';
    else plain.textContent = new TextDecoder().decode(f.opt === 3 ? o.data.subarray(23) : o.data);
  };
  key.onchange = reveal; reveal();
  box.replaceChildren(
    el('div', { className: 'keys' }, el('strong', { textContent: `${raw.length} bytes` }), el('label', { className: 'check' }, key, 'Open with the network key')),
    plain, bytes,
    el('div', { className: 'scroll', style: 'max-height:none' }, el('table', { className: 'fields' }, el('thead', {}, el('tr', {}, ...['Field', 'Value', 'What it is for'].map((t) => el('th', { textContent: t })))), body)),
  );
}
