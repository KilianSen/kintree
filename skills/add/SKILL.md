---
description: Add relatives to the family tree – one person or a whole family at once (parents with all their children, a couple with their children), of any generation
argument-hint: "who they are and how they are related, in your own words"
---

# /kintree:add

Load the skill `kintree:data-model` first.

Input: $ARGUMENTS

Use this for people the user tells you about – typically the living family: brothers and sisters, partners,
children, grandchildren, aunts, uncles, cousins. People found in records go through `/kintree:sync`.

**Take as much as the user gives in one go.** "My parents are Anna and Paul, I have two brothers, Tom
(1988) and Jan (1992); Tom is married to Lea and they have Mia and Noah" is one request, not six. Do not
walk the user through one person at a time, and do not ask for anything they did not offer.

1. If the input is empty, ask one open question: who is missing, and how are they related to someone in
   the tree? Mention that a whole family in one sentence is fine.
2. Work out the families from the text: for every couple, who the two partners are and which children are
   theirs. Read it the way people speak:
   - "my brothers / sisters" have **both** of the speaker's parents, unless the user says half-brother or
     names a different parent;
   - children named together with a couple ("Tom and Lea have Mia and Noah") belong to both of them;
   - "my wife / husband" is a marriage, "my partner / girlfriend / boyfriend" a partnership;
   - the speaker is the root person unless another person is named.
3. Match against `data/kintree.json`. Everyone the new people hang on must be found; with several matches
   ask, giving dates – never guess. For each new person check whether they are already there (same or
   similar name, fitting dates): if someone could be the same, list them under "to decide" in step 4. Do
   not create a second record on a guess, and do not merge on a guess.
4. **Show one plan and confirm once.** A compact list by family, for example:

   ```
   Anna Berg + Paul Berg (married) – already in the tree
     new child: Tom Berg, b. 1988        (brother of you, both parents)
     new child: Jan Berg, b. 1992        (brother of you, both parents)
   Tom Berg + Lea Berg (married) – Lea is new
     new child: Mia Berg
     new child: Noah Berg
   To decide: is "Lea Berg" the Lea Moser who is already in the tree?
   ```

   Ask only what would change the structure: an open "to decide", a child whose other parent is unclear
   when the parent has more than one partner, a parent whose sex decides between `father` and `mother`.
   Everything else goes in as said. One "yes" covers the whole plan.
5. Add them as described under "Adding a person" in the skill: only what the user said, status `family`,
   citation "Family statement (<who>, <today>)"; parents as `father` / `mother` links on each child; a
   couple as a `marriages[]` entry (`"type": "partnership"` if they are not married); `living` as the user
   says – for the user's own generation and younger, `true` unless they say otherwise; else `null`.
6. Living people: record everything the user offers, for adults and children alike, and do not press for
   more than a name. Never look anyone up.
7. Back up once before the first change, run `check` once at the end, and fix what it reports. A cycle or
   an impossible parent link means a link is wrong – undo it and ask.
8. Confirm in a few lines who was added, and mention that `/kintree:view` shows them: brothers, sisters,
   aunts and uncles appear next to the direct line ("Side branches" above the chart folds them).
