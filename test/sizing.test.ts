import { it, expect } from "vitest";
import { size, blank, verify, validPlan } from "../src/sizing";
import { editWedge, initManifold, serializeBinaryStl } from "../src/cad";
import { demoFile } from "../src/demo";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { orient } from "../src/orientation";
it("checks section targets after binary STL round trip", async () => {
  const w = await initManifold();
  for (const f of [await demoFile().arrayBuffer()]) {
    const p = new STLLoader().parse(f).attributes.position!
      .array as Float32Array;
    const src = editWedge(w, p, {
      kind: "wedge",
      flat: false,
      reverse: orient(p).reverse,
      diameter: 13,
    });
    const original = size(src, src.mesh.positions, blank, 1);
    const targets = Object.fromEntries(
      Object.entries(original.gauges).map(([k, g]) => [k, g.value + 0.5]),
    );
    const m = size(src, src.mesh.positions, { ...blank, targets }, 1);
    expect(Object.keys(targets)).toHaveLength(13);
    expect(m.error).toBeLessThan(0.01);
    expect(m.dimensions[0]).toBeCloseTo(original.dimensions[0]! + 1.5);
    const scaled = size(
      src,
      src.mesh.positions,
      { ...blank, axes: [0.8, 1.2, 1], cuts: [0.3, 0.65] },
      1,
    );
    expect(scaled.dimensions[0]).toBeCloseTo(original.dimensions[0]! * 0.8);
    expect(scaled.dimensions[1]).toBeCloseTo(original.dimensions[1]! * 1.2);
    expect(scaled.gauges.l0!.value).toBeCloseTo(scaled.dimensions[0]! * 0.3);
    const inner = size(src, src.mesh.positions, { ...blank, inside: true }, 1);
    expect(inner.gauges.u0!.value).toBeLessThan(original.gauges.u0!.value);
    expect(inner.gauges.h0).toBeUndefined();
    expect(validPlan({ ...blank, axes: [0, 1, 1] })).toBe(false);
    expect(validPlan({ ...blank, targets })).toBe(true);
    expect(verify(new Uint8Array(84), m)).toBeTruthy();
    const heel = size(
      src,
      src.mesh.positions,
      { ...blank, targets: { rise: targets.rise! } },
      1,
    );
    for (let i = 2; i < heel.positions.length; i += 3)
      if (src.mesh.positions[i] === 0 && heel.positions[i] !== 0)
        throw Error("ground contact moved");

    expect(
      verify(serializeBinaryStl({ ...src.mesh, positions: m.positions }), m),
    ).toBe("");
  }
}, 30000);
