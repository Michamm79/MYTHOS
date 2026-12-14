// Try the interpreter from a terminal:
//   pnpm interpret "Wings of fire let me fly over the battlefield."            (offline mock, free)
//   pnpm interpret --stage specialist --gear "A bolt of fire."                 (other stage, with Academy gear)
//   pnpm interpret --live "A bolt of fire."                                     (real Claude call: billed)
// The live mode needs credentials on this machine: `ant auth login` (or set ANTHROPIC_API_KEY).
import { Character, Power, defaultRuleset } from "@mythos/rules-data";
import { ClaudeInterpreter, MockInterpreter, proposeAbility } from "../src/index.js";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, value !== undefined && !value.startsWith("--") ? 2 : 1);
  return value ?? "";
};
const live = flag("--live") !== undefined;
const gear = flag("--gear") !== undefined;
const stage = flag("--stage") || "novice";
const description = args.join(" ").trim();
if (!description) {
  console.error('Usage: pnpm interpret [--live] [--gear] [--stage <novice|adept|specialist|expert|master>] "description"');
  process.exit(1);
}

const rules = defaultRuleset();
const power = Power.parse({ id: "sample", name: "Sample Flame", affinityId: "fire", masteryStage: stage });
const character = Character.parse({
  id: "sample", name: "Sample Character", level: 3, speciesId: "human", backgroundId: "soldier",
  backgroundIncreases: { con: 2, wis: 1 }, abilityScoreMethod: "standard-array",
  baseScores: { str: 12, dex: 14, con: 15, int: 10, wis: 13, cha: 8 }, hitDie: "d8",
  savingThrowProficiencies: ["con", "wis"], skillProficiencies: ["athletics", "perception"],
  affinityIds: ["fire"], academyGear: gear, powers: [power],
});

const interpreter = live ? new ClaudeInterpreter() : new MockInterpreter();
console.log(`Interpreter: ${interpreter.name}. Stage: ${stage}. Gear: ${gear ? "yes" : "no"}.\n`);
const r = await proposeAbility(interpreter, { character, power, rules, description, abilityId: "draft" });
if (!r.ok) {
  console.error(`Failed (${r.code}): ${r.message}`);
  process.exit(1);
}
const a = r.ability;
console.log(`${a.name}  [${a.governingAbility.toUpperCase()}]`);
for (const c of a.components)
  console.log(`  - ${c.category}: ${c.summary}${c.dice ? ` ${c.dice.count}${c.dice.die}` : ""}${c.damageType ? ` ${c.damageType}` : ""}` +
    `, ${c.range.kind}${c.range.feet ? ` ${c.range.feet} ft` : ""}${c.area ? `, ${c.area.feet} ft ${c.area.shape}` : ""}` +
    `${c.speed ? `, ${c.speed.mode} ${c.speed.feet} ft` : ""}, ${c.targets} target(s), ${c.potency}`);
console.log(`  Cost: ${a.actions.map((x) => `${x.rpCost} RP (${x.type})`).join(", ")}. Duration: ${a.duration.kind === "rounds" ? `${a.duration.rounds} rounds` : a.duration.kind}.`);
if (r.check.adjustments.length) {
  console.log("\nRules engine corrections:");
  for (const adj of r.check.adjustments) console.log(`  - ${adj.path}: ${JSON.stringify(adj.from)} → ${JSON.stringify(adj.to)}. ${adj.reason}`);
}
if (r.check.issues.length) {
  console.log("\nNotes:");
  for (const i of r.check.issues) console.log(`  - [${i.severity}] ${i.message}`);
}
if (r.check.cast.notes.length) console.log(`\nWhen cast: ${r.check.cast.notes.join(" ")}`);
if (r.questionsForPlayer.length) console.log(`\nQuestions for the player:\n  - ${r.questionsForPlayer.join("\n  - ")}`);
if (r.notesForDm.length) console.log(`\nFor the DM:\n  - ${r.notesForDm.join("\n  - ")}`);
console.log(`\nAI reasoning: ${r.proposal.reasoning}`);
