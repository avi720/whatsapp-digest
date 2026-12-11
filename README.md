<h1 align="center">WhatsApp Digest</h1>

<h3 align="center">Pick a few WhatsApp chats, get a summary, a task board and draft replies</h3>

<p align="center">
  <b>Your signed-in WhatsApp Web</b> · <b>runs on your own machine</b> · <b>no extra API bill</b> · <b>Hebrew-ready</b>
</p>

<p align="center">
  <img alt="browser: Chromium (Edge, Chrome, Brave)" src="https://img.shields.io/badge/browser-Chromium%20(Edge%2C%20Chrome%2C%20Brave)-0078D4?logo=googlechrome&logoColor=white">
  <img alt="OS: Windows" src="https://img.shields.io/badge/OS-Windows-0078D4?logo=windows&logoColor=white">
  <img alt="Node.js 18+" src="https://img.shields.io/badge/node-18%2B-339933?logo=nodedotjs&logoColor=white">
  <img alt="summaries: Claude Code" src="https://img.shields.io/badge/summaries-Claude%20Code-d97757">
  <img alt="status: prototype" src="https://img.shields.io/badge/status-prototype-f59e0b">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-to-use-it">How to use it</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#privacy-and-limits">Privacy and limits</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

A browser extension for WhatsApp Web. You tick the chats you care about and how far back to look
(an hour, a day, a week), press **סכם**, and a dashboard opens with:

- **A short overview** of what happened in those chats.
- **A task board**: today, this week, no date, done. Tasks come from what people asked of you and what you promised.
- **Who is waiting for your reply**, with a draft reply you can edit and copy.
- **A summary per chat**, including groups inside a community.

The summarizing is done by [Claude Code](https://claude.com/claude-code) running on your computer, on the
subscription you already have, so there is no separate API bill. You choose the model and how hard it thinks.

## Quick start

You need:

- **Windows** with a Chromium browser: Edge, Chrome or Brave.
- **[Node.js](https://nodejs.org) 18 or newer.**
- **[Claude Code](https://claude.com/claude-code)**, installed and signed in (`claude auth login`). This is the
  only model CLI supported today; see [Other model CLIs](#other-model-clis).

Then:

1. **Get the code**
   ```powershell
   git clone https://github.com/avi720/whatsapp-digest.git
   cd whatsapp-digest
   ```
2. **Connect the extension to your computer** (once, no admin rights needed):
   ```powershell
   powershell -ExecutionPolicy Bypass -File install.ps1
   ```
   It finds Node and Claude Code and registers a small local helper that the browser is allowed to start.
3. **Load the extension**: open your browser's extensions page (`edge://extensions`, `chrome://extensions` or
   `brave://extensions`), turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.
4. **Restart the browser completely** (close every window), so it picks up the helper.
5. Open [web.whatsapp.com](https://web.whatsapp.com) and sign in as usual.

Pin the extension to the toolbar so it is one click away.

## How to use it

1. Click the extension's button. The green dot means the local helper and Claude Code are reachable.
2. Choose the **model** (Haiku is fastest, Opus is the most thorough), the **effort** (low is the default and
   is enough for most chats) and **how far back** to look.
   Tick **from the first unread message** to read chats that have unread messages from their first unread
   message instead; the other chats still use the time range.
3. Tick one or more chats. Type in the search box to filter; groups inside a community show the community
   name under them.
4. Press **סכם**. The extension switches to the WhatsApp tab for a few seconds, reads the chats, switches back,
   and opens the dashboard when the summary is ready.

Earlier runs stay in the dashboard's history menu. Tick a task to move it to **done**.

## How it works

```text
WhatsApp Web tab ──► extension ──► local helper (Node) ──► claude -p ──► dashboard
  reads the page      owns the run    builds the transcript     returns JSON
```

- The extension reads the WhatsApp Web page you are already signed in to. It does not add a linked device or
  use an unofficial WhatsApp library, and it never types or sends anything.
- The local helper (`host/host.js`) gets the messages from the browser through native messaging and runs
  Claude Code with no tools and a fixed JSON format, so the answer always fits the dashboard.
- The model is told it only sees the chats you picked, so the overview talks about those chats and nothing else.

### Other model CLIs

Nothing in the extension depends on Claude: it hands the messages to the local helper and renders whatever JSON
comes back. Only the helper's call to the CLI is Claude-specific, so supporting another CLI means adding a
branch to `runClaude` / `handle` in `host/host.js` and making `install.ps1` find that CLI instead of `claude`.
What differs per CLI:

| | Claude Code | Codex CLI | Gemini CLI |
|---|---|---|---|
| Sign in | `claude auth login` | `codex login` | run `gemini` once and pick Google sign-in |
| Non-interactive call | `claude -p` | `codex exec` | `gemini -p` |
| Forced JSON shape | `--json-schema` | `--output-schema <file>` | none: ask for JSON in the prompt and validate it |
| Turning tools off | `--tools ""` | `--sandbox read-only` | `--approval-mode default`, no tools allowed |
| Model choice in the popup | Haiku / Sonnet / Opus | that CLI's model names | that CLI's model names |

Pull requests that add one of these are welcome.

## Privacy and limits

- **Reading a chat marks it as read.** To read a chat the extension has to open it, and WhatsApp then sends
  read receipts. Picking chats you have already read avoids surprises.
- **The text of the chats you pick goes to Claude** through Claude Code, including messages from other people.
- **Only results are stored**, in the browser's extension storage. The helper's log (`host/host.log`) records
  counts, model and timings, never message text.
- **WhatsApp changes its page from time to time**, and reading can break until the selectors are updated.
  The popup's **אבחון** button writes a structure report (counts and masked patterns, no names or text) to
  `host/host.log` to help fix it.
- Automated reading of WhatsApp Web is against WhatsApp's terms. The extension only reads, only the chats you
  pick, and only when you press the button, but the risk is yours.

## Troubleshooting

| What you see | What to do |
|---|---|
| Red dot, "Specified native messaging host not found" | Run `install.ps1` again, then close the browser completely and reopen it. After a browser update it can keep running an old copy of the extension until a full restart. |
| Red dot "not found" right after installing, though `install.ps1` succeeded | `install.ps1` was run from a terminal inside a packaged app (such as the Claude desktop app), which keeps its own private copy of the registry. Run it again from a normal PowerShell window. |
| "Claude Code לא מחובר" | Run `claude auth login` in a terminal. |
| The chat list shows chats from the previous run | The browser put the WhatsApp tab to sleep. Pressing **סכם** wakes it. |
| A chat can't be opened or no messages are found | WhatsApp probably changed its page: press **אבחון** and look at `host/host.log`. |

To test the helper without a browser: `node tools/test-host.js summarize claude-haiku-5-5`.
