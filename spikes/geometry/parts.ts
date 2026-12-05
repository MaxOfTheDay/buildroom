/**
 * A small catalogue of realistic polymer PBF parts, built with manifold-3d.
 * Used as test fixtures for the geometry, nesting and viewport spikes.
 * Dimensions in mm. `segments` controls tessellation (higher = more triangles).
 */
import Module from 'manifold-3d';
import type { Mesh } from '../../src/geometry/mesh';

export interface PartDef {
  id: string;
  quantity: number;
  mesh: Mesh;
  volume: number; // mm³
}

type Wasm = Awaited<ReturnType<typeof Module>>;
let wasm: Wasm | undefined;

export async function manifoldModule(): Promise<Wasm> {
  if (!wasm) {
    wasm = await Module();
    wasm.setup();
  }
  return wasm;
}

export async function buildCatalogue(segments = 48, refineLength = 0): Promise<PartDef[]> {
  const { Manifold } = await manifoldModule();
  const cyl = (h: number, r: number) => Manifold.cylinder(h, r, r, segments);
  const box = (x: number, y: number, z: number) => Manifold.cube([x, y, z]);

  const defs: Record<string, [number, () => InstanceType<typeof Manifold>]> = {
    // small U-shaped clip
    Clip_A: [24, () => box(30, 12, 10).subtract(box(26, 12, 8).translate([2, 0, 2]))],
    // flat lever with two pivot holes
    Lever_arm: [12, () => Manifold.hull([cyl(8, 7), cyl(8, 7).translate([80, 0, 0])])
      .subtract(cyl(8, 3)).subtract(cyl(8, 3).translate([80, 0, 0]))],
    // L bracket with mounting holes
    Bracket_L_v3: [16, () => box(82, 41, 4).add(box(82, 4, 18))
      .subtract(cyl(4, 3).translate([15, 25, 0])).subtract(cyl(4, 3).translate([67, 25, 0]))],
    // hollow housing, open at the bottom
    Housing_top: [6, () => box(120, 80, 40).subtract(box(115, 75, 37.5).translate([2.5, 2.5, 0]))
      .subtract(cyl(5, 8).translate([60, 40, 37]))],
    // ribbed cover plate
    Cover_plate: [10, () => {
      let m = box(100, 70, 3);
      for (let i = 0; i < 4; i++) m = m.add(box(2, 70, 8).translate([15 + i * 23, 0, 0]));
      return m;
    }],
    // knob with bore
    Knob: [30, () => cyl(20, 15).add(cyl(6, 18)).subtract(cyl(20, 3))],
    // ring / bushing
    Bushing: [40, () => cyl(12, 12).subtract(cyl(12, 8))],
    // elbow duct: two tubes joined
    Duct_elbow: [8, () => {
      const tube = (l: number) => cyl(l, 14).subtract(cyl(l, 11.5));
      return tube(70).add(tube(60).rotate([0, 90, 0]).translate([0, 0, 70 - 14]))
        .subtract(cyl(60, 11.5).rotate([0, 90, 0]).translate([0, 0, 70 - 14]));
    }],
    // organic grip: dense sphere-based shape (triangle-heavy)
    Grip: [14, () => Manifold.sphere(18, segments * 2).scale([1, 0.7, 1.6])
      .subtract(cyl(60, 4).translate([0, 0, -30]))],
    // thin-walled cap (fails a 0.8 mm wall check on purpose)
    Thin_cap: [26, () => cyl(10, 15).subtract(cyl(9.4, 14.4).translate([0, 0, 0.6]))],
  };

  const out: PartDef[] = [];
  for (const [id, [quantity, make]] of Object.entries(defs)) {
    let m = make();
    if (refineLength > 0) m = m.refineToLength(refineLength);
    const mesh = m.getMesh();
    const positions = new Float32Array(mesh.vertProperties.length / mesh.numProp * 3);
    for (let v = 0, n = positions.length / 3; v < n; v++) {
      for (let k = 0; k < 3; k++) positions[v * 3 + k] = mesh.vertProperties[v * mesh.numProp + k];
    }
    out.push({ id, quantity, volume: m.volume(), mesh: { positions, indices: Uint32Array.from(mesh.triVerts) } });
  }
  return out;
}
