export type MeshBuffers = { positions: Float32Array; normals: Float32Array; uvs: Float32Array; tiles: Float32Array; colors: Float32Array; ao: Float32Array; indices: Uint32Array };
const palette = [0, 0xc9c295, 0x6f5a8d, 0xa09c77, 0x675c76];
const atlasTiles = [0, 5, 3, 1, 2];
export function greedyMesh(sample: (x: number, y: number, z: number) => number, origin: [number, number, number], dims: [number, number, number]): MeshBuffers {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], tiles: number[] = [], colors: number[] = [], ao: number[] = [], indices: number[] = [];
  const x = [0, 0, 0];
  const neighbors = [0, 0, 0];
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3, mask = new Int16Array(dims[u] * dims[v]);
    for (x[d] = -1; x[d] < dims[d]; x[d]++) {
      let n = 0;
      for (x[v] = 0; x[v] < dims[v]; x[v]++) for (x[u] = 0; x[u] < dims[u]; x[u]++) {
        const a = sample(x[0] + origin[0], x[1] + origin[1], x[2] + origin[2]); x[d]++;
        const b = sample(x[0] + origin[0], x[1] + origin[1], x[2] + origin[2]); x[d]--;
        mask[n++] = a && !b && x[d] >= 0 ? a : b && !a && x[d] < dims[d] - 1 ? -b : 0;
      }
      n = 0;
      for (let j = 0; j < dims[v]; j++) for (let i = 0; i < dims[u];) {
        const material = mask[n]; if (!material) { i++; n++; continue; }
        let w = 1; while (i + w < dims[u] && mask[n + w] === material) w++;
        let h = 1, stop = false;
        while (j + h < dims[v] && !stop) { for (let k = 0; k < w; k++) if (mask[n + k + h * dims[u]] !== material) { stop = true; break; } if (!stop) h++; }
        const p = [...x]; p[d]++; p[u] = i; p[v] = j;
        const du = [0, 0, 0], dv = [0, 0, 0]; du[u] = w; dv[v] = h;
        const first = positions.length / 3, color = palette[Math.abs(material)], normal = [0, 0, 0]; normal[d] = material > 0 ? 1 : -1;
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          const point = p.map((value, axis) => value + origin[axis] + a * du[axis] + b * dv[axis]);
          positions.push(point[0] - .5, point[1] * .65 - .895, point[2] - .5); normals.push(...normal); uvs.push(a * w, b * h); tiles.push(atlasTiles[Math.abs(material)]);
          // Adjacent voxels just outside the face darken a corner once in
          // the worker. Sampling across chunk boundaries keeps seams even.
          neighbors[d] = point[d] - (material < 0 ? 1 : 0);
          neighbors[u] = point[u] - a;
          neighbors[v] = point[v] - b;
          const sideU = a ? 1 : -1, sideV = b ? 1 : -1;
          neighbors[u] += sideU;
          const firstSide = Number(!!sample(neighbors[0], neighbors[1], neighbors[2]));
          neighbors[v] += sideV;
          const corner = Number(!!sample(neighbors[0], neighbors[1], neighbors[2]));
          neighbors[u] -= sideU;
          const secondSide = Number(!!sample(neighbors[0], neighbors[1], neighbors[2]));
          ao.push(1 - .12 * (firstSide && secondSide ? 3 : firstSide + secondSide + corner));
          // Three.js vertex colors are linear, not display-space RGB.
          for (const shift of [16, 8, 0]) { const channel = (color >> shift & 255) / 255; colors.push(channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4); }
        }
        if (material > 0) indices.push(first, first + 1, first + 2, first, first + 2, first + 3); else indices.push(first, first + 3, first + 2, first, first + 2, first + 1);
        for (let y = 0; y < h; y++) for (let k = 0; k < w; k++) mask[n + k + y * dims[u]] = 0;
        i += w; n += w;
      }
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), tiles: new Float32Array(tiles), colors: new Float32Array(colors), ao: new Float32Array(ao), indices: new Uint32Array(indices) };
}
