import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildCabin, type Signals } from "./cabin";
import { buildExterior, canvasTexture, type LampId } from "./exterior";
import { demoSteps, isEngineItem, poseAfter, restPose, type CarItemId, type CarView, type Closeup, type EngineItemId, type Pose } from "./items";

export type Pin = { id: CarItemId; x: number; y: number; visible: boolean };
export type CarState = { view: CarView; item: CarItemId | null; bonnetOpen: boolean; /** Step of the cabin demonstration, or null when it is not shown. */ step: number | null };
export type CarScene = {
  update: (state: CarState) => void;
  dispose: () => void;
};

type Shot = { from: number[]; to: number[]; fov: number };

const closeups: Record<Closeup, Shot> = {
  key: { from: [-0.31, 0.98, -0.4], to: [-0.25, 0.835, 0.03], fov: 38 },
  stalk: { from: [0.35, 1.06, -0.36], to: [0.335, 0.935, -0.03], fov: 42 },
  above: { from: [0.31, 1.36, -0.32], to: [0.3, 0.93, 0.0], fov: 42 },
  cluster: { from: [0, 1.15, -0.4], to: [0, 1.05, 0.1], fov: 46 },
  hazard: { from: [-0.34, 1.05, -0.42], to: [-0.42, 0.95, 0.07], fov: 42 },
  gear: { from: [-0.3, 1.12, -0.66], to: [-0.41, 0.76, -0.19], fov: 42 },
  pedals: { from: [0.03, 0.72, -0.4], to: [0.01, 0.34, 0.2], fov: 48 },
  horn: { from: [-0.02, 1.06, -0.72], to: [0, 0.86, -0.08], fov: 42 },
};

const engineShots: Record<EngineItemId, Shot> = {
  oil: { from: [0.05, 1.75, 3.25], to: [-0.1, 0.92, 1.6], fov: 34 },
  coolant: { from: [-0.3, 1.95, 2.75], to: [-0.4, 0.74, 1.35], fov: 32 },
  brakeFluid: { from: [0.25, 1.95, 2.45], to: [0.22, 0.76, 1.15], fov: 32 },
  washer: { from: [-0.3, 1.95, 2.9], to: [-0.4, 0.74, 1.5], fov: 32 },
};

const shotFor = ({ view, item, step }: CarState): Shot => {
  if (view === "engine" && item && isEngineItem(item)) return engineShots[item];
  if (view === "engine") return { from: [0, 3.0, 2.95], to: [0, 0.72, 1.32], fov: 30 };
  if (view === "front") return item
    ? { from: [1.25, 1.15, 4.7], to: [0.05, 0.62, 1.5], fov: 30 }
    : { from: [3.3, 1.9, 5.0], to: [0, 0.62, 0.15], fov: 32 };
  if (view === "rear") return item
    ? { from: [1.2, 1.25, -4.9], to: [0.05, 0.68, -1.5], fov: 30 }
    : { from: [3.2, 1.9, -5.1], to: [0, 0.62, -0.15], fov: 32 };
  const closeup = item && step !== null && demoSteps[item]?.[step]?.closeup;
  if (closeup) return closeups[closeup];
  return { from: [0, 1.22, -0.9], to: [-0.04, 0.9, 0.1], fov: 60 };
};

const signalsFor = (item: CarItemId | null, side: "left" | "right"): Signals => {
  switch (item) {
    case "position": return { position: true };
    case "low": return { position: true, low: true };
    case "high": return { position: true, low: true, high: true };
    case "fog": return { position: true, low: true, fog: true };
    case "stop": return { stop: true };
    case "reverse": return { reverse: true };
    case "indicators": return { [side]: true };
    case "hazard": return { hazard: true };
    default: return {};
  }
};

export function createCarScene(
  container: HTMLElement,
  { onPick, onBonnet, onPins, insets }: {
    onPick: (items: CarItemId[]) => void;
    onBonnet: () => void;
    onPins: (pins: Pin[]) => void;
    /** Frames over the cabin that show the car from outside; each names its side in data-inset. */
    insets: () => Iterable<HTMLElement>;
  },
): CarScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  canvas.setAttribute("aria-hidden", "true");
  container.append(canvas);

  const scene = new THREE.Scene();
  const day = new THREE.Color("#dfe4e8");
  const dusk = new THREE.Color("#2a3036");
  scene.background = day.clone();
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = generator.fromScene(room, 0.03).texture;
  generator.dispose();
  const sun = new THREE.DirectionalLight("#fff8ea", 2.2);
  sun.position.set(2.5, 6, 3.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6;
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
  scene.add(sun);

  const exterior = buildExterior();
  const cabin = buildCabin();
  cabin.group.visible = false;
  scene.add(exterior.group, cabin.group);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6), new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    map: canvasTexture(256, 448, (ctx) => {
      ctx.filter = "blur(26px)";
      ctx.fillStyle = "rgba(10,14,18,0.75)";
      ctx.fillRect(66, 74, 124, 300);
    }),
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  shadow.raycast = () => {};
  exterior.group.add(shadow);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.495;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let state: CarState = { view: "front", item: null, bonnetOpen: false, step: null };
  // The camera arrives first, then the control moves.
  const LOOK = 0.9;
  const MOVE = 1;
  let stepTime = 0;
  let poseFrom: Pose = restPose;
  let poseTo: Pose = restPose;
  const pose: Pose = { ...restPose };
  const insetCamera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
  let goal: { position: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  let size = { width: 1, height: 1 };
  let frame = 0;
  let previous = 0;
  let bonnetAngle = 0;
  let pull = 0;
  let mood = 0;
  let drawn = "";
  let disposed = false;

  function aim(jump: boolean) {
    const shot = shotFor(state);
    const target = new THREE.Vector3(...shot.to);
    const position = new THREE.Vector3(...shot.from);
    const aspect = size.width / size.height;
    const inside = state.view === "cabin";
    // Narrow screens step back, or widen the lens where there is no room to step back.
    if (!inside) position.sub(target).multiplyScalar(THREE.MathUtils.clamp(1.32 / aspect, 1, 1.9)).add(target);
    const fov = inside ? THREE.MathUtils.clamp(shot.fov * Math.max(1, (state.item ? 1.55 : 1.4) / aspect), 30, 84) : shot.fov;
    controls.enabled = false;
    controls.enableZoom = !inside;
    controls.minDistance = inside ? 0.1 : 1.6;
    controls.maxDistance = inside ? 4 : 13;
    goal = { position, target, fov };
    if (jump || reducedMotion.matches) {
      camera.position.copy(position);
      controls.target.copy(target);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      goal = null;
      controls.enabled = true;
    }
  }

  function applySignals(time: number) {
    const side = Math.floor(time / 3) % 2 ? "right" : "left";
    const blinkOn = reducedMotion.matches || (time * 1.5) % 1 < 0.55;
    const demo = state.view === "cabin";
    const signals: Signals = !demo ? signalsFor(state.item, side) : state.step === null ? { ignition: true } : {
      ignition: pose.key > 0.9,
      position: pose.key > 0.9 && pose.ring > 0.9,
      low: pose.key > 0.9 && pose.ring > 1.9,
      high: pose.push > 0.9,
      fog: pose.fogRing > 0.9,
      left: pose.tilt < -0.9,
      right: pose.tilt > 0.9,
      hazard: pose.hazard > 0.9,
      stop: pose.brake > 0.9,
      reverse: pose.gear > 0.95,
    };
    const blinks = signals.left || signals.right || signals.hazard;
    const key = `${state.item}|${JSON.stringify(signals)}|${blinks ? blinkOn : ""}`;
    if (key === drawn) return;
    drawn = key;
    const on: Record<LampId, boolean | undefined> = {
      positionFront: signals.position,
      positionRear: signals.position,
      low: signals.low,
      high: signals.high,
      fogFront: signals.fog,
      fogRear: signals.fog,
      stop: signals.stop,
      reverse: signals.reverse,
      indicatorLeft: (signals.left || signals.hazard) && blinkOn,
      indicatorRight: (signals.right || signals.hazard) && blinkOn,
    };
    for (const id of Object.keys(on) as LampId[]) {
      const { material, halos } = exterior.lamps[id];
      material.emissiveIntensity = on[id] ? 1.15 : 0;
      for (const halo of halos) {
        halo.visible = !!on[id];
        halo.material.opacity = 0.6;
      }
    }
    cabin.update(signals, blinkOn, state.item);
  }

  function publishPins() {
    const anchors = state.view === "cabin" ? cabin.anchors : exterior.anchors[state.view];
    const point = new THREE.Vector3();
    onPins((Object.entries(anchors) as [CarItemId, THREE.Vector3][]).map(([id, anchor]) => {
      point.copy(anchor);
      // Lamps on the far side of the car stay hidden once the learner turns it round.
      const facing = state.view === "front" ? camera.position.z > anchor.z - 0.2
        : state.view === "rear" ? camera.position.z < anchor.z + 0.2
          : state.view === "engine" ? bonnetAngle > 0.7 : true;
      point.project(camera);
      return {
        id,
        x: ((point.x + 1) / 2) * size.width,
        y: ((1 - point.y) / 2) * size.height,
        visible: facing && state.step === null && !goal && Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1,
      };
    }));
  }

  function moveControls(delta: number) {
    stepTime += delta;
    const share = reducedMotion.matches ? 1 : THREE.MathUtils.smoothstep(stepTime, LOOK, LOOK + MOVE);
    for (const name of Object.keys(pose) as (keyof Pose)[]) pose[name] = THREE.MathUtils.lerp(poseFrom[name], poseTo[name], share);
    cabin.move(pose);
    const hint = state.item && state.step !== null ? demoSteps[state.item]?.[state.step]?.hint : undefined;
    cabin.hint(hint ?? null, reducedMotion.matches ? 0.5 : (stepTime - 0.35) / (LOOK + MOVE));
  }

  function renderInsets() {
    if (state.view !== "cabin" || state.step === null) return;
    const bounds = canvas.getBoundingClientRect();
    const background = scene.background;
    const daylight = { environment: scene.environmentIntensity, sun: sun.intensity };
    cabin.group.visible = false;
    exterior.group.visible = true;
    scene.background = dusk;
    scene.environmentIntensity = 0.3;
    sun.intensity = 0.6;
    renderer.setScissorTest(true);
    for (const frameElement of insets()) {
      const rect = frameElement.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const area = [rect.left - bounds.left, bounds.bottom - rect.bottom, rect.width, rect.height] as const;
      const front = frameElement.dataset.inset === "front" ? 1 : -1;
      insetCamera.position.set(0.9, 1.25, 5.6 * front);
      insetCamera.lookAt(0, 0.66, 1.6 * front);
      insetCamera.aspect = rect.width / rect.height;
      insetCamera.fov = 26;
      insetCamera.updateProjectionMatrix();
      renderer.setViewport(...area);
      renderer.setScissor(...area);
      renderer.render(scene, insetCamera);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.width, size.height);
    scene.background = background;
    scene.environmentIntensity = daylight.environment;
    sun.intensity = daylight.sun;
    cabin.group.visible = true;
    exterior.group.visible = false;
  }

  function render(now: number) {
    if (disposed) return;
    const delta = Math.min(0.05, (now - previous) / 1000);
    previous = now;
    const ease = reducedMotion.matches ? 1 : 1 - Math.exp(-delta * 4.5);
    if (goal) {
      camera.position.lerp(goal.position, ease);
      controls.target.lerp(goal.target, ease);
      camera.fov += (goal.fov - camera.fov) * ease;
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      if (camera.position.distanceTo(goal.position) < 0.012) {
        goal = null;
        controls.enabled = true;
      }
    } else {
      controls.update();
    }
    bonnetAngle += ((state.bonnetOpen ? 1.12 : 0) - bonnetAngle) * ease;
    exterior.bonnet.rotation.x = -bonnetAngle;
    exterior.bay.visible = bonnetAngle > 0.1;
    const pulled = state.view === "engine" && state.item === "oil" && state.bonnetOpen && !goal ? 1 : 0;
    // Slow enough to follow, and never through a closing bonnet.
    pull = reducedMotion.matches || !state.bonnetOpen ? pulled : THREE.MathUtils.clamp(pull + Math.sign(pulled - pull) * delta * 0.7, 0, 1);
    exterior.pullDipstick(THREE.MathUtils.smoothstep(pull, 0, 1));
    const inside = state.view === "cabin";
    const lit = inside ? 0.2 : state.item && !isEngineItem(state.item) && state.view !== "engine" ? 1 : 0;
    mood += (lit - mood) * ease;
    (scene.background as THREE.Color).lerpColors(day, dusk, mood);
    scene.environmentIntensity = inside ? 0.8 : THREE.MathUtils.lerp(0.5, 0.3, mood);
    sun.intensity = THREE.MathUtils.lerp(1.7, 0.6, mood);
    moveControls(delta);
    applySignals(now / 1000);
    renderer.render(scene, camera);
    renderInsets();
    publishPins();
    frame = requestAnimationFrame(render);
  }

  const resize = new ResizeObserver(() => {
    size = { width: Math.max(1, container.clientWidth), height: Math.max(1, container.clientHeight) };
    renderer.setSize(size.width, size.height, false);
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    aim(true);
  });
  resize.observe(container);

  // Draw only while the car is on screen.
  const visibility = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting && !disposed) {
      previous = performance.now();
      frame = requestAnimationFrame(render);
    }
  });
  visibility.observe(container);

  let pressed: { x: number; y: number } | null = null;
  const down = (event: PointerEvent) => {
    pressed = { x: event.clientX, y: event.clientY };
  };
  const up = (event: PointerEvent) => {
    if (!pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 6) return;
    const bounds = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
    ), camera);
    const root = state.view === "cabin" ? cabin.group : exterior.group;
    const hit = ray.intersectObject(root, true).at(0)?.object;
    if (!hit) return;
    if (hit.userData.items) onPick(hit.userData.items as CarItemId[]);
    else if (hit.parent === exterior.bonnet) onBonnet();
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", up);

  return {
    update(next) {
      const moved = next.view !== state.view || next.item !== state.item || next.step !== state.step;
      if (moved) {
        stepTime = 0;
        const demo = next.item && next.step !== null;
        poseFrom = demo ? poseAfter(next.item!, next.step!) : restPose;
        poseTo = demo ? poseAfter(next.item!, next.step! + 1) : restPose;
      }
      const crossed = (next.view === "cabin") !== (state.view === "cabin");
      state = next;
      exterior.group.visible = next.view !== "cabin";
      cabin.group.visible = next.view === "cabin";
      if (crossed) mood = next.view === "cabin" ? 0.2 : mood;
      if (moved) aim(crossed);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
      controls.dispose();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite)) return;
        object.geometry.dispose();
        for (const material of [object.material].flat() as THREE.Material[]) {
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
          material.dispose();
        }
      });
      room.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
