---
description: Add a relative to the family tree – a child, parent, partner or sibling of someone already in it, of any generation
argument-hint: "[child|parent|partner|sibling of <person>:] what you know"
---

# /kintree:add

Load the skill `kintree:data-model` first.

Input: $ARGUMENTS

Use this for people the user tells you about – typically the living family: brothers and sisters, partners,
children, grandchildren, aunts, uncles, cousins. People found in records go through `/kintree:sync`.

1. If the input is empty or incomplete, ask briefly: who is it, and how are they related to whom in the tree
   (child, parent, partner or sibling of which person)? Several people at once are fine ("my brother Ben,
   his wife and their two kids").
2. Find the person they are related to in `data/kintree.json`. With several matches ask, giving dates –
   never guess. If that person is not in the model either, add them first, starting from someone who is.
3. Check whether the new person is already there (same or similar name, fitting dates). If someone could
   be the same, show both and ask. Do not create a second record on a guess, and do not merge on a guess.
4. Add them as described under "Adding a person" in the skill:
   - only what the user said, status `family`, citation "Family statement (<who>, <today>)";
   - parents as `father` / `mother` links on the child; a couple as a `marriages[]` entry (`"type":
     "partnership"` if they are not married); siblings by giving them the same parents;
   - ask who the other parent of a child is instead of assuming it is the current partner;
   - `living` as the user says – `null` if they did not say.
5. Living people: record everything the user offers, for adults and children alike, and do not press for
   more than a name. Never look anyone up.
6. Back up before the first change, run `check` at the end, and fix what it reports. A cycle or an
   impossible parent link means a link is wrong – undo it and ask.
7. Confirm in a few lines who was added and how they are linked, and mention that `/kintree:view` shows
   them: centre the tree on any person with the ◎ on their card.
