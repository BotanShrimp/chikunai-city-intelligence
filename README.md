# CHIKUNAI CITY INTELLIGENCE

[日本語版](README.ja.md) · [Portal](https://www.chikunai.jp/) · [Yokohama](https://kanagawa.chikunai.jp/yokohama/) · [Data library](https://kanagawa.chikunai.jp/yokohama/data/)

**CHIKUNAI** helps residents explore municipal statistics in Kanagawa, Japan. The first live site covers Yokohama and all 18 wards. Compare population trends, examine the city’s finances and follow each chart back to its source. The public interface is in Japanese.

> This is an independent open-source project. It is not an official service of Yokohama or any other government agency.

## Explore Yokohama

| Question | Where to start |
|---|---|
| How has the number of households changed in Kōhoku? | [Open the household view](https://kanagawa.chikunai.jp/yokohama/?ward=141097&metric=households) and compare with the same month a year earlier. |
| How do two wards compare? | [Compare Kōhoku and Nishi](https://kanagawa.chikunai.jp/yokohama/regions/compare/?compare=141097,141038). Select up to four wards or clear the selection to see all 18. |
| How has the population aged? | [Explore population and households](https://kanagawa.chikunai.jp/yokohama/population/?ward=141097) and switch between wards and citywide trends. |
| What did the city spend money on? | [Open FY2025 ordinary account expenditure](https://kanagawa.chikunai.jp/yokohama/finance/?account=ordinary&year=2025&axis=nature) and switch between economic and functional classifications. |

Browse [regions](https://kanagawa.chikunai.jp/yokohama/regions/) or [themes](https://kanagawa.chikunai.jp/yokohama/themes/). Share the page URL to preserve selections. For a reproducible citation, also record the release ID and the versioned file URL. A dashboard link can show newer data after an update.

## Seven datasets

| Population and households | Municipal finance |
|---|---|
| [Annual city totals since 1889](https://kanagawa.chikunai.jp/yokohama/data/population-annual/) | [General account budgets and settlements](https://kanagawa.chikunai.jp/yokohama/data/general-account/) |
| [Monthly city and ward estimates](https://kanagawa.chikunai.jp/yokohama/data/population-monthly/) | [Ordinary account settlements](https://kanagawa.chikunai.jp/yokohama/data/ordinary-account/) |
| [Annual population by age](https://kanagawa.chikunai.jp/yokohama/data/population-age/) | [Outstanding municipal debt across all accounts](https://kanagawa.chikunai.jp/yokohama/data/municipal-debt/) |
| [Monthly population dynamics](https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/opendata/jinko-dotai-tsuki.html) | |

- Releases with population dynamics use the monthly estimate at the start of each period for rates per 1,000. Calendar totals require all twelve months.
- Census-based population estimates and resident register counts are separate measures. Check the census base and provisional status before comparing dates.
- The share aged 65 or older uses the population of known age as its denominator. Unknown ages and missing values are never silently counted as zero.
- Finance is citywide. No city totals are apportioned to wards. General and ordinary accounts, initial budgets and settlements remain distinct.
- Expenditure by purpose and by economic nature describes the same spending from two angles. Do not sum the two views or infer a direct funding link from pooled revenue to a specific expense.

## Download and cite data

The [catalog](https://kanagawa.chikunai.jp/yokohama/api/v1/catalog) lists sources and the [indicator dictionary](https://kanagawa.chikunai.jp/yokohama/api/v1/indicators) explains definitions and units. The following example reads the current release once, then downloads the monthly series from that exact release. It requires curl and jq.

```sh
base=https://kanagawa.chikunai.jp/yokohama
id=$(curl -fsS "$base/api/v1/releases/current" | jq -er '.release.release_id') &&
  curl -fsS "$base/data/v1/$id/population/population_ward_monthly.json" -o "population-$id.json"
```

Use `GET /api/v1/releases/{id}` to retrieve the manifest for that version. Match the file’s SHA-256 to its entry in `manifest.datasets`. Each entry records the observation period, source files and license. Source retrieval time is separate from the publisher’s update date.

Other formats and diagnostics: [Markdown index](https://kanagawa.chikunai.jp/yokohama/data/index.md) · [AI guide](https://kanagawa.chikunai.jp/yokohama/llms.txt) · [API health](https://kanagawa.chikunai.jp/yokohama/api/v1/health)

## Architecture

Two Cloudflare Workers serve separate hosts. Astro renders the initial HTML and metadata on each request. React manages interactive analysis, URL state and accessible tables. Apache ECharts draws the charts in the browser. Both applications use TypeScript. The municipality app also uses Tailwind CSS.

```mermaid
flowchart LR
  Browser --> Portal["www.chikunai.jp · Astro"]
  Browser --> City["kanagawa.chikunai.jp/yokohama/ · Astro + React"]
  City -->|Catalog and release index| D1[(D1)]
  City -->|Versioned JSON| R2[(R2)]
  Sources["Yokohama Open Data"] --> Batch["GitHub Actions · Python + DuckDB"]
  Batch -->|Verified files and manifest| R2
  Batch -->|Activate after verification| D1
```

The portal has no access to the statistics stores. The municipality Worker checks the hostname and resolves published files through D1. R2 holds immutable objects under `releases/{prefectureId}/{geography}/{domain}/{id}/`. The interactive view requests the release used for the initial HTML when available.

| Directory | Responsibility |
|---|---|
| [apps/portal](apps/portal/) | Municipal directory and project introduction |
| [apps/municipality](apps/municipality/) | Astro pages, React dashboards, Markdown and API v1 |
| [packages](packages/) | Contracts, regional routing, security headers and Yokohama-specific definitions |
| [municipalities](municipalities/) · [schemas](schemas/) | Site configuration, [geography registry](schemas/geographies.json), source licenses and analytical model |
| [pipelines](pipelines/) | Source discovery, normalization, validation and release creation |
| [migrations](migrations/) · [scripts](scripts/) · [ops](ops/) | Database setup, local release tools and deployment configuration |
| [tests](tests/) · [docs](docs/README.md) | Browser tests, compatibility checks, design decisions and operations |

## Run locally

Use Node.js 24, npm workspaces, Python 3.14 and uv. Run the commands from the repository root. Local previews use Wrangler’s local D1 and R2 stores and require no production credentials.

```sh
git clone https://github.com/BotanShrimp/chikunai-city-intelligence.git
cd chikunai-city-intelligence
npm ci
uv sync --locked
npm run setup:local
npm run build
```

### Prepare real statistics

Git excludes raw sources and generated releases. The build alone does not populate charts. For a new checkout, run the following once with network access. This downloads public files from Yokohama and builds a local release with a unique ID. If you already have matching originals in `data/raw/` and a verified release in `data/marts/production/`, skip this generation step.

```sh
id="$(date -u +%Y%m%dT%H%M%SZ)-$(node -p "require('node:crypto').randomBytes(4).toString('hex')")"
uv run --locked python -m pipelines.jobs.build_release \
  --release-id "$id" --output-dir data/marts/production
```

Stop the previews before applying data. The directory name `production` refers to the on-disk release format. These commands verify the source files and load only the local stores. If validation fails, leave the current version in place and inspect the reported source or definition.

```sh
npm run storage:local -- apply
npm run storage:local -- check
```

### Start the previews

Run one preview command per terminal. Stop with Ctrl+C. After editing source files, rebuild the affected application and restart its preview.

| Application | Build | Preview | Local URL |
|---|---|---|---|
| Portal | `npm run build:portal` | `npm run preview:portal` | [Directory](http://127.0.0.1:4391/) |
| Municipality | `npm run build:municipality` | `npm run preview:municipality` | [Yokohama](http://kanagawa.localhost:4392/yokohama/) |

Try the [Kōhoku profile](http://kanagawa.localhost:4392/yokohama/regions/kohoku/) or inspect the [local release](http://kanagawa.localhost:4392/yokohama/api/v1/releases/current). Canonical and citation URLs point to the public site. Use the local host with the same path when checking local downloads.

## Test and validate

Stop both previews after setup and build. Both `test:e2e` and `test:full` exercise the production pages using an isolated local database and test fixtures. No statistical release is required.

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:compat
uv run --locked ruff check pipelines
uv run --locked ruff format --check pipelines
uv run --locked pytest
npx playwright install chromium
npm run test:e2e
npm run test:full
npm run check:workers
```

- `npm run test:release` checks the loaded release, HTML, Markdown, versioned downloads and charts. After `check:workers`, run `npm run test:deployment` to exercise both deployment candidates locally.
- `npm run rebuild:local` recalculates all seven datasets offline in `data/staging/rebuild/`. It requires cached sources and leaves the active release unchanged. Pass `-- --install` to install the verified staging release locally; use `storage:local -- apply` to publish it to the new local store.
- `npm run storage:local -- apply` and `npm run storage:local -- check` exercise [municipality snapshots](docs/architecture.md) in shared local D1 and R2 and update the local preview on apply.
- After importing the local snapshot and running `npm run build`, run `npm run test:snapshots` to check the shared pages, API and metadata against Yokohama data.
- `npm run check:rollback` tests publication and rollback in memory. It requires the current and a previous local data release. See [operations](docs/deployment.md).
- For local analysis, run `uv run --locked python -m pipelines.jobs.build_analytics --root data/marts/production --city yokohama`. Parquet output goes to `data/staging/analytics/{id}/` and stays outside the public API. See [the analytical model](docs/decisions/0004-shared-geography.md).

## Operations

| Workflow | Trigger and effect |
|---|---|
| [Verify CHIKUNAI](.github/workflows/ci.yml) | Pushes and pull requests run checks, builds and tests without production credentials. |
| [Deploy CHIKUNAI](.github/workflows/deploy.yml) | Manual only. Requires the approved main commit SHA, successful CI and a data preflight. Deploys and checks Municipality before Portal. |
| [Update municipal data](.github/workflows/update-data.yml) | Checks population on Tuesdays at 07:23 JST and finance on the first of each month at 10:41 JST. Also supports manual checks. |

To check all sources without publishing, select **Update municipal data → Run workflow**, choose `main`, set `domain` to `all` and leave `publish` off. Enable `full_download` to bypass cached validators. Leave recovery and notification testing off.

The updater compares source URLs and SHA-256 hashes. It rejects shrinking coverage and revalidates the unchanged domain before assembling one six-dataset release. Unchanged sources leave the active release intact. Publication writes one municipal snapshot and reuses unchanged domain releases. The public API selects the municipal snapshot while preserving the existing combined release format. Scheduled publication requires both `CHIKUNAI_DATA_WRITES` and `DATA_AUTO_PUBLISH` to be `true` in the production environment. See the [operations and recovery guide](docs/deployment.md) before deploying or recovering an interrupted update.

## Roadmap and licensing

Yokohama is the first municipality in service. Expansion across Kanagawa depends on comparable definitions, verified licenses and local source coverage. Read the [proposal](PROPOSAL.md), [architecture](docs/architecture.md), [Worker boundaries](docs/decisions/0003-chikunai-workers.md) and [Astro decision](docs/decisions/0005-astro-react.md).

Original code, schemas and documentation are licensed under [Apache 2.0](LICENSE). See [NOTICE](NOTICE). The seven Yokohama datasets use CC BY 4.0. Cite the City of Yokohama, link to the original dataset and license, and describe any modifications. Check the [source registry](schemas/datasets/) for the terms of each dataset.
