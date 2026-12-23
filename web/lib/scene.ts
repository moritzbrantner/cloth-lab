import type {
  IndexedMeshGeometry,
  Matrix4Values,
  RendererCamera,
} from "@moritzbrantner/three-d-renderer";

export type Vec3 = [number, number, number];

export type Collider = {
  kind: "sphere" | "capsule";
  start: Vec3;
  end: Vec3;
  radius: number;
  thickness: number;
};

/** One solver state as the view draws it. Every number comes from Rust. */
export type Frame = {
  /** Changes whenever a position changes. */
  revision: string;
  positions: Vec3[];
  indices: number[];
  pinned: number[];
  stretchEdges: number[];
  bendingEdges: number[];
  colliders: Collider[];
  obstacle: Collider | null;
  fit: Fit;
};

/** Angles in degrees, pan in shares of the viewport. */
export type Camera = { yaw: number; pitch: number; zoom: number; panX: number; panY: number };

export const startCamera: Camera = { yaw: -36, pitch: 33, zoom: 1, panX: 0, panY: 0 };

export type Fit = { center: Vec3; span: number };

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The box around the cloth and everything it can touch. */
export function fitTo(positions: readonly Vec3[], colliders: readonly Collider[]): Fit {
  const low: Vec3 = [Infinity, Infinity, Infinity];
  const high: Vec3 = [-Infinity, -Infinity, -Infinity];
  const include = (point: Vec3, radius = 0) => {
    for (const axis of [0, 1, 2] as const) {
      low[axis] = Math.min(low[axis], point[axis] - radius);
      high[axis] = Math.max(high[axis], point[axis] + radius);
    }
  };
  for (const position of positions) include(position);
  for (const { start, end, radius, thickness } of colliders) {
    include(start, radius + thickness);
    include(end, radius + thickness);
  }
  return {
    center: scale(add(low, high), 0.5),
    span: Math.max(...subtract(high, low), 0.001),
  };
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Right, up and toward the viewer. */
export function basis({ yaw, pitch }: Camera): { right: Vec3; up: Vec3; back: Vec3 } {
  const [cosYaw, sinYaw] = [Math.cos(radians(yaw)), Math.sin(radians(yaw))];
  const [cosPitch, sinPitch] = [Math.cos(radians(pitch)), Math.sin(radians(pitch))];
  return {
    right: [cosYaw, 0, -sinYaw],
    up: [-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch],
    back: [cosPitch * sinYaw, sinPitch, cosPitch * cosYaw],
  };
}

export type Lens = RendererCamera & {
  right: Vec3;
  up: Vec3;
  /** Pixels per world unit at a point. */
  scaleAt(point: Vec3): number;
};

export function lens(camera: Camera, fit: Fit, width: number, height: number): Lens {
  const { right, up, back } = basis(camera);
  const distance = fit.span * 4.5;
  const eye = add(fit.center, scale(back, distance));
  const focal = (Math.min(width, height) / (fit.span * 1.55)) * camera.zoom * distance;
  const near = fit.span * 0.5;
  const far = fit.span * 12;
  const viewMatrix: Matrix4Values = [
    right[0],
    up[0],
    back[0],
    0,
    right[1],
    up[1],
    back[1],
    0,
    right[2],
    up[2],
    back[2],
    0,
    -dot(right, eye),
    -dot(up, eye),
    -dot(back, eye),
    1,
  ];
  const projectionMatrix: Matrix4Values = [
    (2 * focal) / width,
    0,
    0,
    0,
    0,
    (2 * focal) / height,
    0,
    0,
    -2 * camera.panX,
    2 * camera.panY,
    far / (near - far),
    -1,
    0,
    0,
    (near * far) / (near - far),
    0,
  ];
  return {
    viewMatrix,
    projectionMatrix,
    right,
    up,
    scaleAt: (point) => focal / Math.max(near, dot(subtract(eye, point), back)),
  };
}

/** The camera after dragging the view by some pixels. */
export function orbit(camera: Camera, dx: number, dy: number): Camera {
  const yaw = camera.yaw - dx * 0.45;
  return {
    ...camera,
    yaw: ((((yaw + 180) % 360) + 360) % 360) - 180,
    pitch: Math.min(80, Math.max(-80, camera.pitch + dy * 0.45)),
  };
}

const capsuleSegments = 24;
const capsuleRings = 8;

/** A capsule along the y axis, centered on the origin. */
export function capsuleMesh(radius: number, length: number): IndexedMeshGeometry {
  const positions: Vec3[] = [];
  const normals: Vec3[] = [];
  const indices: number[] = [];
  const rows = 2 * (capsuleRings + 1);
  for (let row = 0; row < rows; row += 1) {
    const top = row <= capsuleRings;
    const angle = ((top ? row : row - 1) / (2 * capsuleRings)) * Math.PI;
    for (let segment = 0; segment <= capsuleSegments; segment += 1) {
      const turn = (segment / capsuleSegments) * 2 * Math.PI;
      const normal: Vec3 = [
        Math.sin(angle) * Math.sin(turn),
        Math.cos(angle),
        Math.sin(angle) * Math.cos(turn),
      ];
      normals.push(normal);
      positions.push(add(scale(normal, radius), [0, (top ? 0.5 : -0.5) * length, 0]));
    }
  }
  const stride = capsuleSegments + 1;
  for (let row = 0; row + 1 < rows; row += 1) {
    for (let segment = 0; segment < capsuleSegments; segment += 1) {
      const corner = row * stride + segment;
      indices.push(corner, corner + stride, corner + 1);
      indices.push(corner + 1, corner + stride, corner + stride + 1);
    }
  }
  return {
    kind: "mesh",
    resourceKey: `capsule:${radius}:${length}`,
    positions,
    normals,
    indices,
  };
}

/** The rotation that turns the y axis toward a direction. */
export function turnFromY(direction: Vec3): [number, number, number, number] {
  const length = Math.hypot(...direction);
  if (length === 0) return [0, 0, 0, 1];
  const [x, y, z] = scale(direction, 1 / length);
  if (y < -0.999999) return [1, 0, 0, 0];
  const w = 1 + y;
  const size = Math.hypot(z, x, w);
  return [z / size, 0, -x / size, w / size];
}
