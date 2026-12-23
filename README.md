<p align="center"><a href="https://github.com/aris-radio"><img src="https://raw.githubusercontent.com/aris-radio/.github/main/brand/banner.svg" alt="ARIS Radio. One open language for every device." width="100%"></a></p>

# arisr-live

The ARISR protocol running in a web page, and the boards that run it.

* **Network**: up to 60 nodes on a map. Send messages, drag nodes, switch them off, let a courier carry a message between two
  networks, or replay and alter chunks as an attacker. The nodes are the C code of
  [`lib-protoarisr-c`](https://github.com/aris-radio/lib-protoarisr-c), the same as in the firmware, compiled to WebAssembly (32 KB).
* **Chunk**: any transmission byte by byte, with or without the network key.
* **Boards**: the four of the family, [`hardware`](https://github.com/aris-radio/hardware), in 3D.
* **Reference board**: 3D model, copper layers, schematic, pins and parts of
  [`hardware-stm32f4xx`](https://github.com/aris-radio/hardware-stm32f4xx).

What is not real is the radio: distance, noise, random fading, collisions with capture effect and half duplex come from a model.
The ranges on the map are those of the model, not a promise for a real place.

## Use

```bash
npm install
npm run dev
```

`npm test` runs every scenario without a browser and checks that the decoder of the page, written from the specification,
reads each chunk exactly as the C code does.

## Update the generated files

| Command | Makes | Needs |
|---|---|---|
| `npm run wasm` | `public/arisr.wasm` | `../lib-protoarisr-c` (or `LIB=`) and Zig (`pip install ziglang`, or `ZIG=`) |
| `npm run hardware` | `public/hardware/` | `../hardware-stm32f4xx` (or `HW=`) and KiCad 8 |
| Copy `docs/models/*.glb` | `public/family/` | `../hardware` |

All are committed, so that the page can be built with Node alone. Each push to `main` publishes the page on GitHub Pages
(in the repository settings, Pages must have *GitHub Actions* as source).

Licence: GPL-2.0-or-later. The drawings and models of the boards are under CERN-OHL-S-2.0.
