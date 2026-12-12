# MYTHOS design decisions

Decisions agreed with the DM. The Tejas Urre reference is the foundation where the two docs differ.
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
- **Build advisor (planned):** reads a character's abilities (ranged vs. melee, governing stats, concentration…) and
  suggests ability increases, feats and skills at level-up. Suggestions only.

## Resonance (RP)

- Max RP = 6 + 2 × (level − 1) + hit-die perk + DM bonus → 6–8 at level 1, 45 at level 20.
- Short rest: regain ⅓ of max, rounded up, never above max. Long rest: full. Elixirs restore RP.
- Basic attacks are free; shaped/special abilities cost RP.

## Level vs. mastery

- **Level** sets body and fuel: HP, RP pool, proficiency bonus, ability increases, feats.
- **Mastery** (Novice → Adept → Expert → Master) sets ability strength: dice, range, duration, area, targets, potency.
  It does not rise with level; the DM promotes it.
- Mastery is tracked **per power** (a character's magical source); most characters have one power.
- Balance: stronger abilities cost more RP, and RP comes from level. Ability cards show "uses per full RP pool".
- Each ability has a governing ability score; attack bonus = PB + mod, save DC = 8 + PB + mod.

## Academy gear

- **Without gear:** the die size never changes. Damage/healing abilities lose scope:
  Novice ≈ −25% range, area and duration; Adept ≈ −10%; Expert and Master: none.
  Rounded to the nearest 5 ft / round (half up), minimum 5 ft / 1 round. "Until end of battle" and concentration are exempt.
  Spending +1 RP casts at full strength.
- **With gear:** +2 to rolls at Novice, +1 at Adept, 0 at Expert+ (gear is outgrown), within the gear's allowances.
- **Buffs and debuffs** are never weakened; gear changes how many they reach. Hard cap 6 (three Competition teams of two).

  | | Buff targets, no gear | Buff targets, gear | Debuff targets, no gear | Debuff targets, gear |
  |---|---|---|---|---|
  | Novice | 2 (self + partner) | 4 | 1 | 2 |
  | Adept | 4 | 6 | 2 | 4 |
  | Expert | 6 | 6 | 4 | 4 |
  | Master | 6 | 6 | 6 | 6 |

## Powers with special modules

- A power has a name, affinity, mastery stage and optional modules. Most powers have none.
- **Evolution track** (e.g. Tejas Urre): evolutions gate Adept → Expert and Expert → Master, raise ceilings and apply HP-surge formulas. The DM records evolutions.
- **Traits** (e.g. life-force drain): plug-in rule modules. At the 5% edge the software only shows "DM's call".
- **Narrative cues** (e.g. tattoo tiers and colors per stage).
