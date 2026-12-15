# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex, Cursor and others) when working with code in this repository.

## What this is

A Chromium extension (Manifest V3) that reads chats the user picks in their signed-in WhatsApp Web tab and has Claude Code summarize them locally. There is no build step, no package.json and no test suite: the extension is plain JS loaded unpacked, and the host is a single Node script.

## Commands

```powershell
# Register the native messaging host for Edge, Chrome and Brave (per user, no admin)
powershell -ExecutionPolicy Bypass -File install.ps1

# Exercise the host the way the browser does, with made-up messages (no browser needed)
node tools/test-host.js check
node tools/test-host.js summarize claude-haiku-5-5

# Syntax check after editing (there is no linter)
node --check extension/content.js
```

When loaded unpacked, the extension reloads itself within seconds of a file change (`extension/dev-reload.js`, skipped during a run); a reload in `edge://extensions` is only needed the first time. A browser that was updated in the background can keep running an old copy of `background.js` until it is fully restarted.

## Architecture

Three processes talk in a line; each piece only knows its neighbor:

1. **`extension/content.js`** runs in `web.whatsapp.com`. It only reads the DOM (never types or sends). It lists chat rows, opens a chat by synthesizing a pointer click on the row's name, scrolls up until the oldest loaded message is older than the requested window, and parses messages. Opening a chat marks it as read; that is inherent.
2. **`extension/background.js`** (service worker) owns a run, so closing the popup does not stop it. It brings the WhatsApp tab (a normal tab or WhatsApp installed as an app from Edge) to the front while collecting, restoring a minimized app window, (a hidden tab neither renders nor loads older messages, and Edge freezes it after a while), then switches back. It sends the collected messages to the host over `chrome.runtime.connectNative('com.whatsapp_digest.host')` and stores only the result in `chrome.storage.local` (`runs`, `doneTasks`, `knownChats2`, `prefs`, `status`). Popup and dashboard react to `storage.onChanged`.
3. **`host/host.js`** (Node, native messaging framing: 4-byte little-endian length + JSON) builds a transcript and runs `claude -p --model … --effort … --tools "" --output-format json --json-schema …`. The JSON schema in `host.js` is the contract the dashboard renders: `overview`, `chats[]`, `awaitingReply[]`, `tasks[]` (with `due` of `today|week|none`). Change both sides together.

`popup.*` picks chats, model, effort and time window; `dashboard.*` renders runs. All model output is rendered with `textContent` because chat content is untrusted.

## WhatsApp DOM: what the selectors rely on

WhatsApp changes its markup without notice; these were verified against the live page:

- Chat list: `#pane-side [role="row"]`. A row's name is its **largest** `span[title]`. In a community the row also has a smaller `span[title]` above it (the community name) and one below (last message).
- Open chat: `#main`. Its name is `#main header span[dir="auto"]:not([title])`; in a group, a `span[title]` with commas lists the participants.
- Messages: `#main [role="row"]`. `data-id` no longer encodes direction, so outgoing is detected by the delivery tick icons or their aria-label. Text messages carry `[data-pre-plain-text="[HH:MM, D.M.YYYY] Sender: "]`; media rows have only an `HH:MM` label and inherit the date of the previous message; rows with neither are system notices and are dropped.

- Message rows are virtualized: a row keeps its `data-id` but its content is emptied once it scrolls away from the screen. `collectChat` therefore scrolls to the newest message first and reads (`harvest`) at every scroll step, keyed by `data-id`; never read the whole chat once at the end.

- With unread mode, the boundary is WhatsApp's "N unread messages" divider (`unreadBoundary`), read right after opening the chat; the badge number is only the fallback, since it does not match the number of readable rows. `host.log` records per chat whether the divider was found and the first and last message times.

The popup's "אבחון" button writes a structure report (counts and masked patterns, never names or text) to `host/host.log`; type a name into the popup's search box first to probe the matching chat rows. Use it before changing selectors.

## Gotcha: packaged terminals

A shell started by a packaged Windows app (MSIX, e.g. the Claude desktop app) writes HKCU into that app's private registry copy, and every browser it launches sees that copy. So `install.ps1` run from there seems to work, and Edge launched from that shell connects, but Edge opened normally reports "native messaging host not found". `install.ps1` refuses to run in that case; run it from a normal PowerShell window.

## Conventions

- `host/host.log` must never contain message text, only counts, model, timings and errors.
- `extension/manifest.json` carries a fixed `key` (from `tools/gen-key.js`) so the extension ID, and the host manifest's `allowed_origins`, stay `cgofljpomdfamoggpdgmfdafjdccmdla`.
- Everything `content.js` does on the page runs at a person's pace: random pauses (`pause(min, max)`), partial scroll steps, a 5-15 s break between chats and at most 25 history loads per chat. Keep new page interactions slow and random to lower the risk of WhatsApp flagging the account.
- User-facing strings are Hebrew (RTL pages); code and comments are English.
