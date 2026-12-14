import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { extractCadMeshResult, disposeAll } from "./manifold-engine.js";
export type HeelEdit = {
  kind: "column" | "flare" | "wedge";
  flat: boolean;
  reverse: boolean;
  diameter: number;
  length?: number;
  toe?: number;
  ball?: number;
  rise?: number;
  side?: "left" | "right";
};
export function editWedge(
  w: ManifoldToplevel,
  vertices: Float32Array,
  opts: HeelEdit,
) {
  if (
    !vertices.length ||
    vertices.length % 9 ||
    vertices.length > 9000000 ||
    !vertices.every(Number.isFinite)
  )
    throw Error("请导入不超过 100 万面的单只 STL");
  if (!(opts.diameter >= 6 && opts.diameter <= 17))
    throw Error("跟底宽度比例超出范围");
  const { toe = 0, ball = 0, rise = 1.5 } = opts;
  if (
    !["column", "flare", "wedge"].includes(opts.kind) ||
    typeof opts.flat !== "boolean" ||
    typeof opts.reverse !== "boolean" ||
    ![toe, ball, rise, opts.diameter].every(Number.isFinite) ||
    rise < 0 ||
    rise > 5 ||
    Math.abs(ball) > 3 ||
    toe < 0 ||
    toe > 8
  )
    throw Error("改款参数超出范围");
  const owned: Manifold[] = [];
  function keep(m: Manifold) {
    owned.push(m);
    return m;
  }
  try {
    const mesh = new w.Mesh({
      numProp: 3,
      vertProperties: vertices,
      triVerts: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i),
    });
    mesh.merge();
    const raw = keep(new w.Manifold(mesh));
    if (raw.status() !== "NoError" || raw.volume() <= 0)
      throw Error("网格未闭合或法向异常，请先修复 STL");
    const parts = raw.decompose();
    owned.push(...parts);
    if (parts.length !== 1) throw Error("请先拆分成单只连通的鞋模");
    const { min: a, max: b } = raw.boundingBox(),
      L = b[0] - a[0],
      W = b[1] - a[1],
      H = b[2] - a[2];
    if (!(L > W && W > L * 0.2 && W < L * 0.6 && H > 0 && H < L * 1.4))
      throw Error("请将单只鞋底放平，鞋长沿 X 轴");
    const M = w.Manifold;
    const shifted = keep(raw.translate([-a[0], -(a[1] + b[1]) / 2, -a[2]]));
    const src = opts.reverse
      ? keep(keep(shifted.rotate([0, 0, 180])).translate([L, 0, 0]))
      : shifted;
    // Trace the exit of the first solid interval above the sole.
    const flat = opts.flat;
    const target = opts.length ?? (flat ? 33 : L);
    if (
      !Number.isFinite(target) ||
      target < 15 ||
      target > 350 ||
      Math.abs(ball) > ((W * target) / L) * 0.35
    )
      throw Error("请检查模型长度或前掌调整量");
    const floor: number[] = [];
    const needsProfile = flat || opts.kind !== "wedge";
    if (needsProfile) {
      for (let i = 0; i <= 100; i++) {
        const x = L * Math.max(0.07, Math.min(0.82, i / 100));
        const hits = src.rayCast([x, 0, -1], [x, 0, H + 1]);
        const z = hits[1]?.position[2];
        if (!z || z < L * 0.005 || hits[0]!.position[2] > 0.09 * L)
          throw Error("未识别连续坡跟，请检查鞋头方向或更换鞋模");
        floor.push(z / L);
      }
      if (
        floor[12]! < 0.25 ||
        floor[70]! > 0.15 ||
        floor.some((v, i) => i > 0 && Math.abs(v - floor[i - 1]!) > 0.08)
      )
        throw Error("内底曲线不适用，请检查鞋头朝向和坡跟结构");
    }
    const at = (u: number) => {
      const p = Math.max(0, Math.min(99.99, u * 100)),
        i = Math.floor(p);
      return floor[i]! + (floor[i + 1]! - floor[i]!) * (p - i);
    };
    const ease = (u: number) => {
      const t = Math.max(0, Math.min(1, u));
      return t * t * (3 - 2 * t);
    };
    const length = flat ? 33 : L;
    const platform = (u: number) => 4.2 + rise * (1 - ease((u - 0.12) / 0.5));
    const warped = flat
      ? keep(
          src.warp((p) => {
            const u = p[0] / L,
              base = at(u) * L;
            const above = p[2] - base;
            p[0] = u * length;
            p[1] *= 12.7 / W;
            p[2] =
              platform(u) * (1 + Math.min(0, above) / base) +
              (Math.max(0, above) * (26 + 25 * ease((u - 0.48) / 0.24))) / L;
          }),
        )
      : src;
    // Plane off the domed contact patch, keeping the toe spring.
    const body = flat
      ? keep(
          keep(warped.translate([0, 0, -0.38])).intersect(
            keep(M.cube([100, 100, 100], true).translate([0, 0, 50])),
          ),
        )
      : src;
    const curve: [number, number][] = [];
    for (let i = 0; needsProfile && i <= 65; i++) {
      const u = i / 100;
      const z = flat
        ? (platform(u) - 2.28) * (1 - ease((u - 0.27) / 0.33))
        : Math.max(0, (at(u) - 0.095) * L);
      curve.push([u * length, z]);
    }
    let result = body;
    if (opts.kind !== "wedge") {
      const cut = keep(
        keep(
          keep(
            M.extrude(
              [
                [-1, -1],
                [length * 0.66, -1],
                ...curve.reverse(),
                [-1, curve.at(-1)![1]],
              ],
              2 * length,
            ),
          ).rotate([90, 0, 0]),
        ).translate([0, length, 0]),
      );
      const shell = keep(body.subtract(cut));
      const r = (length * opts.diameter) / 200;
      const height = flat ? rise + 2.2 : at(0.13) * L;
      const center: [number, number, number] = [
        0.132 * length,
        -0.09 * (flat ? 12.7 : W),
        0,
      ];
      const heel = keep(
        keep(keep(M.cylinder(height, r, r, 48)).refine(12)).warp((p) => {
          const t = p[2] / height;
          const radius =
            opts.kind === "flare"
              ? r * (1 - 0.4 * Math.sin(Math.PI * t)) +
                (length * 0.098 - r) * t * t
              : r;
          p[0] *= radius / r;
          p[1] *= radius / r;
        }),
      );
      const placed = keep(heel.translate(center));
      // Retain the original footbed as a hard upper limit for the heel.
      const under = keep(
        placed.intersect(keep(cut.translate([0, 0, length * 0.009]))),
      );
      result = keep(shell.add(under));
    }
    const scale = target / length;
    const shaped = keep(
      result.warp((p) => {
        const u = p[0] / length;
        const local = ease((u - 0.37) / 0.22) * (1 - ease((u - 0.75) / 0.2));
        p[0] = p[0] * scale + toe * ease((u - 0.78) / 0.22);
        p[1] *= scale + (ball * local) / (flat ? 12.7 : W);
        p[2] *= scale;
      }),
    );
    const oriented =
      opts.side === "right" ? keep(shaped.mirror([0, 1, 0])) : shaped;
    const clean = needsProfile
      ? keep(oriented.simplify(0.00013 * target))
      : oriented;
    const solids = clean.decompose();
    owned.push(...solids);
    if (
      clean.status() !== "NoError" ||
      solids.length !== 1 ||
      clean.genus() !== raw.genus() ||
      clean.volume() <= 0
    )
      throw Error(
        `换跟产生断开或穿孔，请调整跟宽 (${solids.length}, ${clean.genus()})`,
      );
    // Walk along the centre of the shoe. Across a heel gap the isolated
    // heel may give two extra hits. Follow the nearest continuous insole.
    const underside: number[] = [];
    const bounds = clean.boundingBox();
    let previous = NaN;
    const bed = Array.from({ length: 101 }, (_, i) => {
      const x =
        bounds.min[0] +
        (bounds.max[0] - bounds.min[0]) *
          Math.max(0.12, Math.min(0.83, (100 - i) / 100));
      const hits = clean.rayCast([x, 0, bounds.max[2] + 1], [x, 0, -1]);
      underside.push(hits.at(-1)?.position[2] ?? NaN);
      const options = hits
        .filter((_, k) => k % 2 === 0)
        .map((hit) => hit.position[2]);
      const best = options.reduce(
        (a, b) => (Math.abs(b - previous) < Math.abs(a - previous) ? b : a),
        options.at(-1) ?? (Number.isFinite(previous) ? previous : 0),
      );
      previous = best;
      return best;
    }).reverse();
    underside.reverse();
    const span = bounds.max[0] - bounds.min[0];
    const ground = underside.map(
      (z) => Number.isFinite(z) && z - bounds.min[2] < 0.045 * span,
    );
    const separated =
      ground.slice(10, 24).some(Boolean) &&
      ground.slice(25, 51).filter((a) => !a).length > 9;
    const heelType = separated
      ? "separate"
      : bed[15]! - bed[70]! > 0.16 * span
        ? "wedge"
        : "low";
    return {
      bed,
      heelType,
      source: [L, W, H],
      drop: needsProfile ? (floor[12]! - floor[70]!) * L : null,
      mesh: extractCadMeshResult(
        clean,
        "Remix-" + opts.kind,
        opts.side ?? "left",
        "template_estimated",
      ),
    };
  } finally {
    disposeAll(owned);
  }
}
