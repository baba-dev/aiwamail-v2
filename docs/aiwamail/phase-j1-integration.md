# J1 — Build and integration integrity

PR #11 remains unmerged because there is no reported CI or status. J1 is stacked on Phase I; no production enablement, deployment, DNS change, paid resource or MIAB access. No upstream migration, dependency or entitlement change.

## CI contract
Two independent mandatory jobs in Checks: Workspace integration (locked dependency install, native syntax, static runtime/binding audit, native suite, D1 migration, Wrangler dry-run, real local Worker integration, Chromium fixture smoke, Python adapter syntax); Upstream regression compatibility (locked install, database/docs bundle, lint, typecheck, original repository tests and build). No continue-on-error or skipped regression jobs. Require both jobs on the exact merge candidate; verify PR #11 too or bring reviewed J1 commits into it before merging. Repository branch protection / Actions enablement is an owner-side configuration and has not been changed.

Workspace runtime smoke uses the existing pinned Wrangler CLI and actual workerd/D1, disposable temp state via --persist-to, two random synthetic encrypted grants, local-only variables and no actual login to MIAB. It rejects dotenv files in the checkout and limits inherited process environment, checks exact nested config, checks loopback port, seeds via local D1 CLI, exercises actual assets and API, and cleans up. No actual SMTP/DAV/Groq calls expected. It does not demonstrate edge runtime limits, actual MIAB authentication or browser integration with real backend. Browser smoke separately uses synthetic API interception.

## Reproduce (clean checkout, Node 22)
    npm ci
    npm run workspace:syntax
    npm run workspace:check
    npm run workspace:test
    npm run workspace:migrate
    npm run workspace:bundle
    npm run workspace:runtime
    npx playwright install chromium
    npm run workspace:browser

Runtime smoke requires port 8790 free, no local .env/.dev.vars files (examples permitted); never run using customer state. Do not supply cloud keys. The test uses dummy D1 binding and isolated temporary state. No deployment. For CI, enable Actions in repository settings if disabled; review fork approval if requested. If PR checks do not start, inspect Actions dashboard and workflow permissions; the connector cannot alter Actions policy or initiate a new run. After enabling, trigger a new PR update or supported workflow dispatch. Never infer success from mergeable status.

## Verification record — 2026-12-03
At 9aebbce4bf65356eabcb0f0897f22e07e8584f76, eight targeted JS modules syntax parsed in a JS harness. Three exact committed modules (policy c0974e7c3b2f1e1a9153ffdd8e1a4f8bcb8b9db1, router b6faef6570d746887b40d1bd4187cf073412d6cf, crypto 684ad5dee391da28818c2f1f9566f21b0b0a8dab) were reconstructed locally and verified against their Git blob hashes. Four native Node 22.16.0 boundary tests passed with real URL, Request/Response and Web Crypto, covering all 60 routes, 22 disabled defaults, wrong methods, suffix/query rejection, capabilities, legacy rejection, AAD/IV/wrong-key/tamper protection, HMAC and TOTP. Test committed with repository-relative imports. No dependency shims for these four tests. Full git checkout failed DNS resolution, so npm ci, full native suite, Wrangler bundle/workerd and Chromium were not run. GitHub Actions reports no runs. Neither PR is suitable for release until required checks actually pass. Phase J2+ remains separate.
