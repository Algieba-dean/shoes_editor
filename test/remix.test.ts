import { expect, it } from "vitest";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import {
  editWedge,
  initManifold,
  serializeBinaryStl,
} from "../src/cad/index.js";
import { orient } from "../src/orientation";
import { demoFile } from "../src/demo";
import { weights, deform, zero, keys } from "../src/fit";
const parse = (b: ArrayBuffer) =>
  new STLLoader().parse(b).attributes.position!.array as Float32Array;
it("infers heel direction in both horizontal axes and flags symmetric shapes", async () => {
  const v = parse(await demoFile().arrayBuffer());
  expect(orient(v).reverse).toBe(false);
  for (let i = 0; i < v.length; i += 3) {
    const x = v[i]!;
    v[i] = v[i + 1]!;
    v[i + 1] = -x;
  }
  expect(orient(v)).toMatchObject({ axis: "Y", reverse: true });
  expect(
    orient(Float32Array.from([0, 0, 0, 40, 0, 0, 40, 10, 0])),
  ).toMatchObject({ uncertain: true });
});
it("changes five zones from the same source, preserving the heel support and a closed shell", async () => {
  const v = parse(await demoFile().arrayBuffer()),
    w = await initManifold();
  const cfg = {
    kind: "flare",
    diameter: 8,
    flat: false,
    reverse: false,
  } as const;
  const src = editWedge(w, v, cfg),
    mask = weights(src);
  expect(src.heelType).toBe("separate");
  const p = src.mesh.positions;
  for (const key of keys) {
    const out = deform(src, mask, { ...zero, [key]: 1 }).positions;
    expect(out.some((n, i) => Math.abs(n - p[i]!) > 0.2)).toBe(true);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]! - src.mesh.stats.boundsMm.min[0];
      if (key === "length" && (x <= mask.L * 0.22 || x >= mask.L * 0.75)) {
        const shift = x >= mask.L * 0.75 ? 1 : 0;
        if (Math.abs(out[i]! - p[i]! - shift) > 1e-5)
          throw Error("Rigid end stretched");
      }
      if (
        key === "width" &&
        p[i + 2]! < mask.L * 0.012 &&
        p[i + 1] !== out[i + 1]
      )
        throw Error("Contact patch moved");
    }
    if (key === "counter" || key === "cup") {
      for (let i = 0; i < p.length; i += 3)
        if (
          p[i + 2]! < 10 &&
          p[i]! < 18 &&
          (out[i + 1] !== p[i + 1] || out[i + 2] !== p[i + 2])
        )
          throw Error("Heel support moved");
    }
  }
  const out = deform(src, mask, {
    length: 2,
    width: 1,
    instep: 1,
    counter: 1,
    cup: 1,
  });
  expect(out.dimensions[0]).toBeCloseTo(96);
  const bytes = serializeBinaryStl({ ...src.mesh, positions: out.positions });
  const back = editWedge(w, parse(bytes.buffer as ArrayBuffer), {
    ...cfg,
    kind: "wedge",
  });
  expect(back.mesh.stats.genus).toBe(src.mesh.stats.genus);
  expect(deform(src, mask, zero).positions).toEqual(p);
});

it("blends across a sudden drop in strap height without stepping the surface", async () => {
  const src = editWedge(
    await initManifold(),
    parse(await demoFile().arrayBuffer()),
    { kind: "wedge", diameter: 8, flat: false, reverse: false },
  );
  const L = src.mesh.stats.boundsMm.max[0];
  src.bed.fill(2);
  const pts: number[] = [];
  for (let j = 0; j <= 100; j++) pts.push((L * j) / 100, 0, j <= 56 ? 40 : 18);
  pts.push(0.59999 * L, 0, 16, 0.60001 * L, 0, 16);
  src.mesh.positions = new Float32Array(pts);
  const out = deform(src, weights(src), { ...zero, instep: 1 }).positions;
  expect(out.at(-1)!).toBeGreaterThan(16);
  expect(Math.abs(out.at(-1)! - out.at(-4)!)).toBeLessThan(0.001);
});

it("uniformly scales positions and dimensions when scale is provided", async () => {
  const src = editWedge(
    await initManifold(),
    parse(await demoFile().arrayBuffer()),
    { kind: "wedge", diameter: 8, flat: false, reverse: false },
  );
  const mask = weights(src);
  const base = deform(src, mask, zero, 1);
  const scaled = deform(src, mask, zero, 1.5);
  expect(scaled.dimensions[0]).toBeCloseTo(base.dimensions[0]! * 1.5);
  expect(scaled.dimensions[1]).toBeCloseTo(base.dimensions[1]! * 1.5);
  expect(scaled.dimensions[2]).toBeCloseTo(base.dimensions[2]! * 1.5);
  expect(scaled.positions[0]).toBeCloseTo(base.positions[0]! * 1.5);
  expect(scaled.positions[1]).toBeCloseTo(base.positions[1]! * 1.5);
  expect(scaled.positions[2]).toBeCloseTo(base.positions[2]! * 1.5);
});
