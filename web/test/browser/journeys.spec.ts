import { type Page, expect, test } from "@playwright/test";
import { transition } from "xstate";

import { type Event, type State, addressOf, addresses, machine } from "../journeys/model";
import { name, planJourneys, start } from "../journeys/plan";

const { journeys } = planJourneys();
const main = (page: Page) => page.getByRole("main");
const button = (page: Page, label: string) =>
  main(page).getByRole("button", { name: label, exact: true });
const status = (page: Page) => page.getByRole("status");
const fact = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("xpath=following-sibling::dd");

async function stepNumber(page: Page) {
  await expect(status(page)).toHaveText(/^Step \d+,/);
  return Number(/\d+/.exec(await status(page).innerText())![0]);
}

async function act(page: Page, event: Event) {
  switch (event.type) {
    case "OPEN": {
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) await menu.click();
      return page.getByRole("link", { name: event.link, exact: true }).first().click();
    }
    case "SELECT":
      return page
        .getByRole("combobox", { name: event.control, exact: true })
        .selectOption(event.value);
    case "WORKLOAD":
      return button(page, event.button).click();
    case "PAUSE":
      return button(page, "Pause").click();
    case "PLAY":
      return button(page, "Play").click();
    case "STEP": {
      const before = await stepNumber(page);
      await button(page, "Step").click();
      return expect(status(page)).toHaveText(new RegExp(`^Step ${before + 1},`));
    }
    case "RUN":
      return button(page, "Run in this browser").click();
    case "BACK":
      return page.goBack();
    case "FORWARD":
      return page.goForward();
    case "RELOAD":
      return page.reload();
  }
}

async function expectState(page: Page, state: State) {
  const address = addressOf(state);
  const shown = addresses[address]!;
  await expect(page).toHaveURL((url) => url.pathname + url.search === `/cloth-lab${address}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(shown.heading);
  if ("garment" in shown) {
    await expect(page.getByRole("combobox", { name: "Garment" })).toHaveValue(shown.garment);
    await expect(page.getByRole("combobox", { name: "Fabric" })).toHaveValue(shown.fabric);
    await expect(fact(page, "Obstacle")).toHaveText(shown.obstacle);
    await expect(fact(page, "Mannequin")).toHaveText(shown.mannequin ? /joints/ : "none");
    await expect(button(page, state.context.paused ? "Play" : "Pause")).toBeVisible();
  } else if ("pressed" in shown) {
    await expect(main(page).locator('[aria-pressed="true"]')).toHaveText(shown.pressed);
    for (const chart of shown.charts) {
      await expect(page.getByRole("region", { name: chart, exact: true })).toBeVisible();
    }
    const cells = page.getByRole("row").last().getByRole("cell");
    for (const [index, text] of shown.last.entries()) {
      await expect(cells.nth(index)).toHaveText(text);
    }
    await expect(cells.last()).toHaveText(state.context.ran ? /^[\d,.]+ ms$/ : "not run", {
      timeout: 20_000,
    });
    await expect(status(page)).toHaveText(state.context.ran ? "Every count matches." : "");
  } else {
    await expect(fact(page, "State")).toHaveText(/^[\da-f]{16}$/);
  }
}

test.describe.configure({ mode: "parallel", timeout: 120_000 });

for (const [index, journey] of journeys.entries()) {
  test(`journey ${index + 1} of ${journeys.length}`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("./");
    let state: State = start;
    await expectState(page, state);
    for (const event of journey) {
      state = transition(machine, state, event)[0];
      await test.step(name(event), async () => {
        await act(page, event);
        await expectState(page, state);
      });
    }
    expect(problems).toEqual([]);
  });
}

test("a broken link shows the default instead of failing", async ({ page }) => {
  await page.goto("benchmarks/?workload=nope");
  await expect(main(page).locator('[aria-pressed="true"]')).toHaveText("Solver passes");
  await page.goto("./?garment=nope&fabric=nope");
  await expect(page.getByRole("combobox", { name: "Fabric" })).toHaveValue("cotton-like");
  await expect(status(page)).toHaveText(/^Step \d+, state/);
});
