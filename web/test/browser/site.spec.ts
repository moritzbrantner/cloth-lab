import path from "node:path";

import { type Page, expect, test } from "@playwright/test";

const problems = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") found.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(problems.get(page)).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

const fact = (page: Page, name: string) =>
  page.getByText(name, { exact: true }).locator("xpath=following-sibling::dd");
const status = (page: Page) => page.getByRole("status");

const alert = (page: Page) => page.getByRole("main").getByRole("alert");

/** Opens a page with the solver paused at step 0. */
async function openPaused(page: Page, address = "./") {
  await page.goto(address);
  await expect(status(page)).toHaveText(/^Step \d+, state/);
  await page.getByRole("button", { name: "Pause" }).click();
}

async function steps(page: Page, count: number) {
  for (let step = 0; step < count; step += 1) {
    await page.getByRole("button", { name: "Step", exact: true }).click();
  }
}

async function restartPaused(page: Page) {
  await page.getByRole("button", { name: "Restart" }).click();
  await page.getByRole("button", { name: "Pause" }).click();
}

test("the cloth moves and is drawn", async ({ page }) => {
  await page.goto("./");
  await expect(status(page)).toHaveText(/^Step [1-9]\d*, state/);
  await expect(fact(page, "Mannequin")).toContainText("joints");
  await expect(page.locator("canvas").first()).toHaveAttribute("data-engine", /three/);
});

test("less motion means a paused start", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(status(page)).toHaveText(/^Step 0, state/);
  await page.getByRole("button", { name: "Play" }).click();
  await expect(status(page)).toHaveText(/^Step [1-9]\d*, state/);
});

test("the same steps give the same state", async ({ page }) => {
  await page.goto("./?garment=sheet");
  await expect(status(page)).toHaveText(/^Step \d+, state/);
  await page.getByRole("button", { name: "Pause" }).click();
  const states: string[] = [];
  for (let run = 0; run < 2; run += 1) {
    await page.getByRole("combobox", { name: "Fabric" }).selectOption("silk-like");
    await steps(page, 3);
    await expect(status(page)).toHaveText(/^Step 3,/);
    states.push((await status(page).innerText()).split("state ")[1]!);
    await page.getByRole("combobox", { name: "Fabric" }).selectOption("denim-like");
  }
  expect(states[0]).toBe(states[1]!);
});

test("garment and fabric are part of the address", async ({ page }) => {
  await openPaused(page);
  await page.getByRole("combobox", { name: "Garment" }).selectOption("Cape");
  await page.getByRole("combobox", { name: "Fabric" }).selectOption("Denim-like");
  await expect(page).toHaveURL(/\?garment=cape&fabric=denim-like$/);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Garment" })).toHaveValue("cape");
  await expect(page.getByRole("combobox", { name: "Fabric" })).toHaveValue("denim-like");
});

test("the sheet brings its capsule and the visitor can replace it", async ({ page }) => {
  await openPaused(page, "./?garment=sheet");
  await expect(fact(page, "Obstacle")).toHaveText("capsule");
  await page.locator("summary", { hasText: "Obstacle" }).click();
  await page.getByRole("combobox", { name: "Shape" }).selectOption("sphere");
  await expect(fact(page, "Obstacle")).toHaveText("sphere");
  await expect(page.getByRole("spinbutton", { name: "Capsule length" })).toBeDisabled();
});

test("exact settings reach the solver", async ({ page }) => {
  await openPaused(page);
  const before = await fact(page, "Vertices").innerText();
  const columns = page.getByRole("spinbutton", { name: "Points across" });
  await columns.fill("20");
  await columns.press("Enter");
  await expect(fact(page, "Vertices")).not.toHaveText(before);
  await page.getByRole("checkbox", { name: "Self collision" }).click();
  await steps(page, 1);
  await expect(fact(page, "Self collision tests")).toHaveText(/^\d+$/);
  await page.getByRole("button", { name: "Reset solver settings" }).click();
  await expect(fact(page, "Vertices")).toHaveText(before);
  await expect(fact(page, "Self collision tests")).toHaveText("off");
});

test("pins can be added, moved, kept over a fabric change and cleared", async ({ page }) => {
  await openPaused(page, "./?garment=sheet");
  await restartPaused(page);
  const pins = fact(page, "Pins");
  const before = Number(await pins.innerText());
  await page.getByRole("button", { name: "Set pins" }).click();
  const view = page.getByRole("img", { name: "Simulated garment" });
  await view.scrollIntoViewIfNeeded();
  const box = (await view.boundingBox())!;
  const [x, y] = [box.x + box.width * 0.5, box.y + box.height * 0.42];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 30, { steps: 3 });
  await page.mouse.up();
  await expect(pins).toHaveText(String(before + 1));
  await page.getByRole("combobox", { name: "Fabric" }).selectOption("leather-like");
  await expect(pins).toHaveText(String(before + 1));
  await page.getByRole("button", { name: "Clear pins" }).click();
  await expect(pins).toHaveText("0");
  await page.getByRole("button", { name: "Put the pins back" }).click();
  await expect(pins).toHaveText(String(before));
});

test("pulling the cloth changes its state", async ({ page }) => {
  await openPaused(page, "./?garment=sheet");
  await restartPaused(page);
  const before = await status(page).innerText();
  const view = page.getByRole("img", { name: "Simulated garment" });
  await view.scrollIntoViewIfNeeded();
  const box = (await view.boundingBox())!;
  const [x, y] = [box.x + box.width * 0.5, box.y + box.height * 0.42];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 3 });
  await page.mouse.up();
  await expect(status(page)).not.toHaveText(before);
});

test("on a phone the view stays in sight and answers a finger", async ({ page, isMobile }) => {
  test.skip(!isMobile, "needs touch");
  await openPaused(page, "./?garment=sheet");
  await restartPaused(page);
  const view = page.getByRole("img", { name: "Simulated garment" });
  await page.getByRole("spinbutton", { name: "Speed kept" }).scrollIntoViewIfNeeded();
  await expect(view).toBeInViewport({ ratio: 0.9 });
  const pins = Number(await fact(page, "Pins").innerText());
  await page.getByRole("button", { name: "Set pins" }).click();
  const box = (await view.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.42);
  await expect(fact(page, "Pins")).toHaveText(String(pins + 1));
});

test("dragging beside the cloth turns the camera", async ({ page }) => {
  await openPaused(page);
  await page.locator("summary", { hasText: "Camera" }).click();
  const yaw = page.getByRole("spinbutton", { name: "Yaw" });
  await expect(yaw).toHaveValue("-36");
  const view = page.getByRole("img", { name: "Simulated garment" });
  await view.scrollIntoViewIfNeeded();
  const box = (await view.boundingBox())!;
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 72, box.y + 12, { steps: 3 });
  await page.mouse.up();
  await expect(yaw).toHaveValue("-63");
  await page.getByRole("button", { name: "Reset camera" }).click();
  await expect(yaw).toHaveValue("-36");
});

test("a garment file opens and a wrong file is explained", async ({ page }) => {
  await openPaused(page);
  const file = page.getByLabel("Garment file");
  await file.setInputFiles(path.join(import.meta.dirname, "triangle.obj"));
  await expect(fact(page, "Vertices")).toHaveText("4");
  await expect(page.getByRole("combobox", { name: "Garment" })).toHaveValue("upload");
  await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(alert(page)).toHaveText("notes.txt is not an OBJ or GLB file.");
  const broken = { name: "broken.obj", mimeType: "text/plain", buffer: Buffer.from("v 0 0") };
  await file.setInputFiles(broken);
  await expect(alert(page)).toHaveText(
    "broken.obj could not be opened: invalid OBJ vertex at line 1.",
  );
  await expect(fact(page, "Vertices")).toHaveText("4");
  await page.getByRole("button", { name: "Back to the T-shirt" }).click();
  await expect(fact(page, "Mannequin")).toContainText("joints");
  await page.getByRole("combobox", { name: "Garment" }).selectOption("skirt");
  await expect(fact(page, "Vertices")).not.toHaveText("4");
});

test("without WebGL only the view says so", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      return String(args[0]).startsWith("webgl") ? null : Reflect.apply(get, this, args);
    } as typeof get;
  });
  await page.goto("./");
  await expect(page.getByText("This browser cannot draw in 3D")).toBeVisible();
  await expect(status(page)).toHaveText(/^Step [1-9]\d*, state/);
  // The renderer reports the missing context itself.
  problems.set(
    page,
    problems.get(page)!.filter((text) => !text.includes("WebGL")),
  );
});

test("the recorded run can be stepped through", async ({ page }) => {
  await page.goto("reference/");
  await expect(fact(page, "Step")).toHaveText(/^\d+$/);
  await page.getByRole("slider", { name: "Frame" }).press("End");
  await expect(fact(page, "Step")).toHaveText("360");
  await expect(fact(page, "State")).toHaveText("048870dc5e41360c");
  await page.getByRole("button", { name: "Next frame" }).click();
  await expect(fact(page, "Step")).toHaveText("0");
  await expect(page.getByRole("row", { name: /Denim-like/ })).toBeVisible();
});

test("a benchmark chart reads out the numbers of the table", async ({ page }) => {
  await page.goto("benchmarks/?workload=layers");
  const surface = page.getByRole("region", { name: "Point and triangle pairs" });
  const legend = surface.locator("figcaption");

  for (const line of await surface.locator("polyline").all()) {
    await expect(line).not.toHaveCSS("stroke", "none");
  }
  await surface.getByRole("slider").press("Home");
  await expect(legend).toContainText("Points per side 6");
  await surface.getByRole("slider").press("End");
  await expect(legend).toContainText("Points per side 22");
  const counts = await page.getByRole("row").last().locator("td").allInnerTexts();
  expect(counts).toHaveLength(5);
  for (const count of counts.slice(1, 4)) await expect(legend).toContainText(count);
});
