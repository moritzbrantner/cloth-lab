import init, {
  BrowserClothSession,
  garmentTemplateCatalog,
  mannequinAnimationCatalog,
  runWorkload as solve,
} from "../wasm/cloth_lab.js";
import { type SavedPin, planPinRestoration } from "./pin-restoration";
import { runSteps } from "./playback";
import { type Collider, type Fit, type Frame, type Vec3, fitTo } from "./scene";

export type Garment = { key: string; label: string; summary: string };
export type Motion = { key: string; label: string };

export type Source =
  | { kind: "template"; key: string; columns: number }
  | { kind: "upload"; name: string; format: "obj" | "glb"; bytes: Uint8Array };

export type Settings = {
  gravity: number;
  iterations: number;
  damping: number;
  selfCollision: boolean;
  selfThickness: number;
  motion: string;
  motionSpeed: number;
};

export type Obstacle = {
  kind: "none" | "sphere" | "capsule";
  x: number;
  y: number;
  z: number;
  radius: number;
  thickness: number;
  length: number;
};

export type Readout = {
  step: number;
  fingerprint: string;
  assetFingerprint: string;
  vertices: number;
  faces: number;
  pins: number;
  stretchConstraints: number;
  bendingConstraints: number;
  stretchError: number;
  bendingError: number;
  contacts: number;
  friction: number;
  selfCollision: { candidates: number; tests: number; projections: number } | null;
  mannequin: { joints: number; seconds: number; colliders: number } | null;
};

export type Catalog = { garments: Garment[]; motions: Motion[] };

let catalog: Promise<Catalog> | undefined;

export function loadSolver(): Promise<Catalog> {
  catalog ??= init().then(() => ({
    garments: groups(garmentTemplateCatalog(), 3).map(([key, label, summary]) => ({
      key: key!,
      label: label!,
      summary: summary!,
    })),
    motions: groups(mannequinAnimationCatalog(), 2).map(([key, label]) => ({
      key: key!,
      label: label!,
    })),
  }));
  return catalog;
}

/** Runs one cost workload, after a pause that lets the page draw. */
export async function runWorkload(id: string, size: number) {
  await loadSolver();
  await new Promise((resolve) => setTimeout(resolve));
  const start = performance.now();
  const values = solve(id, size);
  const milliseconds = performance.now() - start;
  return {
    milliseconds,
    counters: new Map(groups(values, 2).map(([name, value]) => [name!, Number(value)])),
  };
}

function groups<T>(values: ArrayLike<T>, size: number): T[][] {
  if (values.length % size !== 0) throw new Error("The solver returned incomplete data.");
  return Array.from({ length: values.length / size }, (_, index) =>
    Array.from({ length: size }, (_, offset) => values[index * size + offset]!),
  );
}

function points(values: Float64Array): Vec3[] {
  if (!values.every(Number.isFinite)) throw new Error("The solver returned a broken position.");
  return groups(values, 3) as Vec3[];
}

let sessions = 0;

/** One garment in the Rust solver. All rules live there; this only passes values. */
export class Simulation {
  readonly #session: BrowserClothSession;
  readonly #id = (sessions += 1);
  readonly #indices: number[];
  readonly #stretchEdges: number[];
  readonly #bendingEdges: number[];
  #revision = 0;
  #step = 0;
  #selfCollision = false;
  #fit: Fit;
  frame: Frame;

  constructor(source: Source, fabric: string) {
    this.#session =
      source.kind === "template"
        ? BrowserClothSession.fromTemplate(source.key, source.columns, fabric)
        : source.format === "obj"
          ? BrowserClothSession.fromObj(source.bytes, fabric)
          : BrowserClothSession.fromGlb(source.bytes, fabric);
    this.#indices = Array.from(this.#session.triangles());
    this.#stretchEdges = Array.from(this.#session.stretchConstraintEdges());
    this.#bendingEdges = Array.from(this.#session.bendingConstraintEdges());
    this.#fit = { center: [0, 0, 0], span: 1 };
    this.frame = this.#read(true);
  }

  #read(refit: boolean): Frame {
    const positions = points(this.#session.positions());
    const colliders = this.#colliders();
    const obstacle = this.obstacle();
    const shape = obstacle && obstacleCollider(obstacle);
    if (refit) this.#fit = fitTo(positions, shape ? [...colliders, shape] : colliders);
    this.#revision += 1;
    return {
      revision: `cloth:${this.#id}:${this.#revision}`,
      positions,
      indices: this.#indices,
      pinned: Array.from(this.#session.pinnedIndices()),
      stretchEdges: this.#stretchEdges,
      bendingEdges: this.#bendingEdges,
      colliders,
      obstacle: shape,
      fit: this.#fit,
    };
  }

  #colliders(): Collider[] {
    return groups(this.#session.sceneColliders(), 9).map((values) => ({
      kind: values[0] === 1 ? "sphere" : "capsule",
      start: values.slice(1, 4) as Vec3,
      end: values.slice(4, 7) as Vec3,
      radius: values[7]!,
      thickness: values[8]!,
    }));
  }

  get hasMannequin() {
    return this.#session.hasMannequin();
  }

  /** Runs up to this many steps and returns the time one took, in milliseconds. */
  advance(steps: number): number {
    const cost = runSteps(steps, () => {
      this.#session.step();
      this.#step += 1;
    });
    this.frame = this.#read(false);
    return cost;
  }

  reset() {
    this.#session.reset();
    this.#step = 0;
    this.frame = this.#read(true);
  }

  apply(settings: Settings) {
    this.#session.setGravity(settings.gravity);
    this.#session.setSolverIterations(settings.iterations);
    this.#session.setVelocityDamping(settings.damping);
    this.#session.setSelfCollision(settings.selfCollision, settings.selfThickness);
    this.#selfCollision = settings.selfCollision;
    if (this.hasMannequin) {
      if (this.#session.mannequinAnimation() !== settings.motion) {
        this.#session.setMannequinAnimation(settings.motion);
      }
      this.#session.setMannequinAnimationSpeed(settings.motionSpeed);
    }
    this.frame = this.#read(false);
  }

  obstacle(): Obstacle | null {
    const [kind, x, y, z, radius, thickness, halfLength] = this.#session.obstacleDescriptor();
    if (!kind) return null;
    return {
      kind: kind === 1 ? "sphere" : "capsule",
      x: x!,
      y: y!,
      z: z!,
      radius: radius!,
      thickness: thickness!,
      length: 2 * halfLength!,
    };
  }

  setObstacle({ kind, x, y, z, radius, thickness, length }: Obstacle, refit: boolean) {
    this.#session.setObstacle(kind, x, y, z, radius, thickness, length / 2);
    this.frame = this.#read(refit);
  }

  beginDrag(index: number) {
    this.#session.beginDrag(index);
  }

  dragTo(target: Vec3) {
    this.#session.dragTo(...target);
    this.frame = this.#read(false);
  }

  endDrag() {
    this.#session.endDrag();
  }

  pin(index: number) {
    this.#session.pinParticle(index);
    this.frame = this.#read(false);
  }

  movePin(index: number, target: Vec3) {
    this.#session.movePin(index, ...target);
    this.frame = this.#read(false);
  }

  unpin(indices: readonly number[]) {
    for (const index of indices) this.#session.unpinParticle(index);
    this.frame = this.#read(false);
  }

  savePins(): SavedPin[] {
    const attached = new Set(this.#session.mannequinAttachedIndices());
    return this.frame.pinned.map((index) => ({
      index,
      target: this.frame.positions[index]!,
      attached: attached.has(index),
    }));
  }

  restorePins(pins: readonly SavedPin[]) {
    const operations = planPinRestoration(
      Array.from(this.#session.pinnedIndices()),
      Array.from(this.#session.mannequinAttachedIndices()),
      pins,
    );
    for (const operation of operations) {
      if (operation.kind === "keep-attached") continue;
      if (operation.kind !== "add-detached") this.#session.unpinParticle(operation.index);
      if (!("target" in operation)) continue;
      this.#session.pinParticle(operation.index);
      this.#session.movePin(operation.index, ...operation.target);
    }
    this.frame = this.#read(false);
  }

  readout(): Readout {
    const session = this.#session;
    return {
      step: this.#step,
      fingerprint: BigInt(session.fingerprint()).toString(16).padStart(16, "0"),
      assetFingerprint: session.normalizedAssetFingerprint(),
      vertices: session.vertexCount(),
      faces: session.triangleCount(),
      pins: this.frame.pinned.length,
      stretchConstraints: session.stretchConstraintCount(),
      bendingConstraints: session.bendingConstraintCount(),
      stretchError: session.maxStretchError(),
      bendingError: session.maxBendingError(),
      contacts: session.lastCollisionProjections(),
      friction: session.lastFrictionCorrections(),
      selfCollision: this.#selfCollision
        ? {
            candidates: session.lastSelfCollisionCandidates(),
            tests: session.lastSelfCollisionTests(),
            projections: session.lastSelfCollisionProjections(),
          }
        : null,
      mannequin: this.hasMannequin
        ? {
            joints: session.mannequinJointCount(),
            seconds: session.mannequinAnimationTime(),
            colliders: this.frame.colliders.length,
          }
        : null,
    };
  }

  free() {
    this.#session.free();
  }
}

function obstacleCollider({ kind, x, y, z, radius, thickness, length }: Obstacle): Collider {
  const half = kind === "capsule" ? length / 2 : 0;
  return {
    kind: kind === "capsule" ? "capsule" : "sphere",
    start: [x - half, y, z],
    end: [x + half, y, z],
    radius,
    thickness,
  };
}
