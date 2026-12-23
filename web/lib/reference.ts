import { type Frame, type Vec3, fitTo } from "./scene";

export type Errors = {
  fingerprint: string;
  maxStretchError: number;
  maxShearError: number;
  maxBendingError: number;
  collisionProjections: number;
  frictionCorrections: number;
};

/** Written by `examples/pages_snapshot.rs`. */
export type ReferenceRun = {
  columns: number;
  rows: number;
  deltaSeconds: number;
  materialPreset: string;
  presetSummaries: (Errors & {
    name: string;
    stretchCompliance: number;
    shearCompliance: number;
    bendingCompliance: number;
    frictionCoefficient: number;
    bottomMiddleY: number;
  })[];
  capsule: { start: Vec3; end: Vec3; radius: number; thickness: number };
  triangles: Vec3[];
  pinned: number[];
  frames: (Errors & { step: number; positions: Vec3[] })[];
};

export async function loadReferenceRun(): Promise<ReferenceRun> {
  const file = await import("../wasm/reference-run.json");
  return file.default as unknown as ReferenceRun;
}

export function referenceFrames(run: ReferenceRun): Frame[] {
  const obstacle = { kind: "capsule" as const, ...run.capsule };
  const fit = fitTo(
    run.frames.flatMap((frame) => frame.positions),
    [obstacle],
  );
  const indices = run.triangles.flat();
  return run.frames.map(({ step, positions }) => ({
    revision: `reference:${step}`,
    positions,
    indices,
    pinned: run.pinned,
    stretchEdges: [],
    bendingEdges: [],
    colliders: [],
    obstacle,
    fit,
  }));
}
