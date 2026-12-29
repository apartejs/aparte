# Contributing to aparte

Thanks for your interest! aparte is at 2.x and follows semantic versioning: the declared surface
is frozen until 3.0 (see [Stability](https://apartejs.dev/reference/stability/)), and a frozen
name leaves only after a notice in a minor, in the next major. This guide covers how work lands.

## Principles

1. **Think before coding.** A 3-4 line plan (problem, approach, what changes, what doesn't) beats
   diving in.
2. **Simplicity first.** Prefer dumb, readable code over clever abstraction. A new layer is
   justified only once duplication crosses three places.
3. **Surgical changes.** One concern per commit — no drive-by refactors.
4. **Goal-driven.** Every change ties to a user-visible behavior or a measurable metric.

## Reporting bugs & proposing features

- **Bug**: open an issue with the template — version, surface (vanilla/React/…), and a
  minimal reproduction (starting from `apps/examples/` is the fastest path).
- **Feature**: describe the problem before the shape. Two boundaries decide a lot up
  front: `@aparte/core` carries **no third-party dependency** (markdown, highlighting,
  vendor formats live in `provider-*`/`plugin-*` packages you opt into), and the library
  stays **product-agnostic** (no routing, settings, persistence backends).
- **Security**: never as a public issue — see [SECURITY.md](./SECURITY.md).
- Conduct: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

### Good first contributions

Four areas where a first pull request is safe for you and for the core:

- **A locale** — a new language in `packages/locales/all/src`, one file per tag on the model
  of `fr.ts` (one object, every key typed), plus its entry in `package.json` and `vite.config.ts`;
  the package's tests and `check:locale-keys` tell you which key you missed.
- **An OpenAI-compatible preset** — a vendor's id, base URL and branding in
  `packages/providers/ai/openai-compat/src/presets.ts`.
- **A docs page for a segment or a recipe** — the pages under `apps/docs/src/content/docs/`
  are Markdown; every code fence that opens with an import is compiled by the gate, so a
  snippet that does not run does not land.
- **A scenario for the browser suite** — `e2e/tests/` drives the examples against a
  mocked model; a behaviour you can describe as "type this, see that" fits.

## Setup

```bash
pnpm install
pnpm build
pnpm test
```

Requires the pnpm version pinned in `package.json` (`packageManager`) and Node 22.12+ or 24+. Angular 22's CLI
takes 22.22.3+, 24.15+ or 26+ only: on any other Node the browser suites leave the two Angular 22
apps out and say so, and CI runs them.

## The gate

Every change lands **behind a green gate**. One command runs it:

```bash
pnpm gate        # lint + typecheck + test + build + packaging + published READMEs
pnpm gate:full   # the above + pnpm e2e (run `pnpm e2e:install` once first)
```

A pull request plays every step of it in CI, in every browser, and nothing merges before it is
green. On the way to `next`, a push after the first plays again only what it changed: a job already
green on the same files says so and stops (`scripts/ci-proofs.mjs`), and the merge is judged whole.
Locally, the tests of the package you touch are enough; run `gate:full` before a release.
A public API also needs a docs page, and any change to a package's public API or shipped CSS needs
a changeset.

The steps run cheapest first, so a mistake fails in the first minute rather than after the
suite: the checks that read only the source (MDX parsing included), then lint and
typecheck, then the build (every package and the docs site) and the checks that read what it
made, then the coverage run. One step fixes rather than fails locally, and fails in CI: a
coverage floor more than three points under its measurement is raised in
`vitest.config.ts` (commit it; on the way to `next`, CI only says so). And every package build records the source it was built
from, so `check:dist-freshness` compares against that record, whichever command ran the
build.

`check:readmes` is the odd one out: `publint`/`attw` check a package's *shape*, and this
checks its *claims* — a published README may not say "not yet published", "pre-alpha",
"coming soon" or carry a TODO. `@aparte/core`'s README announced "🚧 Pre-alpha — not yet
published to npm" across four npm releases, on the page npm itself was serving. Nothing
was wrong with the package; the first line a visitor read was false, and no gate was
looking at the words.

### It's enforced, not trusted

`pnpm install` points git at `.githooks/` (via the root `prepare` script), so:

- **pre-commit** — lint of the staged files, typecheck of the projects they touch, and of the tests
  when one is staged (seconds; the whole-repo lint and typecheck run on CI)
- **pre-push** — it **refuses a direct push to `main`**, and nothing else: the tests and the
  build are CI's, on the pull request

Feature work goes on a branch and lands through a PR, so CI gates it before it reaches
`main`. The release goes through a PR too: `main`'s ruleset refuses any direct push, with no
bypass, so `APARTE_ALLOW_MAIN_PUSH=1` — which only lets the local hook through — no longer
reaches anywhere.

`--no-verify` is not a workflow. If a hook fails, the code is wrong, not the hook.

### What the hooks actually run

A push to `main` (the release flow) runs the full `test` + `build`. A **branch** push runs only
what the diff can break — CI runs the full matrix on the PR anyway, so a docs-only push should
not cost the whole unit suite and every build. Concretely: the unit suite is skipped when no
package with tests is affected, and the build goes through `nx affected`.

### Making it fit on your machine

The suites are parallel by default, which on a big machine means *very* parallel. Measured on a
32-thread box:

| | default | capped | why |
|---|---|---|---|
| unit (`pnpm test`) | 31 child processes, 13s | 16 processes, 15s | vitest 2 runs each file in a **fork** with its own jsdom; the suite is startup-bound (~7s of actual tests), so the extra workers buy seconds and cost gigabytes |
| e2e (`pnpm e2e`) | 16 browsers, 77s | 8 browsers, ~82s | each worker is a browser, on top of the six dev servers the config boots |
| e2e **in CI** | 3-24 min | ~2.5 min | the job now runs inside `mcr.microsoft.com/playwright:<version>-noble`, so it stops installing browsers and their apt dependencies on every run |
| build (`pnpm build`) | 97s | **3s** | `build` was not a cached nx target: 22 projects rebuilt on every push and every gate |

The caps are in `vitest.config.ts` and `e2e/playwright.config.ts`, and they apply **locally
only** — CI runners have 2-4 cores, where a percentage cap is harmful. Knobs when you want them:

```bash
pnpm exec vitest run --maxWorkers 4 --minWorkers 1   # lower still (min must move too)
E2E_ONLY=react pnpm e2e                              # one example: one dev server
pnpm exec nx affected -t build --base=origin/main     # what the hook does
```

A UI kit is played twice. `E2E_ONLY=kit-shadcn pnpm e2e` plays the suite on its example, and
`node e2e/kits/install.mjs --kit shadcn` on a new app that installed it by the command of its page, from
packages and a registry served by this machine. Run the second when you touch a kit's files, its registry
or what it imports: an example has everything around it that a reader's app has not.

If a build ever looks suspiciously fast, that is the nx cache doing its job — `nx reset` clears
it. The cache key covers each project's own files, its dependencies' files, and the root
`tsconfig.base.json` / `pnpm-lock.yaml` / `nx.json` (`sharedGlobals`), so touching any of those
invalidates everything, deliberately.

> **Maintainers:** the client-side hook is a courtesy, not a guarantee — `main` must also
> carry a GitHub ruleset (Settings → Rules → Rulesets): require a PR, require the checks
> `ci.yml` runs on a pull request — `ci`, `node-floor`, `scope`, the `e2e (N)` shards and
> `e2e-ssr` today; count them in the file, not here (`release` runs on `main` only and is
> not one of them) — and block force-pushes and deletions.

A **Version PR skips the browser suite**, and only that: `e2e` stays a required check, so
the job still runs and still reports — a skipped job never reports at all, and main's
ruleset would block every release PR forever. What is conditional is the install, the
build and the suite itself.

The rule is "does this diff touch anything a browser could notice": everything except
`.changeset/*`, `CHANGELOG.md` and the version-and-peer-floor lines of a `package.json`.
A manifest that changes for a real reason — a dependency, an exports map — still counts.
It fails OPEN: no base, a first push, an unreadable diff, and the suite runs. Ten wasted
minutes is cheaper than a regression reaching `main`.

The decision runs in its **own job**, on a plain runner, because the `e2e` job runs inside
the Playwright container where `actions/checkout` has no git and downloads a tarball —
there is no `.git` there at all. The first version asked `git diff` inside that container,
got "Not a git repository", swallowed it with `|| true`, read the empty result as "nothing
changed", and skipped the browser suite on a pull request full of source. It reported
green in 33 seconds. Every command is now checked with `if !` rather than `|| true`: a
diff that fails and a diff that finds nothing produce the same empty string, and telling
them apart is the difference between failing open and failing shut.

0.13.0's Version PR was 113 files and not one of them was source.

## Commits & changesets

- **Conventional commits** (`feat:`, `fix:`, `docs:`, `chore:` …), one concern each.
- Any change to a package's public API or shipped CSS needs a changeset:
  ```bash
  pnpm changeset
  ```
- Never commit `dist/`, `*.tsbuildinfo`, or `.claude/` — they're gitignored; stage explicit files.

### How a changeset reads

A changeset becomes a CHANGELOG entry, which becomes the GitHub Release body. Its reader
is evaluating the library with ten seconds to spare, and their question is always the
same: **do I have to touch my code?** Answer that first.

- **The first line is the change, for the caller, at the top.** Plain, imperative, no
  metaphor, and short enough to scan in one pass. It is a summary line, not an opening
  sentence — the paragraph that follows may repeat it at length.
- **Everything else goes below it**: the reasoning, the measurement, the WCAG clause, the
  history. None of it is cut — this repo's changelogs say *why*, and they should. It is
  ordered, so the reader who needs only the first line never pays for the rest.
- **A fix says what was broken from the outside**, not which function was wrong. "The
  keyboard could not archive a conversation" beats "the row's keydown handler climbed to
  closest()". The mechanism belongs on line three.

The failure mode is not vagueness, it is elegance. `A panel says whether the composer's
button has an act, and a single choice settles on the click` is accurate, compact and
has to be read twice — while `Single-choice questions now answer on the click; there is no
submit button to press` says the same thing to someone who is skimming. The rigour that
makes the work good is what makes it hard to scan, and only the ORDER fixes that.

### Changing a frozen name

The names on [What will not change under you](https://apartejs.dev/reference/stability/) are a
snapshot, `apps/docs/src/data/frozen-surface.json`, that `scripts/frozen-surface.mjs` takes from
the built tree — the custom-elements manifests, the typed event map, the built barrels,
`AparteLocale`, core's stylesheets and source for the tokens, and the wrappers (the slots, props,
callbacks and chat events of the four chat components, `AparteChatImperativeApi`, and the inputs and
outputs of the generated Angular directives) — and `pnpm check:frozen-surface` re-measures it in
the gate and on every pull request. Both commands read `dist/` and the generated wrapper files, so
build first:

```bash
pnpm build                  # both read dist/ — a package without one drops out of the snapshot
pnpm check:frozen-surface   # in the gate, and on every pull request
pnpm frozen:update          # re-take the snapshot, then commit it with the change
```

A `note:` line in their output means a package was not measured: the snapshot is incomplete.

- **An addition** — a new element, attribute, event, export, locale key, token or wrapper binding — is allowed, and
  the guard fails until the snapshot is re-taken: run `pnpm frozen:update` and commit the JSON
  with the change.
- **A removal or a rename** takes two pull requests: a notice in a minor, the removal in the next
  major.
  1. *The notice.* Keep the name working, mark it `@deprecated` in its JSDoc, and add a `minor`
     changeset that says so, with the major it disappears in and its replacement. The guard checks
     nothing here: the name is still in the tree.
  2. *The removal*, in the next major. Remove the name, add a `major` changeset that names it and
     contains the word "deprecated", and run `pnpm frozen:update` in the same pull request, so the
     name leaves the snapshot before the release consumes that changeset:

     ```md
     ---
     '@aparte/core': major
     ---

     `aparte-old-name`, deprecated in 1.X.0, is removed — use `aparte-new-name`.
     ```

  The guard matches loosely: any changeset in `.changeset/` that contains "deprecat" and the name
  — for an attribute, the bare attribute name — counts as a notice. And `pnpm frozen:update`
  writes whatever the tree has, removals included, with no check: a name that disappears from
  `frozen-surface.json` in a diff is a removal, and its reviewer checks the deprecation came in an
  earlier minor.

### The release a name arrived in

The reference shows a badge such as `1.20+` beside a name that arrived after 1.0. For the names of
the snapshot there is nothing to do: `pnpm version-packages` dates the new ones with the version it
just set, in `apps/docs/src/data/since.json`, and the tables read it. `pnpm check:since` fails on a
name that no release will date, which means a changeset is missing.

In a page you write, date the subject yourself when it is newer than 1.0:

- a section: `<Since v="1.21" />` on its own line under the heading, never in it, where it would
  change the anchor;
- a page about one new thing: `since: "1.21"` in the frontmatter, which puts the badge in the menu
  too. A component page needs none, its element is dated.

A plugin's event is not in the snapshot either: the reference refuses to build until it is dated in
`apps/docs/scripts/lib/since.mjs`.

The version is the release the feature came in, not the one the page was written in. The badges of a
major disappear by themselves in the next one.

## Releasing

A package that leaves the repository gets `npm deprecate` on its published versions once the
release that removes it is out, with the replacement in the message — a registry write from an
account with publish rights, which nothing in the repo does for you. (0.27.0:
`npm deprecate @aparte/locale-fr "Removed in 0.27.0: import { fr } from '@aparte/locales/fr'."`)

Every `@aparte/*` package moves **together, at one version** (`fixed` in
`.changeset/config.json`). Two consequences worth knowing before you write a changeset: the
bump type is the **highest** one in the whole group — a single `minor` anywhere makes all
twenty minor — and packages with no change of their own are still republished.

That lockstep is why there are two levels of changelog. Each package keeps its own (npm reads
it), and the root **`CHANGELOG.md`** is the human aggregate: one section per version, grouped
by package, with the `Updated dependencies` noise dropped and the along-for-the-ride packages
reduced to a footnote. It is generated — never hand-edited:

```bash
node scripts/gen-root-changelog.mjs          # the current version (part of `pnpm version-packages`)
node scripts/gen-root-changelog.mjs --all    # rebuild every version from the per-package files
```

The flow:

1. **Merge the feature PR, then open the Version PR by hand**:
   `git checkout -b release/<version> main && pnpm version-packages` — that is
   `changeset version` **plus** the root-changelog generator, so the PR carries both levels —
   then commit `chore(release): version packages — <version>`, push, and open the PR.
   > **When one PR is the whole release** — a fix release, typically — skip the second
   > round: run `pnpm version-packages` on the fix branch itself, as its last commit, and
   > open one PR that carries the fix and the versions. The changeset guard recognises a
   > moved root `CHANGELOG.md` and stops asking for a changeset; the browser suite still runs
   > because the diff has source in it. Measured on 0.15.1: three CI rounds of ~10 min each
   > (fix PR, version PR, `main`) become two. The one hazard is two release-carrying PRs
   > open at once — both would claim the same version — so version the branch only when it
   > is next in line.
   > The version commit is made by hand on purpose: the organisation forbids GitHub Actions
   > from opening pull requests, so a workflow cannot open the "Version Packages" PR.
   > Publishing is automated (step 2); proposing the version is not.
   > **A new major is refused.** `pnpm version-packages` ends with `scripts/check-major.mjs`,
   > which stops on any version off the allowed major, and the release refuses it again before
   > publishing. A new major raises `ALLOWED_MAJOR` in `scripts/publishable.mjs` on purpose,
   > in its own version PR — as 1.0.0 raised it from 0 to 1.
   >
   > **How 1.0.0 was cut.** The group stayed `fixed`: 1.0.0 is the number `changeset version`
   > gives every package once one `major` changeset is pending, and the removals of what the
   > beta deprecated were those changesets. Two things had to be ready for it, and stay so for
   > 2.0: `ALLOWED_MAJOR` (above), and the ceiling of each peer range, which `changeset version`
   > drops on a major (`>=0.32.1 <1.0.0` came out as a bare `>=1.0.0`) and
   > `scripts/sync-peer-ranges.mjs` writes back as `>=1.0.0 <2.0.0`.
   >
   > **Check the version anyway.** Every release up to 0.5.0-alpha.0 had to have its number
   > corrected by hand (~46 files), because `changeset version` proposed `1.0.0` for any
   > feature release. That is fixed — the three causes, all measured rather than inferred,
   > are worth knowing so nobody reintroduces one:
   >
   > 1. **`workspace:*` in `peerDependencies` is an exact pin to changesets**, not a wildcard
   >    (its source: `case "*": versionRange = dependencyRelease.oldVersion`). Any bump left
   >    the range, and a peer dependent leaving the range is bumped **major**. Fourteen
   >    packages declare `@aparte/core` as a peer, so all fourteen majored, and `fixed`
   >    aligned the group on the highest bump. They now carry a literal range, the version
   >    up to the next major (`>=1.0.0 <2.0.0`), which a bump within the major stays inside —
   >    and which is a better published contract than a pin that forbade combinations that work.
   > 2. **`onlyUpdatePeerDependentsWhenOutOfRange`** must be on (in
   >    `.changeset/config.json`), or peer dependents are majored whether or not they left
   >    the range.
   > 3. **Prerelease versions cannot satisfy any range.** With `-alpha.N` numbers, semver's
   >    prerelease rule makes `0.6.0-alpha.0` fail `*`, `0.x`, `>=0.5.0 <1.0.0` — every form —
   >    so the escalation came back at the next minor no matter what. That is why the repo
   >    **left changesets' pre mode**: versions are plain (`0.6.0`, `0.6.1`), and the alpha
   >    channel lives in the npm dist-tag and in the README instead of in the number.
   >
   > Leaving pre mode also restored `changeset publish --tag <channel>` (`alpha` then, `beta` since 0.17.0), which pre mode refuses.
   > Pre mode is for `next` alone, before a major: see *Which branch releases what* below.
2. **Merge it.** From there **steps 3 to 5 happen on their own**: the last two jobs of
   `ci.yml`, `release-check` and `release`, run on the merge commit once every check passed.
   `scripts/release-pending.mjs` asks npm and GitHub what is still missing for that version,
   and each step runs only if it is:
   - packages not on npm: it builds them, runs `scripts/publish.mjs` with npm
     provenance, then `align-dist-tags`;
   - a dist-tag behind: `align-dist-tags`, which never moves a tag down;
   - a tag missing: `tag-release --packages`, the package tags pushed first and the umbrella
     tag last;
   - no Release: `scripts/create-release.mjs`, the script `release-notes.yml` runs (a tag
     pushed with a workflow's token triggers no workflow); then a refresh of the docs on
     Context7 (`/apartejs/aparte`), with the optional secret **`CONTEXT7_API_KEY`** (a key from
     the Context7 dashboard). Without the secret the step says so; a refusal is a warning,
     never a failed release. A release made by hand refreshes nothing: use the library page.

   A failed release is finished by re-running that ci run's failed jobs — an expired token
   too, once the secret is updated. Only the push that changed the version publishes it: a
   later commit that finds it unfinished only warns, naming the commit whose run it belongs
   to, and a version below the one npm serves on the branch's tag is refused. On `main`, `next`
   and `1.x`, every commit gets its own ci run, so a merge right after the version commit cannot
   cancel its release. It needs the repository secret **`NPM_TOKEN`** — an npm granular access token
   with read and write on the whole `@aparte` scope, allowed to bypass 2FA. Without it, or
   with an expired one, the run fails before publishing anything and its error says which.
   When CI cannot release at all, run steps 3 to 5 by hand, as below: `prerelease-checks`
   judges the checks of the run, not its release jobs. The two paths meet without harm: whichever
   finishes a step first, the other finds it done.
3. **`pnpm release`** locally — `prerelease-checks` first, then it builds every package,
   **`scripts/publish.mjs`** (npm + one git tag per package), **`scripts/align-dist-tags.mjs`**,
   then `scripts/tag-release.mjs` creates the umbrella tag `v<version>`.
   > It does **not** re-run `gate:full`. It used to, and that was a third full validation of
   > one commit — CI had just judged the identical tree on the version PR, and judged it
   > again on `main`. `prerelease-checks` asks GitHub for the `ci` verdict on `HEAD`'s exact
   > SHA instead, and refuses if it is red, still running, or absent. Better evidence as well
   > as faster: CI runs on `ubuntu-latest`, and 0.13.0 shipped a defect only a POSIX build
   > could expose. It was published at 22:52 from a commit whose CI failed at 22:58.
4. **`git push origin v<version>`** — that tag, **alone** → `release-notes.yml` creates the
   **one** GitHub Release for that version, with the matching root-changelog section as its
   body.
   > ⚠️ Not `git push --tags`. GitHub drops the tag-push event past **three tags in a single
   > push**, and `changeset publish` has just created twenty — so `--tags` publishes them all
   > and triggers nothing, with no error anywhere. Push the umbrella tag on its own; the
   > per-package tags can follow in a second push.
5. Verify the dist-tags: `npm view @aparte/core dist-tags`. **Both** `beta` and `latest` must be
   the version you just shipped.
   > The tags drifted on three releases in a row (0.3.0, 0.4.0, 0.5.0): `changeset publish`
   > moved `latest` and left `alpha` behind, so `npm i @aparte/core@alpha` served the version
   > before. `pnpm release` now names the tag **and** runs
   > `scripts/align-dist-tags.mjs`, which checks every tag on every published package, prints
   > what it moves, and exits non-zero on any failure — its first version silently reported
   > "15 already correct" while doing nothing, because Node cannot spawn `npm.cmd` without a
   > shell.
   >
   > `latest` is the stable line since 1.0.0, and `beta` still follows it: the publish passes
   > `--tag beta` and `align-dist-tags` brings `latest` level, so an install that says
   > `@beta` — the beta's README told everyone to write it — gets the current release instead
   > of staying on 0.32.1. `alpha` was aligned for 0.17.0 only, a bridge for the pins that said
   > `@alpha`, and stays there: it left the list with 0.17.1.

**Which branch releases what.** The dist-tags a branch may move are written in the branch, in
`.changeset/pre.json` and in `STABLE_TAGS` (`scripts/publishable.mjs`), and every release script
reads them there:

| Branch | Publishes | Moves |
|---|---|---|
| `main` | the current major | `beta` and `latest` (and `next`, once a stable release passes it) |
| `next` | pre-releases of the next major, in changesets' pre mode | `next` |
| `1.x`, once 2.0 is out | patches of the last major | `previous`, with `STABLE_TAGS` edited on that branch |

- **Never run `changeset publish` by hand, on any branch.** Without `--tag` it passes
  `--tag latest` itself, so a patch of an old major takes `latest` back and npm says nothing.
  `scripts/publish.mjs` picks the tag and refuses a version that does not belong on it.
- **A new package needs a regular version on npm before its first pre-release**, and one with a number of
  its own (below) before its first release of any kind. npm gives `latest` to the first version it
  sees, whatever the tag. Publish an empty `0.0.0` once; `publish.mjs` refuses otherwise.
- **A release that breaks people is not unpublished.** `node scripts/move-latest.mjs --to <version> --dry`
  says which tags would go back to the last version that works; without `--dry` it moves them. Then
  fix, and release again.
- **A stable version never leaves from `next`.** The pull request that carries it targets `main`.
- **After each release from `main`, bring it into `next`**, never before the release: on `next`,
  `node scripts/merge-main.mjs`. It settles the version numbers, the changelogs and the
  generated files, stops on a real conflict, and leaves a branch to open a pull request from.
  That pull request is merged with a **merge commit**: a squash or a rebase loses what the two
  branches share, and every conflict comes back at the next release.

**Two packages have a number of their own**, listed in `OWN_NUMBERS` (`scripts/publishable.mjs`) and left out
of `fixed`: `@aparte/kit-material`, which follows Angular Material, and `@aparte/react-native`, experimental,
on 0.x. A fix of one releases it alone, and a release of core does not republish them.

- Write their changesets as for any package: `pnpm version-packages` numbers them with the rest. On 0.x what
  breaks is a minor, a new major of core included (`scripts/settle-own-numbers.mjs`). A new major of the
  other is raised in `OWN_NUMBERS`, on purpose.
- The release job sends them first, on the tag `staged`, which nobody installs, then the others, then gives
  them `latest`: it never points at a version that asks for a core npm does not have.

## Styling

`@aparte/core` renders into the **light DOM**. There is no shadow root anywhere, which
means two things at once: every class we emit is a public theming surface a consumer may
target, and every selector we write can reach elements we did not render. Both halves
have bitten us, so the rules below are enforced by `pnpm check:derived-vars` rather than
left to review.

**Where CSS goes.** `packages/core/src/styles/`, one sheet per family — never a
`getStyles()` template literal. What a UI kit replaces (the button, the fields, the menu, the
dialog, the tabs, the tooltip, the select) is in `packages/plugins/kit/src/styles/`, with the
variables only those sheets read: a sheet of core's may not read one of them. That seam exists only for a *consumer's* renderer, which
has no other way onto the page. CSS in a template literal is not read as CSS: a backtick
closes the literal, and a `//` comment is just text that ends up rendered.

**The import order in `src/index.ts` is the cascade.** It is the single source of that
order; `scripts/core-stylesheets.mjs` derives the list for everything that reads the
sheets, the kit's first: the one file `@aparte/kit` ships is its rules, then core's. If you add a sheet, add it to the import block and to `styles/bundle.css` — the
one list that cannot derive itself, and which the guard therefore asserts matches.

**Class names are prefixed `aparte-`.** The one exception is `language-*` on a code
block, which is the name highlighters look for. An unprefixed rule restyles the
consumer's page; the reverse has bitten us too.

**Wear the recipe, don't redraw it.** `aparte-btn`, `aparte-field`, `aparte-tag`,
`aparte-checkbox`, `aparte-radio`, `aparte-icon` own shape, spacing, states and focus. A
component adds only what is genuinely its own. In practice:

- Declare the recipe's token (`--aparte-btn-size`, `--aparte-btn-radius`) instead of
  out-specifying the recipe with a more specific selector. A type selector like
  `.some-row button` also hits content mounted inside that row.
- Don't invent a per-component token that resolves to what the recipe already gives —
  it is an alias, not a knob. In light DOM a consumer can always target the class.
- A documented `@cssprop` must be read by some stylesheet. If a component stops drawing
  something itself, feed the recipe from its token rather than leaving the token
  stranded in the JSDoc, where the generated page keeps offering a knob that does
  nothing.

**Icons** live in `packages/core/src/icons/` and carry no size — the container declares
`--aparte-icon-size` (or `--aparte-btn-icon-size` inside a button). A glyph that carries
its own size cannot be shared, which is how the library once ended up with three
different ✕.

**Animations**: one prefixed keyframe per motion, declared in `base.css` next to its
consumers.

## Anti-patterns

- No third-party dependencies in `@aparte/core` (the zero-dep promise; `@aparte/engine` is the one first-party dependency).
- No framework code at the repo root — frameworks live only in their wrapper package (peer + dev)
  and its example.
- No product logic (routing, settings, persistence) in the library.
- No CSS in a `getStyles()` string for anything core itself renders.
- No unprefixed class or keyframe name.
- No bare type selector (`div`, `button`) outside a container that owns its own content —
  prose and code panes qualify; a row that something else can be mounted into does not.
- No `@element` (or any tag) on the first line of a component's class docblock. The analyser
  takes the description from the free text before the first tag, so the prose comes first, or
  the component's description is empty in the manifest and on its generated reference page.
