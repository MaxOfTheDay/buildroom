/**
 * Christmas sample parts, built procedurally with manifold-3d. All shapes are original.
 * Millimetres, Z up. Kept coarse (≤ 64 segments) so each file stays small.
 */
import Module from 'manifold-3d';
import type { Mesh } from '../../src/geometry/mesh';

type Wasm = Awaited<ReturnType<typeof Module>>;
type M = InstanceType<Wasm['Manifold']>;
type CS = InstanceType<Wasm['CrossSection']>;
type Vec2 = [number, number];

let wasm: Wasm | undefined;
async function lib(): Promise<Wasm> {
  if (!wasm) { wasm = await Module(); wasm.setup(); }
  return wasm;
}

export function toMesh(m: M): Mesh {
  const g = m.getMesh();
  const positions = new Float32Array((g.vertProperties.length / g.numProp) * 3);
  for (let v = 0, n = positions.length / 3; v < n; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = g.vertProperties[v * g.numProp + k];
  return { positions, indices: Uint32Array.from(g.triVerts) };
}

const starOutline = (outer: number, inner: number, points = 5): Vec2[] =>
  Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = Math.PI / 2 + (i * Math.PI) / points;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

export async function shapes() {
  const { Manifold, CrossSection } = await lib();
  const SEG = 36;
  const cyl = (h: number, r1: number, r2 = r1, seg = SEG) => Manifold.cylinder(h, r1, r2, seg);
  /** Torus standing upright in the XZ plane (a hanging loop), centred at the origin. */
  const loop = (R: number, r: number) => CrossSection.circle(r, 16).translate([R, 0]).revolve(32).rotate([90, 0, 0]);
  /** Capsule between two points: hull of two spheres. */
  const capsule = (a: [number, number, number], b: [number, number, number], r: number, seg = 20) =>
    Manifold.hull([Manifold.sphere(r, seg).translate(a), Manifold.sphere(r, seg).translate(b)]);
  const rect = (x0: number, y0: number, x1: number, y1: number): CS => CrossSection.ofPolygons([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]);

  const bauble = (): M => Manifold.sphere(30, 36).translate([0, 0, 30])
    .add(cyl(8, 8).translate([0, 0, 56]))
    .add(loop(5, 1.6).translate([0, 0, 68]));

  const star = (): M => CrossSection.ofPolygons([starOutline(40, 17)]).extrude(6)
    .subtract(cyl(6, 2.2, 2.2, 24).translate([0, 26, 0]));

  const tree = (): M => {
    // each tier: a 3 mm vertical skirt under a cone, so the rim is not a knife edge
    const tier = (z: number, h: number, r: number, top: number) => cyl(3, r).add(cyl(h - 3, r, top).translate([0, 0, 3])).translate([0, 0, z]);
    let m = cyl(10, 7).add(tier(10, 28, 34, 10)).add(tier(30, 26, 27, 7)).add(tier(48, 24, 19, 3));
    // topper star, upright
    m = m.add(CrossSection.ofPolygons([starOutline(10, 4.2)]).extrude(4).translate([0, 0, -2]).rotate([90, 0, 0]).translate([0, 0, 75]));
    return m;
  };

  /** Six-armed flake, lying flat. `arm` is the width of the arms and branches. */
  const snowflake = (arm: number): CS => {
    const parts: CS[] = [CrossSection.circle(7, 6)];
    for (let k = 0; k < 6; k++) {
      const a = (k * 60);
      parts.push(rect(0, -arm / 2, 38, arm / 2).rotate(a));
      for (const [at, len] of [[16, 10], [27, 7]] as const) {
        parts.push(rect(0, -arm / 2, len, arm / 2).rotate(45).translate([at, 0]).rotate(a));
        parts.push(rect(0, -arm / 2, len, arm / 2).rotate(-45).translate([at, 0]).rotate(a));
      }
      parts.push(CrossSection.circle(arm * 1.4, 12).translate([38, 0]).rotate(a));
    }
    return CrossSection.union(parts);
  };

  /** Gingerbread outline (lying flat), feet on y = 0, centred on x = 0. Hands end in squares at x = ±hand. */
  const gingerOutline = (hand = 31): CS => CrossSection.union([
    CrossSection.circle(12, 40).translate([0, 62]),
    CrossSection.hull([CrossSection.circle(13, 40).translate([0, 40]), CrossSection.circle(15, 40).translate([0, 26])]),
    CrossSection.hull([CrossSection.circle(6, 24).translate([-6, 26]), CrossSection.circle(6, 24).translate([-14, 5])]),
    CrossSection.hull([CrossSection.circle(6, 24).translate([6, 26]), CrossSection.circle(6, 24).translate([14, 5])]),
    CrossSection.hull([CrossSection.circle(5, 24).translate([-8, 46]), CrossSection.circle(5, 24).translate([-24, 49])]),
    CrossSection.hull([CrossSection.circle(5, 24).translate([8, 46]), CrossSection.circle(5, 24).translate([24, 49])]),
    rect(-hand, 44, -24, 52), rect(24, 44, hand, 52),
  ]);
  const gingerbread = (): M => {
    let m = gingerOutline().extrude(6);
    for (const y of [24, 33, 42]) m = m.add(cyl(1.5, 2.2, 1.6, 20).translate([0, y, 5.5]));
    for (const x of [-4.5, 4.5]) m = m.add(cyl(1.5, 2, 1.5, 20).translate([x, 65, 5.5]));
    return m;
  };

  const bellProfile = (): CS => CrossSection.ofPolygons([([
    [0, 40], [6, 40], [10, 38], [13, 32], [15, 22], [18, 12], [23, 4], [26, 0],
    [24, 0], [21, 3], [16, 11], [13, 21], [11, 31], [8, 36], [4, 37.5], [0, 37.5],
  ] as Vec2[]).reverse()]);
  const bell = (): M => bellProfile().revolve(28)
    .add(Manifold.sphere(5, 16).translate([0, 0, 6]))
    .add(cyl(30, 1.4, 1.4, 16).translate([0, 0, 8]))   // clapper rod, joins the dome
    .add(loop(4, 1.4).translate([0, 0, 44]));

  const candyCane = (): M => {
    const r = 4.5, R = 13, len = 80;
    const pts: [number, number, number][] = [[0, 0, r], [0, len, r]];
    for (let i = 1; i <= 12; i++) { const a = (Math.PI * i) / 12; pts.push([R - R * Math.cos(a), len + R * Math.sin(a), r]); }
    pts.push([2 * R, len - 14, r]);
    let m: M | undefined;
    for (let i = 1; i < pts.length; i++) { const c = capsule(pts[i - 1], pts[i], r); m = m ? m.add(c) : c; }
    return m!;
  };

  /** S-shaped ornament hook from 2.4 mm wire, lying flat (about 16 × 42 mm). */
  const hook = (): M => {
    const r = 1.2, pts: [number, number, number][] = [];
    for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10) * 1.25; pts.push([6 - 6 * Math.cos(a), 30 + 6 * Math.sin(a), r]); }   // top loop
    pts.push([0, 30, r], [0, 8, r]);                                                                                                  // shank
    for (let i = 1; i <= 10; i++) { const a = Math.PI * (i / 10) * 1.25; pts.push([-8 + 8 * Math.cos(a), 8 - 8 * Math.sin(a), r]); } // bottom hook
    let m: M | undefined;
    for (let i = 1; i < pts.length; i++) { const c = capsule(pts[i - 1], pts[i], r, 12); m = m ? m.add(c) : c; }
    return m!;
  };

  /** Upright star with a hollow socket below that slides onto a tree top (socket 13 mm inside). */
  const starTopper = (): M => CrossSection.ofPolygons([starOutline(30, 13)]).extrude(8).translate([0, 0, -4]).rotate([90, 0, 0])
    .add(cyl(24, 9).translate([0, 0, -35]))
    .subtract(cyl(20, 6.5).translate([0, 0, -35.5]));

  /** Gift box (open top, ribbon on the sides) and a lid with a locating rim, both printed upright. */
  const giftBox = (): M => {
    let box = Manifold.cube([50, 50, 35], true).translate([0, 0, 17.5]).subtract(Manifold.cube([45, 45, 35], true).translate([0, 0, 20]));
    box = box.add(Manifold.cube([52, 8, 35], true).translate([0, 0, 17.5])).add(Manifold.cube([8, 52, 35], true).translate([0, 0, 17.5]))
      .subtract(Manifold.cube([45, 45, 35], true).translate([0, 0, 20]));
    return box;
  };
  const giftLid = (): M => Manifold.cube([53, 53, 3], true).translate([0, 0, 1.5])
    .add(Manifold.cube([44.4, 44.4, 5], true).translate([0, 0, 5.5]).subtract(Manifold.cube([40.4, 40.4, 5], true).translate([0, 0, 5.5])))
    .add(Manifold.cube([53, 8, 1], true).translate([0, 0, -0.5])).add(Manifold.cube([8, 53, 1], true).translate([0, 0, -0.5]));

  return {
    bauble, star, tree, gingerbread, bell, candyCane, hook, starTopper, giftBox, giftLid,
    snowflake: (arm = 3, thick = 3) => snowflake(arm).extrude(thick),
    /** Two gingerbread figures holding hands: separate shells whose hand corners share one vertical edge. */
    gingerbreadPair: (): Mesh[] => {
      // Left figure's right hand square ends at (31, 52); right figure's left hand square starts there.
      const left = gingerOutline().extrude(6);
      const right = gingerOutline().translate([62, 8]).extrude(6);
      return [toMesh(left), toMesh(right)];
    },
  };
}
