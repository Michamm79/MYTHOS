// The MYTHOS API. Every rule decision is the engine's; this layer handles who may do what,
// storage, and turning engine results into JSON for the screens.
import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import { z } from "zod";
import {
  Ability,
  AffinityDef,
  Character,
  checkRulesetIntegrity,
  parseRuleset,
  type Character as CharacterT,
  type Ruleset,
} from "@mythos/rules-data";
import {
  addItem,
  castAbility,
  checkAbility,
  deriveCharacterSheet,
  endAbility,
  endBattle,
  evolveCharacterPower,
  freshState,
  grantTempHp,
  heal,
  longRest,
  previewLevelUp,
  promotePower,
  stageName,
  randomRoller,
  shortRest,
  takeDamage,
  traitStatuses,
  useItem,
  validateCharacter,
  type ActionResult,
  type Roller,
  type StateEvent,
} from "@mythos/engine";
import { MockInterpreter, proposeAbility, type Interpreter } from "@mythos/interpreter";
import { SESSION_COOKIE, checkLogin, createUser, endSession, startSession, userForSession, type User } from "./auth.js";
import { tx, type Db } from "./db.js";
import { applyPlayerEdit, type Kept, type Role } from "./permissions.js";
import * as store from "./store.js";

export interface AppOptions {
  db: Db;
  interpreter?: Interpreter;
  /** Dice for rests and items; injected for tests. */
  roller?: Roller;
  now?: () => Date;
  /** Send the session cookie only over HTTPS (turn on when served over HTTPS). */
  secureCookies?: boolean;
  logger?: boolean;
  /** Folder with the built web app (apps/web/dist). When set, the server delivers the app too. */
  webRoot?: string;
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
}

const Username = z.string().trim().regex(/^[A-Za-z0-9_.-]{3,32}$/, "3–32 letters, numbers, dots, dashes or underscores");
const Password = z.string().min(8, "at least 8 characters").max(200);

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, "invalid", `${first?.path.join(".") || "request"}: ${first?.message ?? "invalid"}`, r.error.issues);
  }
  return r.data;
}

const slug = (name: string) =>
  name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "affinity";

export function buildApp(opts: AppOptions): FastifyInstance {
  const { db } = opts;
  const interpreter = opts.interpreter ?? new MockInterpreter();
  const roller = opts.roller ?? randomRoller;
  const now = opts.now ?? (() => new Date());
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 2 * 1024 * 1024 });

  app.register(cookie);
  app.decorateRequest("user", null);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError)
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: { code: "bad-request", message: (err as Error).message } });
    app.log.error(err);
    return reply.status(500).send({ error: { code: "server-error", message: "Something went wrong on the server." } });
  });

  app.addHook("preHandler", async (req) => {
    if (req.url.startsWith("/api/")) req.user = userForSession(db, req.cookies[SESSION_COOKIE], now());
  });

  // The web app: hashed asset files can be cached for good; index.html is always checked again.
  if (opts.webRoot && existsSync(join(opts.webRoot, "index.html"))) {
    app.register(fastifyStatic, {
      root: opts.webRoot,
      cacheControl: false,
      setHeaders: (res, path) => {
        // Depending on the version this is the raw response or the reply; both can set a header.
        const r = res as unknown as { setHeader?: (k: string, v: string) => void; header?: (k: string, v: string) => void };
        const value = path.endsWith(".html") ? "no-cache" : "public, max-age=31536000, immutable";
        if (r.setHeader) r.setHeader("cache-control", value);
        else r.header?.("cache-control", value);
      },
    });
  }
  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send({ error: { code: "not-found", message: req.url.startsWith("/api/") ? "No such API route." : "Page not found." } }),
  );

  // ---- helpers --------------------------------------------------------------------------------
  const me = (req: FastifyRequest): User => {
    if (!req.user) throw new HttpError(401, "signed-out", "Please sign in.");
    return req.user;
  };
  const setSession = (reply: FastifyReply, userId: string) => {
    const s = startSession(db, userId, now());
    reply.setCookie(SESSION_COOKIE, s.token, { path: "/", httpOnly: true, sameSite: "lax", secure: opts.secureCookies ?? false, expires: s.expires });
  };
  const campaignAccess = (req: FastifyRequest, campaignId: string, need: "member" | "dm" = "member") => {
    const user = me(req);
    const campaign = store.getCampaign(db, campaignId);
    const role = campaign ? store.roleIn(db, campaignId, user.id) : null;
    if (!campaign || !role) throw new HttpError(404, "not-found", "Campaign not found.");
    if (need === "dm" && role !== "dm") throw new HttpError(403, "dm-only", "Only the DM can do this.");
    return { user, campaign, role };
  };
  const characterAccess = (req: FastifyRequest, id: string, need: "read" | "edit" | "dm" = "read") => {
    const user = me(req);
    const stored = store.getCharacter(db, id);
    const role = stored ? store.roleIn(db, stored.campaignId, user.id) : null;
    if (!stored || !role) throw new HttpError(404, "not-found", "Character not found.");
    const isOwner = stored.ownerId === user.id;
    if (need === "dm" && role !== "dm") throw new HttpError(403, "dm-only", "Only the DM can do this.");
    if (need === "edit" && role !== "dm" && !isOwner) throw new HttpError(403, "not-yours", "You can only change your own characters.");
    return { user, stored, role, isOwner, rules: store.campaignRules(db, stored.campaignId) };
  };
  /** Someone else saved first: keep this person's changes as a draft so nothing is lost, then refuse the save. */
  const conflict = (stored: store.StoredCharacter, userId: string, kind: "character" | "ability", payload: unknown, baseVersion: number) => {
    const draft = store.saveConflictDraft(db, { characterId: stored.id, userId, kind, payload, baseVersion }, now());
    return new HttpError(409, "conflict",
      "Someone else saved this character while you were editing. Your changes were kept as a draft, so you can look at both and re-apply yours.",
      { draftId: draft.id, currentVersion: stored.version });
  };
  const logEvents = (campaignId: string, characterId: string, userId: string, events: StateEvent[]) =>
    events.forEach((e) => store.log(db, { campaignId, characterId, userId, kind: e.kind, message: e.message }, now()));

  /** Re-checks abilities the save changed, so stored numbers are always within the rules. */
  const checkChangedAbilities = (character: CharacterT, old: CharacterT | null, rules: Ruleset): CharacterT => {
    const before = new Map(old?.abilities.map((a) => [a.id, JSON.stringify(a)]));
    return {
      ...character,
      abilities: character.abilities.map((a) => {
        if (before.get(a.id) === JSON.stringify(a)) return a;
        const power = character.powers.find((p) => p.id === a.powerId);
        if (!power) return a; // validation reports the missing power
        return checkAbility(a, { character, power, rules, library: character.abilities }).ability;
      }),
    };
  };

  const view = (stored: store.StoredCharacter, role: Role, userId: string, rules: Ruleset, extra: { kept?: Kept[] } = {}) => {
    const { character, state } = stored;
    const abilityChecks = Object.fromEntries(
      character.abilities.map((a) => {
        const power = character.powers.find((p) => p.id === a.powerId);
        if (!power) return [a.id, null];
        const c = checkAbility(a, { character, power, rules, library: character.abilities });
        return [a.id, { adjustments: c.adjustments, issues: c.issues, limits: c.limits, minimumCosts: c.minimumCosts, cast: c.cast, usesPerFullPool: c.usesPerFullPool, ceilingSource: c.ceilingSource }];
      }),
    );
    return {
      id: stored.id,
      campaignId: stored.campaignId,
      ownerId: stored.ownerId,
      version: stored.version,
      updatedAt: stored.updatedAt,
      canEdit: role === "dm" || stored.ownerId === userId,
      isDm: role === "dm",
      character,
      state,
      sheet: deriveCharacterSheet(character, rules),
      issues: validateCharacter(character, rules),
      levelUp: previewLevelUp(character, rules),
      traitStatuses: traitStatuses(character, state, rules),
      abilityChecks,
      ...(extra.kept ? { kept: extra.kept } : {}),
    };
  };

  // ---- auth -----------------------------------------------------------------------------------
  app.get("/api/config", async () => ({ interpreter: interpreter.name }));

  app.post("/api/auth/register", async (req, reply) => {
    const body = parse(z.object({ username: Username, password: Password }), req.body);
    const user = createUser(db, body.username, body.password, now());
    if (!user) throw new HttpError(409, "username-taken", "That username is taken.");
    setSession(reply, user.id);
    return { user };
  });

  app.post("/api/auth/login", async (req, reply) => {
    const body = parse(z.object({ username: z.string(), password: z.string() }), req.body);
    const user = checkLogin(db, body.username.trim(), body.password);
    if (!user) throw new HttpError(401, "bad-login", "Wrong username or password.");
    setSession(reply, user.id);
    return { user };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    endSession(db, req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/auth/me", async (req) => ({ user: req.user }));

  // ---- campaigns ------------------------------------------------------------------------------
  app.get("/api/campaigns", async (req) => {
    const user = me(req);
    return { campaigns: store.listCampaigns(db, user.id).map((c) => ({ id: c.id, name: c.name, role: c.role, ...(c.role === "dm" ? { joinCode: c.joinCode } : {}) })) };
  });

  app.post("/api/campaigns", async (req) => {
    const user = me(req);
    const body = parse(z.object({ name: z.string().trim().min(1).max(80) }), req.body);
    const c = store.createCampaign(db, user.id, body.name, now());
    return { campaign: { id: c.id, name: c.name, role: "dm", joinCode: c.joinCode } };
  });

  app.post("/api/campaigns/join", async (req) => {
    const user = me(req);
    const body = parse(z.object({ code: z.string().trim().min(4) }), req.body);
    const c = store.campaignByCode(db, body.code);
    if (!c) throw new HttpError(404, "bad-code", "No campaign has that join code.");
    store.addMember(db, c.id, user.id, "player");
    return { campaign: { id: c.id, name: c.name, role: store.roleIn(db, c.id, user.id) } };
  });

  app.get<{ Params: { cid: string } }>("/api/campaigns/:cid", async (req) => {
    const { user, campaign, role } = campaignAccess(req, req.params.cid);
    const rules = store.campaignRules(db, campaign.id);
    return {
      campaign: { id: campaign.id, name: campaign.name, role, customRules: campaign.customRules, ...(role === "dm" ? { joinCode: campaign.joinCode } : {}) },
      members: store.members(db, campaign.id),
      characters: store.listCharacters(db, campaign.id).map((s) => ({
        id: s.id,
        name: s.character.name,
        level: s.character.level,
        ownerId: s.ownerId,
        mine: s.ownerId === user.id,
        speciesId: s.character.speciesId,
        powers: s.character.powers.map((p) => ({ id: p.id, name: p.name, stage: p.masteryStage })),
        pendingAbilities: s.character.abilities.filter((a) => a.status === "pending").length,
        errors: validateCharacter(s.character, rules).filter((i) => i.severity === "error").length,
      })),
    };
  });

  app.post<{ Params: { cid: string } }>("/api/campaigns/:cid/join-code", async (req) => {
    const { campaign } = campaignAccess(req, req.params.cid, "dm");
    return { joinCode: store.rotateJoinCode(db, campaign.id) };
  });

  // ---- rules & affinities ---------------------------------------------------------------------
  app.get<{ Params: { cid: string } }>("/api/campaigns/:cid/rules", async (req) => {
    const { campaign } = campaignAccess(req, req.params.cid);
    return { ruleset: store.campaignRules(db, campaign.id), custom: campaign.customRules };
  });

  app.put<{ Params: { cid: string } }>("/api/campaigns/:cid/rules", async (req) => {
    const { campaign, user } = campaignAccess(req, req.params.cid, "dm");
    const body = parse(z.object({ ruleset: z.unknown() }), req.body);
    let ruleset: Ruleset;
    try {
      ruleset = parseRuleset(body.ruleset);
    } catch (e) {
      throw new HttpError(400, "invalid-rules", e instanceof Error ? e.message : String(e));
    }
    const problems = checkRulesetIntegrity(ruleset);
    if (problems.length) throw new HttpError(400, "invalid-rules", `The rules have problems: ${problems.join("; ")}`, problems);
    // Affinities added in this campaign live in their own table (so approvals keep working); don't freeze copies.
    const campaignOwn = new Set(store.campaignAffinities(db, campaign.id).map((a) => a.id));
    store.setCampaignRules(db, campaign.id, { ...ruleset, affinities: ruleset.affinities.filter((a) => !campaignOwn.has(a.id)) });
    store.log(db, { campaignId: campaign.id, userId: user.id, kind: "rules", message: "The DM updated the campaign rules." }, now());
    return { ruleset: store.campaignRules(db, campaign.id), custom: true };
  });

  app.delete<{ Params: { cid: string } }>("/api/campaigns/:cid/rules", async (req) => {
    const { campaign, user } = campaignAccess(req, req.params.cid, "dm");
    store.setCampaignRules(db, campaign.id, null);
    store.log(db, { campaignId: campaign.id, userId: user.id, kind: "rules", message: "The DM reset the campaign to the built-in rules." }, now());
    return { ruleset: store.campaignRules(db, campaign.id), custom: false };
  });

  app.post<{ Params: { cid: string } }>("/api/campaigns/:cid/affinities", async (req) => {
    const { campaign, role, user } = campaignAccess(req, req.params.cid);
    const body = parse(z.object({ name: z.string().trim().min(2).max(60), description: z.string().trim().max(1000).default("") }), req.body);
    const rules = store.campaignRules(db, campaign.id);
    const id = slug(body.name);
    if (rules.affinities.some((a) => a.id === id || a.name.toLowerCase() === body.name.toLowerCase()))
      throw new HttpError(409, "affinity-exists", `There is already an affinity called "${body.name}".`);
    const affinity = AffinityDef.parse({
      id, name: body.name, description: body.description, group: "custom", builtIn: false,
      status: role === "dm" ? "approved" : "pending", proposedBy: user.username,
    });
    store.putCampaignAffinity(db, campaign.id, affinity);
    store.log(db, { campaignId: campaign.id, userId: user.id, kind: "affinity", message: role === "dm" ? `Added the ${body.name} affinity.` : `${user.username} proposed the ${body.name} affinity.` }, now());
    return { affinity };
  });

  app.post<{ Params: { cid: string; aid: string } }>("/api/campaigns/:cid/affinities/:aid/approve", async (req) => {
    const { campaign, user } = campaignAccess(req, req.params.cid, "dm");
    const affinity = store.campaignAffinities(db, campaign.id).find((a) => a.id === req.params.aid);
    if (!affinity) throw new HttpError(404, "not-found", "Affinity not found.");
    const approved = { ...affinity, status: "approved" as const };
    store.putCampaignAffinity(db, campaign.id, approved);
    store.log(db, { campaignId: campaign.id, userId: user.id, kind: "affinity", message: `Approved the ${affinity.name} affinity.` }, now());
    return { affinity: approved };
  });

  app.delete<{ Params: { cid: string; aid: string } }>("/api/campaigns/:cid/affinities/:aid", async (req) => {
    const { campaign } = campaignAccess(req, req.params.cid, "dm");
    if (!store.deleteCampaignAffinity(db, campaign.id, req.params.aid))
      throw new HttpError(404, "not-found", "Only affinities added in this campaign can be removed.");
    return { ok: true };
  });

  // ---- DM review queue ------------------------------------------------------------------------
  app.get<{ Params: { cid: string } }>("/api/campaigns/:cid/review", async (req) => {
    const { campaign } = campaignAccess(req, req.params.cid, "dm");
    const rules = store.campaignRules(db, campaign.id);
    const abilities = store.listCharacters(db, campaign.id).flatMap((s) =>
      s.character.abilities
        .filter((a) => a.status === "pending" || a.pendingGrowth)
        .map((a) => {
          const power = s.character.powers.find((p) => p.id === a.powerId);
          const check = power ? checkAbility(a, { character: s.character, power, rules, library: s.character.abilities }) : null;
          return {
            characterId: s.id, characterName: s.character.name, ability: a,
            powerName: power?.name ?? null, stage: power?.masteryStage ?? null,
            reason: a.status === "pending" ? "submitted" : "ready-to-grow",
            issues: check?.issues ?? [], adjustments: check?.adjustments ?? [],
          };
        }),
    );
    return { abilities, affinities: rules.affinities.filter((a) => a.status === "pending") };
  });

  // ---- characters -------------------------------------------------------------------------------
  const CharacterBody = z.object({ character: z.unknown(), version: z.number().int().optional(), ownerId: z.string().optional() });

  app.post<{ Params: { cid: string } }>("/api/campaigns/:cid/characters", async (req) => {
    const { campaign, role, user } = campaignAccess(req, req.params.cid);
    const body = parse(CharacterBody, req.body);
    const rules = store.campaignRules(db, campaign.id);
    const id = store.newId("char");
    const incoming = parse(Character, { ...(body.character as object), id });
    let ownerId = user.id;
    if (body.ownerId && body.ownerId !== user.id) {
      if (role !== "dm") throw new HttpError(403, "dm-only", "Only the DM can create characters for other players.");
      if (!store.roleIn(db, campaign.id, body.ownerId)) throw new HttpError(400, "not-member", "That player isn't in this campaign.");
      ownerId = body.ownerId;
    }
    const { character, kept } = role === "dm" ? { character: incoming, kept: [] } : applyPlayerEdit(incoming, null, rules);
    const checked = checkChangedAbilities(character, null, rules);
    const stored = store.insertCharacter(db, { id, campaignId: campaign.id, ownerId, character: checked, state: freshState(checked, rules) }, now());
    store.log(db, { campaignId: campaign.id, characterId: id, userId: user.id, kind: "created", message: `${checked.name} was created.` }, now());
    return view(stored, role, user.id, rules, { kept });
  });

  app.get<{ Params: { id: string } }>("/api/characters/:id", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id);
    return view(stored, role, user.id, rules);
  });

  app.put<{ Params: { id: string } }>("/api/characters/:id", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "edit");
    const body = parse(CharacterBody, req.body);
    if (body.version === undefined) throw new HttpError(400, "invalid", "version: required");
    const incoming = parse(Character, { ...(body.character as object), id: stored.id });
    const { character, kept } = role === "dm" ? { character: incoming, kept: [] } : applyPlayerEdit(incoming, stored.character, rules);
    const checked = checkChangedAbilities(character, stored.character, rules);
    if (!store.updateCharacter(db, stored.id, checked, body.version, now()))
      throw conflict(stored, user.id, "character", incoming, body.version);
    store.log(db, { campaignId: stored.campaignId, characterId: stored.id, userId: user.id, kind: "saved", message: `${checked.name} was saved.` }, now());
    return view(store.getCharacter(db, stored.id)!, role, user.id, rules, { kept });
  });

  app.delete<{ Params: { id: string } }>("/api/characters/:id", async (req) => {
    const { stored, user } = characterAccess(req, req.params.id, "edit");
    store.deleteCharacter(db, stored.id);
    store.log(db, { campaignId: stored.campaignId, userId: user.id, kind: "deleted", message: `${stored.character.name} was deleted.` }, now());
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/characters/:id/history", async (req) => {
    const { stored } = characterAccess(req, req.params.id);
    return { history: store.characterHistory(db, stored.id) };
  });

  // ---- conflict drafts --------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>("/api/characters/:id/drafts", async (req) => {
    const { stored, user } = characterAccess(req, req.params.id);
    return { drafts: store.conflictDrafts(db, stored.id, user.id) };
  });

  app.delete<{ Params: { id: string; did: string } }>("/api/characters/:id/drafts/:did", async (req) => {
    const { stored, user } = characterAccess(req, req.params.id);
    if (!store.deleteConflictDraft(db, req.params.did, stored.id, user.id)) throw new HttpError(404, "not-found", "Draft not found.");
    return { ok: true };
  });

  // ---- live sheet actions ----------------------------------------------------------------------
  const ActionBody = z.discriminatedUnion("type", [
    z.object({ type: z.literal("damage"), amount: z.number().int().min(0) }),
    z.object({ type: z.literal("heal"), amount: z.number().int().min(0) }),
    z.object({ type: z.literal("temp-hp"), amount: z.number().int().min(0) }),
    z.object({ type: z.literal("short-rest"), hitDice: z.number().int().min(0).optional(), hitDiceRolls: z.array(z.number().int()).optional() }),
    z.object({ type: z.literal("long-rest") }),
    z.object({ type: z.literal("add-item"), itemId: z.string(), count: z.number().int().min(1).default(1) }),
    z.object({ type: z.literal("use-item"), itemId: z.string() }),
    z.object({
      type: z.literal("cast"), abilityId: z.string(),
      action: z.enum(["action", "bonus-action", "reaction", "free"]).optional(),
      upgrades: z.array(z.object({ index: z.number().int().min(0), times: z.number().int().min(1) })).optional(),
      pushThrough: z.boolean().optional(), refresh: z.boolean().optional(), rollNormally: z.boolean().optional(),
    }),
    z.object({ type: z.literal("end-ability"), abilityId: z.string() }),
    z.object({ type: z.literal("end-battle") }),
    z.object({ type: z.literal("reset") }),
  ]);

  app.post<{ Params: { id: string } }>("/api/characters/:id/actions", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "edit");
    const a = parse(ActionBody, req.body);
    const { character, state } = stored;
    let result: ActionResult;
    const plain = (s: typeof state, message: string, kind: string) => ({ ok: true as const, state: s, events: [{ kind, message }] });

    switch (a.type) {
      case "damage": result = takeDamage(character, state, rules, a.amount); break;
      case "heal": result = heal(character, state, rules, a.amount); break;
      case "temp-hp": result = grantTempHp(state, a.amount); break;
      case "short-rest": result = shortRest(character, state, rules, { hitDice: a.hitDice, hitDiceRolls: a.hitDiceRolls, roller }); break;
      case "long-rest": result = longRest(character, state, rules); break;
      case "add-item": {
        if (role !== "dm") throw new HttpError(403, "dm-only", "Only the DM hands out items.");
        if (!rules.items.some((i) => i.id === a.itemId)) throw new HttpError(400, "unknown-item", `Unknown item "${a.itemId}".`);
        result = plain(addItem(state, a.itemId, a.count), `Received ${a.count} × ${rules.items.find((i) => i.id === a.itemId)!.name}.`, "item.add");
        break;
      }
      case "use-item": result = useItem(character, state, rules, a.itemId, roller); break;
      case "cast": {
        const ability = character.abilities.find((x) => x.id === a.abilityId);
        if (ability && ability.status !== "approved")
          throw new HttpError(409, "not-approved", `${ability.name} hasn't been approved by the DM yet.`);
        const { type: _t, ...castOpts } = a;
        result = castAbility(character, state, rules, castOpts);
        break;
      }
      case "end-ability": result = plain(endAbility(state, a.abilityId), "Ability ended.", "ability.end"); break;
      case "end-battle": result = plain(endBattle(state), "The battle ended.", "battle.end"); break;
      case "reset": {
        if (role !== "dm") throw new HttpError(403, "dm-only", "Only the DM can reset a character's live sheet.");
        result = plain(freshState(character, rules), "The DM reset the live sheet.", "reset");
        break;
      }
    }
    if (!result.ok) throw new HttpError(409, result.code, result.message);
    const { ok: _ok, state: next, events, ...details } = result;
    tx(db, () => {
      store.updateState(db, stored.id, next, now());
      logEvents(stored.campaignId, stored.id, user.id, events);
    });
    return { state: next, events, details, traitStatuses: traitStatuses(character, next, rules) };
  });

  // ---- abilities ----------------------------------------------------------------------------------
  app.post<{ Params: { id: string } }>("/api/characters/:id/abilities/propose", async (req) => {
    const { stored, rules } = characterAccess(req, req.params.id, "edit");
    const body = parse(z.object({
      powerId: z.string(),
      description: z.string().trim().min(3).max(4000),
      look: z.string().max(2000).optional(),
      expectedResult: z.string().max(2000).optional(),
      growAbilityId: z.string().optional(),
    }), req.body);
    const power = stored.character.powers.find((p) => p.id === body.powerId);
    if (!power) throw new HttpError(400, "unknown-power", "Pick one of the character's powers.");
    const existing = body.growAbilityId ? stored.character.abilities.find((a) => a.id === body.growAbilityId) : undefined;
    if (body.growAbilityId && !existing) throw new HttpError(404, "not-found", "Ability not found.");
    if (existing && existing.powerId !== power.id) throw new HttpError(400, "wrong-power", "That ability belongs to a different power.");
    const r = await proposeAbility(interpreter, {
      character: stored.character, power, rules,
      description: body.description, look: body.look, expectedResult: body.expectedResult,
      existing, abilityId: existing?.id ?? store.newId("ab"),
    });
    if (!r.ok) throw new HttpError(r.code === "auth" || r.code === "unavailable" ? 503 : 502, `ai.${r.code}`, r.message);
    return {
      ability: r.ability,
      proposal: r.proposal,
      adjustments: r.check.adjustments,
      issues: r.check.issues,
      cast: r.check.cast,
      limits: r.check.limits,
      questionsForPlayer: r.questionsForPlayer,
      notesForDm: r.notesForDm,
      source: r.source,
    };
  });

  app.put<{ Params: { id: string; aid: string } }>("/api/characters/:id/abilities/:aid", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "edit");
    const body = parse(z.object({ ability: z.unknown(), version: z.number().int(), submit: z.boolean().default(true) }), req.body);
    const ability = parse(Ability, { ...(body.ability as object), id: req.params.aid });
    const status = role === "dm" ? ability.status : body.submit ? "pending" : "draft";
    const others = stored.character.abilities.filter((a) => a.id !== ability.id);
    const incoming = { ...stored.character, abilities: [...others, { ...ability, status }] };
    const { character, kept } = role === "dm" ? { character: incoming, kept: [] } : applyPlayerEdit(incoming, stored.character, rules);
    const checked = checkChangedAbilities(character, stored.character, rules);
    if (!store.updateCharacter(db, stored.id, checked, body.version, now()))
      throw conflict(stored, user.id, "ability", ability, body.version);
    const saved = checked.abilities.find((a) => a.id === ability.id)!;
    store.log(db, { campaignId: stored.campaignId, characterId: stored.id, userId: user.id, kind: "ability.saved",
      message: saved.status === "pending" ? `${saved.name} was sent to the DM for review.` : `${saved.name} was saved (${saved.status}).` }, now());
    return view(store.getCharacter(db, stored.id)!, role, user.id, rules, { kept });
  });

  app.delete<{ Params: { id: string; aid: string } }>("/api/characters/:id/abilities/:aid", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "edit");
    const ability = stored.character.abilities.find((a) => a.id === req.params.aid);
    if (!ability) throw new HttpError(404, "not-found", "Ability not found.");
    const character = { ...stored.character, abilities: stored.character.abilities.filter((a) => a.id !== ability.id) };
    if (!store.updateCharacter(db, stored.id, character, stored.version, now())) throw new HttpError(409, "conflict", "Please try again.");
    store.log(db, { campaignId: stored.campaignId, characterId: stored.id, userId: user.id, kind: "ability.deleted", message: `${ability.name} was deleted.` }, now());
    return view(store.getCharacter(db, stored.id)!, role, user.id, rules);
  });

  app.post<{ Params: { id: string; aid: string } }>("/api/characters/:id/abilities/:aid/review", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "dm");
    const body = parse(z.object({
      decision: z.enum(["approve", "reject"]),
      /** The DM's edited version, if they changed anything. */
      ability: z.unknown().optional(),
      note: z.string().max(2000).optional(),
      /** Approve even if the engine reports errors. */
      force: z.boolean().default(false),
    }), req.body);
    const current = stored.character.abilities.find((a) => a.id === req.params.aid);
    if (!current) throw new HttpError(404, "not-found", "Ability not found.");
    const edited = body.ability ? parse(Ability, { ...(body.ability as object), id: current.id }) : current;
    const power = stored.character.powers.find((p) => p.id === edited.powerId);
    if (!power) throw new HttpError(400, "unknown-power", "The ability's power doesn't exist on this character.");
    const check = checkAbility(edited, { character: stored.character, power, rules, library: stored.character.abilities });
    const errors = check.issues.filter((i) => i.severity === "error");
    if (body.decision === "approve" && errors.length && !body.force)
      throw new HttpError(409, "has-errors", `This ability has problems: ${errors.map((e) => e.message).join(" ")} Fix them or approve anyway.`, errors);
    const reviewed = { ...check.ability, status: body.decision === "approve" ? ("approved" as const) : ("rejected" as const), pendingGrowth: body.decision === "approve" ? false : check.ability.pendingGrowth };
    const character = { ...stored.character, abilities: stored.character.abilities.map((a) => (a.id === current.id ? reviewed : a)) };
    if (!store.updateCharacter(db, stored.id, character, stored.version, now())) throw new HttpError(409, "conflict", "Please try again.");
    store.log(db, { campaignId: stored.campaignId, characterId: stored.id, userId: user.id, kind: `ability.${reviewed.status}`,
      message: `The DM ${reviewed.status} ${reviewed.name}.${body.note?.trim() ? ` Note: ${body.note.trim()}` : ""}` }, now());
    return { ...view(store.getCharacter(db, stored.id)!, role, user.id, rules), adjustments: check.adjustments };
  });

  // ---- powers (DM) ----------------------------------------------------------------------------------
  app.post<{ Params: { id: string; pid: string } }>("/api/characters/:id/powers/:pid/promote", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "dm");
    const power = stored.character.powers.find((p) => p.id === req.params.pid);
    if (!power) throw new HttpError(404, "not-found", "Power not found.");
    const r = promotePower(power, rules);
    if (!r.ok)
      throw r.reason === "max-stage"
        ? new HttpError(409, "max-stage", `${power.name} is already at the highest stage.`)
        : new HttpError(409, "needs-evolution", `${power.name} needs "${r.evolution.name}" to go further. Record the evolution instead.`);
    const character = { ...stored.character, powers: stored.character.powers.map((p) => (p.id === power.id ? r.power : p)) };
    if (!store.updateCharacter(db, stored.id, character, stored.version, now())) throw new HttpError(409, "conflict", "Please try again.");
    store.log(db, { campaignId: stored.campaignId, characterId: stored.id, userId: user.id, kind: "power.promoted", message: `${power.name} was promoted to ${stageName(r.power.masteryStage, rules)}.` }, now());
    return view(store.getCharacter(db, stored.id)!, role, user.id, rules);
  });

  app.post<{ Params: { id: string; pid: string } }>("/api/characters/:id/powers/:pid/evolve", async (req) => {
    const { stored, role, user, rules } = characterAccess(req, req.params.id, "dm");
    const body = parse(z.object({
      note: z.string().max(4000).optional(),
      when: z.string().max(200).optional(),
      rerolledHpRolls: z.array(z.number().int()).optional(),
      lastStandLevelHp: z.number().int().min(0).optional(),
    }), req.body ?? {});
    const r = evolveCharacterPower(stored.character, stored.state, rules, req.params.pid, body);
    if (!r.ok) throw new HttpError(409, r.code, r.message);
    tx(db, () => {
      if (!store.updateCharacter(db, stored.id, r.character, stored.version, now())) throw new HttpError(409, "conflict", "Please try again.");
      store.updateState(db, stored.id, r.state, now());
      logEvents(stored.campaignId, stored.id, user.id, r.events);
    });
    return { ...view(store.getCharacter(db, stored.id)!, role, user.id, rules), surge: r.surge, abilitiesToGrow: r.abilitiesToGrow, events: r.events };
  });

  return app;
}
