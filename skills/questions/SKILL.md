---
description: Show the open questions for the family and answer them in chat
argument-hint: "[lineage|all] [question-id answer …]"
---

# /kintree:questions

Load the skill `kintree:data-model` first.

Input: $ARGUMENTS

1. Get the questions: `node "${CLAUDE_PLUGIN_ROOT}/scripts/kintree.js" questions --project "<project folder>"`
   (with `--all` including answered ones). A question may already have answers waiting from the web view –
   point that out and offer `/kintree:inputs`.
2. **No answer in the input:** show the open questions grouped by lineage (id, question, and in half a
   sentence why it matters). The lineages are the ones in `lineages[]` of the model; if the input names one,
   show only that one. Then ask which ones the user wants to answer – several at once ("F1: …, M2: …") or
   simply by telling what they know.
3. **With an answer** (in the input or afterwards in chat): merge it as described under "Merging answers"
   in the skill – back up first, record the answer verbatim with the question, follow through to the persons
   with status `family`, then check.
4. Report briefly: what was entered, which questions stay open, and what the answer makes possible for the
   research (for example "with that name the right household can be followed – shall I look?"). Do not
   start researching on your own.

If an answer is unclear, ask rather than interpret. An answer like "I don't know" is recorded as an
answer; the question stays open.
