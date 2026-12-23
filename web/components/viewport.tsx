"use client";

import { useShowcaseTheme } from "@moritzbrantner/ui/shell";
import { type PointerEvent, useEffect, useRef } from "react";

import type { Feed } from "../lib/playback";
import { type Camera, type Frame, orbit } from "../lib/scene";
import { type DebugView, type Point, Viewport } from "../lib/viewport";

/** What a drag does. `null` turns the camera instead. */
export type Drag = { move(point: Point): void; end(): void } | null;

export function ClothViewport(props: {
  label: string;
  frames: Feed<Frame>;
  camera: Camera;
  onCamera(camera: Camera): void;
  debug: DebugView;
  selected?: number | "obstacle" | null;
  onPress?(view: Viewport, point: Point): Drag;
  onError(message: string): void;
}) {
  const { frames, camera, debug, selected = null, onError } = props;
  const dark = useShowcaseTheme() === "dark";
  const sceneRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<Viewport | null>(null);
  const drawRef = useRef(() => {});
  const dragRef = useRef<{ pointer: number; drag: Drag; from: Point; camera: Camera } | null>(null);

  useEffect(() => {
    drawRef.current = () => {
      if (frames.value) viewRef.current?.draw(frames.value, { camera, debug, dark, selected });
    };
    drawRef.current();
  }, [frames, camera, debug, dark, selected]);

  useEffect(() => {
    const overlay = overlayRef.current!;
    try {
      viewRef.current = new Viewport(sceneRef.current!, overlay);
    } catch {
      onError("This browser could not start WebGL, so nothing can be drawn.");
      return;
    }
    const draw = () => drawRef.current();
    const unsubscribe = frames.subscribe(draw);
    const resize = new ResizeObserver(draw);
    resize.observe(overlay);
    draw();
    return () => {
      unsubscribe();
      resize.disconnect();
      viewRef.current?.dispose();
      viewRef.current = null;
    };
  }, [frames, onError]);

  const at = (event: PointerEvent): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const finish = (event: PointerEvent) => {
    if (dragRef.current?.pointer !== event.pointerId) return;
    dragRef.current.drag?.end();
    dragRef.current = null;
  };

  return (
    <div className="relative h-[46dvh] w-full overflow-hidden rounded-md border border-border bg-muted/40 sm:h-[min(62dvh,36rem)]">
      <canvas ref={sceneRef} aria-hidden="true" className="absolute inset-0 size-full" />
      <canvas
        ref={overlayRef}
        role="img"
        aria-label={props.label}
        className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing"
        onPointerDown={(event) => {
          const view = viewRef.current;
          if (!view || !frames.value || dragRef.current) return;
          const from = at(event);
          const drag = props.onPress?.(view, from) ?? null;
          dragRef.current = { pointer: event.pointerId, drag, from, camera };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const active = dragRef.current;
          if (active?.pointer !== event.pointerId) return;
          const point = at(event);
          if (active.drag) active.drag.move(point);
          else {
            const { from } = active;
            props.onCamera(orbit(active.camera, point.x - from.x, point.y - from.y));
          }
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  );
}
