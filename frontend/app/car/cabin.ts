import * as THREE from "three";
import { box, canvasTexture, cylinder, place, surface, tube } from "./exterior";
import { drawIcon, iconColour, type IconId } from "./icons";
import type { CarItemId, Hint, Pose } from "./items";

/** What is switched on. Shared by the lamps outside and the symbols inside. */
export type Signals = Partial<Record<
  "ignition" | "position" | "low" | "high" | "fog" | "stop" | "reverse" | "left" | "right" | "hazard" | "horn", boolean
>>;

export type Cabin = {
  group: THREE.Group;
  anchors: Partial<Record<CarItemId, THREE.Vector3>>;
  update: (signals: Signals, blinkOn: boolean, item: CarItemId | null) => void;
  move: (pose: Pose) => void;
  /** Shows the arrow for one movement; progress runs from 0 to 1 and back to nothing. */
  hint: (id: Hint | null, progress: number) => void;
};

/** The driver sits at x = 0 and looks along +Z, so +X is on the left. */
export function buildCabin(): Cabin {
  const group = new THREE.Group();
  const soft = new THREE.MeshStandardMaterial({ color: "#59636b", roughness: 0.9 });
  const trim = new THREE.MeshStandardMaterial({ color: "#77828a", roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: "#23282c", roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: "#aab2b8", metalness: 0.8, roughness: 0.35 });
  const face = (width: number, height: number, texture: THREE.Texture) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
    mesh.rotation.y = Math.PI;
    return mesh;
  };
  const redraw = (texture: THREE.CanvasTexture, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) => {
    const canvas = texture.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    draw(ctx, canvas.width, canvas.height);
    texture.needsUpdate = true;
  };
  const tag = (item: CarItemId[], ...objects: THREE.Object3D[]) => objects.forEach((object) => object.traverse((child) => {
    child.userData.items = item;
  }));

  // Dashboard: one long moulded shape across the car
  const profile = [[0.02, 0.62], [-0.05, 0.72], [-0.06, 0.88], [0.0, 0.945], [0.16, 0.985], [0.5, 1.0], [0.75, 0.97]];
  const curve = new THREE.CatmullRomCurve3(profile.map(([z, y]) => new THREE.Vector3(0, y, z)));
  const dash = new THREE.Mesh(surface((s, t) => {
    const point = curve.getPoint(t);
    return new THREE.Vector3(0.62 - s * 1.75, point.y, point.z + 0.12);
  }, 40, 40), soft);
  dash.material.side = THREE.DoubleSide;
  group.add(dash);
  place(box(1.75, 0.012, 0.02, 0.005, trim), -0.255, 0.885, 0.055, group);
  for (const x of [0.52, -0.2, -0.62, -0.98]) {
    if (x === -0.62) continue;
    place(box(0.16, 0.06, 0.03, 0.012, black), x, 0.93, 0.095, group);
    for (const dy of [-0.014, 0.004, 0.022]) place(box(0.14, 0.005, 0.02, 0.002, trim), x, 0.926 + dy, 0.082, group);
  }

  // Instrument cluster
  const hood = place(box(0.46, 0.2, 0.12, 0.05, black), 0, 1.055, 0.16, group);
  hood.rotation.x = -0.12;
  const clusterTexture = canvasTexture(1400, 560, () => {});
  const cluster = place(face(0.42, 0.168, clusterTexture), 0, 1.06, 0.096, group);
  cluster.rotation.set(0.12, Math.PI, 0, "YXZ");

  // Steering wheel
  const wheel = place(new THREE.Group(), 0, 0.835, -0.12, group);
  wheel.rotation.x = 0.35;
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.0165, 20, 96), black));
  for (const angle of [0.1, Math.PI - 0.1, -Math.PI / 2]) {
    const spoke = new THREE.Group();
    spoke.rotation.z = angle;
    place(box(0.12, 0.042, 0.02, 0.009, trim), 0.125, 0, 0.012, spoke);
    wheel.add(spoke);
  }
  const hub = place(box(0.17, 0.125, 0.05, 0.024, black), 0, -0.005, 0, wheel);
  const hornTexture = canvasTexture(256, 256, () => {});
  const hornFace = place(face(0.075, 0.075, hornTexture), 0, -0.005, -0.0265, wheel);
  tag(["horn"], hub, hornFace);
  const column = place(cylinder(0.05, 0.22, black), 0, 0.83, 0.0, group);
  column.rotation.x = Math.PI / 2 + 0.35;

  // Light stalk on the left: an arm, a fixed body and two rings that turn against printed marks
  const stalk = place(new THREE.Group(), 0.09, 0.93, -0.035, group);
  const grip = new THREE.MeshStandardMaterial({ color: "#1b1f22", roughness: 0.55, side: THREE.DoubleSide });
  const along = (radius: number, from: number, to: number, material: THREE.Material, parent: THREE.Object3D, top = radius) => {
    const mesh = place(cylinder(radius, to - from, material, top), (from + to) / 2, 0, 0, parent);
    mesh.rotation.z = -Math.PI / 2;
    return mesh;
  };
  /** A printed sheet wrapped round the side facing the driver; angle 0 looks at the driver, 90° is the top. */
  const print = (radius: number, from: number, to: number, bottom: number, top: number, texture: THREE.Texture, parent: THREE.Object3D) => {
    const geometry = surface((s, t) => {
      const angle = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(bottom, top, t));
      return new THREE.Vector3(THREE.MathUtils.lerp(to, from, s), radius * Math.sin(angle), -radius * Math.cos(angle));
    }, 2, 32);
    const uv: number[] = [];
    for (let j = 0; j <= 32; j += 1) for (let i = 0; i <= 2; i += 1) uv.push(i / 2, j / 32);
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, side: THREE.DoubleSide }));
    parent.add(mesh);
    return mesh;
  };
  const ribs = (radius: number, from: number, to: number, parent: THREE.Object3D) => {
    for (let i = 0; i < 28; i += 1) {
      const angle = (i / 28) * Math.PI * 2;
      place(box(to - from, 0.0028, 0.0028, 0.001, black), (from + to) / 2, radius * Math.sin(angle), radius * Math.cos(angle), parent);
    }
  };
  along(0.011, -0.02, 0.13, grip, stalk, 0.017);
  along(0.017, 0.13, 0.145, grip, stalk, 0.029);
  along(0.029, 0.145, 0.211, grip, stalk);
  along(0.027, 0.211, 0.32, black, stalk);
  const fogRing = place(new THREE.Group(), 0, 0, 0, stalk);
  along(0.031, 0.214, 0.249, grip, fogRing);
  along(0.029, 0.252, 0.262, grip, stalk);
  const lightRing = place(new THREE.Group(), 0, 0, 0, stalk);
  along(0.031, 0.265, 0.304, grip, lightRing);
  ribs(0.031, 0.304, 0.322, lightRing);
  along(0.031, 0.304, 0.322, grip, lightRing);
  along(0.031, 0.322, 0.332, grip, lightRing, 0.022);
  // The chosen symbol stops at this angle, next to the white marks.
  const MARK = 12;
  const NOTCH = 34;
  const bodyTexture = canvasTexture(520, 480, () => {});
  print(0.0293, 0.147, 0.209, -25, 75, bodyTexture, stalk);
  const markTexture = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(6, 32);
    ctx.lineTo(58, 8);
    ctx.lineTo(58, 56);
    ctx.fill();
  });
  // Both marks point left, at the ring they belong to.
  print(0.0293, 0.2525, 0.2615, MARK - 9, MARK + 9, markTexture, stalk);
  print(0.0296, 0.2025, 0.2108, MARK - 9, MARK + 9, markTexture, stalk);
  const ringTexture = canvasTexture(400, 1100, () => {});
  print(0.0313, 0.2665, 0.303, MARK - 25, MARK + NOTCH * 2 + 25, ringTexture, lightRing);
  const fogTexture = canvasTexture(400, 900, () => {});
  print(0.0313, 0.215, 0.248, MARK - 25, MARK + NOTCH + 25, fogTexture, fogRing);
  const wiper = place(box(0.3, 0.034, 0.028, 0.012, black), -0.24, 0.93, -0.035, group);
  wiper.rotation.z = 0.06;

  // Centre screen, hazard button, climate row
  const screenTexture = canvasTexture(700, 420, (ctx) => {
    ctx.fillStyle = "#0b0e10";
    ctx.fillRect(0, 0, 700, 420);
    ctx.strokeStyle = "#46515a";
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(290, 420);
    ctx.bezierCurveTo(330, 260, 430, 250, 420, 0);
    ctx.stroke();
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, 250);
    ctx.lineTo(700, 190);
    ctx.stroke();
    ctx.fillStyle = "#ffc800";
    ctx.beginPath();
    ctx.moveTo(352, 250);
    ctx.lineTo(384, 320);
    ctx.lineTo(352, 302);
    ctx.lineTo(320, 320);
    ctx.fill();
  });
  place(box(0.3, 0.185, 0.025, 0.01, black), -0.43, 1.06, 0.1, group);
  place(face(0.28, 0.168, screenTexture), -0.43, 1.06, 0.0865, group);
  const hazardTexture = canvasTexture(256, 160, () => {});
  const hazardButton = place(box(0.075, 0.046, 0.025, 0.008, black), -0.43, 0.925, 0.068, group);
  const hazardFace = place(face(0.07, 0.044, hazardTexture), -0.43, 0.925, 0.0545, group);
  tag(["hazard"], hazardButton, hazardFace);
  for (const x of [-0.34, -0.43, -0.52]) {
    const knob = place(cylinder(0.024, 0.03, trim), x, 0.82, 0.055, group);
    knob.rotation.x = Math.PI / 2;
  }

  // Ignition lock and key
  const lock = place(new THREE.Group(), -0.262, 0.82, 0.045, group);
  const rim = place(cylinder(0.034, 0.03, trim), 0, 0, 0, lock);
  rim.rotation.x = Math.PI / 2;
  place(face(0.066, 0.066, canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = "#1b1f22";
    ctx.beginPath();
    ctx.arc(128, 128, 126, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 40px sans-serif";
    ctx.fillText("0", 128, 32);
    ctx.fillText("ON", 128 + Math.sin(1.2) * 90, 128 - Math.cos(1.2) * 90);
  })), 0, 0, -0.0155, lock);
  const key = place(new THREE.Group(), 0, 0, 0, lock);
  const barrel = place(cylinder(0.0135, 0.01, metal), 0, 0, -0.018, key);
  barrel.rotation.x = Math.PI / 2;
  place(box(0.004, 0.012, 0.03, 0.001, metal), 0, 0, -0.03, key);
  place(box(0.011, 0.036, 0.034, 0.005, black), 0, 0.002, -0.058, key);
  place(box(0.0116, 0.007, 0.012, 0.002, new THREE.MeshStandardMaterial({ color: "#ffc800", roughness: 0.5 })), 0, 0.012, -0.058, key);

  // Gear lever with its pattern on the knob
  place(box(0.24, 0.3, 0.7, 0.04, soft), -0.4, 0.42, -0.2, group);
  const gear = place(new THREE.Group(), -0.4, 0.57, -0.2, group);
  place(cylinder(0.065, 0.09, black, 0.028), 0, 0.045, 0, gear);
  place(cylinder(0.009, 0.14, metal), 0, 0.13, 0, gear);
  place(new THREE.Mesh(new THREE.SphereGeometry(0.036, 32, 24), black), 0, 0.215, 0, gear);
  const gearTexture = canvasTexture(256, 256, () => {});
  const gearFace = new THREE.Mesh(new THREE.CircleGeometry(0.031, 40), new THREE.MeshBasicMaterial({ map: gearTexture, toneMapped: false }));
  place(gearFace, 0, 0.243, -0.024, gear);
  gearFace.rotation.set(-0.95, Math.PI, 0, "YXZ");
  tag(["reverse"], gear);

  // Pedals: clutch, brake, accelerator from left to right
  const pedal = (x: number, width: number, height: number) => {
    const holder = place(new THREE.Group(), x, 0.42, 0.24, group);
    const pad = place(box(width, height, 0.02, 0.008, black), 0, -0.1, -0.05, holder);
    pad.rotation.x = 0.45;
    for (let i = -1; i <= 1; i += 1) {
      const rib = place(box(width * 0.8, 0.006, 0.006, 0.002, metal), 0, -0.1 + i * height * 0.26, -0.062 + i * height * 0.12, holder);
      rib.rotation.x = 0.45;
    }
    holder.add(tube([[0, -0.09, -0.04], [0, 0.03, 0.03], [0, 0.16, 0.06]], 0.009, metal));
    return holder;
  };
  const clutch = pedal(0.15, 0.07, 0.06);
  const brake = pedal(0.0, 0.085, 0.06);
  pedal(-0.14, 0.05, 0.11);
  tag(["stop"], brake);
  const brakeMark = new THREE.MeshStandardMaterial({ color: "#15181b", roughness: 0.6 });
  brake.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material === black) child.material = brakeMark;
  });
  place(box(1.8, 0.02, 1.2, 0.01, black), -0.25, 0.2, 0.1, group);
  place(box(1.8, 0.5, 0.02, 0.01, black), -0.25, 0.44, 0.45, group);

  // Windscreen pillars frame the view
  for (const [x, lean] of [[0.68, 1], [-1.18, -1]] as const) {
    group.add(tube([[x, 0.95, 0.7], [x - lean * 0.05, 1.25, 0.42], [x - lean * 0.12, 1.55, 0.05]], 0.035, soft));
  }

  function drawCluster(signals: Signals, blinkOn: boolean) {
    redraw(clusterTexture, (ctx, width, height) => {
      ctx.fillStyle = "#07090b";
      ctx.beginPath();
      ctx.roundRect(0, 0, width, height, 90);
      ctx.fill();
      const dial = (x: number, marks: number, step: number, unit: string) => {
        const print = signals.ignition ? "#e8edf0" : "#4a545c";
        ctx.strokeStyle = print;
        ctx.fillStyle = print;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let i = 0; i <= marks; i += 1) {
          const angle = Math.PI * (0.8 + (1.4 * i) / marks);
          const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(x + cos * 205, 290 + sin * 205);
          ctx.lineTo(x + cos * 180, 290 + sin * 180);
          ctx.stroke();
          ctx.font = "600 34px sans-serif";
          ctx.fillText(String(i * step), x + cos * 143, 290 + sin * 143);
        }
        ctx.font = "500 30px sans-serif";
        ctx.fillText(unit, x, 385);
        const rest = Math.PI * 0.8;
        ctx.strokeStyle = signals.ignition ? "#ff5a3c" : "#6b3a30";
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(x, 290);
        ctx.lineTo(x + Math.cos(rest) * 165, 290 + Math.sin(rest) * 165);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, 290, 24, 0, Math.PI * 2);
        ctx.fill();
      };
      dial(265, 6, 40, "km/h");
      dial(width - 265, 7, 1, "x1000");
      const lit: [IconId, boolean | undefined, number, number][] = [
        ["left", (signals.left || signals.hazard) && blinkOn, 575, 95],
        ["right", (signals.right || signals.hazard) && blinkOn, 825, 95],
        ["position", signals.position, 575, 245],
        ["low", signals.low, 700, 245],
        ["high", signals.high, 825, 245],
        ["fogFront", signals.fog, 625, 395],
        ["fogRear", signals.fog, 775, 395],
      ];
      for (const [id, on, x, y] of lit) {
        ctx.shadowColor = iconColour[id];
        ctx.shadowBlur = on ? 26 : 0;
        drawIcon(ctx, id, x, y, 98, on ? iconColour[id] : "#2b3238");
      }
      ctx.shadowBlur = 0;
    });
  }

  const pick = "#ffc800";
  const idle = "#e8edf0";
  function drawControls(item: CarItemId | null, signals: Signals, blinkOn: boolean) {
    const tone = (...ids: CarItemId[]) => (item && ids.includes(item) ? pick : idle);
    const middle = (height: number, span: number, from: number, angle: number) => height * (1 - (angle - from) / span);
    redraw(ringTexture, (ctx, width, height) => {
      const at = (notch: number) => middle(height, NOTCH * 2 + 50, MARK - 25, MARK + notch * NOTCH);
      ctx.fillStyle = idle;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 120px sans-serif";
      ctx.fillText("OFF", width / 2, at(0));
      drawIcon(ctx, "position", width / 2, at(1), 250, tone("position"));
      drawIcon(ctx, "low", width / 2, at(2), 250, tone("low", "high", "fog"));
    });
    redraw(fogTexture, (ctx, width, height) => {
      const at = (notch: number) => middle(height, NOTCH + 50, MARK - 25, MARK + notch * NOTCH);
      ctx.strokeStyle = idle;
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.arc(width / 2, at(0), 42, 0, Math.PI * 2);
      ctx.stroke();
      drawIcon(ctx, "fogRear", width / 2, at(1), 260, tone("fog"));
    });
    redraw(bodyTexture, (ctx) => {
      drawIcon(ctx, "high", 235, 130, 190, tone("high"));
      ctx.save();
      ctx.translate(235, 330);
      ctx.rotate(Math.PI / 2);
      drawIcon(ctx, "left", -55, 0, 110, tone("indicators"));
      drawIcon(ctx, "right", 55, 0, 110, tone("indicators"));
      ctx.restore();
    });
    redraw(hornTexture, (ctx) => drawIcon(ctx, "horn", 128, 128, 190, tone("horn")));
    redraw(hazardTexture, (ctx) => {
      drawIcon(ctx, "hazard", 128, 84, 120, signals.hazard && blinkOn ? "#ff6a5e" : "#d6342b");
    });
    redraw(gearTexture, (ctx) => {
      ctx.fillStyle = "#15181b";
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = idle;
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (const x of [70, 128, 186]) {
        ctx.moveTo(x, 88);
        ctx.lineTo(x, 168);
      }
      ctx.moveTo(70, 128);
      ctx.lineTo(186, 128);
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 46px sans-serif";
      for (const [text, x, y] of [["1", 70, 60], ["3", 128, 60], ["5", 186, 60], ["2", 70, 200], ["4", 128, 200], ["R", 186, 200]] as const) {
        ctx.fillStyle = text === "R" ? tone("reverse") : idle;
        ctx.fillText(text, x, y);
      }
    });
    brakeMark.color.set(item === "stop" ? pick : "#15181b");
  }

  // Arrows that show which way a control moves
  const hintMaterial = new THREE.MeshBasicMaterial({ color: "#ffc800", transparent: true, depthTest: false, toneMapped: false });
  const arrow = (points: number[][], width: number) => {
    const holder = new THREE.Group();
    const line = tube(points, width, hintMaterial);
    const end = new THREE.Vector3(...points[points.length - 1]);
    const head = new THREE.Mesh(new THREE.ConeGeometry(width * 3, width * 6.5, 24), hintMaterial);
    const direction = end.clone().sub(new THREE.Vector3(...points[points.length - 2])).normalize();
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    head.position.copy(end).addScaledVector(direction, width * 2);
    holder.add(line, head);
    holder.traverse((child) => {
      child.renderOrder = 9;
      child.raycast = () => {};
    });
    holder.visible = false;
    group.add(holder);
    return holder;
  };
  const arc = (from: number, to: number, at: (cos: number, sin: number) => number[]) => Array.from({ length: 13 }, (_, i) => {
    const angle = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(from, to, i / 12));
    return at(Math.cos(angle), Math.sin(angle));
  });
  const hints: Record<Hint, { arrow: THREE.Group; travel: THREE.Vector3 }> = {
    key: { arrow: arrow(arc(95, 25, (cos, sin) => [-0.262 - cos * 0.052, 0.82 + sin * 0.052, -0.01]), 0.0028), travel: new THREE.Vector3() },
    ring: { arrow: arrow(arc(110, 5, (cos, sin) => [0.437, 0.93 + sin * 0.04, -0.035 - cos * 0.04]), 0.0028), travel: new THREE.Vector3(0, -0.006, 0) },
    fogRing: { arrow: arrow(arc(150, 85, (cos, sin) => [0.321, 0.93 + sin * 0.046, -0.035 - cos * 0.046]), 0.0028), travel: new THREE.Vector3(0, 0, -0.008) },
    push: { arrow: arrow([[0.455, 0.94, -0.09], [0.455, 0.94, -0.04], [0.455, 0.94, 0.02]], 0.0032), travel: new THREE.Vector3(0, 0, 0.02) },
    down: { arrow: arrow([[0.45, 0.965, -0.04], [0.45, 0.93, -0.04], [0.45, 0.89, -0.04]], 0.0032), travel: new THREE.Vector3(0, -0.015, 0) },
    up: { arrow: arrow([[0.45, 0.895, -0.04], [0.45, 0.93, -0.04], [0.45, 0.965, -0.04]], 0.0032), travel: new THREE.Vector3(0, 0.015, 0) },
    hazard: { arrow: arrow([[-0.375, 0.85, -0.05], [-0.395, 0.875, -0.015], [-0.415, 0.9, 0.025]], 0.0035), travel: new THREE.Vector3(-0.004, 0.005, 0.01) },
    gear: { arrow: arrow([[-0.4, 0.85, -0.2], [-0.45, 0.85, -0.2], [-0.475, 0.848, -0.215], [-0.48, 0.845, -0.25], [-0.48, 0.84, -0.3]], 0.0045), travel: new THREE.Vector3() },
    brake: { arrow: arrow([[0, 0.49, 0.0], [0, 0.455, 0.05], [0, 0.415, 0.1]], 0.005), travel: new THREE.Vector3(0, -0.01, 0.015) },
    horn: { arrow: arrow([[-0.07, 0.75, -0.3], [-0.05, 0.775, -0.25], [-0.028, 0.803, -0.195]], 0.0045), travel: new THREE.Vector3(0.004, 0.006, 0.012) },
  };

  const stalkSpots = {
    position: new THREE.Vector3(0.345, -0.012, -0.025),
    low: new THREE.Vector3(0.298, 0.046, -0.01),
    fog: new THREE.Vector3(0.231, 0.046, -0.01),
    high: new THREE.Vector3(0.155, 0.044, -0.01),
    indicators: new THREE.Vector3(0.178, -0.04, -0.015),
  };
  const anchors: Cabin["anchors"] = {
      horn: new THREE.Vector3(0, 0.795, -0.14),
      hazard: new THREE.Vector3(-0.38, 0.925, 0.05),
      stop: new THREE.Vector3(0, 0.33, 0.17),
      reverse: new THREE.Vector3(-0.4, 0.755, -0.24),
  };
  const followStalk = () => {
    stalk.updateMatrix();
    for (const [id, spot] of Object.entries(stalkSpots)) anchors[id as CarItemId] = spot.clone().applyMatrix4(stalk.matrix);
  };
  followStalk();
  return {
    group,
    anchors,
    update(signals, blinkOn, item) {
      drawCluster(signals, blinkOn);
      drawControls(item, signals, blinkOn);
    },
    move(pose) {
      key.rotation.z = pose.key * 1.2;
      lightRing.rotation.x = -THREE.MathUtils.degToRad(pose.ring * NOTCH);
      fogRing.rotation.x = -THREE.MathUtils.degToRad(pose.fogRing * NOTCH);
      // Pushed away for the high beam, down for left and up for right.
      stalk.rotation.y = -pose.push * 0.16;
      stalk.rotation.z = pose.tilt * 0.12;
      hazardButton.position.z = 0.068 + pose.hazard * 0.008;
      hazardFace.position.z = 0.0545 + pose.hazard * 0.008;
      brake.rotation.x = -pose.brake * 0.22;
      clutch.rotation.x = -pose.clutch * 0.28;
      const across = Math.min(1, pose.gear * 2);
      const back = Math.max(0, pose.gear * 2 - 1);
      gear.rotation.set(-back * 0.2, 0, across * 0.16);
      hub.position.z = pose.horn * 0.01;
      hornFace.position.z = -0.0265 + pose.horn * 0.01;
      followStalk();
    },
    hint(id, progress) {
      for (const [name, { arrow: shape, travel }] of Object.entries(hints)) {
        shape.visible = name === id && progress > 0 && progress < 1;
        if (shape.visible) shape.position.copy(travel).multiplyScalar(progress * 2 - 1);
      }
      hintMaterial.opacity = Math.min(1, progress * 6, (1 - progress) * 6);
    },
  };
}
