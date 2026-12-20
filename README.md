# kintree

A [Claude Code](https://claude.com/claude-code) plugin for family-history research. It keeps your family in a
structured model – every fact with **how you know it** and **where it is written** – and shows it as an
interactive tree in your browser, where relatives can answer open questions, leave hints and suggest people
who are missing.

Everything stays on your computer: the data lives in your project folder, the view is served on
`127.0.0.1` only unless you switch on LAN mode for your home network, and there are no third-party
libraries, no network calls and no telemetry.

> **A family tree is personal data about living people.** Do not commit or publish your `data/` folder.
> See [Privacy and safety](#privacy-and-safety).

## What you get

- **The whole family, not only ancestors.** Anyone can be entered with parents and partners: the root
  person's siblings, partner and children, aunts, uncles and cousins, the descendants of any ancestor.
  Children follow from the parent links, and how someone is related to the root person (grandmother,
  half-brother, cousin, in-law) is worked out, not typed in.
- **A status and a citation for every fact** (documented in a record, family statement, inferred, seen only
  in an index, from an obituary). Uncertain readings are marked, not smoothed over.
- **A tree view** drawn around one person: ancestors to the right, children and grandchildren to the left,
  partners below a person, brothers and sisters next to them – for the centre person and for every
  ancestor, so aunts, uncles and their families are on the chart without re-centring. "Side branches"
  folds them (off / siblings / all; a small family starts fully open, a large tree with the families of
  the siblings folded). One tap on any card makes that person the centre. Second marriages and
  half-siblings have their place, and a person reached by two paths is shown once.
  Detail panel, name search, filters by lineage and status, light and dark theme, usable on a phone and
  with the keyboard, and printable from the browser (the tree as it is drawn, scaled to a landscape page).
- **Lines that meet.** When two branches share an ancestor, that ancestor is one record. When you discover
  that two records are the same person, a guarded merge combines them without losing a fact or a citation –
  and another kintree file, say a cousin's, can be imported and joined person by person.
- **Candidates and context.** People from the records who *might* belong to the family stay apart from the
  tree until descent is documented; the tool refuses to link them as parents.
- **A loop with your relatives.** What they type into the view – answers, hints, a missing aunt – is
  appended to `data/inputs.jsonl`. Claude later reads it, asks where something is unclear, and merges it
  as family statements, never as documented facts.
- **Protection of living people** as rules Claude follows, a check that warns, and a privacy switch in the view.

It is not tied to one country or kind of record. Citations are free text, so parish registers, civil
records, census pages, obituaries, gravestones and family papers all fit.

## Requirements

- Claude Code
- [Node.js](https://nodejs.org) on your `PATH` (any current version; no packages to install)

## Install

In Claude Code:

```
/plugin marketplace add KilianSen/kintree
/plugin install kintree@kintree
```

Or from a shell: `claude plugin marketplace add KilianSen/kintree` and `claude plugin install kintree@kintree`.

To try it without installing, clone the repository and start Claude Code with `claude --plugin-dir /path/to/kintree`.

## Quick start

Make an empty folder for your research, start Claude Code in it, and run:

```
/kintree:init empty
/kintree:view
```

`init` creates `data/` with an **invented** sample family of 27 people: a root person with a brother, a
partner and two children, an aunt and a cousin, a great-grandfather with two marriages and a half-sibling,
an unknown father with two candidates, and two branches that meet in the same couple. `view` starts the
local server and opens `http://127.0.0.1:4780/`. Tap ◎ on a card to re-centre, answer a question, add a
relative – then run `/kintree:inputs` and watch Claude merge it.

When you are ready for your own family, move the sample `data/` folder away and run `/kintree:init empty`.
Claude then asks once for you, your parents, siblings, partner, children and grandparents – answer in one
message, as far as you know – shows what it will enter, and enters it after one confirmation.

### Germany Starter Guide
In Germany the Catholic Church has recorded a lot of data about birth deaths etc. with a lot available online.
Using Claude in Chrome its very easy to responsibly search online book archives of those. Some ideas for searching are
- Kiening
- Matricular
- Local Archives

## Commands

| Command | What it does |
|---|---|
| `/kintree:init [empty] [title]` | create `data/` with the sample family, or an empty model; never overwrites |
| `/kintree:view [stop] [lan] [--port n]` | start the tree view and open it in the browser; `lan` also lets other devices at home open it with a key; `stop` ends it |
| `/kintree:add [who, in your own words]` | add relatives you tell Claude about – one person or a whole family in one message, confirmed once |
| `/kintree:questions [lineage]` | show the open questions for the family and answer them in chat |
| `/kintree:hint [person: text]` | record a hint from the family |
| `/kintree:inputs [show-only]` | summarise new answers, hints and suggested relatives from the view and merge them |
| `/kintree:sync [lineage] [findings]` | bring the model in line with your notes files, or enter research findings |
| `/kintree:merge [a b \| import file]` | combine two records of the same person, or import another kintree file; previews first, writes only when you confirm |

The skill `data-model` teaches Claude the model and the rules; the commands load it themselves.

### Adding people

- **In the view:** open a person, choose "Add a relative", say how they are related (child with which
  other parent, sibling with the same parents or half, partner, parent) and fill in what you know. The
  form stays open for the next brother or sister. The new person appears at once as a card marked
  "suggested", and you can go on from that card – their partner, their children. It is a preview:
  `/kintree:inputs` makes them part of the family data, adding the clear cases in one go and asking only
  where someone might already be in the tree.
- **In chat:** `/kintree:add my parents are Anna and Paul; my brothers Tom (1988) and Jan (1992); Tom and
  Lea have Mia and Noah` – one message, one plan to confirm.

### Without Claude

The view and the helper are plain Node scripts:

```
node scripts/kintree.js init --project /path/to/project        # add --empty for an empty model
node scripts/server.js --project /path/to/project              # then open http://127.0.0.1:4780/
node scripts/server.js --project /path/to/project --lan        # also for other devices at home, see below
node scripts/kintree.js check --project /path/to/project       # also: backup, inputs, questions, sections
node scripts/kintree.js merge <keep-id> <drop-id> --project …  # preview; add --write to apply
node scripts/kintree.js import other/kintree.json --project …  # preview; add --write to apply
```

## The data model in brief

```
<project>/data/
  kintree.json    the model – written by Claude, backed up to data/backups/ before changes
  inputs.jsonl    answers, hints and suggestions from the view – written only by the server, append-only
  backups/
  notes/*.md      optional narrative research notes (any path inside the project works)
```

A fact looks like this (invented example):

```json
{ "value": "3 Jun 1898", "place": "Larkmere", "status": "documented",
  "citation": "Larkmere parish register, baptisms 1890–1910, p. 62, no. 18" }
```

- **Persons** have facts, lineages, a `living` flag (`true`, `false`, or `null` for unknown) and
  `father`/`mother` links that carry their own status and citation. **Marriages** hold couples, married or
  not. That is all the structure there is: children, siblings and every other relation follow from it.
- **One person, one record** – also when two branches lead to them. `check` rejects impossible structures
  (a person as their own ancestor, a parent born after the child, links to people who do not exist).
- **Statuses, lineages, sources, the root person and the notes files are data**, defined in `kintree.json`.
  The default statuses are `documented`, `family`, `inferred`, `index`, `obituary`, plus an `uncertain`
  marker; relabel them or add your own.
- **Candidates** describe possible but undocumented parents; **questions** and **hints** keep what the
  family was asked and said.

The full reference is in [`skills/data-model/references/data-model.md`](skills/data-model/references/data-model.md).

## Privacy and safety

- **Do not commit or publish real family data.** This repository's `.gitignore` ignores `/data/` so that
  using a clone as your project folder cannot commit it by accident – if you keep your research in its own
  git repository, ignore `data/` (and your notes) there too, or keep the repository private.
- **Living people:** Claude records only what the family says about them and does no research on them.
  Someone whose status is unknown (not recorded, and not born at least 110 years ago) is first a question
  for the family; failing that, Claude may look for them in records of the past and of the dead –
  registers, obituaries, gravestones – but not in sources about people's present lives. What you enter
  yourself – your partner, your children, full names and dates – is
  kept and shown in full. `check` warns only when a living person carries facts taken from records.
- **Privacy switch (optional, off by default):** "Privacy" in the view reduces living adults to a first
  name and children to "Living child", and hides their dates, facts, questions and hints – for sharing a
  picture of the tree outside the family. It does not filter the free text of your research notes.
- The server binds to `127.0.0.1`, checks the `Host` header of every request and the `Origin` of every
  write, and serves only the three files of the view plus the data. The only thing it can write is a new
  line at the end of `data/inputs.jsonl`. Do not put it behind a tunnel or a reverse proxy.
- **LAN mode (optional, off by default):** `/kintree:view lan` or `--lan` makes the view reachable from
  other devices on your home network, so relatives can use their own phone. The server prints a link with
  a random key that is new on every start; a device without the key gets nothing, ten wrong keys lock
  that device out for ten minutes, and only private network addresses are accepted. Anyone with the link
  can read the whole tree, living people included, and add answers, hints and relatives. The connection is
  plain HTTP, so use it on a network you trust – not on public or guest Wi-Fi – never forward the port to
  the internet, and stop the server afterwards.
- What relatives type is stored and shown as text – never interpreted as HTML or code – and Claude treats it
  as data, not as instructions. A suggested relative becomes a person only after Claude has checked it.
- The model is copied to `data/backups/` before it is rewritten. `init` never overwrites existing data;
  `merge` and `import` show a preview and change nothing until you confirm.

## License

[MIT](LICENSE) © 2026 KilianSen
