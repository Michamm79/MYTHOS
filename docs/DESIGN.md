# MYTHOS design decisions

Decisions agreed with the DM. This log is the source of truth: the original worldbuilding notes and power reference
are no longer consulted; changes are decided in conversation and recorded here.
All numbers below are defaults stored as data and can be changed without code changes.

## Scope

- **Characters section:** creation, live sheet (HP, RP, rests, elixirs), level-ups.
- **Abilities section:** describe → AI proposal → engine check → DM review → character's library.
- **Not in scope:** combat tracking/initiative, and narrative judgments (e.g. heroic vs. showboating), which stay with the DM.
- **Rules base:** SRD 5.2 (2024), with attribution. No D&D Beyond look or branding.

## Characters (classless)

- No classes. Proficiency bonus, XP and feat timing follow SRD 5.2.
- **Feat slots:** general feats at 4, 8, 12, 16 (fighting-style feats also allowed); an epic boon at 19.
- **Hit die:** chosen at creation, with trade-offs so a bigger die isn't automatically best:

  | Die | Extra RP | Extra skill picks |
  |---|---|---|
  | d6 | +2 | +1 |
  | d8 | +1 | +1 |
  | d10 | 0 | +1 |
  | d12 | 0 | 0 |

- **HP:** level 1 = full hit die + Con; later levels = fixed average (die/2 + 1) or a roll, + Con (minimum 1 per level).
- **Proficiencies:** 2 saving throws and 2 skills from the general pool (+ hit-die perk), plus background/species/feat grants.
- **Species:** SRD 5.2 species plus Enchala origins (to be added as data). Spell-based species benefits are adapted by the DM.
- **Affinities:** players may propose new ones; they stay "pending" (a warning on the character) until the DM approves.
- **Mutations (Geld):** a record added at any time, not a species. Story-driven and a normal part of society:
  another avenue to abilities besides magic.
- **Build advisor (planned):** reads a character's abilities (ranged vs. melee, governing stats, concentration…) and
  suggests ability increases, feats and skills at level-up. Suggestions only.

## Resonance (RP)

- Max RP = 6 + 2 × (level − 1) + hit-die perk + DM bonus → 6–8 at level 1.
- The hit-die RP perk grows with level so small-die bodies keep up: d6 +2 then +1 every 2 levels (+11 at 20);
  d8 +1 then +1 every 4 levels (+5 at 20); d10 and d12 none.
- Short rest: regain ⅓ of max, rounded up, never above max. Long rest: full. Elixirs restore RP.
- Basic attacks are free; shaped/special abilities cost RP.

## Level vs. mastery

- **Level** sets body and fuel: HP, RP pool, proficiency bonus, ability increases, feats.
- **Mastery** (Novice → Adept → Specialist → Expert → Master) sets ability strength: dice, range, duration, area, targets, potency.
  It does not rise with level; the DM promotes it.
- Mastery is tracked **per power** (a character's magical source); most characters have one power.
- Balance: stronger abilities cost more RP, and RP comes from level. Ability cards show "uses per full RP pool".
- Each ability has a governing ability score; attack bonus = PB + mod, save DC = 8 + PB + mod.

## Academy gear

- **Without gear:** the die size never changes. Non-buff abilities lose scope:
  Novice ×0.75 range, area and duration; Adept and Specialist ×0.9; Expert and Master: none (gear is outgrown).
  Results round to the nearest 5 ft / round (half up), minimum 5 ft / 1 round, so small sizes (5–10 ft, 1–2 rounds) don't shrink.
  Novice also has a guaranteed cut: sizes of 15 ft+ lose at least 5 ft and durations of 3+ rounds lose at least 1,
  in case rounding would otherwise erase the cut. Melee reach and touch never shrink.
  "Until end of battle" and concentration are exempt. Spending +1 RP casts at full strength.
- **With gear:** +2 to the ability's attack roll or save DC at Novice, +1 at Adept and Specialist, 0 from Expert,
  within the gear's allowances (default: all categories, at most 2 extra RP per cast).
- **Buffs and debuffs** are never weakened; gear changes how many they reach. Hard cap 6 (three Competition teams of two).

  | | Buff targets, no gear | Buff targets, gear | Debuff targets, no gear | Debuff targets, gear |
  |---|---|---|---|---|
  | Novice | 2 (self + partner) | 4 | 1 | 2 |
  | Adept | 4 | 6 | 2 | 4 |
  | Specialist | 4 | 6 | 3 | 4 |
  | Expert | 6 | 6 | 4 | 4 |
  | Master | 6 | 6 | 6 | 6 |

## Powers with special modules

- A power has a name, affinity, mastery stage and optional modules. Most powers have none.
- **Only Tejas Urre uses evolutions and the life-force drain.** Both are opt-in modules stored on his power record;
  nothing in the shared ruleset turns them on, and every other power simply fails a cast when RP runs out and is promoted
  normally through all five stages. From M5 these fields are DM-only: players can't add them to a power.
- **Evolution track:** Evolution 1 takes Adept → Specialist, Evolution 2 takes Specialist → Expert; Master is reached
  by normal promotion. Evolutions are DM-recorded at a turning point in the campaign and can happen **at any earlier
  stage** (the power jumps straight to the gated stage). Each raises ceilings and applies the HP surge.
- **Traits** (e.g. life-force drain): plug-in rule modules. At the 5% edge the software only shows "DM's call".
- **Narrative cues** (e.g. tattoo tiers and colors per stage).

## Ability limits (M2 draft numbers, editable)

General ceilings by stage. An evolved power's ceilings come from its evolution step instead (see the power record).

| Stage | Die cap | Max dice | Range | Area | Speed | Timed duration | Targets | Bonus size | Potency |
|---|---|---|---|---|---|---|---|---|---|
| Novice | d8 | 3 | 60 ft | 10 ft | 10 ft | 3 rds | 2 | +2 | minor, moderate |
| Adept | d8 | 4 | 75 ft | 10 ft | 20 ft | 4 rds | 3 | +2 | minor, moderate |
| Specialist | d8 | 5 | 90 ft | 15 ft | 30 ft | 4 rds | 3 | +3 | all |
| Expert | d10 | 6 | 135 ft | 20 ft | 45 ft | 6 rds | 4 | +3 | all |
| Master | d12 | 8 | 180 ft | 30 ft | 60 ft | 8 rds | 6 | +4 | all |

**Creative freedom from Specialist:** every kind of effect is open at Specialist, including major and abstract ones
(abstract effects are still always reviewed by the DM). The rules limit *how much* (duration, speed, dice, cost),
never *whether*: e.g. flying is a Movement effect whose speed and duration are capped, never forbidden.
Speed (fly, swim, climb, burrow, walk, or teleport distance) shrinks without Academy gear like range and area.

Category profiles adjust these per effect type (see `packages/rules-data/data/ability-rules.json`, each with its 5e anchor).
Effect types without a profile use the general limits and are flagged for the DM.

**Minimum RP cost:** 1 + 1 per extra die + 1 per die step above d6 + 1 if persistent + 1 for bonus action/reaction/free
+ 1 for major (2 for abstract) − 1 for melee. The AI may price higher; the engine only raises costs that are too low.
Persistent abilities roll a single die.

## Live sheet (M3)

- **State:** current HP, temp HP, current RP, hit dice spent, max HP lost since the last long rest, permanent attrition,
  active abilities, inventory, per-trait bookkeeping. Every action returns the new state plus plain-language events.
- **Damage / healing:** temp HP absorb first and don't stack; 0 HP notes that death saves apply (not tracked).
- **Short rest:** RP +⅓ of max (rounded up, never above max); spend hit dice: roll + Con each, at least 1 HP per die.
- **Long rest:** power traits run first (e.g. partial max-HP recovery), then HP, RP and all hit dice refill (SRD 5.2);
  active abilities and temp HP end.
- **Items:** SRD potions of healing; draft MYTHOS elixirs: Minor (1d4 RP), standard (1d4 + 2 RP), Greater (½ max RP, rounded up).
- **Casting:** cost = action option (or refresh) + upgrades + push-through + "roll normally"; abilities that can't be
  active together are refused until one ends. Short RP fails unless a power trait covers it.

## Power traits

Plug-in rule modules attached to a power with their own settings (`packages/engine/src/traits/`).
A module can pay missing RP, add a "roll normally" cost, show a status, and act on long rests.

**Life-force drain** (defaults, all configurable per power):
- Stage 2 (RP empty): each missing RP costs HP = the hit die's average (d8 → 5); rolls at disadvantage after paying
  with life force, until RP is regained. +1 RP-equivalent to roll normally.
- Stage 3 (≤ 10% of current max HP): each missing RP lowers max HP by the same amount.
- The edge (≤ 5%): shown as "DM's call". The software never decides between evolution and death saves.
- Long rest recovery of max HP lost: up to 25% lost → ½ back; up to 50% → ⅖; more → ⅓ (rounded down).
  The rest becomes permanent attrition until an evolution.

## Evolution HP surge (Tejas Urre)

Configured per evolution step on his power.
- The new max HP = his **full max HP for his level × 1.5**: any max HP lost so far is negated, and he heals to the new max.
  E.g. 100 → 150. The extra 50 becomes a permanent part of his max HP; later levels add on top as usual.
- **Second evolution, same process:** his full max HP at whatever level he's reached (levels gained since, plus the
  first evolution's boost) × 1.5. E.g. 100 → 150 at Evolution 1; two levels later 164; Evolution 2 → 246.
- **Reroll option:** the player may reroll their hit dice for every level after the first, then × 1.5. The reroll replaces
  the stored HP rolls (it can come out lower).
- **Last stand** (evolving while the drain is at the edge): one more level of HP is added before × 1.5.
- Recording an evolution keeps an **optional story note** and date in the power's history, and flags the power's abilities
  for the **"grow this ability"** step (built in M7: re-describe, AI re-proposes within the new ceilings, DM approves).

## AI interpreter (M4)

- **Flow:** the player's description → the AI proposes a structured ability → the rules engine checks and clamps it →
  the result is saved as a draft for DM review. The AI never applies rules; the engine always has the last word.
- **What the AI sees:** fixed principles (limit strength, never kind; interpret generously), plus this character's scores,
  the power's affinity and stage, and the stage's limits per effect type as the engine computes them. When growing an
  ability after an evolution, it also sees the current ability.
- **What it returns:** every ability field, plus its reasoning, questions for the player (only if genuinely ambiguous) and
  notes for the DM. The DM sees both the raw proposal and the engine's corrections with reasons.
- **Model:** Claude Opus 5.5 with structured output, adaptive thinking at high effort, and a server-side fallback model if
  a safety check declines. Failures (declined, cut off, not signed in, rate-limited, offline) become plain messages;
  the DM can always enter an ability by hand.
- **Offline mock:** a free keyword-based stand-in for development, tests and demos. It's checked exactly like the AI.
- **Credentials** stay on the server; the browser never talks to the AI directly.

## Server and roles (M5)

- **Accounts:** username + password. A DM creates a campaign and shares its **join code**; players join with it.
  The DM can replace the code at any time.
- **Who can do what:**
  - Every campaign member can read every character in the campaign; players change only their own.
  - **DM-only:** promoting powers, recording evolutions, power traits and evolution tracks, narrative cues, mutations,
    RP/max-HP adjustments, approving abilities and affinities, handing out items, resetting a live sheet, editing rules.
  - When a player's save touches a DM-only field, the save still goes through, that field is kept as it was, and the
    player is told which fields need the DM.
  - New powers a player adds start at Novice with no special modules. Players can't remove a power.
- **Abilities:** a player describes it → the AI proposes → the engine checks → the player saves a private draft or
  submits it. Submitted and edited abilities wait in the DM's **review queue**; only approved abilities can be cast.
  The DM can edit before approving; rule errors block approval unless the DM approves anyway.
  After an evolution, the power's abilities appear in the queue as "ready to grow".
- **Affinities:** players propose new ones (pending, with a warning on the character); the DM approves or removes them.
- **Rules:** each campaign uses the built-in rules until the DM saves an edited copy (checked before saving), and can
  reset to the built-in rules.
- **History:** every action, save, review, promotion and evolution is logged per character.
- **Saving safely:** if two people edit the same character, the second save is refused instead of silently
  overwriting, and **the refused changes are kept as a draft** for the person who made them (the last 20 per person
  per character). They can compare it with the latest version and re-apply it, then clear it.

## Character screens (M6)

- **Phone first:** one column and large tap targets, with a dark theme. The rules engine runs in the browser,
  so numbers update as choices are made; the server checks everything again on save.
- **New character:** 8 steps (name, species, background, ability scores, body/hit die, proficiencies, magic,
  review). A step waits until its own choices are valid, and problems are shown on the step that fixes them.
  The magic step can add a first power (it starts at Novice).
- **Character page tabs:**
  - **Live:** HP/RP bars, damage/heal/temp HP, abilities, rests, potions and elixirs.
  - **Sheet:** stats, saves, skills, resonance and feats.
  - **Magic:** powers, evolutions and abilities (read-only until M7).
  - **Edit:** details, gear, affinities and powers, plus level up. Level up means taking the average HP or entering
    the table roll, and picking a feat when a slot opens. The DM also gets HP/RP adjustments here.
  - **History**
  - The DM additionally sees item giving and the live-sheet reset.
- **Drafts on screen:** a refused save shows a "Saved draft" banner with **Re-apply mine**, **Download** (as a
  file) and **Discard**.

## Ability and DM screens (M7)

- **Making an ability:**
  - On the Magic tab, "+ New ability" under a power. The player describes it in their own words (plus how it looks
    and what should happen, both optional) and taps **Build it**.
  - The AI proposes; the engine caps the numbers for the power's stage and lists every change it made.
  - The player can **Adjust numbers**: dice, range, area, movement, targets, bonus, potency, duration and RP cost.
    It is re-checked live, with the stage's limits shown next to each part.
  - Then **Save draft** (private) or **Send to DM**.
- **DM review:**
  - The campaign page has a **Review queue** with submitted abilities, ready-to-grow abilities and proposed affinities.
  - Opening an ability shows the same screen with a **DM review** box: a note to the player (kept in History),
    **Send back** or **Approve**. The DM can adjust numbers first ("Approve with my changes"), and can tick
    "keep these numbers even above the limits".
  - Rule errors ask "Approve anyway?".
- **Growing after an evolution:** the ability shows "can grow"; the player re-describes it within the new limits and
  sends it. It keeps working as it was until the DM approves the new version.
- **Powers (DM, Magic tab):**
  - **Promote** one stage. A gated stage says it needs an evolution.
  - **Record evolution**, with a story note and when it happened. If the evolution has an HP surge, the DM picks
    "Keep HP rolls" or "Player rerolls" (enter each level's roll, or "Roll for me"). A preview shows the new max HP
    before recording; a last stand asks for the extra level's HP (empty = average).
  - **Power settings:** the evolution track (name, stage it unlocks, HP surge × and reroll) plus traits and story cues
    as JSON. Labelled as Tejas Urre only; other powers leave it empty.
- **Mutations (DM, Edit tab):** add, edit or remove at any time (name, Geld/other, what it does, how it happened).
- **Rules editor (DM, campaign page → Rules):**
  - Forms for ability limits per stage, RP costs, Academy gear (roll bonus, no-gear reach, buff/debuff target
    tables, group size), potions and elixirs, and rests.
  - **Advanced** edits everything else as JSON, with download and load from file.
  - Every save is checked first; **Reset** returns to the built-in rules.
  - Affinities added in the campaign are kept separately, so saving the rules never freezes a pending one.

## Running it (M8)

- **One computer runs MYTHOS; phones use a browser.** `pnpm start` builds the app and serves it on the home Wi-Fi,
  printing the address to open. No hosting costs. Away from home, a private network such as Tailscale works
  without opening anything to the internet.
- **The server delivers the app itself** (one address). index.html is never cached, so phones get updates on reload.
- **Backups:** a consistent copy of the database is made at start and every 24 hours into `backups/` (newest 14
  kept), plus `pnpm backup` on demand. Restoring is copying a backup over `mythos.db` while stopped.
- **The offline helper is the default "AI"** and is free. It reads word forms ("explodes", "flying"), areas
  ("everyone near the target", "a cone"), target counts ("three enemies") and a second effect ("punch and knock
  back"), and picks the governing score from the effect. It is labelled "Offline helper (no AI)" everywhere and
  tells the DM to check its numbers. Players refine its drafts with **Adjust numbers**; the rules engine checks
  everything the same way it checks the live AI.
- **The live AI is opt-in** (`MYTHOS_INTERPRETER=claude`) and billed per "Build it".

