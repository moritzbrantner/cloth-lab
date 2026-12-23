import type { Vec3 } from "./scene";

export type SavedPin = { index: number; target: Vec3; attached: boolean };

export type PinOperation =
  | { kind: "keep-attached" | "remove"; index: number }
  | { kind: "replace-detached" | "add-detached"; index: number; target: Vec3 };

const validIndex = (value: number) => Number.isInteger(value) && value >= 0;

/** Plans how a rebuilt session gets the pins of the old one back. */
export function planPinRestoration(
  existingPinned: readonly number[],
  existingAttached: readonly number[],
  savedPins: readonly SavedPin[],
): PinOperation[] {
  if (!existingPinned.every(validIndex) || !existingAttached.every(validIndex)) {
    throw new Error("pin restoration metadata is invalid");
  }
  const attached = new Set(existingAttached);
  const saved = new Map<number, SavedPin>();
  for (const pin of savedPins) {
    if (!validIndex(pin.index) || !pin.target.every(Number.isFinite) || saved.has(pin.index)) {
      throw new Error("saved pin metadata is invalid");
    }
    saved.set(pin.index, pin);
  }

  const operations: PinOperation[] = [];
  for (const index of existingPinned) {
    const pin = saved.get(index);
    saved.delete(index);
    if (!pin) operations.push({ kind: "remove", index });
    else if (!pin.attached)
      operations.push({ kind: "replace-detached", index, target: pin.target });
    else if (attached.has(index)) operations.push({ kind: "keep-attached", index });
    else throw new Error("saved mannequin attachment is unavailable in rebuilt template");
  }
  for (const pin of saved.values()) {
    if (pin.attached) {
      throw new Error("saved mannequin attachment is unavailable in rebuilt template");
    }
    operations.push({ kind: "add-detached", index: pin.index, target: pin.target });
  }
  return operations;
}
