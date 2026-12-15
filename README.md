# MYTHOS

Character and ability creation for **MYTHOS**, the magic system of the Enchala homebrew campaign.

Players describe abilities in plain language; an AI turns each description into a structured, game-ready
ability; a deterministic rules engine checks it against the character's mastery and stats; the DM has the final say.
The rules themselves (affinities, mastery ceilings, gear schedules, species, feats…) are editable data, not code.

## Using it

See **[docs/USER-GUIDE.md](docs/USER-GUIDE.md)**: set up once, then `pnpm start` and open the printed address
on phones on the same Wi-Fi. It's free to run; the live AI is optional.

## Status

| Milestone | Scope | State |
|---|---|---|
| M0 | Repo setup, docs, test runner, data formats | ✅ |
| M1 | Character rules: scores, proficiency, HP, RP, feats, validation, level-up preview | ✅ |
| M2 | Ability limits: mastery ceilings, category profiles, gear, evolutions, minimum RP cost | ✅ |
| M3 | Live sheet: HP/RP, rests, hit dice, elixirs, casting, power traits (life-force drain), evolution HP surge | ✅ |
| M4 | AI interpreter (Claude + free offline helper) | ✅ |
| M5 | Server and database (campaigns, roles, DM review) | ✅ |
| M6 | Character screens | ✅ |
| M7 | Ability screens and DM rules editor | ✅ |
| M8 | Finishing: one-command start on home Wi-Fi, backups, user guide | ✅ |

## Layout

```
packages/
  rules-data/   Rules as editable JSON (data/) + the schemas that validate them (src/)
  engine/       Pure rules logic: no AI, database or network. Fully tested.
  interpreter/  Description → AI proposal → engine check. Claude (server-side) or the free offline helper.
apps/
  server/       The API: accounts, campaigns, DM/player roles, characters, live sheet, ability review (SQLite).
                Also delivers the built web app, and backs up the database.
  web/          The phone-first app (React). Runs the rules engine in the browser for live previews.
docs/           DESIGN.md (agreed decisions, the source of truth), USER-GUIDE.md, and the original planning documents
```

## Development

Requires Node 22+ and pnpm.

```sh
pnpm install
pnpm test        # run all tests
pnpm typecheck   # type-check every package
pnpm start                                                      # build the app and serve it on your Wi-Fi
pnpm backup                                                     # back up the database now
pnpm server                                                     # API only, this computer, for development
pnpm web                                                        # in a second terminal: the app on http://127.0.0.1:5173
pnpm interpret "Wings of fire let me fly."                      # try the offline helper (free)
pnpm interpret --stage specialist --gear "A bolt of fire."      # other stage, with Academy gear
pnpm interpret --live "A bolt of fire."                         # real Claude call (billed)
```

The live interpreter uses Claude Opus 5.5 and runs only on the server. To give it credentials on your machine,
run `ant auth login` (or set `ANTHROPIC_API_KEY`). If Claude Code warns that its own `/login` is expiring,
run `/login` there first.

## Legal

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
