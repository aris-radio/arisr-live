#!/bin/bash
# Copies the board from hardware-stm32f4xx: 3D model, single layer drawings, schematic and parts list. Needs KiCad 8
set -e
cd "$(dirname "$0")/.."
HW=${HW:-../hardware-stm32f4xx}; OUT=public/hardware; B=$HW/arisr-module.kicad_pcb
CLI=${KICAD_CLI:-/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli}
mkdir -p $OUT
$CLI pcb export glb --subst-models --no-dnp -f -o $OUT/board.glb $B >/dev/null
for l in F.Cu In1.Cu In2.Cu B.Cu F.Mask B.Mask F.Silkscreen B.Silkscreen Edge.Cuts; do
    $CLI pcb export svg --black-and-white --page-size-mode 2 --exclude-drawing-sheet -l $l -o "$OUT/$(echo $l | tr 'A-Z.' 'a-z-').svg" $B >/dev/null
done
$CLI sch export svg --no-background-color -o $OUT/tmp "${B%_pcb}_sch" >/dev/null; mv $OUT/tmp/*.svg $OUT/schematic.svg; rmdir $OUT/tmp
cp $HW/outputs/bom.csv $OUT/bom.csv
ls -l $OUT
