import { startNetwork } from './network.js';
import { startHardware } from './hardware.js';

startNetwork().catch((e) => { document.getElementById('about').textContent = `The simulator could not start: ${e.message}`; });
startHardware();
