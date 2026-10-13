---
description: Set up a kintree project in the current folder – creates data/ with an invented sample family, or an empty model
argument-hint: "[empty] [title]"
---

# /kintree:init

Input: $ARGUMENTS

The project folder is the current working directory unless the user names another one.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/kintree.js" init --project "<project folder>"`.
   - Add `--empty` if the input says `empty` (or the user wants to start with their own family straight away).
   - Add `--title "<text>"` if a title is given.
2. The command never overwrites. If it reports that a data model already exists, say so and stop – do not
   delete, move or rename anything to make room.
3. Tell the user in a few sentences:
   - what was created (`data/kintree.json`, and for the sample `data/notes/*.md`);
   - that the sample family is invented and meant for trying things out: `/kintree:view` opens the tree;
   - that `data/` will hold real people, including living ones, once they start – it must not be committed
     to a public repository or published. If the project folder is a git repository and `data/` is not
     ignored, offer to add `data/` to its `.gitignore`.
4. For an empty model, offer the next step: ask who the tree should start from (the root person) and what
   the user knows about parents and grandparents – and, if they want the whole family in it, about
   siblings, partners and children. Enter it following the skill `kintree:data-model` (status `family`,
   citation "Family statement (<who>, <date>)"), set `meta.root`, and keep to the rules for living people.
   Later additions go through `/kintree:add`.

To replace the sample with a real family later, the user moves `data/` away themselves and runs
`/kintree:init empty`.
