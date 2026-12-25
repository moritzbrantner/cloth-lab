import {
  type IndexedMeshGeometry,
  type RendererSceneNode,
  type ThreeSceneRenderer,
  createThreeSceneRenderer,
  createWorldProjector,
} from "@moritzbrantner/three-d-renderer";
import { DirectionalLight } from "three";

import {
  type Camera,
  type Collider,
  type Frame,
  type Lens,
  type Vec3,
  add,
  capsuleMesh,
  cross,
  lens,
  scale,
  subtract,
  turnFromY,
} from "./scene";

export type DebugView = "surface" | "wireframe" | "constraints" | "normals";
export type Point = { x: number; y: number };

export type Look = {
  camera: Camera;
  debug: DebugView;
  dark: boolean;
  /** A vertex or the obstacle, marked while it can be moved. */
  selected: number | "obstacle" | null;
};

const palette = {
  dark: { cloth: 0x6c93d8, body: 0x5b6577, obstacle: 0xc98a4b, line: "#cbd5e6", mark: "#ffc35c" },
  light: { cloth: 0x3f6fc4, body: 0xb9c1cf, obstacle: 0xc77f3a, line: "#33415c", mark: "#a85a00" },
};
const stretchLine = "#3f93e8";
const bendingLine = "#e0762e";
const maxNormals = 180;

/** Draws solver frames with the 3D Lab renderer and marks vertices on a flat canvas above it. */
export class Viewport {
  readonly #overlay: HTMLCanvasElement;
  readonly #renderer: ThreeSceneRenderer;
  readonly #marks: CanvasRenderingContext2D;
  readonly #capsules = new Map<string, IndexedMeshGeometry>();
  #lens: Lens | null = null;
  #frame: Frame | null = null;
  #project: ReturnType<typeof createWorldProjector> | null = null;

  constructor(scene: HTMLCanvasElement, overlay: HTMLCanvasElement) {
    this.#overlay = overlay;
    this.#renderer = createThreeSceneRenderer(scene, {
      alpha: true,
      antialias: true,
      shadows: true,
      draw(renderer, stage, camera) {
        // Cloth is one thin layer; without an offset it shades itself in stripes.
        stage.traverse((entry) => {
          if (entry instanceof DirectionalLight) entry.shadow.normalBias = 0.03;
        });
        renderer.render(stage, camera);
      },
    });
    this.#marks = overlay.getContext("2d")!;
  }

  draw(frame: Frame, look: Look) {
    const width = Math.max(1, this.#overlay.clientWidth);
    const height = Math.max(1, this.#overlay.clientHeight);
    const colors = look.dark ? palette.dark : palette.light;
    this.#frame = frame;
    this.#lens = lens(look.camera, frame.fit, width, height);
    const { viewMatrix, projectionMatrix } = this.#lens;
    this.#project = createWorldProjector({ viewMatrix, projectionMatrix }, { width, height });

    const nodes: RendererSceneNode[] = [
      {
        id: "cloth",
        geometry: {
          kind: "mesh",
          resourceKey: frame.revision,
          positions: frame.positions,
          indices: frame.indices,
        },
        color: colors.cloth,
        doubleSided: true,
        wireframe: look.debug === "wireframe",
        opacity: look.debug === "constraints" ? 0.25 : 1,
        transform: { translation: [0, 0, 0] },
      },
      ...frame.colliders.map((collider, index) =>
        this.#body(`body-${index}`, collider, collider.radius, colors.body),
      ),
    ];
    if (frame.obstacle) {
      const { radius, thickness } = frame.obstacle;
      nodes.push(this.#body("obstacle", frame.obstacle, radius, colors.obstacle));
      if (thickness > 0 && (look.selected === "obstacle" || look.debug !== "surface")) {
        nodes.push({
          ...this.#body("contact-shell", frame.obstacle, radius + thickness, colors.obstacle),
          opacity: 0.2,
        });
      }
    }
    this.#renderer.setSize(width, height, window.devicePixelRatio);
    this.#renderer.render({
      camera: { viewMatrix, projectionMatrix },
      nodes,
      environment: {
        sky: { skyColor: 0xffffff, groundColor: 0x6b7280, intensity: 1.6 },
        sun: { direction: [0.5, 1, 0.9], color: 0xffffff, intensity: 2 },
        shadowFocus: frame.fit.center,
        shadowExtent: frame.fit.span,
      },
    });
    this.#drawMarks(frame, look, width, height, colors);
  }

  #body(id: string, { start, end }: Collider, radius: number, color: number): RendererSceneNode {
    const axis = subtract(end, start);
    // The solver's rounding must not count as a new shape every step.
    const length = Number(Math.hypot(...axis).toFixed(4));
    const key = `${radius}:${length}`;
    let geometry = this.#capsules.get(key);
    if (!geometry) this.#capsules.set(key, (geometry = capsuleMesh(radius, length)));
    return {
      id,
      geometry,
      color,
      transform: {
        translation: scale(add(start, end), 0.5),
        rotationQuaternion: turnFromY(axis),
      },
    };
  }

  #drawMarks(
    frame: Frame,
    look: Look,
    width: number,
    height: number,
    colors: { line: string; mark: string },
  ) {
    const marks = this.#marks;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [pixelWidth, pixelHeight] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.#overlay.width !== pixelWidth || this.#overlay.height !== pixelHeight) {
      this.#overlay.width = pixelWidth;
      this.#overlay.height = pixelHeight;
    }
    marks.setTransform(ratio, 0, 0, ratio, 0, 0);
    marks.clearRect(0, 0, width, height);
    if (look.debug === "constraints") {
      this.#edges(frame, frame.stretchEdges, stretchLine);
      this.#edges(frame, frame.bendingEdges, bendingLine);
    } else if (look.debug === "normals") {
      this.#normals(frame, colors.line);
    }
    marks.fillStyle = colors.mark;
    for (const index of frame.pinned) this.#circle(this.at(frame.positions[index]!), 5, "fill");
    marks.strokeStyle = colors.mark;
    marks.lineWidth = 2;
    if (look.selected === "obstacle" && frame.obstacle) {
      this.#circle(this.at(obstacleCenter(frame.obstacle)), 9, "stroke");
    } else if (typeof look.selected === "number" && frame.positions[look.selected]) {
      this.#circle(this.at(frame.positions[look.selected]!), 9, "stroke");
    }
  }

  #circle({ x, y }: Point, radius: number, paint: "fill" | "stroke") {
    this.#marks.beginPath();
    this.#marks.arc(x, y, radius, 0, 2 * Math.PI);
    this.#marks[paint]();
  }

  #line(from: Point, to: Point) {
    this.#marks.moveTo(from.x, from.y);
    this.#marks.lineTo(to.x, to.y);
  }

  #edges(frame: Frame, edges: readonly number[], color: string) {
    this.#marks.beginPath();
    for (let index = 0; index < edges.length; index += 2) {
      this.#line(
        this.at(frame.positions[edges[index]!]!),
        this.at(frame.positions[edges[index + 1]!]!),
      );
    }
    this.#marks.strokeStyle = color;
    this.#marks.lineWidth = 1;
    this.#marks.stroke();
  }

  #normals({ positions, indices, fit }: Frame, color: string) {
    const faces = indices.length / 3;
    const every = Math.max(1, Math.ceil(faces / maxNormals));
    this.#marks.beginPath();
    for (let face = 0; face < faces; face += every) {
      const [a, b, c] = [0, 1, 2].map((corner) => positions[indices[face * 3 + corner]!]!) as [
        Vec3,
        Vec3,
        Vec3,
      ];
      const normal = cross(subtract(b, a), subtract(c, a));
      const size = Math.hypot(...normal);
      if (size === 0) continue;
      const middle = scale(add(add(a, b), c), 1 / 3);
      const tip = add(middle, scale(normal, (fit.span * 0.045) / size));
      this.#line(this.at(middle), this.at(tip));
    }
    this.#marks.strokeStyle = color;
    this.#marks.lineWidth = 1.25;
    this.#marks.stroke();
  }

  /** Where a world point is drawn, in CSS pixels. */
  at(point: Vec3): Point {
    return this.#project!(point);
  }

  /** The drawn vertex closest to a pointer, if one is within reach. */
  nearest(point: Point, candidates: Iterable<number> | null, reach: number): number | null {
    if (!this.#frame) return null;
    let best: number | null = null;
    let bestDistance = reach;
    for (const index of candidates ?? this.#frame.positions.keys()) {
      const { x, y } = this.at(this.#frame.positions[index]!);
      const distance = Math.hypot(x - point.x, y - point.y);
      if (distance <= bestDistance) [best, bestDistance] = [index, distance];
    }
    return best;
  }

  hitsObstacle(point: Point, margin: number): boolean {
    const obstacle = this.#frame?.obstacle;
    if (!obstacle || !this.#lens) return false;
    const [start, end] = [this.at(obstacle.start), this.at(obstacle.end)];
    const [dx, dy] = [end.x - start.x, end.y - start.y];
    const length = dx * dx + dy * dy;
    const along = length ? ((point.x - start.x) * dx + (point.y - start.y) * dy) / length : 0;
    const share = Math.min(1, Math.max(0, along));
    const reach =
      (obstacle.radius + obstacle.thickness) * this.#lens.scaleAt(obstacleCenter(obstacle));
    return (
      Math.hypot(point.x - start.x - dx * share, point.y - start.y - dy * share) <= reach + margin
    );
  }

  /** Follows a pointer in the plane that faces the viewer. */
  mover(origin: Vec3, from: Point): (to: Point) => Vec3 {
    const { right, up, scaleAt } = this.#lens!;
    const pixels = scaleAt(origin);
    return (to) =>
      add(origin, add(scale(right, (to.x - from.x) / pixels), scale(up, (from.y - to.y) / pixels)));
  }

  dispose() {
    this.#renderer.dispose();
  }
}

export const obstacleCenter = ({ start, end }: Collider): Vec3 => scale(add(start, end), 0.5);
