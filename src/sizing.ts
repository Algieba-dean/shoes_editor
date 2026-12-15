import type { Source } from "./fit";
export type Plan = {
  axes: number[];
  cuts?: number[];
  targets: Record<string, number>;
  inside: boolean;
};
export const blank: Plan = { axes: [1, 1, 1], targets: {}, inside: false };
export type Point = [number, number, number];
export type Gauge = { a: Point; b: Point; value: number };
const clamp = (t: number) => Math.max(0, Math.min(1, t));
function smooth(t: number) {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}
function sample(x: number, xs: number[], ys: number[]) {
  let j = 1;
  while (j < xs.length - 1 && x > xs[j]!) j++;
  return (
    ys[j - 1]! +
    (ys[j]! - ys[j - 1]!) * smooth((x - xs[j - 1]!) / (xs[j]! - xs[j - 1]!))
  );
}
export function detect(src: Source) {
  const b = src.bed,
    L = src.mesh.stats.boundsMm.max[0] - src.mesh.stats.boundsMm.min[0];
  const slope = (i: number) => Math.abs(b[i - 4]! - b[i + 4]!) / L;
  const active = Array.from({ length: 55 }, (_, i) => i + 17).filter(
    (i) => slope(i) > 0.032,
  );
  return active.length < 5
    ? [0.29, 0.59]
    : [
        Math.min(0.38, Math.max(0.21, active[0]! / 100)),
        Math.min(0.71, Math.max(0.49, active.at(-1)! / 100)),
      ];
}
// Intersect the triangles with a longitudinal station, then intersect the
// resulting segments with a horizontal or vertical measurement ray.
function section(p: Float32Array, idx: Uint32Array, x: number) {
  const yz: number[][] = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i]!,
      b = 3 * idx[i + 1]!,
      c = 3 * idx[i + 2]!;
    if (p[a]! < x === p[b]! < x && p[a]! < x === p[c]! < x) continue;
    for (const [m, n] of [
      [a, b],
      [b, c],
      [c, a],
    ] as [number, number][]) {
      if (p[m]! < x === p[n]! < x) continue;
      const t = (x - p[m]!) / (p[n]! - p[m]!);
      yz.push([
        p[m + 1]! + (p[n + 1]! - p[m + 1]!) * t,
        p[m + 2]! + (p[n + 2]! - p[m + 2]!) * t,
      ]);
    }
  }
  function ray(at: number, d = 1) {
    const hits: number[] = [];
    for (let i = 0; i < yz.length; i += 2) {
      const a = yz[i]!,
        b = yz[i + 1]!;
      if (a[d]! < at === b[d]! < at) continue;
      hits.push(
        a[1 - d]! + ((b[1 - d]! - a[1 - d]!) * (at - a[d]!)) / (b[d]! - a[d]!),
      );
    }
    return hits
      .sort((a, b) => a - b)
      .filter((v, i, l) => !i || v - l[i - 1]! > 0.00001);
  }
  return { ray, top: yz.reduce((h, a) => Math.max(h, a[1]!), 0) };
}
export function size(
  src: Source,
  base: Float32Array,
  plan: Plan,
  scale: number,
) {
  const cuts = plan.cuts ?? detect(src),
    a = cuts[0]!,
    b = cuts[1]!,
    t = plan.targets;
  const [sx = 1, sy = 1, sz = 1] = plan.axes;
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < base.length; i += 3) {
    min = Math.min(min, base[i]!);
    max = Math.max(max, base[i]!);
  }
  const L = max - min,
    U = [0, a, b, 1],
    stations = [Math.max(0.125, a * 0.58), (a + b) / 2, b + (1 - b) * 0.34];
  const X = [0];
  for (let j = 0; j < 3; j++)
    X.push(X[j]! + (t["l" + j] ?? (U[j + 1]! - U[j]!) * L * sx));
  const total = X[3]!;
  // Shared boundary derivative keeps length changes monotone and C1.
  const rate = U.slice(1).map((v, j) => (X[j + 1]! - X[j]!) / (v - U[j]!));
  const slopes = [
    rate[0]!,
    Math.min(rate[0]!, rate[1]!),
    Math.min(rate[1]!, rate[2]!),
    rate[2]!,
  ];
  function map(u: number) {
    const j = u < a ? 0 : u < b ? 1 : 2,
      d = U[j + 1]! - U[j]!,
      f = (u - U[j]!) / d;
    return (
      X[j]! +
      d *
        (rate[j]! * smooth(f) +
          f * (1 - f) * ((1 - f) * slopes[j]! - f * slopes[j + 1]!))
    );
  }
  const xs = stations.map(map);
  const bed = (u: number) => {
    const k = clamp(u) * 100,
      i = Math.min(99, Math.floor(k));
    return (
      (src.bed[i]! + (src.bed[i + 1]! - src.bed[i]!) * (k - i)) * scale * sz
    );
  };
  const guessHeel = bed(stations[0]!);
  const ref =
    section(base, src.mesh.indices, min + stations[0]! * L)
      .ray(0, 0)
      .filter((_, i) => i % 2 === 1)
      .map((v) => v * sz)
      .sort((v, w) => Math.abs(v - guessHeel) - Math.abs(w - guessHeel))[0] ??
    guessHeel;
  const lift = (t.rise ?? ref) - ref;
  const anchor = (u: number) => bed(u) + lift * (1 - smooth((u - a) / (b - a)));
  const p = base.slice();
  for (let i = 0; i < p.length; i += 3) {
    const u = (base[i]! - min) / L,
      z = base[i + 2]! * sz;
    p[i] = !t.l0 && !t.l1 && !t.l2 ? (base[i]! - min) * sx : map(u);
    p[i + 1] = base[i + 1]! * sy;
    p[i + 2] =
      z +
      lift *
        (1 - smooth((u - a) / (b - a))) *
        clamp(z / Math.max(0.001, bed(u)));
  }
  function inspect(pos: Float32Array, idx: Uint32Array) {
    const g: Record<string, Gauge> = {};
    function line(k: string, a: Point, b: Point) {
      const value = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (Number.isFinite(value) && value > 0.001) g[k] = { a, b, value };
    }
    const centers: number[] = [],
      floors: number[] = [],
      heights: number[] = [];
    for (let j = 0; j < 3; j++) {
      const x = xs[j]!,
        s = section(pos, idx, x),
        guess = anchor(stations[j]!);
      const vertical = s.ray(0, 0);
      const floor =
        vertical
          .filter((_, i) => i % 2 === 1)
          .sort((v, w) => Math.abs(v - guess) - Math.abs(w - guess))[0] ??
        guess;
      const h = s.top - floor;
      const z = floor - 0.002 * L * sz,
        edges = s.ray(z);
      const center = edges.length ? (edges[0]! + edges.at(-1)!) / 2 : 0;
      centers.push(center);
      floors.push(floor);
      heights.push(Math.max(0.001, h));
      line("l" + j, [X[j]!, 0, floor], [X[j + 1]!, 0, floor]);
      if (!j && vertical.length) line("rise", [x, 0, 0], [x, 0, floor]);
      if (edges.length >= 2)
        line("w" + j, [x, edges[0]!, z], [x, edges.at(-1)!, z]);
      if (h < 0.01 * L * sz) continue;
      const level = floor + 0.55 * h,
        wall = s.ray(level);
      const left = plan.inside
          ? wall.filter((v) => v < center).at(-1)
          : wall[0],
        right = plan.inside ? wall.find((v) => v > center) : wall.at(-1);
      if (
        left != null &&
        right != null &&
        (!plan.inside ||
          (wall.length >= 4 && wall.filter((v) => v < center).length % 2 === 0))
      )
        line("u" + j, [x, left, level], [x, right, level]);
      const ceiling = plan.inside
        ? vertical.find((v) => v > floor + 0.001)
        : s.top;
      if (ceiling != null) line("h" + j, [x, 0, floor], [x, 0, ceiling]);
    }
    return { g, centers, floors, heights };
  }
  let m = inspect(p, src.mesh.indices);
  for (let iter = 0; iter < 5; iter++) {
    function diff(k: string) {
      const v = m.g[k]?.value;
      return v && t[k] != null ? t[k]! - v : 0;
    }
    const factors = (k: string) =>
      stations.map((_, j) => diff(k + j) / (m.g[k + j]?.value || 1));
    const low = factors("w"),
      up = factors("u"),
      high = factors("h");
    if (Math.max(...[...low, ...up, ...high].map(Math.abs)) < 0.0001) break;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]!,
        y = p[i + 1]!,
        z = p[i + 2]!,
        c = sample(x, xs, m.centers);
      const f = anchor((base[i]! - min) / L),
        r = (z - f) / sample(x, xs, m.heights);
      const mix = smooth(r / 0.55);
      p[i + 1] =
        y +
        (y - c) *
          ((1 - mix) *
            sample(x, xs, low) *
            smooth(1 + (z - f) / (0.08 * L * sz)) +
            mix * sample(x, xs, up));
      p[i + 2] = z + Math.max(0, z - f) * sample(x, xs, high);
    }
    m = inspect(p, src.mesh.indices);
  }
  let lo = Infinity,
    hi = -Infinity,
    top = 0;
  for (let i = 0; i < p.length; i += 3) {
    lo = Math.min(lo, p[i + 1]!);
    hi = Math.max(hi, p[i + 1]!);
    top = Math.max(top, p[i + 2]!);
  }
  const error = (g: Record<string, Gauge>) =>
    Math.max(
      0,
      ...Object.entries(t).map(([k, v]) =>
        Math.abs((g[k]?.value ?? Infinity) - v),
      ),
    );
  return {
    positions: p,
    dimensions: [total, hi - lo, top],
    gauges: m.g,
    cuts,
    error: error(m.g),
    inspect,
    errorOf: error,
  };
}
export function validPlan(p: Plan) {
  return (
    p &&
    typeof p.inside === "boolean" &&
    Array.isArray(p.axes) &&
    p.axes.length === 3 &&
    p.axes.every((x) => Number.isFinite(x) && x >= 0.02 && x <= 12) &&
    (!p.cuts ||
      (Array.isArray(p.cuts) &&
        p.cuts.length === 2 &&
        p.cuts.every(
          (v, i) =>
            Number.isFinite(v) &&
            v >= (i ? 0.45 : 0.15) &&
            v <= (i ? 0.8 : 0.4),
        ))) &&
    p.targets &&
    Object.entries(p.targets).every(
      ([k, v]) =>
        /^(rise|[wluh][012])$/.test(k) &&
        Number.isFinite(v) &&
        v > 0 &&
        v < 10000,
    )
  );
}
export function verify(bytes: Uint8Array, out: ReturnType<typeof size>) {
  if (bytes.length < 84) return "STL 文件不完整";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = view.getUint32(80, true);
  if (!n || bytes.length !== 84 + 50 * n) return "STL 面数不符";
  const p = new Float32Array(n * 9),
    idx = new Uint32Array(n * 3);
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 9; j++) {
      const v = view.getFloat32(96 + 50 * i + j * 4, true);
      if (!Number.isFinite(v)) return "模型坐标无效";
      p[i * 9 + j] = v;
      if (j % 3 === 0) {
        idx[i * 3 + j / 3] = i * 3 + j / 3;
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
    const k = 9 * i;
    const ax = p[k + 3]! - p[k]!,
      ay = p[k + 4]! - p[k + 1]!,
      az = p[k + 5]! - p[k + 2]!,
      bx = p[k + 6]! - p[k]!,
      by = p[k + 7]! - p[k + 1]!,
      bz = p[k + 8]! - p[k + 2]!;
    if (!Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx))
      return "检测到退化三角面，请减小调整量";
  }
  const err = Math.max(
    Math.abs(max - min - out.dimensions[0]!),
    out.errorOf(out.inspect(p, idx).g),
  );
  return err > 0.1 ? "导出回读偏差超过 0.1 mm，请调整分界或减小改动" : "";
}
