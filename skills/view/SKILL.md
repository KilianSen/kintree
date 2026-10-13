---
description: Start the kintree tree view and open it in the browser (local server; optional LAN mode for other devices at home)
argument-hint: "[stop] [lan] [--port 4780]"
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

**LAN mode (`lan`):** only when the user asks for it in so many words – to open the tree on a phone or
let relatives use their own devices at home. Never switch it on by yourself.

1. If a view is already running without LAN mode (`/api/ping` answers with `"lan":false`), stop it first.
2. Start as above with `--lan` added. Read the task's output: it prints one link per network address,
   each ending in `?key=…`.
3. Give the user the link(s) exactly as printed. If there are several, say that the right one is the
   address of their Wi-Fi or Ethernet connection. On Windows the firewall may ask once whether Node.js may
   accept connections: "private networks" is enough.
4. Say plainly what LAN mode means: anyone on the network who has the link can read the whole tree,
   living people included, and add answers, hints and relatives; the connection is not encrypted; the key
   changes on every start and a device keeps it for 12 hours; it is for a trusted home network, not for
   public or guest Wi-Fi; stop the server (`/kintree:view stop`) when the visit is over.
5. Do not put the key anywhere else – no notes file, no commit, no message to a third party.

**Stop (`stop`):** end the server's background task. If it is not known in this session, find the process
listening on the port (`lsof -i :4780` on macOS/Linux, `netstat -ano | grep ":4780"` on Windows), check that
it is `node … server.js`, and end only that process.

The view contains living people: outside LAN mode it is on 127.0.0.1 only, and it never goes further than
the home network – no tunnel, no port forwarding, no publishing. Do not take or share screenshots of it
yourself; if the user wants one, point them to the Privacy switch first.
