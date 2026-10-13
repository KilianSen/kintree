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
4. For an empty model, start the family in **one** exchange instead of person by person. Ask once, as a
   short list the user can answer in a single message, leaving out whatever they do not know or do not
   want in the tree:
   - you: name, year of birth;
   - your parents: names (mother's surname at birth), years;
   - your brothers and sisters;
   - your partner, and your children;
   - grandparents, as far as you know them.
   Then proceed exactly as `/kintree:add` does from its step 2: work out the families, show one plan,
   confirm once, enter everything (status `family`, citation "Family statement (<who>, <date>)"), set
   `meta.root` to the user, run `check`, and offer `/kintree:view`. More people later: `/kintree:add`, or
   "Add a relative" on any person in the view.

To replace the sample with a real family later, the user moves `data/` away themselves and runs
`/kintree:init empty`.
