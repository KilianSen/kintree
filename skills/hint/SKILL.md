---
description: Record a hint from the family about a person or about the research in general
argument-hint: "[person:] hint text"
---

# /kintree:hint

Load the skill `kintree:data-model` first.

Input: $ARGUMENTS

1. If the input is empty, ask: about whom (or general)? What is the hint? Who is it from?
2. Identify the person: search the names in the model (`data/kintree.json`, `persons[].name`). With several
   matches (people of the same name are common in family trees) ask, giving their dates – never guess. No
   match: record it as a general hint (`person: null`) and set the lineage if it is clear.
3. Enter it as described under "Merging hints" in the skill (back up, add the hint with source "Family" and
   today's date, then check).
4. If the hint contains a concrete fact (date, place, name, occupation), offer to enter it for the person
   as a fact with status `family` – and say which kind of record could document it.
5. If the hint names a relative who is not in the tree yet ("she had a younger brother, Walter"), offer to
   add that person with `/kintree:add` – do not add them unasked.
6. Hints about living people are recorded as said, but nothing is looked up.
7. Confirm briefly what was entered where.
