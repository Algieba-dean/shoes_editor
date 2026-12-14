import type { extractCadMeshResult } from "./manifold-engine.js";
export { initManifold } from "./manifold-engine.js";
export { editWedge, type HeelEdit } from "./edit-wedge.js";

type CadMeshResult = ReturnType<typeof extractCadMeshResult>;

export function serializeBinaryStl(
  mesh: CadMeshResult,
  options: { headerNote?: string; shiftZToZero?: boolean } = {}
): Uint8Array {
  const triCount = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  const headerText = (
    options.headerNote ??
    `BJDHeels ${mesh.name} units=mm side=${mesh.footSide} prov=${mesh.provenance}`
  ).slice(0, 80);
  for (let i = 0; i < headerText.length; i++) {
    bytes[i] = headerText.charCodeAt(i) & 0x7f;
  }

  view.setUint32(80, triCount, true);

  const zShift = options.shiftZToZero ? -mesh.stats.boundsMm.min[2] : 0;
  const pos = mesh.positions;
  const idx = mesh.indices;

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3 + 0]! * 3;
    const i1 = idx[t * 3 + 1]! * 3;
    const i2 = idx[t * 3 + 2]! * 3;

    const ax = pos[i0]!, ay = pos[i0 + 1]!, az = pos[i0 + 2]! + zShift;
    const bx = pos[i1]!, by = pos[i1 + 1]!, bz = pos[i1 + 2]! + zShift;
    const cx = pos[i2]!, cy = pos[i2 + 1]!, cz = pos[i2 + 2]! + zShift;

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    view.setFloat32(offset + 0, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);

    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);

    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return bytes;
}
