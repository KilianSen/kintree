# Structure of `data/kintree.json`

One JSON file, UTF-8, two spaces of indentation. Top-level keys:

`meta`, `statuses`, `lineages`, `sources`, `persons`, `marriages`, `relationships`, `candidates`, `questions`, `hints`, `sections`

All examples below use an invented family and invented citations.

## Fact (the basic building block)

```json
{ "value": "3 Jun 1898", "status": "documented", "citation": "Larkmere PR, baptisms 1890–1910, p. 62, no. 18",
  "place": "Larkmere", "uncertain": true, "note": "Baptised 5 Jun 1898." }
```

- `value`, `status`, `citation` are required. `status` is one of the ids in `statuses[]`.
- `place` only for birth and death. `uncertain` only when the reading is uncertain. `note` for
  contradictions, details, reservations.
- Dates are text, written as the source or the project writes them (`3 Jun 1898`, `1898-06-03`,
  `about 1902`, `before 1921`, `between 2005 and 2015`). Stay consistent within a project.
- Citations are free text and spelled out in full – no "ibid.". Every fact must be checkable on its own.
  Any kind of source works: parish registers, civil records, census pages, obituaries, gravestones, family
  papers. Abbreviations for collections are explained in `sources[]`.

## `persons[]`

```json
{
  "id": "edwin-marlowe-1898",
  "name": { "display": "Edwin Marlowe", "given": "Edwin", "surname": "Marlowe", "birthName": null,
            "uncertain": true, "variants": ["Marlowe", "Marlow"] },
  "sex": "m",
  "lineages": ["marlowe"],
  "living": false,
  "status": "documented",
  "birth": { Fact }, "death": { Fact }, "occupation": { Fact }, "alias": { Fact }, "residence": { Fact },
  "facts": [ { "type": "Godparent", …Fact } ],
  "father": { "id": "josiah-marlowe", "status": "documented", "citation": "…" },
  "mother": { "id": "hannah-reed", "status": "documented", "citation": "…" }
}
```

- `id`: lower case with hyphens, permanent (never rename – questions, hints and inputs refer to it). For
  people of the same name append a year of birth or a place (`thomas-marlowe-1931`). A prefix such as `ctx-`
  for context persons keeps them recognisable.
- `name.display`: how the person is shown in the view. `surname` is the current or married surname,
  `birthName` the surname at birth; when `display` does not contain the birth name, the view adds
  "born …". `name.uncertain` and `name.variants` only when the reading of the name is uncertain.
- `sex`: `"m"`, `"f"` or `null`.
- `lineages`: subset of the ids in `lineages[]` – drives the lineage filter. A person can belong to several
  (the root person, and any ancestor in whom two lines meet). May be empty, for example for a partner.
- `role`: optional. Set `"context"` for a person from the records without documented descent – **never**
  link such a person as a parent of the family. Leave it out for everyone else: whether someone is an
  ancestor, a child, a sibling, a cousin or an in-law is worked out from the links. Models made with 0.1
  also use `root`, `ancestor`, `spouse` and `collateral`; these are still accepted, and a person who is not
  linked to the root yet is shown under that label.
- `living`: `true`, `false` or `null`. `null` (not recorded) is unknown – hidden by the optional privacy switch – unless the dates show a birth
  at least 110 years ago or there is a death entry.
- Living people: only what the family says, recorded in full, and no research on them. See the skill for
  the rules.
- `status`: how the person as such is known (sets the colour of the card).
- `birth`, `death`, `occupation`, `alias`, `residence`: one fact each, or leave out. `alias` is a name the
  person was known by other than the legal one (house or farm name, nickname, name in religion).
- `facts[]`: everything else, each with a free-text `type` ("Godparent", "Census", "Parents", "Origin" …).
  Parents or spouses who are not (yet) persons of their own in the model also go here.
- `father` / `mother`: a reference with its own status and citation – the link is itself a claim. Either
  may be missing. Children are not stored anywhere: they are the persons whose `father` or `mother` points
  here. Several people may point to the same parent, and the same ancestor may be reached by more than one
  path; only a cycle (someone being their own ancestor) is an error.
- `inputId`: the id of the web-view input the person was created from (`inputIds` for further ones).
- `mergedFrom`: ids of records that were merged into this one. Set by `kintree.js merge`; inputs and links
  that still use an old id are led to this record.
- `importedFrom`: title of the model a record was imported from. Set by `kintree.js import`.

`check` reports as errors: a parent id that does not exist, father and mother being the same person, a
parent born in the same year as the child or later (when both dates are exact), and cycles. It warns about
a parent who died before the birth, a parent younger than 12, and a `father`/`mother` link that contradicts
the recorded `sex`.

## `marriages[]`

Couples – married or not.

```json
{ "id": "m-edwin-clara", "partners": ["edwin-marlowe-1898", "clara-pike"],
  "order": { "edwin-marlowe-1898": 1 }, "date": "12 Oct 1929", "place": "Larkmere",
  "status": "documented", "uncertain": true, "citation": "…", "note": "Witnesses: …" }
{ "id": "m-nora-jonas", "type": "partnership", "partners": ["nora-marlowe", "jonas-lind"],
  "order": {}, "date": null, "place": null, "status": "family", "citation": "…" }
```

- `type`: `"marriage"` (the default when left out) or `"partnership"` for a couple that is not married.
- `order` says which marriage this is for the named person (empty `{}` when only one is known).
- `date` and `place` may be `null`.
- Two people who have a child together need no entry here: the view shows them as the child's parents
  anyway. Add an entry only when a marriage or partnership is actually known.

## `relationships[]`

For kinship that does not follow from shared parents in the model:
`{ "id": "rel-harold-ivy", "type": "siblings", "persons": ["harold-fenwick", "ivy-fenwick"], "status": "family", "citation": "…", "note": "…" }`

## `candidates[]`

Possible, undocumented connections. In the tree the view shows a dashed "Father unknown" card for them.

```json
{ "id": "cand-father-harold", "for": ["harold-fenwick"], "role": "father",
  "title": "…", "text": "…", "citation": "…",
  "persons": [ { "id": "ctx-george-fenwick-1895", "assessment": "candidate", "text": "…" } ],
  "others": ["free text for candidates who are not persons in the model"] }
```

`role` is `father` or `mother`. `assessment` is free text ("candidate", "less likely" …). The `id` must not
be the id of a person.

## `questions[]`

```json
{ "id": "F1", "lineage": "fenwick", "text": "…", "reason": "…", "persons": ["harold-fenwick"],
  "status": "open", "origin": "data/notes/fenwick.md, Questions for the family, no. 1",
  "answers": [ { "text": "…", "from": "…", "date": "2026-03-02", "source": "Family",
                 "inputId": "I-…", "effect": "Father entered as a fact (family) for harold-fenwick" } ] }
```

- `id`: short, unique, never reassigned – for example a letter for the lineage plus a number (`F1`, `M2`),
  `G…` for general questions.
- `lineage`: an id from `lineages[]`, or `null` for a general question.
- `status`: `open | partial | answered`. Answered questions stay in the model.
- `origin`: where the question came from (free text, optional).

## `hints[]`

```json
{ "id": "H-0002", "person": "thomas-marlowe-1931", "lineage": "marlowe", "text": "…", "from": "…",
  "date": "2026-03-02", "source": "Family", "origin": "Web view", "status": "new", "inputId": "I-…" }
```

`person` is `null` for general hints. `status`: `new | incorporated | dismissed`.

## `sections[]`

Verbatim excerpts from the project's notes files for the "Research notes" tab of the view:
`{ "id": "fenwick-open", "lineage": "fenwick", "file": "data/notes/fenwick.md", "heading": "Open", "title": "Open (Fenwick)", "text": "…" }`

- `file` is a path relative to the project folder. Absolute paths and `..` are rejected.
- Never maintain `text` by hand – `kintree.js sections --write` takes it from the file (from the heading that
  starts with `heading` to the next heading or a `---` line). For a new section just add the entry with an
  empty `text` and run the command.
- `lineage` is `null` for a section that belongs to the whole project.
- Notes files are optional. A project without them has an empty `sections` list.

## `meta`, `statuses`, `lineages`, `sources`

- `meta`: `title`, `format` (`"kintree"`), `schema` (`1`), `updated` (date of the last change of content –
  update it when you change the model), `root` (id of the root person, or `null` while the model is empty),
  `notice` (a line shown in the view, normally the privacy reminder), `notes` (paths of notes files that
  belong to no single lineage), `notesState` (checksums of the notes files at the last sync; set by the tool).
- `statuses[]`: the status vocabulary of the project, in the order of the legend:
  `{ "id": "documented", "label": "documented", "description": "…", "color": "green", "line": "solid", "strong": true, "research": true }`
  - `color` is one of `green`, `blue`, `amber`, `grey`, `purple`, `orange`, `teal`, `rose`; `line` is `solid`,
    `dashed` or `dotted` (used for badges and for the connecting lines in the tree).
  - `research: true` marks statuses that come from looking someone up in records; `check` warns when a living
    person has a birth fact with such a status.
  - The entry `{ "id": "uncertain", "flag": true, … }` is not a status; it holds the label and description
    of the `uncertain` marker.
  - If `statuses` is missing, the defaults apply: `documented`, `family`, `inferred`, `index`, `obituary`,
    plus the `uncertain` marker. A project may relabel them or add its own; changing the `id` of a status in
    use means changing every fact that uses it.
- `lineages[]`: `{ "id": "marlowe", "name": "Marlowe", "notes": "data/notes/marlowe.md" }` – the branches
  the project follows (often one per grandparent surname). `notes` is optional.
- `sources[]`: the collections used: `{ "id", "short", "title", "url", "note" }`.

## `data/inputs.jsonl`

One line per input from the web view; only the server writes it, append-only:

```json
{"id":"I-20260302101500-a1b2c3","type":"answer","time":"2026-03-02T09:15:00.000Z","from":"Grandma","source":"Family (web view)","question":"F1","text":"…"}
{"id":"I-20260302101622-d4e5f6","type":"hint","time":"…","from":null,"source":"Family (web view)","person":"thomas-marlowe-1931","text":"…"}
```

A relative suggested in the view is a third kind of line:

```json
{"id":"I-20260302102010-0a1b2c","type":"relative","time":"…","from":"Grandma","source":"Family (web view)",
 "person":"nora-marlowe","relation":"child","name":{"given":"Tess","surname":null,"birthName":null},
 "sex":"f","living":true,"birth":{"date":"2024","place":null},"death":{"date":null,"place":null},"note":null}
```

`person` is an existing person, `relation` says what the suggested relative is to them: `child`, `parent`,
`partner` or `sibling`. `living` is `true`, `false` or `null` (not known). Three more fields say how the
new person hangs in the tree: `otherParent` (for a child: the id of the second parent, or `null`),
`shared` (for a sibling: `both`, `father` or `mother`) and `union` (for a partner: `marriage` or
`partnership`).

`person` and `otherParent` may also be `"~" + <id of an earlier relative input>`: the family added someone
and then, before anything was merged, that person's partner or children. Such a reference means "the
person made from that input" – after merging, the person whose `inputId` is that id.

The line is a suggestion, not a record: the skill describes how to turn it into a person. Until then the
view draws it as a card marked "suggested" – a preview in the browser, nothing in the model.

An input counts as merged as soon as its `id` appears as `inputId` in an answer, a hint or a person in the
model. Never edit or shorten this file.
