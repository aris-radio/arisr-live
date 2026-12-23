import { ROLE } from './sim.js';
const { NODE, RELAY, REPEATER, COURIER } = ROLE;
// Positions in units of the mean radio range, so that they hold for any region and spreading factor.
const n = (x, y, role = NODE, net = 0, net2 = 1) => ({ x, y, role, net, net2 });

function field(count) {
  let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647, out = [];
  const cols = Math.ceil(Math.sqrt(count * 1.7));
  for (let i = 0; i < count; i++) out.push(n((i % cols) * 0.52 + r() * 0.2, Math.floor(i / cols) * 0.52 + r() * 0.2, i % 7 === 3 ? RELAY : NODE));
  return out;
}

export const SCENARIOS = [
  {
    id: 'mesh', title: 'Mesh', speed: 0.2, send: [0, 6], text: 'Turbine to mast',
    about: 'Nodes discover each other and agree on routes. The message crosses the mesh hop by hop and an acknowledgement comes back. Switch off a relay on the route, or drag it away, and send again.',
    nodes: [n(0, 0.5), n(0.62, 0.05, RELAY), n(0.62, 0.95), n(1.24, 0.45, RELAY), n(1.3, 1.15), n(1.86, 0.02), n(2.45, 0.5), n(1.95, 0.95, RELAY)],
  },
  {
    id: 'relay', title: 'Relay and repeater', speed: 0.2, send: [0, 3], text: 'Beyond the hill',
    about: 'A and D cannot hear each other. B is a relay: it knows routes. C is a repeater: it knows none and repeats every valid chunk of its network, without opening it.',
    nodes: [n(0, 0), n(0.7, 0.15, RELAY), n(1.35, 0, REPEATER), n(2.0, 0.15)],
  },
  {
    id: 'courier', title: 'Courier', speed: 10, send: [0, 5], courierNet: 1, text: 'Water level 3.2 m',
    about: 'Two villages with different networks and keys, too far apart for any radio. The courier belongs to both: it takes custody of the message in one, travels, and delivers it in the other.',
    nodes: [n(0, 0), n(0.5, 0.5), n(0.1, 0.9), n(4.0, 0.1, NODE, 1), n(4.5, 0.5, NODE, 1), n(4.1, 0.95, NODE, 1), n(0.7, 0.1, COURIER, 0, 1)],
    tick(sim, t, nodes, range) {                              // back and forth every four minutes
      const k = 6, u = (t / 1000) % 240, f = u < 60 ? 0 : u < 120 ? (u - 60) / 60 : u < 180 ? 1 : 1 - (u - 180) / 60;
      nodes[k].x = 0.7 + 2.9 * f; nodes[k].y = 0.35 - 0.25 * Math.cos(f * Math.PI);
      sim.move(k, nodes[k].x * range, nodes[k].y * range);
    },
  },
  {
    id: 'attack', title: 'Attacker', speed: 0.2, send: [0, 2], text: 'Open the gate', attack: true,
    about: 'The attacker records a chunk and transmits it again, changed or untouched. Receivers check the counter and the authentication tag, so neither copy is accepted.',
    nodes: [n(0, 0.4), n(0.65, 0, RELAY), n(1.3, 0.4)],
  },
  { id: 'field', title: '60 nodes', speed: 1, send: [0, 58], text: 'Hello from the other corner', helloMs: 60000, warmup: 240000, about: 'A dense network on a single LoRa channel, with collisions, duty cycle limits and routes of several hops.', nodes: field(60) },
];
