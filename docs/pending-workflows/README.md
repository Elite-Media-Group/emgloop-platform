# Pending GitHub Actions workflows

These workflow definitions belong to Owned Media (GA4/Search Console reviews and repository mapping). They are kept
here, outside `.github/workflows/`, because the Netlify agent run that wrote them transfers source to GitHub through an
app that may not hold the `workflows` permission, and GitHub refuses any push from such an app that touches
`.github/workflows/`. Nothing here runs while it sits in this folder.

| File | Purpose |
|---|---|
| `owned-media-search-ci.yml` | Pull-request CI: Search Console / Owned Media suites plus the Postgres constraint test. |
| `register-property-repository.yml` | Manual (`workflow_dispatch`, dry run by default) operator act that records a property's GitHub repository. |

**To install**, someone with workflow write access moves each file unchanged into `.github/workflows/` in its own
commit and deletes this folder once it is empty. Until then, the mapping can be recorded locally with
`npm run register:property-repository` (same script, same dry-run default), and the suites run as described in
`docs/runbooks/owned-media-reviews.md`.
