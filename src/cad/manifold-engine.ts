import Module, { type Manifold, type ManifoldToplevel } from "manifold-3d";
let cachedWasm: ManifoldToplevel | null = null;
let initPromise: Promise<ManifoldToplevel> | null = null;

/**
 * Initializes and caches the manifold-3d WASM module.
 * Works seamlessly in Node (tests / CLI) and Browser (pass optional wasmUrl from Vite `?url`).
 */
export async function initManifold(wasmUrl?: string): Promise<ManifoldToplevel> {
  if (cachedWasm) return cachedWasm;
  if (!initPromise) {
    initPromise = (async () => {
      const wasm = await Module(
        wasmUrl
          ? {
              locateFile: () => wasmUrl,
            }
          : undefined
      );
      wasm.setup();
      cachedWasm = wasm;
      return wasm;
    })();
  }
  return initPromise;
}

export function extractCadMeshResult(
  manifold: Manifold,
  name: string,
  footSide: "left" | "right",
  provenance: "template_estimated"
) {
  const status = manifold.status();
  const mesh = manifold.getMesh();
  const numProp = mesh.numProp;
  const numVerts = mesh.vertProperties.length / numProp;
  const positions = new Float32Array(numVerts * 3);

  for (let i = 0; i < numVerts; i++) {
    positions[i * 3 + 0] = mesh.vertProperties[i * numProp + 0]!;
    positions[i * 3 + 1] = mesh.vertProperties[i * numProp + 1]!;
    positions[i * 3 + 2] = mesh.vertProperties[i * numProp + 2]!;
  }

  const indices = new Uint32Array(mesh.triVerts);
  const normals = computeVertexNormals(positions, indices);
  const bbox = manifold.boundingBox();
  const volume = manifold.volume();
  const surfaceArea = manifold.surfaceArea();
  const genus = manifold.genus();

  const stats = {
    triangleCount: indices.length / 3,
    vertexCount: numVerts,
    volumeMm3: Math.round(volume * 100) / 100,
    surfaceAreaMm2: Math.round(surfaceArea * 100) / 100,
    isWatertightManifold: status === "NoError" && volume > 0 && indices.length >= 12,
    status,
    genus,
    boundsMm: {
      min: [bbox.min[0], bbox.min[1], bbox.min[2]] as const,
      max: [bbox.max[0], bbox.max[1], bbox.max[2]] as const,
    },
  };

  return {
    name,
    footSide,
    provenance,
    positions,
    normals,
    indices,
    stats,
  };
}

export function computeVertexNormals(
  positions: Float32Array,
  indices: Uint32Array
): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]!;
    const i1 = indices[t + 1]!;
    const i2 = indices[t + 2]!;
    const ax = positions[i0 * 3]!, ay = positions[i0 * 3 + 1]!, az = positions[i0 * 3 + 2]!;
    const bx = positions[i1 * 3]!, by = positions[i1 * 3 + 1]!, bz = positions[i1 * 3 + 2]!;
    const cx = positions[i2 * 3]!, cy = positions[i2 * 3 + 1]!, cz = positions[i2 * 3 + 2]!;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const idx of [i0, i1, i2]) {
      normals[idx * 3 + 0] = normals[idx * 3 + 0]! + nx;
      normals[idx * 3 + 1] = normals[idx * 3 + 1]! + ny;
      normals[idx * 3 + 2] = normals[idx * 3 + 2]! + nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    normals[i] = normals[i]! / len;
    normals[i + 1] = normals[i + 1]! / len;
    normals[i + 2] = normals[i + 2]! / len;
  }
  return normals;
}

/**
 * Helper to execute a Manifold operation with automatic disposal of intermediate manifolds.
 */
export function disposeAll(manifolds: readonly (Manifold | null | undefined)[]): void {
  for (const m of manifolds) {
    if (m) {
      try {
        m.delete();
      } catch {
        // already freed
      }
    }
  }
}
