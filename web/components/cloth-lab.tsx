"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Checkbox } from "@moritzbrantner/ui/components/stable/checkbox";
import { Label } from "@moritzbrantner/ui/components/stable/label";
import {
  PageContent,
  PageDescription,
  PageHeader,
  PageTitle,
  Surface,
  SurfaceContent,
} from "@moritzbrantner/ui/shell";
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";

import { Feed, stepMs, stepsDue } from "../lib/playback";
import { useQuery } from "../lib/query";
import { type Frame, startCamera } from "../lib/scene";
import {
  type Catalog,
  type Obstacle,
  type Readout,
  type Settings,
  Simulation,
  type Source,
  loadSolver,
} from "../lib/simulation";
import { type DebugView, type Point, type Viewport, obstacleCenter } from "../lib/viewport";
import { Amount, CameraControls, Facts, Group, Pick } from "./controls";
import { ClothViewport, type Drag, ReloadButton } from "./viewport";

const fabrics = [
  { key: "cotton-like", label: "Cotton-like" },
  { key: "denim-like", label: "Denim-like" },
  { key: "silk-like", label: "Silk-like" },
  { key: "leather-like", label: "Leather-like" },
];

const debugViews: { key: DebugView; label: string; hint: string }[] = [
  { key: "surface", label: "Surface", hint: "The cloth as a shaded surface." },
  { key: "wireframe", label: "Wireframe", hint: "The triangles the cloth is made of." },
  {
    key: "constraints",
    label: "Constraints",
    hint: "Blue lines resist stretching, orange lines resist folding.",
  },
  { key: "normals", label: "Normals", hint: "Short lines show which way the cloth faces." },
];

type Tool = "drag" | "pin" | "unpin" | "obstacle" | "camera";

const tools: { key: Tool; label: string; hint: string }[] = [
  { key: "drag", label: "Pull cloth", hint: "Drag the cloth to pull it." },
  {
    key: "pin",
    label: "Set pins",
    hint: "Press on the cloth to fix a point in place. Drag a pin, an orange dot, to move it.",
  },
  { key: "unpin", label: "Remove pins", hint: "Press on a pin, an orange dot, to let go of it." },
  { key: "obstacle", label: "Move obstacle", hint: "Drag the obstacle into the cloth." },
  {
    key: "camera",
    label: "Turn camera",
    hint: "Drag anywhere in the view to turn the camera. Zoom is under Camera.",
  },
];

/** How far a press may miss, in CSS pixels. A finger is less exact than a mouse. */
const reach = {
  mouse: { cloth: 22, pin: 14, obstacle: 12 },
  touch: { cloth: 32, pin: 26, obstacle: 20 },
};

const startSettings: Settings = {
  gravity: -9.81,
  iterations: 12,
  damping: 0.995,
  selfCollision: false,
  selfThickness: 0.04,
  motion: "walk",
  motionSpeed: 1,
};

const solverKeys = [
  "gravity",
  "iterations",
  "damping",
  "selfCollision",
  "selfThickness",
] as const satisfies (keyof Settings)[];

const startColumns = 14;
const largestFile = 5_000_000;
/** Above this, one step with self collision can block the page for seconds. */
const selfCollisionLimit = 2500;

const startObstacle: Obstacle = {
  kind: "none",
  x: 1.04,
  y: -0.58,
  z: 0.88,
  radius: 0.28,
  thickness: 0.025,
  length: 1.04,
};

const limits = { x: [-1, 3], y: [-2, 1], z: [-1, 3] } as const;
const within = (value: number, [low, high]: readonly [number, number]) =>
  Math.min(high, Math.max(low, value));

type Upload = Extract<Source, { kind: "upload" }>;
type Choice = { garment: string; fabric: string };

const startChoice: Choice = { garment: "t-shirt", fabric: "cotton-like" };
const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function ClothLab() {
  return (
    <Suspense fallback={<Lab choice={startChoice} choose={() => {}} />}>
      <LinkedLab />
    </Suspense>
  );
}

function LinkedLab() {
  const [query, setQuery] = useQuery();
  const garment = query.get("garment") ?? startChoice.garment;
  const asked = query.get("fabric");
  const fabric = fabrics.some(({ key }) => key === asked) ? asked! : startChoice.fabric;
  return (
    <Lab
      choice={{ garment, fabric }}
      choose={(next) =>
        setQuery(
          {
            garment: next.garment === startChoice.garment ? undefined : next.garment,
            fabric: next.fabric === startChoice.fabric ? undefined : next.fabric,
          },
          "push",
        )
      }
    />
  );
}

function Lab({ choice, choose }: { choice: Choice; choose(choice: Choice): void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [opening, setOpening] = useState(false);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [columns, setColumns] = useState(startColumns);
  const [settings, setSettings] = useState(startSettings);
  const [obstacle, setObstacle] = useState(startObstacle);
  const [tool, setTool] = useState<Tool>("drag");
  const [debug, setDebug] = useState<DebugView>("surface");
  const [camera, setCamera] = useState(startCamera);
  const [playing, setPlaying] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [readout, setReadout] = useState<Readout | null>(null);
  const [hasMannequin, setHasMannequin] = useState(true);
  /** Counts up to build the garment again with the pins it comes with. */
  const [fresh, setFresh] = useState(0);
  /** One solver step takes longer than the time it stands for. */
  const [slow, setSlow] = useState(false);
  const [frames] = useState(() => new Feed<Frame>());

  const simulation = useRef<{ current: Simulation; shape: string | Upload } | null>(null);
  /** Set once the visitor changes the obstacle. Until then every garment brings its own. */
  const ownObstacle = useRef<Obstacle | null>(null);
  const latest = useRef(settings);
  latest.current = settings;

  const garments = catalog?.garments;
  const garment = garments?.find(({ key }) => key === choice.garment) ?? garments?.[1];
  const garmentKey = garment?.key;

  /** Runs one change on the solver and shows its result or its complaint. */
  const change = useCallback(
    (action: (current: Simulation) => void) => {
      const current = simulation.current?.current;
      if (!current) return false;
      try {
        action(current);
        frames.set(current.frame);
        setReadout(current.readout());
        setProblem(null);
        return true;
      } catch (error) {
        setProblem(reasonOf(error));
        return false;
      }
    },
    [frames],
  );

  useEffect(() => {
    loadSolver().then(setCatalog, () => setFailed(true));
    return () => {
      simulation.current?.current.free();
      simulation.current = null;
    };
  }, []);

  useEffect(() => {
    if (!garmentKey) return;
    const source: Source = upload ?? { kind: "template", key: garmentKey, columns };
    const shape = upload ?? `${garmentKey} ${columns} ${fresh}`;
    const old = simulation.current;
    let next: Simulation | undefined;
    try {
      next = new Simulation(source, choice.fabric);
      next.apply(latest.current);
      if (old?.shape === shape) next.restorePins(old.current.savePins());
      if (ownObstacle.current) next.setObstacle(ownObstacle.current, true);
    } catch (error) {
      next?.free();
      setProblem(reasonOf(error));
      if (upload) setUpload(null);
      return;
    }
    old?.current.free();
    simulation.current = { current: next, shape };
    const shown = next.obstacle();
    setObstacle((current) => ({
      ...current,
      ...shown,
      kind: shown?.kind ?? "none",
      length: shown?.kind === "capsule" ? shown.length : current.length,
    }));
    setHasMannequin(next.hasMannequin);
    setSelected(null);
    change(() => {});
  }, [garmentKey, upload, columns, fresh, choice.fabric, change]);

  useEffect(() => {
    change((current) => current.apply(settings));
  }, [settings, change]);

  // Only the visitor starts motion when the system asks for less of it.
  useEffect(() => {
    if (prefersStill()) setPlaying(false);
  }, []);

  useEffect(() => {
    if (!playing) return;
    setSlow(false);
    let cost = 0;
    let handle = 0;
    let before: number | null = null;
    let waiting = 0;
    let shownAt = 0;
    const tick = (now: number) => {
      handle = requestAnimationFrame(tick);
      const current = simulation.current?.current;
      const due = stepsDue(waiting, before === null ? 0 : now - before);
      before = now;
      waiting = due.waitingMs;
      if (!current || due.steps === 0) return;
      try {
        cost += (current.advance(due.steps) - cost) * 0.1;
      } catch (error) {
        setPlaying(false);
        setProblem(`The simulation stopped: ${reasonOf(error)}`);
        return;
      }
      frames.set(current.frame);
      if (now - shownAt >= 250) {
        shownAt = now;
        setReadout(current.readout());
        setSlow(cost > stepMs);
      }
    };
    handle = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(handle);
      change(() => {});
    };
  }, [playing, frames, change]);

  function moveObstacle(next: Obstacle, refit: boolean) {
    if (change((current) => current.setObstacle(next, refit))) {
      ownObstacle.current = next;
      setObstacle(next);
    }
  }

  function press(view: Viewport, point: Point, touch: boolean): Drag {
    const frame = frames.value!;
    const near = reach[touch ? "touch" : "mouse"];
    if (tool === "camera") return null;
    if (tool === "obstacle") {
      if (!frame.obstacle || !view.hitsObstacle(point, near.obstacle)) return null;
      const target = view.mover(obstacleCenter(frame.obstacle), point);
      let moved = obstacle;
      return {
        move(to) {
          const [x, y, z] = target(to);
          moved = {
            ...obstacle,
            x: within(x, limits.x),
            y: within(y, limits.y),
            z: within(z, limits.z),
          };
          moveObstacle(moved, false);
        },
        end: () => moveObstacle(moved, true),
      };
    }
    const pinned = view.nearest(point, frame.pinned, near.pin);
    if (tool === "unpin") {
      if (pinned === null) return null;
      change((current) => current.unpin([pinned]));
      return { move() {}, end() {} };
    }
    const index = (tool === "pin" ? pinned : null) ?? view.nearest(point, null, near.cloth);
    if (index === null) return null;
    if (tool === "drag" && frame.pinned.includes(index)) {
      setProblem("This point is pinned. Use Set pins to move it or Remove pins to let it go.");
      return { move() {}, end() {} };
    }
    const started = change((current) => {
      if (tool === "drag") current.beginDrag(index);
      else if (!frame.pinned.includes(index)) current.pin(index);
    });
    if (!started) return null;
    const session = simulation.current;
    const target = view.mover(frame.positions[index]!, point);
    setSelected(index);
    return {
      move: (to) =>
        void change((current) =>
          tool === "drag" ? current.dragTo(target(to)) : current.movePin(index, target(to)),
        ),
      end() {
        setSelected(null);
        // A new garment may have replaced the one this drag started on.
        if (tool === "drag" && simulation.current === session) {
          change((current) => current.endDrag());
        }
      },
    };
  }

  async function openFile(file: File) {
    const format = file.name.toLowerCase().split(".").at(-1);
    if (format !== "obj" && format !== "glb") {
      setFileProblem(`${file.name} is not an OBJ or GLB file.`);
      return;
    }
    if (file.size > largestFile) {
      setFileProblem(`${file.name} is larger than 5 MB. Export the garment with fewer points.`);
      return;
    }
    setFileProblem(null);
    setOpening(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Reading a large file blocks the page, so the button must change first.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const next: Upload = { kind: "upload", name: file.name, format, bytes };
      // A file that does not work must not replace the garment on screen.
      const trial = new Simulation(next, choice.fabric);
      const points = trial.frame.positions.length;
      trial.free();
      if (points > selfCollisionLimit) {
        setSettings((now) => ({ ...now, selfCollision: false }));
      }
      setPlaying(false);
      setTool("pin");
      setUpload(next);
    } catch (error) {
      setFileProblem(`${file.name} could not be opened: ${reasonOf(error)}.`);
    } finally {
      setOpening(false);
    }
  }

  function closeFile() {
    setUpload(null);
    setFileProblem(null);
    setTool("drag");
    setPlaying(!prefersStill());
  }

  const set = (next: Partial<Settings>) => setSettings({ ...settings, ...next });
  const ready = readout !== null;

  return (
    <PageContent className="grid-cols-1">
      <PageHeader>
        <div className="grid gap-1">
          <PageTitle>Pull, pin and drape a garment</PageTitle>
          <PageDescription>
            Drag the cloth to pull it. A Rust solver moves it, and the same input always gives the
            same folds.
          </PageDescription>
        </div>
      </PageHeader>
      <Surface aria-label="Garment simulation" className="grid gap-4 overflow-clip">
        <SurfaceContent className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_auto_1fr] lg:gap-x-6">
          {/* On a phone the view stays in sight while the settings scroll below it. */}
          <div className="min-w-0 max-lg:z-10 max-lg:bg-background max-lg:[@media(min-height:40rem)]:sticky max-lg:[@media(min-height:40rem)]:top-0">
            <ClothViewport
              className="h-[38dvh] max-lg:shadow-md sm:h-[38dvh] lg:h-[min(54dvh,36rem)]"
              label="Simulated garment"
              frames={frames}
              camera={camera}
              onCamera={setCamera}
              debug={debug}
              selected={tool === "obstacle" ? "obstacle" : selected}
              onPress={press}
              message={
                failed ? (
                  <>
                    <p>
                      The solver did not load. Check your connection, or try a browser that supports
                      WebAssembly.
                    </p>
                    <ReloadButton />
                  </>
                ) : ready ? null : (
                  <p>Loading the solver</p>
                )
              }
            />
          </div>
          <div className="grid min-w-0 content-start gap-4">
            <div className="grid gap-2">
              <div
                role="group"
                aria-label="What a drag does"
                className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap"
              >
                {tools.map(({ key, label }) => (
                  <Button
                    key={key}
                    variant={key === tool ? "default" : "outline"}
                    aria-pressed={key === tool}
                    className="px-1 sm:px-4"
                    onClick={() => setTool(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {tool === "obstacle" && obstacle.kind === "none" ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <p>There is no obstacle yet.</p>
                  <Button
                    variant="outline"
                    disabled={!ready}
                    onClick={() => moveObstacle({ ...obstacle, kind: "sphere" }, true)}
                  >
                    Add a ball
                  </Button>
                </div>
              ) : (
                <p className="text-sm">
                  {tools.find(({ key }) => key === tool)!.hint}
                  {tool === "camera" ? null : " Drag beside it to turn the camera."}
                </p>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
              <Button
                className="px-1 sm:px-4"
                disabled={!ready}
                onClick={() => setPlaying(!playing)}
              >
                {playing ? "Pause" : "Play"}
              </Button>
              <Button
                variant="outline"
                className="px-1 sm:px-4"
                disabled={!ready}
                onClick={() => {
                  setPlaying(false);
                  change((current) => current.advance(1));
                }}
              >
                Step
              </Button>
              <Button
                variant="outline"
                className="px-1 sm:px-4"
                disabled={!ready}
                onClick={() => {
                  if (change((current) => current.reset())) setPlaying(!prefersStill());
                }}
              >
                Restart
              </Button>
              <Button
                variant="outline"
                className="px-1 sm:px-4"
                disabled={!readout?.pins}
                onClick={() => change((current) => current.unpin(current.frame.pinned))}
              >
                Clear pins
              </Button>
            </div>
            <p
              role="status"
              // The step number changes all the time; only problems are worth reading out.
              aria-live={problem || !readout ? "polite" : "off"}
              className="min-h-5 text-sm"
            >
              {problem ??
                (readout
                  ? `Step ${readout.step}, state ${readout.fingerprint}`
                  : failed
                    ? "The solver did not load"
                    : "Loading solver")}
            </p>
            {slow ? (
              <p className="text-sm">
                This is too much work for real time here, so the cloth moves in slow motion. Use
                fewer points or turn off self collision.
              </p>
            ) : null}
            {readout?.pins === 0 && upload ? (
              <p className="text-sm">
                Nothing holds this garment yet. Pin a point or two, then press Play.
              </p>
            ) : null}
            {readout?.pins === 0 && !upload ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <p>No pin holds the cloth, so it can fall out of view.</p>
                <Button variant="outline" onClick={() => setFresh(fresh + 1)}>
                  Put the pins back
                </Button>
              </div>
            ) : null}
          </div>
          <aside
            aria-label="Settings"
            className="grid min-w-0 content-start gap-4 max-lg:[&_:is(input,select,button,summary)]:scroll-mt-[42dvh] lg:col-start-2 lg:row-span-3 lg:row-start-1"
          >
            <Pick
              label="Garment"
              value={upload ? "upload" : (garment?.key ?? choice.garment)}
              options={[
                ...(garments ?? [{ key: choice.garment, label: "T-shirt" }]),
                ...(upload ? [{ key: "upload", label: upload.name }] : []),
              ]}
              onChange={(key) => {
                if (key === "upload") return;
                if (upload) closeFile();
                choose({ ...choice, garment: key });
              }}
            />
            <p className="-mt-2 text-sm text-muted-foreground">
              {upload
                ? "Only the shape comes from the file, not its seams, fabric or colours."
                : garment?.summary}
            </p>
            <div className="grid gap-2">
              <FileButton onFile={openFile} disabled={!ready || opening} opening={opening} />
              {upload ? (
                <Button variant="outline" onClick={closeFile}>
                  Back to the {garment?.label ?? "sample"}
                </Button>
              ) : null}
              {fileProblem ? (
                <p role="alert" className="text-sm text-destructive">
                  {fileProblem}
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                Up to 5 MB, one unit is one metre, no animation or skeleton. The file stays on your
                device.
              </p>
            </div>
            <Pick
              label="Fabric"
              value={choice.fabric}
              options={fabrics}
              onChange={(fabric) => choose({ ...choice, fabric })}
            />
            <Pick
              label="Show"
              value={debug}
              options={debugViews}
              onChange={(key) => setDebug(key as DebugView)}
            />
            <p className="-mt-2 text-sm text-muted-foreground">
              {debugViews.find(({ key }) => key === debug)!.hint}
            </p>
            <Group title="Solver" open>
              <Amount
                label="Points across"
                help={
                  upload
                    ? "An opened file brings its own points."
                    : "More points give finer folds and slower steps."
                }
                value={columns}
                min={6}
                max={40}
                step={1}
                whole
                disabled={upload !== null}
                onChange={setColumns}
              />
              <Amount
                label="Gravity"
                help="Below zero pulls down, zero is weightless, above zero lifts the cloth."
                unit="m/s²"
                value={settings.gravity}
                min={-20}
                max={5}
                step={0.1}
                digits={2}
                onChange={(gravity) => set({ gravity })}
              />
              <Amount
                label="Passes per step"
                help="Few passes make the cloth rubbery. More keep its length and take longer."
                value={settings.iterations}
                min={2}
                max={24}
                step={1}
                whole
                onChange={(iterations) => set({ iterations })}
              />
              <Amount
                label="Speed kept"
                help="The share kept each step. Lower values let the cloth settle sooner."
                value={settings.damping}
                min={0.9}
                max={1}
                step={0.001}
                digits={3}
                onChange={(damping) => set({ damping })}
              />
              <SelfCollision
                settings={settings}
                tooLarge={(readout?.vertices ?? 0) > selfCollisionLimit}
                onChange={set}
              />
              <Button
                variant="outline"
                disabled={
                  columns === startColumns &&
                  solverKeys.every((key) => settings[key] === startSettings[key])
                }
                onClick={() => {
                  setColumns(startColumns);
                  const { motion, motionSpeed } = settings;
                  setSettings({ ...startSettings, motion, motionSpeed });
                }}
              >
                Reset solver settings
              </Button>
            </Group>
            <Group title="Mannequin">
              {hasMannequin ? null : (
                <p className="text-sm text-muted-foreground">This garment comes without one.</p>
              )}
              <Pick
                label="Motion"
                value={settings.motion}
                options={catalog?.motions ?? [{ key: "walk", label: "Walk" }]}
                disabled={!hasMannequin}
                onChange={(motion) => set({ motion })}
              />
              <Amount
                label="Speed"
                unit="×"
                value={settings.motionSpeed}
                min={0}
                max={3}
                step={0.1}
                digits={2}
                disabled={!hasMannequin}
                onChange={(motionSpeed) => set({ motionSpeed })}
              />
            </Group>
            <ObstacleControls
              obstacle={obstacle}
              onChange={(next) => moveObstacle({ ...obstacle, ...next }, true)}
            />
            <CameraControls camera={camera} onChange={setCamera} />
          </aside>
          {readout ? <SolverFacts readout={readout} obstacle={obstacle} /> : null}
        </SurfaceContent>
      </Surface>
    </PageContent>
  );
}

function FileButton(props: { disabled: boolean; opening: boolean; onFile(file: File): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        aria-label="Garment file"
        accept=".obj,.glb,model/gltf-binary"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) props.onFile(file);
        }}
      />
      <Button variant="outline" disabled={props.disabled} onClick={() => input.current?.click()}>
        {props.opening ? "Opening the file" : "Open your own OBJ or GLB file"}
      </Button>
    </>
  );
}

function SelfCollision(props: {
  settings: Settings;
  tooLarge: boolean;
  onChange(next: Partial<Settings>): void;
}) {
  const { settings, tooLarge, onChange } = props;
  const id = useId();
  return (
    <>
      <div className="-ml-3 flex items-center">
        <Checkbox
          id={id}
          aria-describedby={`${id}-help`}
          checked={settings.selfCollision}
          disabled={tooLarge && !settings.selfCollision}
          onCheckedChange={(checked) => onChange({ selfCollision: checked === true })}
        />
        <Label htmlFor={id} className="min-h-10 flex-1 cursor-pointer">
          Self collision
        </Label>
      </div>
      <p id={`${id}-help`} className="-mt-3 text-sm text-muted-foreground">
        {tooLarge
          ? `Not available above ${selfCollisionLimit} points, because the page would stop answering.`
          : "Keeps layers of the cloth from passing through each other. Slow with many points."}
      </p>
      <Amount
        label="Cloth thickness"
        unit="m"
        value={settings.selfThickness}
        min={0.005}
        max={0.08}
        step={0.005}
        digits={3}
        help="The distance kept between two layers."
        disabled={!settings.selfCollision}
        onChange={(selfThickness) => onChange({ selfThickness })}
      />
    </>
  );
}

const obstacleFields = [
  { key: "x", label: "Obstacle X", min: limits.x[0], max: limits.x[1], step: 0.01, digits: 2 },
  { key: "y", label: "Obstacle Y", min: limits.y[0], max: limits.y[1], step: 0.01, digits: 2 },
  { key: "z", label: "Obstacle Z", min: limits.z[0], max: limits.z[1], step: 0.01, digits: 2 },
  { key: "radius", label: "Radius", min: 0.05, max: 0.8, step: 0.01, digits: 2 },
  { key: "thickness", label: "Contact distance", min: 0, max: 0.15, step: 0.005, digits: 3 },
  { key: "length", label: "Capsule length", min: 0.1, max: 2, step: 0.02, digits: 2 },
] as const;

function ObstacleControls(props: { obstacle: Obstacle; onChange(next: Partial<Obstacle>): void }) {
  const { obstacle, onChange } = props;
  return (
    <Group title="Obstacle">
      <Pick
        label="Shape"
        value={obstacle.kind}
        options={[
          { key: "none", label: "None" },
          { key: "sphere", label: "Sphere" },
          { key: "capsule", label: "Capsule" },
        ]}
        onChange={(kind) => onChange({ kind: kind as Obstacle["kind"] })}
      />
      {obstacleFields.map(({ key, ...field }) => (
        <Amount
          key={key}
          {...field}
          unit="m"
          value={obstacle[key]}
          disabled={key === "length" ? obstacle.kind !== "capsule" : obstacle.kind === "none"}
          onChange={(value) => onChange({ [key]: value })}
        />
      ))}
    </Group>
  );
}

function SolverFacts({ readout, obstacle }: { readout: Readout; obstacle: Obstacle }) {
  const { selfCollision, mannequin } = readout;
  return (
    <section aria-labelledby="solver-numbers" className="min-w-0">
      <h2 id="solver-numbers" className="pb-1 text-sm font-medium">
        Numbers from the solver
      </h2>
      <Facts
        label="Solver state"
        facts={[
          ["Vertices", readout.vertices],
          ["Faces", readout.faces],
          ["Pins", readout.pins],
          ["Stretch constraints", readout.stretchConstraints],
          ["Bending constraints", readout.bendingConstraints],
          ["Largest stretch error", readout.stretchError.toExponential(2)],
          ["Largest bending error", readout.bendingError.toExponential(2)],
          ["Contacts solved", readout.contacts],
          ["Friction corrections", readout.friction],
          ["Self collision pairs", selfCollision ? selfCollision.candidates : "off"],
          ["Self collision tests", selfCollision ? selfCollision.tests : "off"],
          ["Self collision fixes", selfCollision ? selfCollision.projections : "off"],
          [
            "Mannequin",
            mannequin ? `${mannequin.joints} joints, ${mannequin.colliders} colliders` : "none",
          ],
          ["Motion time", mannequin ? `${mannequin.seconds.toFixed(2)} s` : "none"],
          ["Obstacle", obstacle.kind],
          ["Shape hash", readout.assetFingerprint || "none"],
        ]}
      />
    </section>
  );
}
