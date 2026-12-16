## Summary

Describe the change and why it is needed.

## Verification

- [ ] `node --test` passes offline
- [ ] Added or updated regression tests (including a fail-closed / ambiguous case if touching the parser, API client, or archive inspector)
- [ ] Rebuilt `_site` with `npm run build:site` if `site/` or shared `src/` files changed
- [ ] Updated `README.md` or `docs/` if CLI flags, Action inputs/outputs, or limits changed

## Safety Checklist

- [ ] Manifests remain static data (no Swift execution)
- [ ] No credentials or signed redirect URLs are logged or forwarded across hosts
- [ ] Inconclusive or unsupported inputs never return `MATCH`
