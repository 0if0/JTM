// Records the JTM README demo: clicks through test cases → test run → results → dashboard,
// takes a screenshot per step and writes frames + manifest for make-gif.mjs.
//
// Usage (from e2e/):
//   $env:JENKINS_BASE_URL = 'http://jenkins.example:8080'
//   $env:JENKINS_USER = 'me'; $env:JENKINS_TOKEN = '<api token>'
//   npm run demo:record          # create demo data + record frames
//   npm run demo:gif             # assemble ../docs/images/jtm-demo.gif
//   npm run demo:cleanup         # delete the demo project, its test cases and runs
//
// Optional: JTM_DEMO_PROJECT (default "Demo-Webshop"), JTM_DEMO_HEADED=1 to watch the browser.

import { mkdirSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const framesDir = join(here, 'frames');

const base = (process.env.JENKINS_BASE_URL || '').replace(/\/$/, '');
const user = process.env.JENKINS_USER || '';
const token = process.env.JENKINS_TOKEN || process.env.JENKINS_PASSWORD || '';
const project = process.env.JTM_DEMO_PROJECT || 'Demo-Webshop';
const cleanupOnly = process.argv.includes('--cleanup');

if (!base || !user || !token) {
  console.error('Set JENKINS_BASE_URL, JENKINS_USER and JENKINS_TOKEN (Jenkins API token).');
  process.exit(1);
}

const q = `project=${encodeURIComponent(project)}`;

/** Background test cases, created before recording starts. */
const seedCases = [
  {
    title: 'User can register a new account',
    priority: 'HIGH',
    steps: [
      ['Open the sign-up page', 'Registration form is shown'],
      ['Submit valid name, e-mail and password', 'Confirmation e-mail is sent'],
    ],
  },
  {
    title: 'Search finds products by name',
    priority: 'MEDIUM',
    steps: [['Search for "coffee"', 'Matching products are listed']],
  },
  {
    title: 'Add product to shopping cart',
    priority: 'HIGH',
    steps: [['Click "Add to cart" on a product', 'Cart counter increases by one']],
  },
  {
    title: 'Pay with credit card',
    priority: 'CRITICAL',
    steps: [
      ['Proceed to checkout', 'Payment page is shown'],
      ['Enter test card and confirm', 'Order confirmation is shown'],
    ],
  },
];

/** The case typed live in the recording. */
const liveCase = {
  title: 'Customer can log in with e-mail and password',
  priority: 'CRITICAL',
  steps: [
    ['Open the login page', 'Login form is shown'],
    ['Enter valid e-mail and password', 'Customer dashboard opens'],
  ],
};

/** Result per case title, applied in the recorded run. */
const outcomes = {
  [liveCase.title]: 'PASSED',
  'User can register a new account': 'PASSED',
  'Search finds products by name': 'PASSED',
  'Add product to shopping cart': 'FAILED',
  'Pay with credit card': 'BLOCKED',
};

const runName = 'Release 2.4 — regression';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------

const browser = await chromium.launch({ headless: !process.env.JTM_DEMO_HEADED });
const context = await browser.newContext({
  baseURL: base,
  viewport: { width: 1280, height: 800 },
  ignoreHTTPSErrors: true,
  // Basic auth with an API token: no password typing, no CSRF crumb needed for scripted posts.
  extraHTTPHeaders: { Authorization: 'Basic ' + Buffer.from(`${user}:${token}`).toString('base64') },
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);

try {
  await page.goto('/jtm/');
  if (/\/login/.test(page.url()) || (await page.locator('#jtm-dash-project').count()) === 0) {
    throw new Error(`Not logged in or JTM not reachable at ${base}/jtm/ (got ${page.url()})`);
  }

  if (cleanupOnly) {
    await cleanup();
  } else {
    await record();
  }
} finally {
  await browser.close();
}

// ---------------------------------------------------------------------------

async function record() {
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  if (await projectExists()) {
    throw new Error(
      `Project "${project}" already exists. Run "npm run demo:cleanup" first or set JTM_DEMO_PROJECT.`
    );
  }

  console.log('Setting up demo data (not recorded)…');
  await createProject();
  const demoIds = [];
  for (const c of seedCases) demoIds.push(await createCase(c, false));

  console.log('Recording…');
  const frames = [];
  let n = 0;
  const snap = async (caption, ms = 1200) => {
    await setCaption(caption);
    const file = `frame-${String(++n).padStart(3, '0')}.png`;
    await page.screenshot({ path: join(framesDir, file) });
    frames.push({ file, delay: ms });
  };

  // 1 — Dashboard
  await page.goto(`/jtm/?${q}`);
  await snap('JTM lives right inside Jenkins', 2200);

  // 2 — Test case catalog
  await page.goto(`/jtm/testcases/?${q}`);
  await snap('1 · Collect your test cases in one place', 2200);

  // 3 — Write a new test case live
  demoIds.push(await createCase(liveCase, true, snap));
  await snap('Test case saved — with steps and expected results', 2200);

  await page.goto(`/jtm/testcases/?${q}`);
  await snap('All test cases of the project at a glance', 2000);

  // 4 — Plan a test run
  await page.goto(`/jtm/runs/newrun?${q}`);
  await page.locator('#name').first().pressSequentially(runName, { delay: 25 });
  await snap('2 · Plan a test run for your release', 1400);
  // The picker lists every test case on the controller, not only this project's.
  // Show only the demo cases so no other project's data ends up in the GIF.
  const typeFilter = page.locator('#jtm-newrun-type-filter');
  if (await typeFilter.count()) await typeFilter.selectOption('manual');
  await page.evaluate((ids) => {
    document.querySelectorAll('.jtm-newrun-pick__row').forEach((row) => {
      const cb = row.querySelector('input[name="linkedTestCaseId"]');
      if (!cb || !ids.includes(cb.value)) {
        row.style.display = 'none';
        if (cb) cb.checked = false;
      }
    });
  }, demoIds);
  for (const id of demoIds) await page.locator(`input[name="linkedTestCaseId"][value="${id}"]`).check();
  await page.locator('.jtm-newrun-pick').first().scrollIntoViewIfNeeded();
  await snap('Pick the test cases to execute', 1800);
  await Promise.all([
    page.waitForURL(/\/jtm\/runs\/RUN-/),
    page.getByRole('button', { name: /Create test run/i }).first().click(),
  ]);
  await page.waitForLoadState('load');
  const linkedRows = await page.locator('tr.jtm-case-row').count();
  if (linkedRows !== demoIds.length) {
    throw new Error(`Run has ${linkedRows} linked cases, expected ${demoIds.length} — aborting to keep foreign data out of the GIF.`);
  }
  await snap('Every test case starts as PENDING', 2000);

  // 5 — Execute: record results one by one
  for (const [title, status] of Object.entries(outcomes)) {
    const row = page.locator('tr.jtm-case-row', { hasText: title }).first();
    if (!(await row.count())) continue;
    const select = row.locator('select[name="resultStatus"]').first();
    await row.scrollIntoViewIfNeeded();
    // Result selects autosave via fetch (no page reload); wait for the POST to finish.
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/addResult') && r.request().method() === 'POST'),
      select.selectOption(status),
    ]);
    await sleep(300);
    await snap(`3 · Record results — ${status}`, 1100);
  }
  // Reload so the run summary (pass rate, counts) reflects the saved results.
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap('Pass rate and progress update instantly', 2200);

  // 6 — Dashboard with results
  await page.goto(`/jtm/?${q}`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await snap('4 · See release quality on the dashboard', 2500);
  const pie = page.locator('#jtm-run-pie-select');
  if (await pie.count()) {
    await pie.scrollIntoViewIfNeeded();
    await sleep(600);
    await snap('Run progress: passed, failed, blocked', 3000);
  }

  writeFileSync(join(framesDir, 'manifest.json'), JSON.stringify(frames, null, 2));
  console.log(`Recorded ${frames.length} frames to ${framesDir}. Next: npm run demo:gif`);
}

async function projectExists() {
  await page.goto('/jtm/');
  const opts = await page.locator('#jtm-dash-project option').allTextContents();
  return opts.some((t) => t.trim() === project);
}

async function createProject() {
  await page.goto('/jtm/');
  await page.locator('#jtm-project-new-btn').click();
  const input = page.locator('#jtm-project-new-input').first();
  if (await input.isVisible()) {
    await input.fill(project);
    await Promise.all([
      page.waitForURL(new RegExp(`[?&]${q}`)),
      page.getByRole('button', { name: 'Create' }).first().click(),
    ]);
  } else {
    await input.fill(project);
    await Promise.all([
      page.waitForURL(new RegExp(`[?&]${q}`)),
      page.locator('#jtm-project-new-form').first().evaluate((f) => f.submit()),
    ]);
  }
}

async function createCase(c, live, snap) {
  await page.goto(`/jtm/testcases/newcase?${q}`);
  const title = page.locator('#title').first();
  if (live) {
    await snap('Write a new test case…', 1200);
    await title.pressSequentially(c.title, { delay: 25 });
  } else {
    await title.fill(c.title);
  }
  await page.locator('select[name="priority"]').first().selectOption(c.priority);
  const scope = page.locator('#projectScope');
  if ((await scope.count()) && (await scope.inputValue()) !== project) await scope.selectOption(project);

  for (let i = 0; i < c.steps.length; i++) {
    if (i > 0) await page.locator('.jtm-step-add-btn').last().click();
    const [action, expected] = c.steps[i];
    const actionField = page.locator('input[name="stepAction"], textarea[name="stepAction"]').nth(i);
    const expectedField = page.locator('input[name="stepExpected"], textarea[name="stepExpected"]').nth(i);
    if (live) {
      await actionField.pressSequentially(action, { delay: 20 });
      await expectedField.pressSequentially(expected, { delay: 20 });
      await actionField.scrollIntoViewIfNeeded();
      await snap(i === 0 ? '…with clear steps and expected results' : '…step by step', 1400);
    } else {
      await actionField.fill(action);
      await expectedField.fill(expected);
    }
  }
  await Promise.all([
    page.waitForURL(/\/jtm\/testcases\/TC-/),
    page.getByRole('button', { name: /Create test case/i }).first().click(),
  ]);
  await page.waitForLoadState('load');
  return page.url().match(/\/jtm\/testcases\/(TC-[^/?#]+)/)[1];
}

/** Bottom caption pill rendered into the page so it is part of the screenshot. */
async function setCaption(text) {
  await page.evaluate((t) => {
    let el = document.getElementById('jtm-demo-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'jtm-demo-caption';
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '28px',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        background: 'rgba(20, 24, 31, 0.92)',
        color: '#fff',
        font: '600 20px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif',
        padding: '12px 24px',
        borderRadius: '999px',
        boxShadow: '0 6px 24px rgba(0,0,0,0.25)',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
}

async function cleanup() {
  const accept = () => page.once('dialog', (d) => d.accept());
  const confirmModal = async (label) => {
    const btn = page.locator('[role="dialog"]:visible').getByRole('button', { name: label }).first();
    try {
      await btn.click({ timeout: 3000 });
    } catch {
      /* native confirm already accepted */
    }
  };

  if (!(await projectExists())) {
    console.log(`Project "${project}" does not exist — nothing to clean up.`);
    return;
  }

  await page.goto(`/jtm/runs/?${q}`);
  if (await page.locator('.jtm-runs-row-check').count()) {
    await page.locator('#jtm-runs-select-all').check();
    accept();
    await page.getByRole('button', { name: 'Delete selected' }).first().click();
    await confirmModal('Delete');
    await page.waitForURL(/bulkDeleted=/);
  }

  await page.goto(`/jtm/testcases/?${q}`);
  if (await page.locator('.jtm-tc-row-check').count()) {
    await page.locator('#jtm-tc-select-all').check();
    accept();
    await page.getByRole('button', { name: 'Delete selected' }).first().click();
    await confirmModal('Delete');
    await page.waitForURL(/bulkDeleted=/);
  }

  await page.goto(`/jtm/?${q}`);
  accept();
  await page.getByRole('button', { name: 'Delete project' }).first().click();
  await confirmModal('Delete');
  await page.waitForURL(/projectDeleteStatus=/);
  console.log(`Cleanup finished: ${page.url().match(/projectDeleteStatus=\w+/)?.[0]}`);
}
