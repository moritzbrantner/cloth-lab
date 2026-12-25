"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { useShowcaseTheme } from "@moritzbrantner/ui/shell";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";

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
  onPress?(view: Viewport, point: Point, touch: boolean): Drag;
  /** Shown over the view while there is nothing to draw yet. */
  message?: ReactNode;
  className?: string;
}) {
  const { frames, camera, debug, selected = null } = props;
  const [failure, setFailure] = useState<"unavailable" | "lost" | null>(null);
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
    const scene = sceneRef.current!;
    try {
      viewRef.current = new Viewport(scene, overlay);
    } catch {
      setFailure("unavailable");
      return;
    }
    const lost = (event: Event) => {
      // Without this the browser never gives the context back.
      event.preventDefault();
      setFailure("lost");
    };
    const restored = () => {
      setFailure(null);
      drawRef.current();
    };
    scene.addEventListener("webglcontextlost", lost);
    scene.addEventListener("webglcontextrestored", restored);
    const draw = () => drawRef.current();
    const unsubscribe = frames.subscribe(draw);
    const resize = new ResizeObserver(draw);
    resize.observe(overlay);
    draw();
    return () => {
      scene.removeEventListener("webglcontextlost", lost);
      scene.removeEventListener("webglcontextrestored", restored);
      unsubscribe();
      resize.disconnect();
      viewRef.current?.dispose();
      viewRef.current = null;
    };
  }, [frames]);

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
    <div
      className={cn(
        "relative h-[46dvh] w-full overflow-hidden rounded-md border border-border bg-muted/40 sm:h-[min(62dvh,36rem)]",
        props.className,
      )}
    >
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
          const drag = props.onPress?.(view, from, event.pointerType === "touch") ?? null;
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
      {failure ? (
        <Notice>
          <p>
            {failure === "lost"
              ? "The browser stopped drawing. The picture usually returns by itself."
              : "This browser cannot draw in 3D because WebGL is missing or switched off. The numbers on this page still work."}
          </p>
          {failure === "lost" ? <ReloadButton /> : null}
        </Notice>
      ) : props.message ? (
        <Notice>{props.message}</Notice>
      ) : null}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 bg-muted p-6 text-center text-sm">
      {children}
    </div>
  );
}

export function ReloadButton() {
  return (
    <Button variant="outline" onClick={() => window.location.reload()}>
      Reload the page
    </Button>
  );
}
