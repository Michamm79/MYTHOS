# MYTHOS

Character and ability creation for **MYTHOS**, the magic system of the Enchala homebrew campaign.

Players describe abilities in plain language; an AI turns each description into a structured, game-ready
ability; a deterministic rules engine checks it against the character's mastery and stats; the DM has the final say.
The rules themselves (affinities, mastery ceilings, gear schedules, species, feats…) are editable data, not code.

## Status

| Milestone | Scope | State |
|---|---|---|
| M0 | Repo setup, docs, test runner, data formats | ✅ |
| M1 | Character rules: scores, proficiency, HP, RP, feats, validation, level-up preview | ✅ |
| M2 | Ability limits: mastery ceilings, category profiles, gear, evolutions, minimum RP cost | ✅ |
| M3 | Live sheet: HP/RP, rests, hit dice, elixirs, casting, power traits (life-force drain), evolution HP surge | ✅ |
| M4 | AI interpreter (Claude + offline mock) | next |
| M5 | Server and database (campaigns, roles, DM review) | |
| M6 | Character screens | |
| M7 | Ability screens and DM rules editor | |
| M8 | Finishing: running it locally, user guide | |

## Layout

```
packages/
  rules-data/   Rules as editable JSON (data/) + the schemas that validate them (src/)
  engine/       Pure rules logic: no AI, database or network. Fully tested.
docs/           DESIGN.md (agreed decisions, the source of truth) and the original planning documents
```

## Development

Requires Node 22+ and pnpm.

```sh
pnpm install
pnpm test        # run all tests
pnpm typecheck   # type-check every package
```

## Legal

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
