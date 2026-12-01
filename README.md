# WhatsApp Digest

An Edge extension that summarizes the WhatsApp Web chats you pick, with Claude Code running on your own machine and subscription.

- **Popup** (toolbar button): pick the model (Haiku, Sonnet or Opus) and effort (low by default), how far back to look, and one or more chats, then press "סכם". Groups inside a community are listed by their own name, with the community name under it.
- **Dashboard** (extension page, opens when a run finishes): task board (today / this week / no date / done), who is waiting for your reply with a draft reply and a copy button, and a summary per chat. Earlier runs stay in a history menu.
- **Native host** (`host/`): Edge starts it when the extension connects. It runs `claude -p` with no tools and a JSON schema, and returns the result.

## How it reads WhatsApp

It reads the DOM of the WhatsApp Web tab that is already signed in: no extra linked device, no unofficial library. It never types or sends anything. To read a chat it has to open it, so **reading a chat marks it as read** (blue ticks). While it collects, it switches to the WhatsApp tab, because a background tab does not load older messages, and then switches back.

Message text goes to Claude through Claude Code. The extension stores only the results (in `chrome.storage.local`), not the messages. `host/host.log` records counts, model and timings, never message text.

## Setup

1. `powershell -ExecutionPolicy Bypass -File install.ps1`: writes `host/config.json`, `host/run-host.bat` and the host manifest, and registers it under `HKCU\Software\Microsoft\Edge\NativeMessagingHosts`.
2. `edge://extensions` → Developer mode → Load unpacked → the `extension` folder. The extension ID is pinned by the key in `manifest.json` (`cgofljpomdfamoggpdgmfdafjdccmdla`).
3. Claude Code must be signed in: `claude auth login`.

`node tools/test-host.js summarize claude-haiku-5-5` exercises the host with made-up messages.

## When WhatsApp changes its page

The popup's "אבחון" button writes the structure of the page (counts and masked patterns, no names or text) to `host/host.log`. The selectors live in `extension/content.js`.

## Troubleshooting

- **"Specified native messaging host not found"**: run `install.ps1` again, then quit Edge completely and reopen it. After an Edge update the extension's background code can keep running an old copy until a full restart.
- **Chat list shows the previous run's chats**: Edge froze the WhatsApp tab in the background. Pressing "סכם" wakes it.
