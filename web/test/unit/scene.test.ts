import { expect, test } from "bun:test";

import { runSteps, stepMs, stepsDue } from "../../lib/playback";
import {
  type Camera,
  type Vec3,
  basis,
  capsuleMesh,
  cross,
  dot,
  fitTo,
  lens,
  orbit,
  startCamera,
  subtract,
  turnFromY,
} from "../../lib/scene";

const fit = { center: [1, 2, 3] as Vec3, span: 2 };

function project(camera: Camera, point: Vec3) {
  const { viewMatrix: view, projectionMatrix: projection } = lens(camera, fit, 800, 600);
  const by = (matrix: number[], [x, y, z, w]: number[]) =>
    [0, 1, 2, 3].map(
      (row) =>
        matrix[row]! * x! + matrix[row + 4]! * y! + matrix[row + 8]! * z! + matrix[row + 12]! * w!,
    );
  const [x, y, , w] = by(projection, by(view, [...point, 1]));
  return [(x! / w! + 1) * 400, (1 - y! / w!) * 300] as const;
}

test("the camera axes are a right-handed frame at every angle", () => {
  for (const yaw of [-180, -36, 0, 77]) {
    for (const pitch of [-80, 0, 33, 80]) {
      const { right, up, back } = basis({ ...startCamera, yaw, pitch });
      for (const [index, value] of cross(right, up).entries())
        expect(value).toBeCloseTo(back[index]!);
      expect(dot(back, back)).toBeCloseTo(1);
    }
  }
});

test("the center lands in the middle and pan moves it by a share of the view", () => {
  const [x, y] = project(startCamera, fit.center);
  expect([x, y]).toEqual([expect.closeTo(400), expect.closeTo(300)]);
  const [panX, panY] = project({ ...startCamera, panX: 0.25, panY: 0.1 }, fit.center);
  expect([panX, panY]).toEqual([expect.closeTo(600), expect.closeTo(360)]);
});

test("the pixel scale matches the projection, so a drag stays under the pointer", () => {
  const { right, scaleAt } = lens(startCamera, fit, 800, 600);
  const moved = fit.center.map((value, axis) => value + right[axis]! * 0.1) as Vec3;
  expect(project(startCamera, moved)[0] - 400).toBeCloseTo(0.1 * scaleAt(fit.center), 6);
});

test("nearer things look larger", () => {
  const { back, right } = basis(startCamera);
  const width = (toward: number) => {
    const at = fit.center.map((value, axis) => value + back[axis]! * toward) as Vec3;
    const side = at.map((value, axis) => value + right[axis]! * 0.1) as Vec3;
    return project(startCamera, side)[0] - project(startCamera, at)[0];
  };
  expect(width(1)).toBeGreaterThan(width(-1));
});

test("turning the camera wraps the yaw and stops at the poles", () => {
  expect(orbit({ ...startCamera, yaw: -179 }, 10, 0).yaw).toBeCloseTo(176.5);
  expect(orbit(startCamera, 0, 9999).pitch).toBe(80);
});

test("the fit holds the cloth and the contact shell of a collider", () => {
  const { center, span } = fitTo(
    [[0, 0, 0]],
    [{ kind: "sphere", start: [2, 0, 0], end: [2, 0, 0], radius: 0.5, thickness: 0.5 }],
  );
  expect(center).toEqual([1.5, 0, 0]);
  expect(span).toBe(3);
});

test("a capsule mesh is closed, outward and has the asked size", () => {
  const { positions, indices, normals } = capsuleMesh(0.5, 2);
  expect(Math.max(...positions.map(([, y]) => y))).toBeCloseTo(1.5);
  expect(Math.max(...positions.map(([x]) => x))).toBeCloseTo(0.5);
  let volume = 0;
  for (let index = 0; index < indices.length; index += 3) {
    const [a, b, c] = indices.slice(index, index + 3).map((corner) => positions[corner] as Vec3);
    const face = cross(subtract(b!, a!), subtract(c!, a!));
    expect(dot(face, normals![indices[index]!] as Vec3)).toBeGreaterThanOrEqual(-1e-12);
    volume += dot(a!, cross(b!, c!)) / 6;
  }
  const exact = Math.PI * 0.25 * 2 + (4 / 3) * Math.PI * 0.125;
  expect(volume).toBeGreaterThan(exact * 0.96);
  expect(volume).toBeLessThan(exact);
});

test("the capsule turns onto its axis, also when that points down", () => {
  for (const axis of [
    [1, 0, 0],
    [0, 0, -2],
    [0, -1, 0],
    [0.3, -0.4, 1],
  ] as Vec3[]) {
    const [x, y, z, w] = turnFromY(axis);
    const size = Math.hypot(...axis);
    const turned = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
    for (const [index, value] of turned.entries()) expect(value).toBeCloseTo(axis[index]! / size);
  }
});

test("steps follow real time and a slow frame drops time", () => {
  expect(stepsDue(0, stepMs / 2)).toEqual({ steps: 0, waitingMs: stepMs / 2 });
  expect(stepsDue(stepMs * 0.6, stepMs * 0.6).steps).toBe(1);
  const slow = stepsDue(0, 5000);
  expect(slow.steps).toBe(4);
  expect(slow.waitingMs).toBeLessThanOrEqual(stepMs);
});

test("slow steps are cut short so that the page keeps answering", () => {
  const count = (costMs: number) => {
    let [clock, steps] = [0, 0];
    const perStep = runSteps(
      4,
      () => {
        clock += costMs;
        steps += 1;
      },
      () => clock,
    );
    return { steps, perStep };
  };
  expect(count(1)).toEqual({ steps: 4, perStep: 1 });
  expect(count(20)).toEqual({ steps: 2, perStep: 20 });
  expect(count(300)).toEqual({ steps: 1, perStep: 300 });
});
