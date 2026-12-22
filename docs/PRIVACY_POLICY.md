# Privacy Policy — ChatSearch

_Last updated: 2026-12-22_

ChatSearch ("the extension") is an unofficial browser extension and is not affiliated with, endorsed by, or sponsored by Telegram.

## Summary

The extension is local-first. Your Telegram messages, search index, and workspaces are stored only in your browser (IndexedDB) on your own device. Nothing is uploaded to any server operated by us — there is no backend; we do not have servers and cannot see your data. The extension does not access your Telegram account credentials, session tokens, or API keys.

Two features send data to third parties, and both are strictly opt-in and off by default:

## 1. Cloud AI summarization and Ask (opt-in)

If you enable "Cloud features" in Settings, choose Gemini or Anthropic, and enter your own API key for that provider, message text can be sent directly from your browser in two cases you trigger yourself:

- **Summaries** — the messages in the chat or workspace you choose to summarize
- **Ask your messages** — the question you type, plus the top matching message excerpts retrieved from your local index

Gemini requests go to Google's Gemini API (`generativelanguage.googleapis.com`). Anthropic requests go to Anthropic's API (`api.anthropic.com`). This happens only when you explicitly request a summary or an Ask answer while cloud features are enabled and a key for the selected provider is saved. If cloud features are off (the default) or no API key is set, summaries and Ask answers are generated entirely on-device using a local extractive algorithm, and no message text leaves your device.

Your API key is stored only in local browser storage and is sent only to the provider you selected, as part of that request. Google sign-in does not provide or replace a Gemini API key, and it does not send message text.

We do not control how those providers handle data sent to their APIs — see [Google's Gemini API terms and privacy information](https://ai.google.dev/gemini-api/terms) and [Anthropic's privacy policy](https://www.anthropic.com/privacy).

## 2. Google Sign-In (opt-in)

If you choose to "Sign in with Google" in Settings, the extension requests only your name, email address, and profile picture from Google (via the `userinfo.email` and `userinfo.profile` OAuth scopes) to display your signed-in identity in Settings. Google sign-in is optional and does not unlock or gate local search, embeddings, or summaries. Sign-in does not send Telegram message content. Message text is sent to Google only if you separately enable cloud features, select Gemini, and request a summary or Ask answer. No Google Drive access is requested.

You can sign out at any time, which removes the cached credential from the browser.

## Local AI model download

To enable semantic (meaning-based) search, the extension downloads an open-source multilingual embedding model (approximately 120 MB, from Hugging Face's model hub) the first time you enable that feature. This is a one-time download of model weights — it does not send any of your data anywhere. All embedding computation afterward happens entirely on your device.

## Data storage and retention

- Messages, search indexes, and workspaces are stored locally in your browser's IndexedDB.
- Older messages may be moved to a locally-encrypted (AES-GCM) archive to manage storage size; the encryption key never leaves your device.
- You control retention: adjust or disable automatic archiving in Settings, and use "Clear all data" to permanently delete everything the extension has stored.
- Uninstalling the extension removes all locally stored data along with it.

## What we don't do

- We do not harvest or access your Telegram login credentials or session tokens.
- We do not operate any server that receives or stores your messages.
- We do not sell or share your data with advertisers or data brokers.
- We do not track your browsing activity outside of the Telegram Web domains this extension operates on.

## Permissions used

| Permission | Why |
|---|---|
| `storage` | Save your settings and indexed data locally |
| `alarms` | Schedule periodic background maintenance (archiving old messages, refreshing device-capability checks) |
| `sidePanel` | Show the extension's UI in Chrome's side panel |
| `offscreen` | Run the local embedding model in a background document |
| `identity` | Support "Sign in with Google" (see above) |
| Host access to `web.telegram.org` / `k.web.telegram.org` | Read messages visible in your open Telegram Web tabs to build your local search index |
| Host access to `generativelanguage.googleapis.com` | Only used when you enable cloud features and select Gemini (see above) |
| Host access to `api.anthropic.com` | Only used when you enable cloud features and select Anthropic (see above) |
| Host access to `www.googleapis.com` / `oauth2.googleapis.com` | Only used for Google sign-in (see above) |

## Changes to this policy

If this policy changes, the updated version will be published at this same URL with a new "Last updated" date.

## Contact

galatawako222@gmail.com
