import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CarItemId } from "./items";

/*
 * A generic small hatchback, about 4 m long, built entirely in code.
 * +Z is the direction of travel, +Y is up and +X is the driver's left.
 */
export type LampId =
  | "positionFront" | "positionRear" | "low" | "high" | "fogFront" | "fogRear"
  | "indicatorLeft" | "indicatorRight" | "stop" | "reverse";

type Anchors = Partial<Record<CarItemId, THREE.Vector3>>;
export type Exterior = {
  group: THREE.Group;
  bonnet: THREE.Group;
  /** Everything under the bonnet; hidden while it is shut. */
  bay: THREE.Group;
  lamps: Record<LampId, { material: THREE.MeshStandardMaterial; halos: THREE.Sprite[] }>;
  /** 0 is in its tube, 1 is pulled out with the level marks showing. */
  pullDipstick: (share: number) => void;
  anchors: { engine: Anchors; front: Anchors; rear: Anchors };
};

const HALF_WIDTH = 0.88;
const HALF_LENGTH = 2.02;
const ROUNDNESS = 4.6;
const WHEEL_Z = 1.27;
const WHEEL_RADIUS = 0.315;
const ARCH_RADIUS = 0.375;
const COWL_Z = 0.94;
const PERIMETER = 10.9;
const DIPSTICK = { x: -0.19, y: 0.79, z: 1.68 };

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

/** Joins the still, unmarked parts that share a material, so that phones draw a few objects instead of hundreds. */
function mergeStill(root: THREE.Group) {
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  root.updateMatrixWorld(true);
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child.userData.items || child.material.map || child.material.transparent) return;
    byMaterial.set(child.material, [...(byMaterial.get(child.material) ?? []), child]);
  });
  const toRoot = root.matrixWorld.clone().invert();
  for (const [material, meshes] of byMaterial) {
    const parts = meshes.map((mesh) => {
      const part: THREE.BufferGeometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      part.deleteAttribute("uv");
      return part.applyMatrix4(toRoot.clone().multiply(mesh.matrixWorld));
    });
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!merged) continue;
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    root.add(new THREE.Mesh(merged, material));
  }
}

/** The car's outline seen from above, addressed by distance: 0 is the nose, 0.25 the left side, 0.5 the tail. */
const outline = (() => {
  const points: { x: number; z: number; at: number }[] = [];
  const steps = 16000;
  let length = 0;
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const power = 2 / ROUNDNESS;
    const x = HALF_WIDTH * Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** power;
    const z = HALF_LENGTH * Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** power;
    const last = points.at(-1);
    if (last) length += Math.hypot(x - last.x, z - last.z);
    points.push({ x, z, at: length });
  }
  return (u: number) => {
    const target = (((u % 1) + 1) % 1) * length;
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle].at > target) high = middle;
      else low = middle;
    }
    const share = (target - points[low].at) / Math.max(1e-9, points[high].at - points[low].at);
    return { x: lerp(points[low].x, points[high].x, share), z: lerp(points[low].z, points[high].z, share) };
  };
})();

const bottomAt = (z: number) => {
  const distance = Math.min(Math.abs(z - WHEEL_Z), Math.abs(z + WHEEL_Z));
  return distance < ARCH_RADIUS
    ? Math.max(0.22, WHEEL_RADIUS + Math.sqrt(ARCH_RADIUS ** 2 - distance ** 2))
    : 0.22;
};
const shoulderAt = (z: number) =>
  z > 0.9 ? lerp(0.93, 0.76, smooth(z, 0.9, 2.05)) : lerp(0.98, 0.93, smooth(z, -1.6, 0.9));

/** A point on the painted lower body. v runs from the sill (0) to the shoulder line (1). */
function body(u: number, v: number, out = 0) {
  const { x, z } = outline(u);
  const crease = 0.012 * Math.exp(-(((v - 0.62) / 0.07) ** 2));
  const inset = 0.035 * (1 - smooth(v, 0, 0.4)) + 0.085 * smooth(v, 0.68, 1) ** 2;
  const ends = 0.012 * (1 - smooth(v, 0, 0.4)) + 0.045 * smooth(v, 0.5, 1) ** 1.5;
  const nx = Math.sign(x) * Math.abs(x / HALF_WIDTH) ** (ROUNDNESS - 1) / HALF_WIDTH;
  const nz = Math.sign(z) * Math.abs(z / HALF_LENGTH) ** (ROUNDNESS - 1) / HALF_LENGTH;
  const size = Math.hypot(nx, nz) || 1;
  const push = out + crease;
  return new THREE.Vector3(
    x * (1 - inset) + (nx / size) * push,
    lerp(bottomAt(z), shoulderAt(z), v) + out * 0.3 * smooth(v, 0.7, 1),
    z * (1 - ends) + (nz / size) * push,
  );
}

/** Glasshouse: a ring that shrinks and leans as it rises. */
function cabin(u: number, v: number, out = 0) {
  const angle = u * Math.PI * 2;
  const power = 2 / 5;
  const px = Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** power;
  const pz = Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** power;
  const front = lerp(0.99, 0.2, v);
  const back = lerp(-1.84, -1.42, v ** 1.4);
  const width = lerp(0.765, 0.585, v ** 1.15);
  const z = (front + back) / 2 + (pz * (front - back)) / 2 + pz * out;
  return new THREE.Vector3(px * (width + out), lerp(shoulderAt(z) - 0.02, 1.43, v), z);
}

export function surface(at: (s: number, t: number) => THREE.Vector3, columns: number, rows: number) {
  const positions: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= columns; i += 1) {
      positions.push(...at(i / columns, j / rows).toArray());
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i;
        const b = a + columns + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function tube(points: number[][], radius: number, material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 10), material);
}

export function box(width: number, height: number, depth: number, radius: number, material: THREE.Material | THREE.Material[]) {
  return new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 4, radius), material);
}

export function cylinder(radius: number, height: number, material: THREE.Material, top = radius) {
  return new THREE.Mesh(new THREE.CylinderGeometry(top, radius, height, 40), material);
}

export function place<T extends THREE.Object3D>(object: T, x: number, y: number, z: number, parent: THREE.Object3D) {
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function buildExterior(): Exterior {
  const group = new THREE.Group();
  const both = THREE.DoubleSide;
  const paint = new THREE.MeshPhysicalMaterial({ color: "#ffbf00", metalness: 0, roughness: 0.55, clearcoat: 0.7, clearcoatRoughness: 0.08, side: both });
  const glass = new THREE.MeshPhysicalMaterial({ color: "#0d1317", metalness: 0.2, roughness: 0.06, clearcoat: 1, side: both });
  const black = new THREE.MeshStandardMaterial({ color: "#16191c", roughness: 0.75, side: both });
  const seam = new THREE.MeshBasicMaterial({ color: "#2a2205", side: both });
  const rubber = new THREE.MeshStandardMaterial({ color: "#121416", roughness: 0.9 });
  const alloy = new THREE.MeshStandardMaterial({ color: "#c9ced2", metalness: 0.85, roughness: 0.3 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  const patch = (u0: number, u1: number, v0: number, v1: number, out: number) =>
    surface((s, t) => body(lerp(u0, u1, s), lerp(v0, v1, t), out), 40, 10);
  const oval = (u: number, v: number, width: number, height: number, out: number) =>
    surface((s, t) => body(
      u + (Math.cos(s * Math.PI * 2) * t * width) / PERIMETER,
      v + Math.sin(s * Math.PI * 2) * t * height,
      out + 0.012 * (1 - t * t),
    ), 40, 8);

  // Painted shell
  add(surface((s, t) => body(s, t), 560, 28), paint);
  add(surface((s, t) => body(s, lerp(0, 0.13, t), 0.006), 560, 3), black);

  // Bonnet, the strip in front of it and the deck under the glasshouse
  let noseU = 0.03;
  while (body(noseU, 1).z > 1.8) noseU += 0.0005;
  let cowlU = noseU;
  while (body(cowlU, 1).z > COWL_Z) cowlU += 0.0005;
  let tailU = 0.47;
  while (body(tailU, 1).z < -1.8) tailU -= 0.0005;
  const lid = (from: number, to: number, gap: number) => (s: number, t: number) => {
    const edge = body(lerp(from, to, t), 1);
    const side = s * 2 - 1;
    return new THREE.Vector3(side * (edge.x - gap), edge.y + 0.05 * (1 - side ** 4) * (0.35 + 0.65 * (1 - t * 0.5)), edge.z);
  };
  const bonnetShape = lid(cowlU, noseU, 0.008);
  const bonnet = new THREE.Group();
  const hinge = bonnetShape(0.5, 0);
  bonnet.position.copy(hinge);
  const bonnetPanel = add(surface(bonnetShape, 36, 30), paint, bonnet);
  bonnetPanel.position.copy(hinge).negate();
  const lining = add(surface((s, t) => bonnetShape(lerp(0.05, 0.95, s), lerp(0.04, 0.95, t)).add(new THREE.Vector3(0, -0.022, 0)), 20, 16), black, bonnet);
  lining.position.copy(hinge).negate();
  for (const side of [-1, 1]) {
    const crease = add(surface((s, t) => bonnetShape(0.5 + side * (0.3 - 0.07 * t) + (s - 0.5) * 0.006, lerp(0.05, 0.96, t)).add(new THREE.Vector3(0, 0.0015, 0)), 2, 20), seam, bonnet);
    crease.position.copy(hinge).negate();
  }
  group.add(bonnet);
  add(surface((s, t) => {
    const front = body((s * 2 - 1) * noseU, 1);
    return bonnetShape(s, 1).add(new THREE.Vector3(0, -0.004, 0.006)).lerp(front, t);
  }, 36, 6), paint);
  add(surface(lid(cowlU, tailU, 0), 20, 30), paint);
  add(surface((s, t) => lid(cowlU, tailU, 0)(s, 1).lerp(body(0.5 - (s * 2 - 1) * (0.5 - tailU), 1), t), 30, 6), paint);

  // Glasshouse
  add(surface((s, t) => cabin(s, t), 200, 18), paint);
  add(surface((s, t) => {
    const rim = cabin(s, 1);
    const centre = -0.61;
    return new THREE.Vector3(rim.x * (1 - t), 1.43 + 0.05 * Math.sin((t * Math.PI) / 2), centre + (rim.z - centre) * (1 - t));
  }, 200, 14), paint);
  const pane = (u0: number, u1: number, v0 = 0.09, v1 = 0.9) =>
    add(surface((s, t) => cabin(lerp(u0, u1, s), lerp(v0, v1, t), 0.006), 60, 12), glass);
  pane(-0.085, 0.085, 0.05, 0.94);
  pane(0.415, 0.585, 0.12, 0.9);
  for (const side of [1, -1]) {
    pane(side * 0.155, side * 0.268);
    pane(side * 0.277, side * 0.36);
  }

  // Door shut lines, handles, sills, mirrors
  for (const side of [1, -1]) {
    for (const u of [0.172, 0.262, 0.336]) add(patch(side * u, side * (u + 0.0006), 0.14, 0.99, 0.002), seam);
    for (const u of [0.243, 0.322]) {
      const at = body(side * u, 0.8, 0.012);
      place(box(0.022, 0.025, 0.15, 0.01, paint), at.x, at.y, at.z, group);
    }
    const mirror = place(box(0.2, 0.13, 0.11, 0.045, paint), side * 0.925, 1.04, 0.62, group);
    mirror.rotation.y = side * 0.15;
    place(box(0.14, 0.03, 0.05, 0.01, black), side * 0.8, 0.985, 0.62, group);
  }

  // Front and rear details
  add(patch(-0.0525, 0.0525, 0.7, 0.915, 0.0075), glass);
  add(patch(-0.092, 0.092, 0.13, 0.4, 0.008), black);
  add(patch(0.44, 0.56, 0.13, 0.3, 0.007), black);
  add(patch(0.4405, 0.5595, 0.36, 0.363, 0.002), seam);
  const plate = new THREE.MeshStandardMaterial({ color: "#eef1f3", roughness: 0.5 });
  const plateFront = body(0, 0.48, 0.02);
  place(box(0.5, 0.1, 0.015, 0.006, plate), 0, plateFront.y, plateFront.z, group);
  const plateRear = body(0.5, 0.56, 0.02);
  place(box(0.5, 0.1, 0.015, 0.006, plate), 0, plateRear.y, plateRear.z, group);
  add(surface((s, t) => lid(cowlU - 0.001, cowlU + 0.013, 0.05)(lerp(0.02, 0.98, s), t).add(new THREE.Vector3(0, 0.006, 0)), 30, 3), black);
  for (const x of [0.42, -0.18]) {
    const wiper = tube([[x, 1.0, 0.95], [x - 0.24, 1.03, 0.9], [x - 0.5, 1.045, 0.875]], 0.008, black);
    group.add(wiper);
  }

  // Wheels
  for (const z of [WHEEL_Z, -WHEEL_Z]) {
    for (const side of [1, -1]) {
      const wheel = place(new THREE.Group(), side * 0.725, WHEEL_RADIUS, z, group);
      wheel.rotation.z = (-side * Math.PI) / 2;
      const profile = [[0.2, -0.09], [0.29, -0.1], [WHEEL_RADIUS - 0.005, -0.075], [WHEEL_RADIUS, 0], [WHEEL_RADIUS - 0.005, 0.075], [0.29, 0.1], [0.215, 0.095]];
      wheel.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 64), rubber));
      place(cylinder(0.215, 0.02, black), 0, 0.02, 0, wheel);
      const rim = place(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 12, 64), alloy), 0, 0.09, 0, wheel);
      rim.rotation.x = Math.PI / 2;
      for (let spoke = 0; spoke < 5; spoke += 1) {
        const arm = new THREE.Group();
        arm.rotation.y = (spoke / 5) * Math.PI * 2;
        place(box(0.05, 0.03, 0.19, 0.012, alloy), 0, 0.075, 0.115, arm);
        wheel.add(arm);
      }
      place(cylinder(0.045, 0.035, alloy), 0, 0.08, 0, wheel);
      // Upper half of a drum: the wheel housing, open towards the road
      const well = place(new THREE.Mesh(new THREE.CylinderGeometry(0.385, 0.385, 0.36, 40, 1, false, 0, Math.PI), black), side * 0.62, WHEEL_RADIUS, z, group);
      well.rotation.z = Math.PI / 2;
    }
  }
  place(box(1.4, 0.16, 3.5, 0.05, black), 0, 0.3, 0, group);

  // Lamps
  const haloTexture = canvasTexture(128, 128, (ctx) => {
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.25, "rgba(255,255,255,0.45)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
  });
  const lamps = {} as Exterior["lamps"];
  const lamp = (id: LampId, items: CarItemId[], colour: string, off: string, haloSize: number, shapes: { geometry: THREE.BufferGeometry; at: THREE.Vector3 }[]) => {
    const material = new THREE.MeshStandardMaterial({ color: off, emissive: colour, emissiveIntensity: 0, roughness: 0.25, side: both, toneMapped: false });
    const halos = shapes.map(({ geometry, at }) => {
      const mesh = add(geometry, material);
      mesh.userData.items = items;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture, color: colour, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(haloSize);
      halo.position.copy(at);
      halo.raycast = () => {};
      halo.visible = false;
      group.add(halo);
      return halo;
    });
    lamps[id] = { material, halos };
  };
  const mirrored = (make: (side: number) => { geometry: THREE.BufferGeometry; at: THREE.Vector3 }) => [make(1), make(-1)];
  for (const side of [1, -1]) {
    add(patch(side * 0.052, side * 0.108, 0.67, 0.93, 0.008), glass);
    add(patch(side * 0.41, side * 0.462, 0.62, 0.96, 0.008), glass);
  }
  lamp("positionFront", ["position"], "#ffffff", "#aab2b8", 0.34, mirrored((side) => ({ geometry: patch(side * 0.054, side * 0.106, 0.88, 0.915, 0.014), at: body(side * 0.075, 0.9, 0.06) })));
  lamp("low", ["low"], "#fff6dc", "#d5dce0", 0.75, mirrored((side) => ({ geometry: oval(side * 0.08, 0.79, 0.062, 0.07, 0.012), at: body(side * 0.08, 0.79, 0.09) })));
  lamp("high", ["high"], "#f2f7ff", "#bcc6cc", 0.95, mirrored((side) => ({ geometry: oval(side * 0.0635, 0.79, 0.052, 0.065, 0.012), at: body(side * 0.0635, 0.79, 0.09) })));
  lamp("fogFront", ["fog"], "#fff3c4", "#c8cfd3", 0.5, mirrored((side) => ({ geometry: oval(side * 0.071, 0.295, 0.055, 0.065, 0.012), at: body(side * 0.071, 0.295, 0.08) })));
  lamp("positionRear", ["position"], "#ff2a22", "#7a1512", 0.36, mirrored((side) => ({ geometry: patch(side * 0.412, side * 0.46, 0.895, 0.94, 0.014), at: body(side * 0.435, 0.92, 0.06) })));
  lamp("reverse", ["reverse"], "#ffffff", "#c9d0d4", 0.6, mirrored((side) => ({ geometry: patch(side * 0.438, side * 0.46, 0.64, 0.71, 0.014), at: body(side * 0.449, 0.675, 0.08) })));
  lamp("fogRear", ["fog"], "#ff2016", "#6d1210", 0.75, [{ geometry: patch(0.455, 0.472, 0.18, 0.26, 0.016), at: body(0.4635, 0.22, 0.09) }]);

  const brakeShapes = mirrored((side) => ({ geometry: patch(side * 0.414, side * 0.46, 0.79, 0.88, 0.014), at: body(side * 0.44, 0.835, 0.09) }));
  brakeShapes.push({ geometry: surface((s, t) => cabin(lerp(0.47, 0.53, s), lerp(0.93, 0.965, t), 0.014), 20, 2), at: cabin(0.5, 0.95, 0.06) });
  lamp("stop", ["stop"], "#ff1e14", "#8a1814", 0.8, brakeShapes);
  for (const [id, side] of [["indicatorLeft", 1], ["indicatorRight", -1]] as const) {
    lamp(id, ["indicators", "hazard"], "#ff9a0a", "#b8741a", 0.55, [
      { geometry: patch(side * 0.092, side * 0.106, 0.71, 0.86, 0.014), at: body(side * 0.099, 0.785, 0.07) },
      { geometry: patch(side * 0.414, side * 0.436, 0.64, 0.77, 0.014), at: body(side * 0.425, 0.705, 0.07) },
      { geometry: new RoundedBoxGeometry(0.11, 0.018, 0.02, 3, 0.006).translate(side * 0.95, 1.045, 0.677), at: new THREE.Vector3(side * 0.97, 1.045, 0.71) },
    ]);
  }

  // Engine bay, laid out like the car in public/car/engine-bay.jpg, seen from the front.
  const bay = new THREE.Group();
  group.add(bay);
  const dark = new THREE.MeshStandardMaterial({ color: "#2b3035", roughness: 0.75 });
  const plastic = new THREE.MeshStandardMaterial({ color: "#1d2023", roughness: 0.5 });
  const hose = new THREE.MeshStandardMaterial({ color: "#17191b", roughness: 0.38 });
  const metal = new THREE.MeshStandardMaterial({ color: "#a3abb0", metalness: 0.65, roughness: 0.42 });
  const steel = new THREE.MeshStandardMaterial({ color: "#5d656b", metalness: 0.7, roughness: 0.5 });
  const pale = new THREE.MeshStandardMaterial({ color: "#d8d5c8", roughness: 0.6 });
  const print = (width: number, depth: number, pixels: number[], draw: (ctx: CanvasRenderingContext2D) => void) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(pixels[0], pixels[1], draw),
    }));
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  /** A flexible hose: a tube with rings along it. */
  const ribbed = (points: number[][], radius: number, rings: number, material: THREE.Material) => {
    bay.add(tube(points, radius, material));
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const geometry = new THREE.TorusGeometry(radius, radius * 0.13, 8, 24);
    for (let i = 0; i <= rings; i += 1) {
      const ring = new THREE.Mesh(geometry, material);
      ring.position.copy(curve.getPointAt(i / rings));
      ring.lookAt(ring.position.clone().add(curve.getTangentAt(i / rings)));
      bay.add(ring);
    }
  };
  const bolt = (x: number, y: number, z: number, size = 0.009) =>
    place(new THREE.Mesh(new THREE.CylinderGeometry(size, size, 0.014, 6), metal), x, y, z, bay);

  // Walls, floor and strut towers
  add(surface((s, t) => {
    const at = body(lerp(-cowlU, cowlU, s), 1);
    return new THREE.Vector3(at.x * 0.86, lerp(0.42, at.y - 0.035, t), Math.min(at.z * 0.965, 1.86));
  }, 80, 4), black, bay);
  for (const side of [1, -1]) {
    add(surface((s, t) => {
      const at = body(side * lerp(cowlU, noseU, s), 1);
      return new THREE.Vector3(at.x * lerp(1, 0.86, t), at.y - 0.035 * t, at.z);
    }, 30, 4), paint, bay);
    place(cylinder(0.115, 0.3, paint, 0.095), side * 0.55, 0.65, 1.07, bay);
    place(cylinder(0.06, 0.03, steel, 0.05), side * 0.55, 0.81, 1.07, bay);
    place(cylinder(0.022, 0.03, metal), side * 0.55, 0.835, 1.07, bay);
    for (const angle of [0.5, 2.6, 4.7]) bolt(side * 0.55 + Math.cos(angle) * 0.078, 0.808, 1.07 + Math.sin(angle) * 0.078);
  }
  place(box(1.42, 0.5, 0.05, 0.01, black), 0, 0.69, COWL_Z + 0.035, bay);
  place(box(1.3, 0.05, 0.95, 0.02, black), 0, 0.42, 1.38, bay);
  bay.add(tube([[-0.68, 0.9, 1.0], [-0.35, 0.925, 0.985], [0, 0.93, 0.98], [0.35, 0.925, 0.985], [0.68, 0.9, 1.0]], 0.014, rubber));

  // Front panel with the bonnet latch, its cable and the warning stickers
  place(box(1.12, 0.035, 0.12, 0.015, plastic), 0, 0.715, 1.8, bay);
  place(box(0.1, 0.035, 0.07, 0.01, steel), 0.07, 0.73, 1.765, bay);
  place(box(0.02, 0.03, 0.09, 0.006, metal), 0.07, 0.75, 1.775, bay);
  bay.add(tube([[0.02, 0.742, 1.755], [-0.2, 0.74, 1.75], [-0.42, 0.738, 1.76], [-0.55, 0.72, 1.7]], 0.005, metal));
  for (const x of [-0.5, -0.28, 0.24, 0.5]) bolt(x, 0.737, 1.815, 0.013);
  place(print(0.15, 0.05, [240, 80], (ctx) => {
    ctx.fillStyle = "#ffc800";
    ctx.fillRect(0, 0, 70, 80);
    ctx.fillStyle = "#14181b";
    ctx.beginPath();
    ctx.moveTo(35, 14);
    ctx.lineTo(60, 62);
    ctx.lineTo(10, 62);
    ctx.fill();
    ctx.fillStyle = "#ffc800";
    ctx.fillRect(32, 30, 6, 16);
    ctx.fillRect(32, 50, 6, 6);
    ctx.fillStyle = "#f4f5f5";
    ctx.fillRect(78, 0, 162, 80);
    ctx.strokeStyle = "#c3222b";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(118, 40, 27, 0, Math.PI * 2);
    ctx.moveTo(99, 21);
    ctx.lineTo(137, 59);
    ctx.stroke();
    ctx.strokeStyle = "#14181b";
    ctx.lineWidth = 11;
    ctx.beginPath();
    for (const angle of [0.6, 2.2, 3.7, 5.3]) {
      ctx.moveTo(194, 40);
      ctx.lineTo(194 + Math.cos(angle) * 30, 40 + Math.sin(angle) * 30);
    }
    ctx.stroke();
  }), -0.16, 0.7345, 1.815, bay);

  // Engine block with the air filter box on top
  place(box(0.56, 0.2, 0.42, 0.03, steel), -0.05, 0.55, 1.28, bay);
  place(box(0.52, 0.05, 0.36, 0.02, dark), -0.05, 0.67, 1.24, bay);
  place(box(0.47, 0.045, 0.41, 0.02, plastic), -0.03, 0.735, 1.22, bay);
  place(box(0.45, 0.035, 0.39, 0.016, dark), -0.03, 0.77, 1.22, bay);
  for (let i = 0; i < 6; i += 1) place(box(0.034, 0.012, 0.24, 0.005, dark), -0.205 + i * 0.07, 0.789, 1.285, bay);
  place(print(0.22, 0.055, [320, 80], (ctx) => {
    ctx.fillStyle = "#8b949a";
    ctx.font = "bold 54px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("1.2  16V", 160, 60);
  }), -0.03, 0.7885, 1.1, bay);
  for (const [x, z] of [[-0.24, 1.04], [0.18, 1.04], [-0.24, 1.4], [0.18, 1.4]]) place(box(0.022, 0.05, 0.03, 0.005, metal), x, 0.75, z, bay);

  // Oil filler cap, beside the filter box
  place(cylinder(0.034, 0.05, plastic), -0.3, 0.7, 1.24, bay);
  place(cylinder(0.038, 0.02, rubber), -0.3, 0.735, 1.24, bay);
  place(box(0.066, 0.02, 0.014, 0.005, rubber), -0.3, 0.75, 1.24, bay);

  // Air intake hose on the left, throttle body on the right
  ribbed([[-0.24, 0.755, 1.09], [-0.33, 0.785, 1.1], [-0.385, 0.785, 1.2], [-0.385, 0.775, 1.4], [-0.38, 0.74, 1.6], [-0.375, 0.69, 1.7]], 0.05, 20, hose);
  ribbed([[0.17, 0.75, 1.32], [0.245, 0.75, 1.36], [0.24, 0.72, 1.46], [0.17, 0.69, 1.51]], 0.043, 9, hose);
  place(cylinder(0.05, 0.07, metal), 0.15, 0.665, 1.56, bay).rotation.x = Math.PI / 2;
  place(box(0.1, 0.05, 0.06, 0.012, steel), 0.17, 0.65, 1.62, bay);
  for (const [x, z] of [[0.13, 1.62], [0.21, 1.62]]) bolt(x, 0.68, z);

  // Intake manifold, fuel rail and injectors
  for (let i = 0; i < 4; i += 1) {
    const x = -0.235 + i * 0.09;
    bay.add(tube([[x, 0.67, 1.44], [x, 0.715, 1.5], [x, 0.7, 1.58], [x, 0.62, 1.63], [x, 0.53, 1.62]], 0.034, plastic));
    place(cylinder(0.01, 0.05, metal), x, 0.735, 1.455, bay);
    place(box(0.026, 0.024, 0.03, 0.005, i % 2 ? dark : steel), x, 0.765, 1.462, bay);
  }
  bay.add(tube([[-0.29, 0.757, 1.445], [0.1, 0.757, 1.445]], 0.013, metal));
  bay.add(tube([[0.1, 0.757, 1.445], [0.13, 0.74, 1.5], [0.08, 0.7, 1.6], [0.075, 0.62, 1.7]], 0.011, rubber));

  // Alternator and belt, low on the left
  const alternator = place(cylinder(0.062, 0.1, metal), -0.3, 0.56, 1.56, bay);
  alternator.rotation.z = Math.PI / 2;
  for (let i = -2; i <= 2; i += 1) {
    const fin = place(new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.004, 6, 32), steel), -0.3 + i * 0.019, 0.56, 1.56, bay);
    fin.rotation.y = Math.PI / 2;
  }
  for (const [y, z, radius] of [[0.56, 1.56, 0.045], [0.52, 1.36, 0.075], [0.66, 1.32, 0.04]]) {
    place(cylinder(radius, 0.022, steel), -0.355, y, z, bay).rotation.z = Math.PI / 2;
  }

  // Battery with its cover and leads, fuse box beside it
  place(box(0.27, 0.03, 0.3, 0.01, black), 0.42, 0.52, 1.34, bay);
  place(box(0.23, 0.17, 0.26, 0.01, pale), 0.42, 0.62, 1.34, bay);
  place(box(0.236, 0.045, 0.266, 0.01, plastic), 0.42, 0.725, 1.34, bay);
  for (let i = 0; i < 6; i += 1) place(cylinder(0.011, 0.008, dark), 0.47, 0.75, 1.24 + i * 0.038, bay);
  place(cylinder(0.013, 0.03, metal), 0.35, 0.76, 1.25, bay);
  place(box(0.06, 0.018, 0.03, 0.005, metal), 0.355, 0.765, 1.25, bay);
  place(box(0.13, 0.045, 0.07, 0.01, dark), 0.375, 0.765, 1.43, bay);
  place(print(0.05, 0.05, [64, 64], (ctx) => {
    ctx.fillStyle = "#c0261c";
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(14, 28, 36, 8);
    ctx.fillRect(28, 14, 8, 36);
  }), 0.375, 0.7885, 1.43, bay);
  bay.add(tube([[0.35, 0.775, 1.24], [0.38, 0.8, 1.17], [0.46, 0.79, 1.13], [0.55, 0.74, 1.2]], 0.01, rubber));
  bay.add(tube([[0.37, 0.76, 1.47], [0.36, 0.72, 1.53], [0.3, 0.62, 1.55], [0.2, 0.58, 1.5]], 0.013, rubber));
  place(box(0.11, 0.15, 0.25, 0.012, plastic), 0.605, 0.64, 1.33, bay);
  place(box(0.118, 0.025, 0.258, 0.008, dark), 0.605, 0.725, 1.33, bay);
  for (let i = 0; i < 4; i += 1) place(box(0.085, 0.008, 0.012, 0.003, plastic), 0.605, 0.741, 1.26 + i * 0.045, bay);

  // Radiator cap and hoses
  place(cylinder(0.026, 0.05, plastic), 0.4, 0.71, 1.69, bay);
  place(cylinder(0.036, 0.014, metal), 0.4, 0.745, 1.69, bay);
  place(box(0.095, 0.01, 0.026, 0.005, metal), 0.4, 0.747, 1.69, bay);
  bay.add(tube([[0.25, 0.6, 1.5], [0.3, 0.64, 1.58], [0.33, 0.62, 1.68], [0.33, 0.55, 1.75]], 0.03, hose));
  bay.add(tube([[0.38, 0.72, 1.69], [0.22, 0.73, 1.705], [-0.1, 0.7, 1.7], [-0.45, 0.64, 1.7], [-0.6, 0.66, 1.4], [-0.6, 0.68, 1.3]], 0.008, rubber));

  // Wiring looms and pipes
  bay.add(tube([[-0.28, 0.72, 1.46], [-0.33, 0.68, 1.5], [-0.28, 0.64, 1.62], [-0.05, 0.62, 1.69], [0.2, 0.6, 1.68]], 0.012, rubber));
  bay.add(tube([[0.24, 0.72, 1.08], [0.225, 0.74, 1.2], [0.22, 0.72, 1.3]], 0.012, rubber));
  bay.add(tube([[-0.62, 0.6, 1.62], [-0.55, 0.65, 1.66], [-0.46, 0.62, 1.68], [-0.44, 0.54, 1.6]], 0.013, metal));
  place(cylinder(0.014, 0.04, metal), -0.56, 0.675, 1.655, bay);

  const level = (max: number, min: number) => new THREE.MeshBasicMaterial({
    transparent: true,
    map: canvasTexture(128, 160, (ctx) => {
      ctx.fillStyle = "#14181b";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      for (const [text, y] of [["MAX", max], ["MIN", min]] as const) {
        ctx.fillText(text, 64, y - 8);
        ctx.fillRect(14, y, 100, 7);
      }
    }),
  });
  const part = (item: CarItemId, ...meshes: THREE.Object3D[]) => meshes.forEach((mesh) => mesh.traverse((child) => {
    child.userData.items = [item];
  }));
  const tank = (item: CarItemId, x: number, y: number, z: number, size: number[], liquid: string, share: number, cap: THREE.Mesh, neck: number, marked = true) => {
    const holder = place(new THREE.Group(), x, y, z, bay);
    const shell = new THREE.MeshPhysicalMaterial({ color: "#f3efdf", transparent: true, opacity: 0.42, roughness: 0.35, depthWrite: false });
    const [width, height, depth] = size;
    place(box(width - 0.016, height * share, depth - 0.016, 0.012, new THREE.MeshStandardMaterial({ color: liquid, roughness: 0.4 })), 0, (-height * (1 - share)) / 2 + 0.004, 0, holder);
    place(box(width, height, depth, 0.02, shell), 0, 0, 0, holder);
    place(cylinder(neck, 0.05, shell), 0, height / 2 + 0.02, 0, holder);
    place(cap, 0, height / 2 + 0.05, 0, holder);
    if (marked) {
      const marks = place(new THREE.Mesh(new THREE.PlaneGeometry(Math.min(width * 0.62, height * 0.8), height * 0.86), level(58, 126)), 0, 0, depth / 2 + 0.002, holder);
      marks.renderOrder = 2;
    }
    part(item, holder);
  };
  const cap = (radius: number, colour: string, icon: string) => {
    const mesh = cylinder(radius, 0.032, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }));
    const face = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.8, 32), new THREE.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(128, 128, (ctx) => {
        ctx.strokeStyle = icon;
        ctx.fillStyle = icon;
        ctx.lineWidth = 9;
        ctx.lineCap = "round";
        if (colour === "#17191b") {
          // Brake symbol
          ctx.beginPath();
          ctx.arc(64, 64, 26, 0, Math.PI * 2);
          ctx.stroke();
          for (const side of [0, Math.PI]) {
            ctx.beginPath();
            ctx.arc(64, 64, 46, side - 0.8, side + 0.8);
            ctx.stroke();
          }
          ctx.fillRect(60, 48, 8, 20);
          ctx.fillRect(60, 73, 8, 8);
        } else if (colour === "#1d6fd1") {
          // Windscreen with washer jet
          ctx.beginPath();
          ctx.moveTo(20, 78);
          ctx.quadraticCurveTo(64, 20, 108, 78);
          ctx.lineTo(86, 100);
          ctx.quadraticCurveTo(64, 80, 42, 100);
          ctx.closePath();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(64, 78);
          ctx.lineTo(64, 40);
          ctx.stroke();
        } else {
          // Thermometer in liquid
          ctx.beginPath();
          ctx.moveTo(64, 24);
          ctx.lineTo(64, 76);
          ctx.moveTo(24, 98);
          ctx.quadraticCurveTo(44, 84, 64, 98);
          ctx.quadraticCurveTo(84, 112, 104, 98);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(64, 76, 11, 0, Math.PI * 2);
          ctx.fill();
        }
      }),
    }));
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.0175;
    mesh.add(face);
    return mesh;
  };
  // The washer tank itself sits low behind the bumper; only its neck comes up here.
  tank("washer", -0.52, 0.59, 1.6, [0.085, 0.27, 0.085], "#59a8ef", 0.72, cap(0.052, "#1d6fd1", "#ffffff"), 0.03, false);
  tank("coolant", -0.54, 0.745, 1.27, [0.2, 0.16, 0.17], "#e0487f", 0.6, cap(0.042, "#33393e", "#ffffff"), 0.03);
  tank("brakeFluid", 0.29, 0.765, 1.07, [0.13, 0.12, 0.1], "#e8cf74", 0.7, cap(0.042, "#17191b", "#ffc800"), 0.034);
  // Brake servo and master cylinder behind the reservoir
  place(cylinder(0.022, 0.16, metal), 0.29, 0.67, 1.08, bay).rotation.x = Math.PI / 2;
  place(cylinder(0.1, 0.06, plastic), 0.32, 0.64, 1.0, bay).rotation.x = Math.PI / 2;

  // Dipstick: its handle is at the origin of the group, so the scene can pull it straight out.
  const yellow = new THREE.MeshStandardMaterial({ color: "#ffb300", roughness: 0.4 });
  const dipstick = place(new THREE.Group(), DIPSTICK.x, DIPSTICK.y, DIPSTICK.z, bay);
  const ring = place(new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.008, 12, 32), yellow), 0, 0.03, 0, dipstick);
  ring.scale.y = 1.25;
  place(cylinder(0.011, 0.05, yellow), 0, -0.02, 0, dipstick);
  place(box(0.007, 0.36, 0.003, 0.001, metal), 0, -0.22, 0, dipstick);
  place(box(0.02, 0.12, 0.004, 0.001, metal), 0, -0.41, 0, dipstick);
  // The oil film ends between the two marks.
  place(box(0.021, 0.075, 0.005, 0.001, new THREE.MeshStandardMaterial({ color: "#8a5200", roughness: 0.15 })), 0, -0.4325, 0, dipstick);
  for (const y of [-0.37, -0.45]) place(box(0.026, 0.005, 0.007, 0.001, rubber), 0, y, 0, dipstick);
  const scale = place(new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.12), new THREE.MeshBasicMaterial({
    transparent: true,
    map: canvasTexture(200, 240, (ctx) => {
      ctx.font = "bold 46px sans-serif";
      ctx.textBaseline = "middle";
      for (const [text, y] of [["MAX", 40], ["MIN", 200]] as const) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, y - 30, 190, 60);
        ctx.fillStyle = "#14181b";
        ctx.fillRect(0, y - 3, 40, 6);
        ctx.fillText(text, 56, y + 2);
      }
    }),
  })), 0.066, -0.41, 0.004, dipstick);
  scale.visible = false;
  bay.add(tube([[DIPSTICK.x, 0.69, DIPSTICK.z], [DIPSTICK.x, 0.6, DIPSTICK.z - 0.01], [DIPSTICK.x + 0.02, 0.5, DIPSTICK.z - 0.06]], 0.009, steel));
  part("oil", dipstick);
  const oilAnchor = new THREE.Vector3();
  const pullDipstick = (share: number) => {
    dipstick.position.y = DIPSTICK.y + share * 0.42;
    scale.visible = share > 0.5;
    oilAnchor.copy(dipstick.position).add(new THREE.Vector3(0, 0.035, 0.01));
  };
  pullDipstick(0);
  mergeStill(bay);

  group.traverse((child) => {
    if (child instanceof THREE.Mesh && !(child.material instanceof THREE.MeshBasicMaterial)) child.castShadow = true;
  });

  const above = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  return {
    group,
    bonnet,
    bay,
    lamps,
    pullDipstick,
    anchors: {
      engine: {
        oil: oilAnchor,
        coolant: above(-0.455, 0.835, 1.35),
        brakeFluid: above(0.35, 0.83, 1.11),
        washer: above(-0.465, 0.76, 1.63),
      },
      front: {
        position: body(0.058, 0.9, 0.03),
        low: body(0.08, 0.79, 0.03),
        high: body(0.0635, 0.79, 0.03),
        indicators: body(0.1, 0.785, 0.03),
        fog: body(0.071, 0.295, 0.03),
      },
      rear: {
        position: body(-0.42, 0.92, 0.03),
        stop: body(0.44, 0.835, 0.03),
        reverse: body(-0.449, 0.675, 0.03),
        indicators: body(0.425, 0.705, 0.03),
        fog: body(0.4635, 0.22, 0.03),
      },
    },
  };
}
