# MYTHOS user guide

MYTHOS is the character and ability builder for the Enchala campaign. One computer runs it; everyone else
opens it in their phone's browser. Nothing costs money: abilities are drafted by the built-in **offline helper**,
and the live AI is optional (see the end).

## 1. Set it up once (on the computer that will run it)

1. Install **Node.js 22 or newer** from nodejs.org (the "LTS" download is fine).
2. Open a terminal (Mac: Terminal; Windows: PowerShell) and turn on pnpm, which comes with Node:
   `corepack enable`
3. Get MYTHOS from GitHub (Michamm79/MYTHOS): either `git clone` it, or use **Code → Download ZIP** and unzip it.
4. In the terminal, go into the MYTHOS folder and install: `pnpm install`

## 2. Start it (each game night)

In the MYTHOS folder, run: `pnpm start`

It prints something like:

```
  MYTHOS is running.
  On this computer:  http://localhost:3000
  On phones (same Wi-Fi):  http://192.168.1.20:3000
```

- Phones must be on the **same Wi-Fi** as the computer. Open the "On phones" address in the browser.
  Tip: "Add to Home Screen" makes it feel like an app.
- The first time, the computer may ask whether to allow incoming connections. Choose **Allow** (private networks).
- Leave the terminal window open while you play, and keep the computer from going to sleep. **Ctrl+C** stops it.
- The address can change if the router hands out a new one; just read it again from the terminal.

**Playing away from home?** The simplest free option is Tailscale: install it on the computer and each phone,
then open `http://<the computer's Tailscale name>:3000`. Nobody else on the internet can reach it.

## 3. Your data and backups

- Everything is stored in one file, `mythos.db`, in the MYTHOS folder.
- A backup copy goes into the `backups` folder every time it starts and once a day (the newest 14 are kept).
  `pnpm backup` makes one right now.
- **To restore:** stop MYTHOS, rename `mythos.db` (keep it, just in case), copy the backup you want into the
  folder as `mythos.db`, and start again.
- To move MYTHOS to another computer, copy `mythos.db` along with it.

## 4. For players

- **Join:** create an account, then enter the join code your DM gives you.
- **New character:** 8 short steps. Each step tells you what's still missing.
- **Live tab:** your HP and RP bars, damage, healing, temp HP, rests, potions and elixirs, and using abilities.
- **Magic tab:** your powers and abilities. Tap **+ New ability** under a power, describe it in your own words,
  and tap **Build it**.
  - The helper drafts the numbers; the rules then cap them for your power's stage and tell you exactly what changed.
  - **Adjust numbers** if the draft doesn't match what you meant (dice, range, area, movement, targets, duration, cost).
  - **Send to DM** when you're happy. You can use it once the DM approves it.
  - When your power evolves, its abilities say **can grow**. Open one and describe how it changes.
- **Edit tab:** name, notes, gear, affinities, new powers, and **level up**.
- **If two people edit at once,** your changes are never lost: a "Saved draft" banner lets you re-apply them,
  download them, or discard them.

## 5. For the DM

- **Create the campaign** and share its join code (you can make a new code at any time).
- **Review queue** (campaign page): abilities waiting for approval, abilities ready to grow, and proposed
  affinities. Open an ability to approve it, adjust it first, or send it back with a note.
- **Magic tab (on a character):** promote a power, or record an evolution. Recording takes a story note and
  "when", plus the HP surge: keep the HP rolls or enter the player's reroll. A preview shows the new max HP first.
  **Power settings** holds a power's evolution track (Tejas Urre powers only).
- **Edit tab:** HP and RP adjustments, and mutations (add one whenever it happens).
- **Live tab:** give potions and elixirs, or reset a live sheet.
- **Rules** (campaign page): stage limits, RP costs, gear, potions and rests, with everything else under
  **Advanced** as JSON. Every save is checked first, and **Reset** returns to the built-in rules.

## 6. The live AI (optional, billed)

The offline helper reads keywords; the AI understands full descriptions. To use the AI later:

1. Get credentials on the computer that runs MYTHOS (`ant auth login`, or set `ANTHROPIC_API_KEY`).
2. Start with the AI turned on:
   - Mac or Linux: `MYTHOS_INTERPRETER=claude pnpm start`
   - Windows PowerShell: `$env:MYTHOS_INTERPRETER="claude"; pnpm start`

Each "Build it" is then one paid request. The rules check the AI's proposals exactly like the helper's,
so nothing else changes.
