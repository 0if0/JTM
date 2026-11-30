# Jenkins Test Management (JTM)

[![CI](https://github.com/0if0/JTM/actions/workflows/ci.yml/badge.svg)](https://github.com/0if0/JTM/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Your test plan, test results and release quality — right where your builds already live: in Jenkins.**

No extra tool, no extra login, no extra license. JTM turns Jenkins into a simple, friendly test management tool for the whole team — testers, developers and product owners alike.

![JTM in action: write a test case, plan a test run, record results, and watch the dashboard update](docs/images/jtm-demo.gif)

---

## Why JTM?

Most teams keep test cases in spreadsheets, wikis or an expensive separate tool — and the actual test results end up somewhere else entirely. JTM brings both together:

- 📋 **Keep all test cases in one place** — write them, group them into suites, and find them again quickly.
- ✅ **Run tests and tick off results** — manually in the browser, or automatically from your pipeline.
- 📊 **See the quality at a glance** — a dashboard shows what passed, what failed, and how things are trending.
- 🚦 **Stop bad releases automatically** — a quality gate fails the build if too many tests fail.
- 📄 **Share reports in one click** — export clean HTML or PDF reports, optionally with your own logo.
- 🔒 **Control who can do what** — view, execute, edit and admin rights per user or group.

## Who is it for?

| You are… | JTM helps you… |
|----------|----------------|
| **A tester / QA engineer** | Manage test cases, execute test runs step by step, record results and comments. |
| **A developer** | Push automated test results from your pipeline and see which test cases they cover. |
| **A team lead / product owner** | Check release readiness on the dashboard and hand out a PDF report — without asking anyone. |
| **A Jenkins admin** | Add test management with one plugin. Data stays on your own Jenkins server. |

## What it looks like

**Dashboard** — project scope, quality overview KPIs, and insights.

![JTM dashboard — quality overview](docs/images/dashboard-quality-overview.png)

**Charts and recent activity** — status mix, failure trend over time, recent test runs and their progress.

![JTM dashboard — status mix, trends, and runs](docs/images/dashboard-panels.png)

**Run progress** — pick a run and instantly see how many tests passed, failed or are still open.

![JTM run progress panel](docs/images/run-progress.png)

## Get started in 3 steps

1. **Install the plugin** — in Jenkins go to **Manage Jenkins → Plugins → Advanced → Deploy Plugin** and upload `jtm.hpi` (see [Build the plugin](#build-the-plugin) for how to get the file). Restart Jenkins if asked.
2. **Give your team access** — under **Manage Jenkins → Security**, grant the **JTM** permissions (View, Execute, Edit, Admin) to your users or groups.
3. **Open JTM** — go to `https://<your-jenkins>/jtm/`, create a project, and add your first test cases (or import existing ones from CSV).

That's it — your team can start testing. Hooking up your pipeline is optional and can come later.

> 💡 **Already have test cases in a spreadsheet?** Export them as CSV and import them. **Already running JUnit tests?** Add the JUnit import as a post-build step and results flow in automatically.

## Is my data safe?

Yes. JTM stores everything as plain files on your own Jenkins server under `$JENKINS_HOME/jtm/`. Nothing is sent to external services, and your normal Jenkins backup covers it. Changes are recorded in an audit log.

---

# Technical documentation

Everything below is for admins and developers who want to build, automate or extend JTM.

## Feature overview

- **Web UI** at `/jtm/` — dashboard, test cases, suites, test runs, per-run detail and matrix
- **Pipeline steps** — `publishJTMResults`, `enforceQualityGate`, `updateTestCase`
- **Imports** — CSV / structured text, JUnit XML (post-build recorder, supports `${VAR}` expansion)
- **Reports** — single-run and **multi-run flat export** (HTML + PDF) with optional branding
- **Permissions** — `JTM/View`, `JTM/Execute`, `JTM/Edit`, `JTM/Admin` (matrix-friendly)
- **REST-style API** for automation (see plugin UI and `JtmApiAction`)

## Requirements

- Jenkins **2.541.3** or compatible (see `pom.xml`)
- **Java 17+** and Maven 3.8+ for building the plugin (or use `./mvnw`)

## Build the plugin

```bash
mvn clean verify
# HPI: target/jtm.hpi
```

### Run Jenkins locally with the plugin

```bash
mvn hpi:run
# Open http://localhost:8080/jtm/
```

More detail: **[BUILD.md](BUILD.md)** (permissions, pipeline example, data layout).

## Pipeline steps

All three steps are available from Jenkins' Pipeline Syntax / Snippet Generator. `publishJTMResults` reads a workspace-relative JSON file, stores a JTM test run, and returns its run ID.

- `publishJTMResults`: required `resultsFile`; `updateTestCases` (default `true`), `failOnParseError` (default `false`), and `createMissingTestCases` (default `false`).
- `enforceQualityGate`: optional `runId` (otherwise the build's published run or `JTM_RUN_ID`); `minPassRate` (default `95`), `maxFailures` (default `-1`, unlimited), `blockOnBlocked` (default `false`), `blockOnCritical` (default `true`), and `blockOnFailure` (default `true`).
- `updateTestCase`: required `testCaseId` and `status` (`PENDING`, `PASSED`, `FAILED`, `BLOCKED`, `SKIPPED`, or `FALSE_POSITIVE`); optional `comment`, `durationMs` (default `-1`), and `failOnNotFound` (default `false`).

The results JSON contains `runName`, `release`, `branch`, `commitId`, `environment`, and a `results` array. Each result has `testCaseId`, `status`, `durationMs`, and optional `comment`, `errorMessage`, and `stackTrace`.

### Example

```groovy
pipeline {
  agent any
  stages {
    stage('Test') {
      steps {
        sh 'mvn test'
        // Generate jtm-results.json from your test runner
      }
      post {
        always {
          script {
            env.JTM_RUN_ID = publishJTMResults(resultsFile: 'build/jtm-results.json')
          }
        }
      }
    }
    stage('Quality Gate') {
      steps {
        enforceQualityGate(minPassRate: 95, blockOnCritical: true)
      }
    }
  }
}
```

```json
{
  "runName": "Nightly regression",
  "release": "1.4.0",
  "branch": "main",
  "commitId": "a1b2c3d",
  "environment": "staging",
  "results": [
    { "testCaseId": "TC-0001", "status": "PASSED", "durationMs": 1200 },
    { "testCaseId": "TC-0002", "status": "FAILED", "durationMs": 800, "errorMessage": "Expected 200 but got 500" }
  ]
}
```

## Data layout

```
$JENKINS_HOME/jtm/
├── testcases/    TC-0001.json, ...
├── suites/       SUITE-0001.json, ...
├── runs/         RUN-0001.json, ...
└── audit/        YYYY-MM/audit-YYYY-MM-DD.jsonl
```

## Repository layout

| Path | Purpose |
|------|---------|
| `pom.xml`, `src/` | Jenkins plugin (Maven project at repository root, `.hpi` in `target/`) |
| `docs/images/` | README screenshots |
| `e2e/` | Playwright tests against a running Jenkins (optional CI) |
| `scripts/` | Helper scripts used by GitLab deploy jobs (optional) |

## End-to-end tests (`e2e/`)

Optional. Requires a reachable Jenkins with JTM installed and credentials.

```bash
cd e2e
npm ci
npx playwright test
```

Set `JENKINS_BASE_URL` (and optionally `JENKINS_USER` / `JENKINS_PASSWORD`) as in `e2e/playwright.config.ts`.

### README demo GIF

`docs/images/jtm-demo.gif` is generated by [e2e/demo/record-demo.mjs](e2e/demo/record-demo.mjs). It creates a `Demo-Webshop` project with sample data, records the workflow, and assembles the GIF:

```bash
cd e2e
# JENKINS_BASE_URL, JENKINS_USER and JENKINS_TOKEN (API token) must be set
npm run demo:record
npm run demo:gif
npm run demo:cleanup   # removes the demo project, its test cases and runs
```

## Continuous integration

- **GitHub Actions:** [.github/workflows/ci.yml](.github/workflows/ci.yml) — `mvn verify` on a JDK matrix (21/25), plus optional Playwright smoke if Jenkins secrets are configured
- **GitLab CI:** [.gitlab-ci.yml](.gitlab-ci.yml) — build, optional deploy to Jenkins, optional Playwright (if you still use GitLab)

`mvn verify` runs SpotBugs from the Jenkins plugin parent and fails the build on findings (`spotbugs.failOnError=true`).

## Contributing

Ideas, bug reports and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) (see also `pom.xml`).

## Publishing metadata

**Repository:** [github.com/0if0/JTM](https://github.com/0if0/JTM)

`pom.xml` lists this repository as **home** (`<url>` and `<scm>`). If you fork to another GitHub org or user, update those entries and the CI badge above to match.
