import { expect, test } from "bun:test";

import { planPinRestoration } from "../../lib/pin-restoration";
import type { Vec3 } from "../../lib/scene";

const target = (x: number): Vec3 => [x, x + 1, x + 2];

test("keeps mannequin attachments across a rebuild", () => {
  expect(
    planPinRestoration(
      [3, 9],
      [3, 9],
      [
        { index: 3, target: target(1), attached: true },
        { index: 9, target: target(2), attached: true },
      ],
    ),
  ).toEqual([
    { kind: "keep-attached", index: 3 },
    { kind: "keep-attached", index: 9 },
  ]);
});

test("keeps a detached pin detached", () => {
  expect(
    planPinRestoration(
      [3, 9],
      [3, 9],
      [
        { index: 3, target: target(4), attached: false },
        { index: 9, target: target(2), attached: true },
      ],
    ),
  ).toEqual([
    { kind: "replace-detached", index: 3, target: target(4) },
    { kind: "keep-attached", index: 9 },
  ]);
});

test("removes deleted pins and adds the visitor's own", () => {
  expect(
    planPinRestoration(
      [3, 9],
      [3, 9],
      [
        { index: 9, target: target(2), attached: true },
        { index: 12, target: target(7), attached: false },
      ],
    ),
  ).toEqual([
    { kind: "remove", index: 3 },
    { kind: "keep-attached", index: 9 },
    { kind: "add-detached", index: 12, target: target(7) },
  ]);
});

test("fails when a mannequin attachment cannot be restored", () => {
  expect(() =>
    planPinRestoration([], [], [{ index: 3, target: target(1), attached: true }]),
  ).toThrow("saved mannequin attachment is unavailable");
});
