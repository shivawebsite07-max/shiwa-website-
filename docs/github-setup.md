# GitHub settings for the owner (Task 1.5)

These are clicks in GitHub's website, done once. Claude can't do them for you without your say-so, because they
change who can put code on `main`. Time needed: about 10 minutes.

Repository: `shivawebsite07-max/shiwa-website-` (public, personal account).

## 1. Let CI run once first
Branch protection can only require checks that GitHub has already seen. Open the **Actions** tab and check that the
workflow **CI** has run at least once (a push to any branch starts it) and shows these three jobs:

| Job name | What it does | Minutes (about) |
|---|---|---|
| Check, unit tests, audit | Types, lint, formatting, unit tests, trace check, dependency audit | 3–4 |
| Secret scan (gitleaks) | Looks for keys or passwords in the new commits | under 1 |
| Integration tests, builds, E2E | Green only if all seven jobs "Part … of the big tests" are: real database tests (parts 1 to 6), both builds and the browser tests on `main` or labelled PRs (part `builds`) | 8–10 |

## 2. Protect `main` (agreed: pull request + green CI, no approval needed)
1. **Settings** → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. Name: `main`. Enforcement status: **Active**.
3. Target branches: **Add target** → **Include default branch**.
4. Tick:
   - **Restrict deletions**
   - **Require a pull request before merging**, with **Required approvals: 0**.
     (You can't approve your own pull requests on GitHub, so 1 approval would block you. Decision of 21 Dec 2026.)
   - **Require status checks to pass**, tick **Require branches to be up to date before merging**, then
     **Add checks** and add the three job names from the table above. The seven parts aren't added: the third job stands for them.
   - **Block force pushes**
5. **Create**.

From now on, changes reach `main` only through a pull request whose CI is green.

## 3. Security settings
**Settings** → **Advanced Security** (on some accounts: **Code security and analysis**):
- **Secret scanning**: on (already on, checked 21 Dec 2026), and **Push protection**: on (already on).
- **Dependabot alerts**: on. **Dependabot security updates**: on (it was off on 21 Dec 2026).
- **Dependabot version updates** use `.github/dependabot.yml` (weekly, Mondays 06:00 IST). Medusa updates arrive
  as one grouped pull request; never merge them without testing on staging first.
- **Before merging any Dependabot pull request, ask Claude to review it.** A green tick is not enough on its own.
  On 21 Dec 2026, pull requests #2–#4 moved Postgres 17→19, Redis 7.4→8.12 and Node 22→26. Their CI was green,
  but CI still used the old versions, so nothing tested the new ones. Postgres 19 cannot open a database made by
  17. The merges were undone. Dependabot now proposes only minor and patch updates, and `pnpm pins:check` fails CI
  when the Docker images, `.nvmrc` and CI disagree.

## 4. Actions settings
**Settings** → **Actions** → **General**:
- **Workflow permissions**: **Read repository contents and packages permissions**.
- **Fork pull request workflows from outside collaborators**: **Require approval for all external contributors**
  (the repo is public; strangers' pull requests must not run CI without you looking first).

## 5. Create the `e2e` label
**Issues** → **Labels** → **New label** → name `e2e`. Put it on a pull request to run the browser tests there too.

## Checking it worked
Open a pull request with a small change: the **Merge** button stays grey until all three checks are green.
