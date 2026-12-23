// Board viewer: 3D model, copper layers and schematic, all exported from the KiCad project.
const BASE = `${import.meta.env.BASE_URL}hardware/`;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const OUTLINE = { x: 2.1482, y: 1.3786, w: 78.5, h: 40 };        // Edge.Cuts inside the exported drawings, mm
const SHEET = { w: 80.6958, h: 42.926 };

const VIEWS = [
  { id: '3d', title: '3D model', note: 'Drag to turn it, scroll to zoom. The library has no model of the 8 MHz crystal, so its place is empty.' },
  { id: 'top', title: 'Top', layers: [['f-cu', '#1d6b4b'], ['f-silkscreen', '#f4f4ea'], ['f-mask', '#d9b45b']], back: '#0f4a35', note: 'Copper under the green mask, exposed pads in gold.' },
  { id: 'bottom', title: 'Bottom', mirror: true, layers: [['b-cu', '#1d6b4b'], ['b-silkscreen', '#f4f4ea'], ['b-mask', '#d9b45b']], back: '#0f4a35', note: 'Seen from below. Signals that did not fit on top, surrounded by ground.' },
  { id: 'gnd', title: 'Ground layer', layers: [['in1-cu', '#b87333']], back: '#f3f2ec', note: 'Second layer, unbroken under the radio: it is the return path of the antenna line.' },
  { id: 'pwr', title: 'Power layer', layers: [['in2-cu', '#b87333']], back: '#f3f2ec', note: 'Third layer: 3.3 V for the logic and, on the right, a filtered area for the radio.' },
  { id: 'sch', title: 'Schematic', note: 'Scroll to move around the sheet.' },
];
const PINS = [
  ['PA5, PA6, PA7', 'SCK, MISO, MOSI', 'Radio bus (SPI1)'], ['PA4, PA3', 'RADIO1_NSS, RST', 'Radio on the board'], ['PB0, PB5', 'RADIO1_DIO0, DIO1', 'Radio interrupts'],
  ['PA2, PA1, PB1', 'RADIO2_NSS, RST, DIO0', 'Second radio, for couriers'], ['PB12 to PB15', 'HOST NSS, SCK, MISO, MOSI', 'Host bus (SPI2, slave)'], ['PB10', 'HOST_IRQ', 'High when there is something to read'],
  ['PA9, PA10', 'UART TX, RX', 'USB serial, 115200 baud'], ['PB6, PB7', 'SCL, SDA', 'I2C for sensors'], ['PB8, PB9, PC13', 'LED TX, RX, status', 'Lights'], ['PA0', 'USER', 'Button'], ['PA13, PA14', 'SWDIO, SWCLK', 'Programming and debugging'],
];

const image = (name) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`cannot load ${name}`)); i.src = `${BASE}${name}.svg`; });

/** Paints single colour drawings on top of each other, as the finished board looks. */
async function paint(view, width) {
  const k = width / OUTLINE.w, c = el('canvas', { width, height: Math.round(OUTLINE.h * k) }), g = c.getContext('2d');
  g.fillStyle = view.back; g.fillRect(0, 0, c.width, c.height);
  if (view.mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
  for (const [name, color] of view.layers) {
    const i = await image(name), t = el('canvas', { width: c.width, height: c.height }), q = t.getContext('2d');
    q.drawImage(i, -OUTLINE.x * k, -OUTLINE.y * k, SHEET.w * k, SHEET.h * k);
    q.globalCompositeOperation = 'source-in'; q.fillStyle = color; q.fillRect(0, 0, t.width, t.height);
    g.drawImage(t, 0, 0);
  }
  if (view.layers.length > 1) {                                  // mounting holes
    g.globalCompositeOperation = 'destination-out';
    for (const x of [3, OUTLINE.w - 3]) for (const y of [3, OUTLINE.h - 3]) { g.beginPath(); g.arc(x * k, y * k, 1.35 * k, 0, 7); g.fill(); }
  }
  return c;
}

let stop = null, turn = 0;
async function show(view) {
  const box = $('viewer'), mine = ++turn;
  stop?.(); stop = null;
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.id === `v-${view.id}`);
  $('viewnote').textContent = view.note;
  box.className = 'viewer'; box.replaceChildren(el('span', { textContent: 'Loading' }));
  try {
    if (view.id === 'sch') { box.classList.add('sheet'); box.replaceChildren(el('img', { src: `${BASE}schematic.svg`, alt: 'Schematic of the board' })); return; }
    if (view.layers) { const c = await paint(view, 2000); if (mine === turn) { c.className = 'flat'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', view.title); box.replaceChildren(c); } return; }
    const { show3d } = await import('./board3d.js');
    if (mine !== turn) return;
    const end = await show3d(box, `${BASE}board.glb`, await paint(VIEWS[1], 3000), await paint({ ...VIEWS[2], mirror: false }, 2000), () => mine === turn);
    if (mine === turn) stop = end; else end();
  } catch (e) { if (mine === turn) box.replaceChildren(el('span', { textContent: `The view could not be shown: ${e.message}` })); }
}

function table(node, head, rows) {
  node.replaceChildren(el('thead', {}, el('tr', {}, ...head.map((t) => el('th', { textContent: t })))), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((t) => el('td', { textContent: t }))))));
}

const FAMILY = [
  ['edu', 'Edu', 'To learn. A big button to send, lights with icons, a sensor of temperature and humidity, and a place for a screen. The size of a bank card.'],
  ['classic', 'Classic', 'To develop, or next to a computer. Every pin on a header, SMA antenna and a slot for a second radio. 76 x 50 mm.'],
  ['mini', 'Mini', 'To leave in the field. Runs from a lithium cell and charges it by USB-C. 66 x 36 mm.'],
  ['nano', 'Nano', 'To go inside your product: it is soldered flat by its edges. 23 x 54.5 mm.'],
];
let familyStop = null, familyTurn = 0;
async function showBoard([id, , note]) {
  const box = $('familyviewer'), mine = ++familyTurn, wanted = () => mine === familyTurn;
  familyStop?.(); familyStop = null;
  for (const b of $('boards').children) b.setAttribute('aria-pressed', b.id === `b-${id}`);
  $('boardnote').textContent = `${note} Drag to turn it, scroll to zoom.`;
  box.replaceChildren(el('span', { textContent: 'Loading' }));
  try {
    const { show3d } = await import('./board3d.js');
    if (!wanted()) return;
    const end = await show3d(box, `${import.meta.env.BASE_URL}family/${id}.glb`, null, null, wanted);
    if (wanted()) familyStop = end; else end();
  } catch (e) { if (wanted()) box.replaceChildren(el('span', { textContent: `The board could not be shown: ${e.message}` })); }
}

/** Runs f once, when the element is about to be seen. */
function whenSeen(node, f) {
  const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { seen.disconnect(); f(); } }, { rootMargin: '200px' });
  seen.observe(node);
}

export function startHardware() {
  for (const b of FAMILY) $('boards').append(el('button', { type: 'button', id: `b-${b[0]}`, textContent: b[1], onclick: () => showBoard(b) }));
  whenSeen($('family'), () => { if (!familyTurn) showBoard(FAMILY[0]); });
  for (const v of VIEWS) $('views').append(el('button', { type: 'button', id: `v-${v.id}`, textContent: v.title, onclick: () => show(v) }));
  table($('pins'), ['Pin', 'Signal', 'Use'], PINS);
  fetch(`${BASE}bom.csv`).then((r) => r.text()).then((t) => {
    const rows = t.trim().split('\n').slice(1).map((l) => l.replace(/^"|"$/g, '').split('","'));
    table($('bom'), ['Reference', 'Value', 'Part'], rows.map((r) => [r[0].split(',').length > 4 ? `${r[1]} pieces` : r[0].replaceAll(',', ', '), r[2] === 'DNP' ? 'not fitted' : r[2], r[4]]));
  });
  whenSeen($('board'), () => { if (!turn) show(VIEWS[0]); });
}
