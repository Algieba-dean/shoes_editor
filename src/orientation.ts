// Only rotate around Z. A scan lying on its side needs the user's correction.
export function orient(v: Float32Array) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity,
    z0 = Infinity;
  for (let i = 0; i < v.length; i += 3) {
    x0 = Math.min(x0, v[i]!);
    x1 = Math.max(x1, v[i]!);
    y0 = Math.min(y0, v[i + 1]!);
    y1 = Math.max(y1, v[i + 1]!);
    z0 = Math.min(z0, v[i + 2]!);
  }
  const axis = y1 - y0 > x1 - x0 ? "Y" : "X";
  if (axis === "Y")
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i]!;
      v[i] = v[i + 1]!;
      v[i + 1] = -x;
    }
  const min = axis === "Y" ? y0 : x0,
    L = axis === "Y" ? y1 - y0 : x1 - x0;
  function section(from: number, to: number) {
    let hi = 0,
      lo = Infinity,
      left = Infinity,
      right = -Infinity,
      n = 0;
    for (let i = 0; i < v.length; i += 3) {
      const u = (v[i]! - min) / L;
      if (u < from || u > to) continue;
      n++;
      hi = Math.max(hi, v[i + 2]! - z0);
      lo = Math.min(lo, v[i + 2]! - z0);
      left = Math.min(left, v[i + 1]!);
      right = Math.max(right, v[i + 1]!);
    }
    return { hi: hi / L, lo: lo / L, width: (right - left) / L, n };
  }
  const a = section(0, 0.2),
    b = section(0.8, 1),
    c = section(0.21, 0.39),
    d = section(0.61, 0.79);
  const ends = b.hi - a.hi,
    ball = c.width - d.width,
    contact = d.lo - c.lo;
  const score = ends + 0.55 * ball + 0.25 * contact;
  const uncertain =
    ![a, b, c, d].every((t) => t.n > 5) ||
    !Number.isFinite(score) ||
    Math.abs(score) < 0.085 ||
    Math.min(a.lo, b.lo) > 0.07 ||
    Math.max(a.lo, b.lo) > 0.15 ||
    ends * ball < -0.03;
  return {
    axis,
    reverse: Number.isFinite(score) ? score > 0 : ends > 0,
    uncertain,
  };
}
