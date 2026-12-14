// Original pump. The two surfaces run from the outsole over the topline to the footbed.
import { CatmullRomCurve3, Vector3 } from "three";
const ease = (t: number) => {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
};
export function demoFile() {
  const profile = new CatmullRomCurve3(
    [
      [0, 0],
      [2, 7],
      [8, 10.6],
      [18, 11.2],
      [32, 10.3],
      [46, 11.7],
      [59, 14],
      [69, 13.6],
      [80, 10.5],
      [91, 4],
      [94, 0],
    ].map(([x, y]) => new Vector3(x, y, 0)),
    false,
    "catmullrom",
    0.45,
  );
  const half = 100,
    n = half * 2;
  type Point = [number, number, number];
  const coords: Point[][] = [];
  const tri: number[] = [];
  const bed = (x: number) =>
    3.9 + 33 * (1 - ease((x - 14) / 46)) + 2.1 * ease((x - 72) / 22);
  function ring(t: number, inside = false, base = false) {
    const points: Point[] = [];
    for (let j = 0; j < n; j++) {
      const p = profile.getPoint(Math.min(j, n - j) / half),
        u = p.x / 94;
      const xn =
        p.x - 24 * Math.pow(u, 3.4) * (1 - Math.cos((t * Math.PI) / 2));
      const x =
        xn +
        (inside ? 1 : 0) * (1 - 2 * u) * 1.85 +
        Math.pow(t, 2) * (0.9 - 1.8 * u);
      const y =
        (j < half ? -1 : 1) *
        p.y *
        (1 - (inside ? 0.145 : 0) + 0.06 * Math.sin(t * Math.PI) - 0.055 * t);
      const h =
        4 + 15 * (1 - ease((u - 0.03) / 0.29)) + 10 * ease((u - 0.48) / 0.32);
      const z = base
        ? 0
        : bed(x) -
          (inside ? 0 : 2.6) * (1 - t) +
          h * Math.sin((t * Math.PI) / 2);
      points.push([x, y, z]);
    }
    coords.push(points);
  }
  ring(0, false, true);
  for (let j = 0; j <= 18; j++) ring(j / 18);
  for (let j = 18; j >= 0; j--) ring(j / 18, true);
  const push = (a: Point, b: Point, c: Point) => tri.push(...a, ...b, ...c);
  for (let i = 1; i < coords.length; i++)
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n,
        a = coords[i - 1]!,
        b = coords[i]!;
      push(a[j]!, a[k]!, b[k]!);
      push(a[j]!, b[k]!, b[j]!);
    }
  for (const row of [coords[0]!, coords.at(-1)!]) {
    for (let j = 1; j <= half; j++) {
      const a = row[j - 1]!,
        b = row[j]!,
        c = row[n - j]!,
        d = row[(n - j + 1) % n]!;
      const face = (x: Point, y: Point, z: Point) =>
        row === coords[0] ? push(z, y, x) : push(x, y, z);
      if (j !== half) face(a, b, c);
      if (j !== 1) face(a, c, d);
    }
  }
  const buf = new ArrayBuffer(84 + (50 * tri.length) / 9),
    dv = new DataView(buf);
  dv.setUint32(80, tri.length / 9, true);
  tri.forEach((v, i) =>
    dv.setFloat32(96 + 50 * Math.floor(i / 9) + 4 * (i % 9), v, true),
  );
  return new File([buf], "Camellia.stl");
}
