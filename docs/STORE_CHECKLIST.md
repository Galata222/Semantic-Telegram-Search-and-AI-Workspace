# Chrome Web Store checklist (v1.0)

Use this before submitting or updating the listing.

## Listing content

- [ ] Short description (≤132 chars) matches single purpose: local semantic search for Telegram Web
- [ ] Detailed description covers privacy-first / local-first model
- [ ] Explicit “unofficial / not affiliated with Telegram” disclaimer
- [ ] Privacy policy URL points to current [`PRIVACY_POLICY.md`](./PRIVACY_POLICY.md) (hosted)
- [ ] Support email listed (see privacy policy contact)
- [ ] At least 3 screenshots: Search results, Index open chat, Settings / AI levels
- [ ] Version changelog for this release

## Permissions justification (must match `manifest.json`)

| Permission / host | Justification |
|---|---|
| `storage` | Local settings, workspaces, summaries |
| `alarms` | Retention + device-profile maintenance |
| `sidePanel` | Primary UI |
| `offscreen` | On-device embedding model |
| `identity` | Optional Google identity display only |
| `web.telegram.org` / `k.web.telegram.org` | Read visible chat DOM for indexing / jump |
| `generativelanguage.googleapis.com` | Opt-in Gemini summaries and Ask (user API key) |
| `api.anthropic.com` | Opt-in Anthropic summaries and Ask (user API key) |
| `googleapis.com` / `oauth2.googleapis.com` | Optional Google sign-in |

## Functional smoke (manual)

- [ ] Live index a chat by browsing
- [ ] **Index open chat** start / stop
- [ ] L1 search returns results; snippet terms highlighted
- [ ] Enable L2 without Google sign-in; model loads
- [ ] Open in Telegram jumps when `nativeId` present
- [ ] Result context pane shows neighbors
- [ ] Export backup → clear → re-import restores messages/workspaces
- [ ] Uninstall removes local data (document for reviewers)

## Policy alignment

- [ ] No Drive backup claims unless implemented
- [ ] Google sign-in not presented as required for local AI
- [ ] Cloud features opt-in and off by default
