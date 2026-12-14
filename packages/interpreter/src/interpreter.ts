// Interpreters turn a description into a proposal. They never apply rules themselves:
// proposeAbility() always runs the result through the rules engine before anyone sees it.
import type { Ability } from "@mythos/rules-data";
import { checkAbility, type AbilityCheck } from "@mythos/engine";
import { AbilityProposal, proposalToAbility, type AbilityProposal as Proposal } from "./proposal.js";
import type { PromptInput } from "./prompt.js";

export type InterpretFailure = {
  ok: false;
  code: "refused" | "incomplete" | "unparsed" | "auth" | "rate-limited" | "unavailable" | "api-error";
  message: string;
};
export type InterpretResult = { ok: true; proposal: Proposal; source: string } | InterpretFailure;

export interface Interpreter {
  /** Shown to the DM: which interpreter produced a proposal. */
  readonly name: string;
  interpret(input: PromptInput): Promise<InterpretResult>;
}

export interface ProposeRequest extends PromptInput {
  /** Id for the new ability (or the existing ability's id when growing). */
  abilityId: string;
}

export type ProposeResult =
  | {
      ok: true;
      /** The ability after the rules engine's corrections; this is what gets saved as a draft. */
      ability: Ability;
      /** The full check: corrections with reasons, issues, limits, costs, gear view. */
      check: AbilityCheck;
      /** The AI's raw proposal, before corrections, for the DM to compare. */
      proposal: Proposal;
      questionsForPlayer: string[];
      notesForDm: string[];
      source: string;
    }
  | InterpretFailure;

/** Description → AI proposal → rules engine check. */
export async function proposeAbility(interpreter: Interpreter, req: ProposeRequest): Promise<ProposeResult> {
  const result = await interpreter.interpret(req);
  if (!result.ok) return result;
  // Re-validate even though structured output already matched the schema: interpreters are pluggable.
  const parsed = AbilityProposal.safeParse(result.proposal);
  if (!parsed.success) return { ok: false, code: "unparsed", message: `The proposal didn't match the ability format: ${parsed.error.issues[0]?.message ?? "unknown problem"}.` };
  const proposal = parsed.data;
  if (proposal.components.length === 0 || proposal.actions.length === 0)
    return { ok: false, code: "incomplete", message: "The proposal had no effects or no way to use it. Try describing what the ability does." };

  let draft: Ability;
  try {
    draft = proposalToAbility(proposal, { id: req.abilityId, powerId: req.power.id, description: req.description, existing: req.existing });
  } catch (e) {
    return { ok: false, code: "unparsed", message: `The proposal couldn't form an ability: ${e instanceof Error ? e.message : String(e)}` };
  }
  const library = req.character.abilities.filter((a) => a.id !== req.abilityId);
  const check = checkAbility(draft, { character: req.character, power: req.power, rules: req.rules, library: [...library, draft] });
  return {
    ok: true,
    ability: check.ability,
    check,
    proposal,
    questionsForPlayer: proposal.questionsForPlayer,
    notesForDm: proposal.notesForDm,
    source: result.source,
  };
}
