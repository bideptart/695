import fs from "node:fs";
import path from "node:path";
import { SHOTS_DIR } from "./support/layout";
import { expect, test } from "./support/session";

/*
 * Number stock: how smooth it is, in numbers.
 *
 * Not a pass-or-fail test - a measurement, taken the same way on any build, so
 * "it stutters" can be said as figures before and after:
 *
 *   first row        ms from the start of the navigation to the first number
 *                    on the screen, with 500 numbers in stock
 *   search requests  list requests while a six-character search is typed
 *                    (one key every 80ms) and for 1.5s after
 *   scroll           what a scripted scroll of the list does: how many DOM
 *                    mutations happen in the table (a list that redraws rows
 *                    as it scrolls shows up here), the long tasks, and the
 *                    slowest frame
 *   a filter change  list and totals requests, and DOM mutations, for one
 *                    change of the state filter
 *
 * React's Profiler is not in a production build, so "does it re-render" is
 * read from outside: a MutationObserver on the table counts what actually
 * changed in the DOM, and a PerformanceObserver collects long tasks (over
 * 50ms of main thread). A re-render that produces the same DOM changes
 * nothing and is only seen as time.
 *
 * It runs five times and writes every run and the medians to
 * <E2E_SHOTS>/smoothness.json. The mock answers at once, so these are the
 * application's own costs with no network in them.
 */

const ROWS = Number(process.env.E2E_PERF_ROWS || 500);
const RUNS = Number(process.env.E2E_PERF_RUNS || 5);
const LIST = "admin/did/inventory/list";
const LEVELS = "admin/did/inventory/levels";

type Run = {
  firstRowMs: number;
  rowsOnScreen: number;
  longTasksToFirstRow: { count: number; totalMs: number };
  search: { listRequests: number; levelsRequests: number; tableMutations: number; longTasks: number; longTaskMs: number };
  scroll: { how: string; movedPx: number; tableMutations: number; rowsAddedOrRemoved: number; longTasks: number; longTaskMs: number; slowestFrameMs: number; framesOver50ms: number; frames: number };
  filter: { listRequests: number; levelsRequests: number; tableMutations: number; longTasks: number };
};

const median = (values: number[]) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : Math.round(((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) * 10) / 10;
};

test.describe("Number stock - measured", () => {
  test.setTimeout(240_000);

  test(`with ${ROWS} numbers: first row, search requests, scroll, a filter change`, async ({ page, office }, testInfo) => {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      w.__long = [] as { start: number; duration: number }[];
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) (w.__long as { start: number; duration: number }[]).push({ start: entry.startTime, duration: entry.duration });
        }).observe({ entryTypes: ["longtask"] });
      } catch {
        /* no long task support: the figures say 0 */
      }
      /* The first moment a stock number is on the screen. */
      const seen = new MutationObserver(() => {
        const cell = document.querySelector("main tbody tr td");
        if (cell && /\d{10,}/.test(cell.textContent || "")) {
          w.__firstRowAt = performance.now();
          seen.disconnect();
        }
      });
      document.addEventListener("DOMContentLoaded", () => seen.observe(document.body, { childList: true, subtree: true }));
    });

    const runs: Run[] = [];
    for (let attempt = 0; attempt < RUNS; attempt += 1) {
      const api = await office.open("/did-inventory", { stockRows: ROWS });
      const table = page.getByRole("main").locator("table").last();
      await expect(table.locator("tbody tr").first()).toContainText(/\d{10,}/, { timeout: 30_000 });
      await page.waitForTimeout(400);

      const start = await page.evaluate(() => {
        const w = window as unknown as { __firstRowAt?: number; __long: { start: number; duration: number }[] };
        const first = w.__firstRowAt ?? -1;
        const before = w.__long.filter((task) => task.start < first);
        return { first, tasks: before.length, taskMs: Math.round(before.reduce((sum, task) => sum + task.duration, 0)) };
      });
      const rowsOnScreen = await table.locator("tbody tr").count();

      /* Count what changes in the table from here on. */
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const tables = document.querySelectorAll("main table");
        const target = tables[tables.length - 1] as HTMLElement;
        const tally = { records: 0, rows: 0 };
        w.__tally = tally;
        new MutationObserver((records) => {
          tally.records += records.length;
          for (const record of records) {
            for (const node of [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]) {
              if ((node as Element).tagName === "TR") tally.rows += 1;
            }
          }
        }).observe(target, { childList: true, subtree: true, attributes: true, characterData: true });
      });
      const mark = () =>
        page.evaluate(() => {
          const w = window as unknown as { __tally: { records: number; rows: number }; __long: { start: number; duration: number }[] };
          return { records: w.__tally.records, rows: w.__tally.rows, tasks: w.__long.length, taskMs: Math.round(w.__long.reduce((sum, task) => sum + task.duration, 0)) };
        });

      /* ---- a scripted scroll of the list ---- */
      const beforeScroll = await mark();
      const scrolled = await page.evaluate(async () => {
        const tables = document.querySelectorAll("main table");
        const target = tables[tables.length - 1] as HTMLElement;
        /* The nearest box that scrolls down; failing that, the nearest that clips (it can only be moved by script). */
        let box: HTMLElement | null = null;
        let how = "";
        for (let node = target.parentElement; node && node !== document.body; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) {
            box = node;
            how = "its own scrolling box";
            break;
          }
        }
        if (!box) {
          for (let node = target.parentElement; node && node !== document.body; node = node.parentElement) {
            if (getComputedStyle(node).overflowY === "hidden" && node.scrollHeight > node.clientHeight + 4) {
              box = node;
              how = "NO scrolling box - a clipped box moved by script (the wheel moves nothing)";
              break;
            }
          }
        }
        if (!box) return { how: "nothing to scroll", moved: 0, slowest: 0, over: 0, frames: 0 };
        const frames: number[] = [];
        let last = performance.now();
        const steps = 40;
        for (let step = 1; step <= steps; step += 1) {
          box.scrollTop = step * 120;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const now = performance.now();
          frames.push(now - last);
          last = now;
        }
        return { how, moved: Math.round(box.scrollTop), slowest: Math.round(Math.max(...frames) * 10) / 10, over: frames.filter((ms) => ms > 50).length, frames: frames.length };
      });
      await page.waitForTimeout(200);
      const afterScroll = await mark();

      /* ---- a six-character search ---- */
      const listBefore = api.count(LIST);
      const levelsBefore = api.count(LEVELS);
      const beforeSearch = await mark();
      const box = page.getByRole("main").locator("#inv-search");
      await box.scrollIntoViewIfNeeded();
      await box.pressSequentially("555101", { delay: 80 });
      await page.waitForTimeout(1500);
      const afterSearch = await mark();
      const searchRequests = api.count(LIST) - listBefore;
      const searchLevels = api.count(LEVELS) - levelsBefore;

      /* ---- one change of the state filter ---- */
      await box.fill("");
      await page.waitForTimeout(1500);
      const listBeforeFilter = api.count(LIST);
      const levelsBeforeFilter = api.count(LEVELS);
      const beforeFilter = await mark();
      const tab = page.getByRole("main").getByRole("tab").nth(1);
      if (await tab.count()) await tab.click();
      else await page.locator("#inv-status").selectOption({ index: 1 });
      await page.waitForTimeout(1200);
      const afterFilter = await mark();

      runs.push({
        firstRowMs: Math.round(start.first),
        rowsOnScreen,
        longTasksToFirstRow: { count: start.tasks, totalMs: start.taskMs },
        search: {
          listRequests: searchRequests,
          levelsRequests: searchLevels,
          tableMutations: afterSearch.records - beforeSearch.records,
          longTasks: afterSearch.tasks - beforeSearch.tasks,
          longTaskMs: afterSearch.taskMs - beforeSearch.taskMs,
        },
        scroll: {
          how: scrolled.how,
          movedPx: scrolled.moved,
          tableMutations: afterScroll.records - beforeScroll.records,
          rowsAddedOrRemoved: afterScroll.rows - beforeScroll.rows,
          longTasks: afterScroll.tasks - beforeScroll.tasks,
          longTaskMs: afterScroll.taskMs - beforeScroll.taskMs,
          slowestFrameMs: scrolled.slowest,
          framesOver50ms: scrolled.over,
          frames: scrolled.frames,
        },
        filter: {
          listRequests: api.count(LIST) - listBeforeFilter,
          levelsRequests: api.count(LEVELS) - levelsBeforeFilter,
          tableMutations: afterFilter.records - beforeFilter.records,
          longTasks: afterFilter.tasks - beforeFilter.tasks,
        },
      });
    }

    const summary = {
      build: process.env.E2E_LABEL || path.basename(process.env.E2E_DIST || "e2e/.build/dist"),
      stockRows: ROWS,
      runs: runs.length,
      viewport: page.viewportSize(),
      median: {
        firstRowMs: median(runs.map((run) => run.firstRowMs)),
        rowsOnScreen: median(runs.map((run) => run.rowsOnScreen)),
        longTaskMsToFirstRow: median(runs.map((run) => run.longTasksToFirstRow.totalMs)),
        searchListRequests: median(runs.map((run) => run.search.listRequests)),
        searchTableMutations: median(runs.map((run) => run.search.tableMutations)),
        searchLongTasks: median(runs.map((run) => run.search.longTasks)),
        searchLongTaskMs: median(runs.map((run) => run.search.longTaskMs)),
        scrollHow: runs[0].scroll.how,
        scrollTableMutations: median(runs.map((run) => run.scroll.tableMutations)),
        scrollRowsAddedOrRemoved: median(runs.map((run) => run.scroll.rowsAddedOrRemoved)),
        scrollLongTasks: median(runs.map((run) => run.scroll.longTasks)),
        scrollSlowestFrameMs: median(runs.map((run) => run.scroll.slowestFrameMs)),
        scrollFramesOver50ms: median(runs.map((run) => run.scroll.framesOver50ms)),
        filterListRequests: median(runs.map((run) => run.filter.listRequests)),
        filterLevelsRequests: median(runs.map((run) => run.filter.levelsRequests)),
        filterTableMutations: median(runs.map((run) => run.filter.tableMutations)),
      },
      every: runs,
    };

    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOTS_DIR, "smoothness.json"), `${JSON.stringify(summary, null, 2)}\n`);
    await testInfo.attach("smoothness.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
    console.log(`SMOOTHNESS ${JSON.stringify(summary.median)}`);

    expect(runs.every((run) => run.firstRowMs > 0), "a first row was seen in every run").toBe(true);
  });
});
