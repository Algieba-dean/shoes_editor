import type { editWedge } from "./cad/index.js";
export type Source = ReturnType<typeof editWedge>;
export const labels = {
  length: "鞋长",
  width: "脚面宽",
  instep: "脚背高",
  counter: "后帮高",
  cup: "后帮宽",
};
export type Key = keyof typeof labels;
export type Fit = Record<Key, number>;
export const zero: Fit = { length: 0, width: 0, instep: 0, counter: 0, cup: 0 };
export const keys = Object.keys(labels) as Key[];
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
// Smooth only the reference profiles, never the surface or its ornamentation.
// Interpolate between stations so adjacent vertices share a continuous field.
function profile(values: ArrayLike<number>) {
  const line = Array.from({ length: 101 }, (_, i) => {
    let total = 0,
      sum = 0;
    for (let j = Math.max(0, i - 14); j <= Math.min(100, i + 14); j++) {
      if (!Number.isFinite(values[j])) continue;
      const weight = (1 - ((i - j) / 15) ** 2) ** 3;
      total += weight;
      sum += weight * values[j]!;
    }
    return total ? sum / total : 0;
  });
  return (u: number) => {
    const f = Math.max(0, Math.min(100, 100 * u)),
      j = Math.min(99, Math.floor(f));
    return line[j]! + (f - j) * (line[j + 1]! - line[j]!);
  };
}
export function weights(src: Source) {
  const { mesh, bed } = src,
    p = mesh.positions,
    box = mesh.stats.boundsMm;
  const L = box.max[0] - box.min[0],
    W = box.max[1] - box.min[1];
  const roof = new Float32Array(101).fill(-Infinity);
  const left = new Float32Array(101).fill(Infinity),
    right = new Float32Array(101).fill(-Infinity);
  for (let i = 0; i < p.length; i += 3) {
    const j = Math.round((100 * (p[i]! - box.min[0])) / L);
    roof[j] = Math.max(roof[j]!, p[i + 2]!);
    left[j] = Math.min(left[j]!, p[i + 1]!);
    right[j] = Math.max(right[j]!, p[i + 1]!);
  }
  const floor = profile(bed),
    top = profile(roof),
    lo = profile(left),
    hi = profile(right);
  const mask = new Float32Array((4 * p.length) / 3),
    travel = new Float32Array(p.length / 3),
    spread = new Float32Array(p.length / 3);
  for (let i = 0, k = 0; i < p.length; i += 3, k += 4) {
    const u = (p[i]! - box.min[0]) / L,
      z = p[i + 2]!,
      anchor = floor(u);
    const rise = z - anchor,
      h = Math.max(0.17 * L, 0.91 * (top(u) - anchor));
    const high = smooth(rise / h),
      back = 1 - smooth((u - 0.14) / 0.29);
    // Translate the toe as one piece. Keep the rear support stationary.
    travel[i / 3] = smooth((u - 0.22) / 0.53);
    // Move both walls almost rigidly at the sides and blend across the middle.
    const a = lo(u),
      b = hi(u);
    const t = Math.max(
      -1,
      Math.min(
        1,
        (p[i + 1]! - (a + b) / 2) / Math.max(0.26 * W, 0.38 * (b - a)),
      ),
    );
    spread[i / 3] = 0.5 * t * (1.5 - 0.5 * t * t);
    const ground = smooth(
      Math.min((z - box.min[2]) / L - 0.015, rise / L + 0.065) / 0.125,
    );
    mask[k] =
      ground * smooth((u - 0.3) / 0.28) * (1 - smooth((u - 0.75) / 0.24));
    mask[k + 1] =
      high * smooth((u - 0.23) / 0.28) * (1 - smooth((u - 0.72) / 0.23));
    mask[k + 2] = back * high;
    mask[k + 3] = back * smooth(rise / (L * 0.16));
  }
  return { L, W, mask, travel, spread };
}
export type Weights = ReturnType<typeof weights>;
export function limits(k: Key, w: Weights) {
  const f =
    k === "length" ? 0.18 : k === "cup" ? 0.025 : k === "width" ? 0.055 : 0.042;
  return Math.max(0.1, Math.floor(w.L * f * 10) / 10);
}
export function deform(src: Source, w: Weights, a: Fit, scale = 1) {
  const p = src.mesh.positions,
    out = p.slice();
  let lo = Infinity,
    hi = -Infinity,
    top = 0;
  for (let i = 0, k = 0; i < p.length; i += 3, k += 4) {
    out[i] = p[i]! + a.length * w.travel[i / 3]!;
    out[i + 1] =
      p[i + 1]! +
      w.spread[i / 3]! * (a.width * w.mask[k]! + a.cup * w.mask[k + 3]!);
    out[i + 2] =
      p[i + 2]! + a.instep * w.mask[k + 1]! + a.counter * w.mask[k + 2]!;
    lo = Math.min(lo, out[i + 1]!);
    hi = Math.max(hi, out[i + 1]!);
    top = Math.max(top, out[i + 2]!);
  }
  if (scale !== 1) {
    for (let i = 0; i < out.length; i++) out[i] = out[i]! * scale;
  }
  return {
    positions: out,
    dimensions: [
      (w.L + a.length) * scale,
      (hi - lo) * scale,
      (top - src.mesh.stats.boundsMm.min[2]) * scale,
    ],
  };
}
