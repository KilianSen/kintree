---
description: Start the kintree tree view and open it in the browser (local server, 127.0.0.1 only)
argument-hint: "[stop] [--port 4780]"
---

# /kintree:view

Input: $ARGUMENTS

The project folder is the folder that contains `data/kintree.json` (normally the current directory).
If the file is missing, say so and offer `/kintree:init` – do not guess and do not create anything.

**Start (without `stop`):**

1. Check whether the view is already running: `curl -s http://127.0.0.1:4780/api/ping` (with `--port`, use
   that port). If it answers with `"service":"kintree"` and the right project folder, do not start it again.
2. Otherwise start it in the background (Bash tool with `run_in_background`):
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/server.js" --project "<project folder>"` (optionally `--port <n>`).
   The server binds to 127.0.0.1 only and writes only by appending to `data/inputs.jsonl`.
3. Open the browser at `http://127.0.0.1:4780/`: `open <url>` on macOS, `xdg-open <url>` on Linux,
   `start "" <url>` in Git Bash on Windows, `Start-Process <url>` in PowerShell.
4. Tell the user in a few sentences: the address; that the tree is drawn around one person and ◎ on any
   card puts that person in the centre (ancestors to the right, children and grandchildren to the left,
   brothers and sisters of the centre person and of every ancestor next to them – "Side branches" above
   the chart opens or folds those); that a relative added in the view shows up at once as a card marked
   "suggested", and that answers, hints and those relatives are merged with `/kintree:inputs`; that the
   "Privacy" switch hides the details of living people when the tree is shown to others; that
   `/kintree:view stop` ends the server.

**Stop (`stop`):** end the server's background task. If it is not known in this session, find the process
listening on the port (`lsof -i :4780` on macOS/Linux, `netstat -ano | grep ":4780"` on Windows), check that
it is `node … server.js`, and end only that process.

The view contains living people: never expose it on any address other than 127.0.0.1 – no tunnel, no
port forwarding, no publishing. Relatives use it on this computer. Do not take or share screenshots of it
yourself; if the user wants one, point them to the Privacy switch first.
