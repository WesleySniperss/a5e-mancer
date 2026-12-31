import { AM } from '../am.js';
import { ConditionSource } from './conditionSource.js';
import { SpellConditions } from './spellConditions.js';

/**
 * Conditions a5e describes and leaves to the table, run for it. Asked for on
 * 2026-10-20 - four of the proposals, "and the conditions of spells when you
 * fail the save":
 *
 * - Blinded (setting autoBlindVision). a5e names the condition "blinded";
 *   Foundry's vision code looks for CONFIG.specialStatusEffects.BLIND, which is
 *   "blind" - so a blinded token went on seeing. Pointed at a5e's condition: a
 *   blinded token sees nothing, but what senses need no sight (blindsight,
 *   tremorsense) still work.
 * - Concentration (autoConcentration).
 *   - It ends when the caster is incapacitated - paralyzed, petrified,
 *     stunned, unconscious, or incapacitated itself - or dies, as a5e's own
 *     description of concentration has it.
 *   - a5e posts a concentration card when a concentrating creature's hit
 *     points drop; it also comes now when temporary hit points take it all,
 *     and its DC counts them.
 *   - The card's button rolls for the concentrating creature - a5e's rolled
 *     for the selected token, or warned when none was. A failed roll ends
 *     concentration.
 *   - When concentration ends, what the spell put on anyone ends with it.
 * - Encumbered (autoEncumbrance). On when what a character carries outweighs
 *   its capacity, by a5e's own sums (its weight track); off when it no longer
 *   does. Only the one this put on is taken off.
 * - Saves (autoSaveEffects).
 *   - A save rolled from a card's prompt that fails puts the card's effects on
 *     the creature that failed: Hold Person's Held, and its paralysis.
 *   - An effect whose spell or feature lets the creature repeat the save at
 *     the end (or the start) of each of its turns is offered that save then,
 *     and a success ends it.
 * - Rounds on a status (autoStatusRounds; asked 2026-10-21). The number put on
 *   a status - hover it in the token HUD or on the sheet and press 1-9, or 0
 *   for 10 - is the rounds it lasts, and in combat it counts itself down; at 0
 *   the status ends. See setRounds. A status an effect with a duration put on
 *   (a spell's, from its card) shows what is left of it - see roundsOf.
 *
 * Who does the work. What changes another's actor - a target's effects, a
 * caster's concentration - is done by the active GM's client. The client that
 * rolled marks its roll with what it was for. With no GM present, the client
 * that rolled does what it may.
 */
export class ConditionAutomation {

  static INCAPACITATING = new Set(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious', 'dead']);
  static ABILITIES = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

  /** `${actorUuid}|${ability}` -> what the next save of that ability is for */
  static #pending = new Map();
  static PENDING_MS = 3 * 60 * 1000;

  static on(key) {
    try { return game.settings.get(AM.ID, key) !== false; } catch { return true; }
  }

  static #esc(s) {
    const str = String(s ?? '');
    return foundry.utils?.escapeHTML?.(str) ?? str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** Whether this client acts on something everyone's client heard about. */
  static #mine(userId) {
    if (game.users.activeGM) return game.user.isActiveGM;
    return userId === game.user.id;
  }

  /* ── install ─────────────────────────────────────────────── */

  /** At init: a5e has set its document classes; the world is not prepared yet. */
  static install() {
    this.#wrapActor();
    Hooks.once('setup', () => { this.#blindVision(); this.#roundTime(); });
    Hooks.on('preCreateChatMessage', (msg) => this.#markSave(msg));
    Hooks.on('createChatMessage', (msg) => this.#onSaveRolled(msg));
    Hooks.on('createActiveEffect', (effect, options, userId) => this.#onEffectOn(effect, userId));
    Hooks.on('updateActiveEffect', (effect, changes, options, userId) => {
      if (changes.disabled === false) this.#onEffectOn(effect, userId);
    });
    Hooks.on('deleteActiveEffect', (effect, options, userId) => this.#onEffectOff(effect, userId));
    Hooks.on('combatTurnChange', (combat, previous, current) => {
      this.#onTurn(combat, previous, current);
      this.#countSoon(combat);
    });
    /* And at the update itself. On the GM's client Foundry fires combatTurnChange
       only after the turn's events, and an error in any of them means it never
       comes - so the numbers stood still ("the numbers don't show the rounds
       left", 2026-10-31). A count is worked out from where it started, so
       hearing of a turn twice does no harm. */
    Hooks.on('updateCombat', (combat, changes) => {
      if ('round' in changes || 'turn' in changes) this.#countSoon(combat);
    });
    for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
      Hooks.on(hook, (item, ...rest) => this.#encumbranceSoon(item?.parent, rest.at(-1)));
    }
    Hooks.on('updateActor', (actor, changes, options, userId) => {
      if (foundry.utils.hasProperty(changes, 'system.abilities') || foundry.utils.hasProperty(changes, 'system.traits')
          || foundry.utils.hasProperty(changes, 'system.currency') || foundry.utils.hasProperty(changes, 'system.supply')
          || foundry.utils.hasProperty(changes, 'flags.a5e')) this.#encumbranceSoon(actor, userId);
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
    SpellConditions.install();
  }

  /* ── 1. blinded ──────────────────────────────────────────── */

  static #blindVision() {
    if (!this.on('autoBlindVision')) return;
    if (CONFIG.A5E?.conditions?.blinded && CONFIG.specialStatusEffects) CONFIG.specialStatusEffects.BLIND = 'blinded';
  }

  /* ── wrapping a5e's actor ────────────────────────────────── */

  static #wrapActor() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (!proto || proto.rollSavingThrow?.amConditions) return;

    /* A save that was cancelled in its dialog is no longer pending: the next
       save of that ability, for something else, must not be read as this one. */
    const roll = proto.rollSavingThrow;
    if (roll) {
      const wrapped = async function (ability, options = {}) {
        const result = await roll.call(this, ability, options);
        if (result === null || result === undefined) ConditionAutomation.#pending.delete(`${this.uuid}|${ability}`);
        return result;
      };
      wrapped.amConditions = true;
      proto.rollSavingThrow = wrapped;
    }

    /* The damage a concentration check is for: a5e counts only what hit points
       lost - nothing at all when temporary hit points took it - and asks for
       no check then. The whole of it, temporary hit points included. */
    const pre = proto._preUpdateCreature;
    const card = proto.createConcentrationCheckCard;
    if (pre && card) {
      proto._preUpdateCreature = async function (changes, options, user) {
        if (!ConditionAutomation.on('autoConcentration')) return pre.call(this, changes, options, user);
        const hp = this.system?.attributes?.hp ?? {};
        const value = Number(foundry.utils.getProperty(changes, 'system.attributes.hp.value') ?? hp.value) || 0;
        const temp = Number(foundry.utils.getProperty(changes, 'system.attributes.hp.temp') ?? hp.temp) || 0;
        const taken = (Number(hp.value) || 0) + (Number(hp.temp) || 0) - value - temp;
        this._amDamage = taken > 0 ? taken : 0;
        this._amCardPosted = false;
        try {
          return await pre.call(this, changes, options, user);
        } finally {
          if (this._amDamage > 0 && !this._amCardPosted && this.statuses?.has('concentration')) card.call(this, this._amDamage);
          this._amDamage = 0;
        }
      };
      proto.createConcentrationCheckCard = function (damage) {
        this._amCardPosted = true;
        return card.call(this, Math.max(Number(damage) || 0, this._amDamage || 0));
      };
    }
  }

  /* ── clicks ──────────────────────────────────────────────── */

  static #onClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;

    /* A concentration card's roll: for the creature concentrating, as a
       concentration save, with its DC remembered. */
    const enricher = target.closest('.a5e-enricher--roll');
    if (enricher && this.on('autoConcentration') && enricher.dataset.enricherType === 'save' && enricher.dataset.type === 'concentration') {
      const message = game.messages.get(enricher.closest('[data-message-id]')?.dataset.messageId);
      const actor = message ? ChatMessage.getSpeakerActor(message.speaker) : null;
      if (actor?.isOwner) {
        event.stopPropagation();
        event.preventDefault();
        const dc = Number(enricher.dataset.dc) || null;
        this.expectSave(actor, 'con', { kind: 'concentration', dc });
        actor.rollSavingThrow('con', { saveType: 'concentration', ...(dc ? { dc } : {}) });
        return;
      }
    }

    /* A card's saving throw prompt: a5e rolls it for the selected tokens. What
       it was - DC, and the effects that follow a failure - is remembered for
       each of them; their rolls carry it to the GM. */
    const prompt = target.closest('button.save-prompt');
    if (prompt && this.on('autoSaveEffects')) {
      const message = game.messages.get(prompt.closest('[data-message-id]')?.dataset.messageId);
      const save = message ? this.#promptOf(message, prompt) : null;
      if (save) {
        for (const token of canvas?.tokens?.controlled ?? []) {
          const actor = token.document?.actor;
          if (actor) this.expectSave(actor, save.ability, { kind: 'prompt', ...save, messageId: message.id });
        }
      }
      return;
    }

    /* The button of an end-of-turn save prompt */
    const repeat = target.closest('[data-am-save-ends]');
    if (repeat) {
      event.preventDefault();
      const effect = fromUuidSync(repeat.dataset.amSaveEnds);
      const actor = effect?.parent?.documentName === 'Actor' ? effect.parent : null;
      if (!effect || !actor) { ui.notifications.info(`${AM.NAME}: that effect has already ended.`); return; }
      if (!actor.isOwner) { ui.notifications.warn(`${AM.NAME}: ${actor.name} is not yours to roll for.`); return; }
      const ability = repeat.dataset.ability, dc = Number(repeat.dataset.dc) || null;
      this.expectSave(actor, ability, { kind: 'saveEnds', effectUuid: effect.uuid, dc, effectName: effect.name });
      actor.rollSavingThrow(ability, dc ? { dc } : {});
    }
  }

  /** The saving throw a card's prompt button stands for, from the card's own data. */
  static #promptOf(message, button) {
    if (message.type !== 'item') return null;
    const title = button.querySelector('.title')?.textContent ?? button.textContent ?? '';
    const saves = (message.system?.prompts ?? []).filter(p => p?.type === 'savingThrow' && p.ability);
    if (!saves.length || button.querySelector('.icon-wrapper--effect') || /apply effect/i.test(button.textContent ?? '')) return null;
    const label = (k) => String(game.i18n.localize(CONFIG.A5E?.abilities?.[k] ?? k));
    const prompt = saves.find(p => title.includes(label(p.ability))) ?? (saves.length === 1 ? saves[0] : null);
    if (!prompt) return null;
    const dc = Number(prompt.dc ?? title.match(/\(DC\s*(\d+)\)/i)?.[1]) || null;
    if (!dc) return null;
    return {
      ability: prompt.ability,
      dc,
      effects: [...(message.system?.effects ?? [])],
      itemUuid: message.system?.itemId ?? null,
      onSave: prompt.onSave ?? ''
    };
  }

  /** What the next save of this ability by this actor is for. */
  static expectSave(actor, ability, context) {
    const now = Date.now();
    for (const [key, ctx] of this.#pending) if (now - ctx.at > this.PENDING_MS) this.#pending.delete(key);
    this.#pending.set(`${actor.uuid}|${ability}`, { ...context, ability, at: now });
  }

  /* ── marking a roll, reading it ──────────────────────────── */

  /**
   * The ability a save's message is for. a5e's message does not say it: its
   * label names it ("Wisdom Saving Throw"), a concentration save's only says
   * "Concentration Check". A label read no way: the one save this actor has
   * waiting.
   */
  static #abilityOf(message, actorUuid) {
    const data = message.system?.rollData?.[0] ?? {};
    if (data.saveType === 'death') return null;
    if (data.ability) return data.ability;
    if (data.saveType === 'concentration') return 'con';
    const label = String(data.label ?? '');
    const names = Object.entries(CONFIG.A5E?.abilities ?? {}).map(([key, name]) => [key, game.i18n.localize(name)]);
    const exact = names.find(([, name]) => label === game.i18n.format('A5E.rollLabels.prompts.savingThrow', { ability: name }));
    if (exact) return exact[0];
    const named = names.filter(([, name]) => name && label.includes(name));
    if (named.length === 1) return named[0][0];
    const waiting = [...this.#pending.keys()].filter(k => k.startsWith(`${actorUuid}|`));
    return waiting.length === 1 ? waiting[0].slice(actorUuid.length + 1) : null;
  }

  /** The ability a save's message is for (null: a death save, or no way to tell) */
  static saveAbility(message) {
    if (message?.system?.rollType !== 'savingThrow') return null;
    return this.#abilityOf(message, message.system?.actorId ?? '');
  }

  /** On the rolling client: what a save is for goes with its message. */
  static #markSave(message) {
    if (message.system?.rollType !== 'savingThrow') return;
    const actorUuid = message.system?.actorId;
    if (!actorUuid) return;
    const ability = this.#abilityOf(message, actorUuid);
    if (!ability) return;
    const key = `${actorUuid}|${ability}`;
    const ctx = this.#pending.get(key);
    if (!ctx || Date.now() - ctx.at > this.PENDING_MS) return;
    this.#pending.delete(key);
    const { at, ...save } = ctx;
    message.updateSource({ [`flags.${AM.ID}.save`]: save });
  }

  /** On the GM's client: a marked save, against its DC. */
  static async #onSaveRolled(message) {
    const save = message.flags?.[AM.ID]?.save;
    if (!save || !this.#mine(message.author?.id)) return;
    const total = Number(message.rolls?.[0]?.total);
    if (!Number.isFinite(total) || !save.dc) return;
    const actor = await fromUuid(message.system?.actorId).catch(() => null);
    if (!actor) return;
    const passed = total >= save.dc;
    try {
      if (save.kind === 'concentration') {
        if (!passed && actor.statuses?.has('concentration')) {
          /* Steadfast, a magic maneuver, is a reaction to this very failure: ended here at once,
             there was nothing left for it to hold (2026-12-27). Who can still use it is asked. */
          const steadfast = this.#steadfastOf(actor);
          if (steadfast) {
            /* With the buttons switched off (magicOffers) it says what to do by hand */
            const byHand = this.on('magicOffers') ? '' : ' ' + game.i18n.localize('am.steadfast.by-hand');
            await this.#note(actor, game.i18n.format('am.steadfast.ask', { name: this.#esc(actor.name), total, dc: save.dc, cost: steadfast.system.exertionCost, maneuver: this.#esc(steadfast.name) }) + byHand,
              { magicAsk: { id: 'steadfast', item: steadfast.uuid, caster: actor.uuid } });
          } else {
            await actor.toggleStatusEffect('concentration', { active: false });
            await this.#note(actor, `${this.#esc(actor.name)} loses concentration (${total} against DC ${save.dc}).`);
          }
        }
      } else if (save.kind === 'prompt') {
        if (this.on('autoSaveEffects')) await this.#applyEffects(actor, save, total, passed);
      } else if (save.kind === 'saveEnds') {
        if (passed) {
          const effect = await fromUuid(save.effectUuid).catch(() => null);
          if (effect) {
            await effect.delete();
            await this.#note(actor, `${this.#esc(actor.name)} shakes off ${this.#esc(effect.name)} (${total} against DC ${save.dc}).`);
          }
        }
      }
    } catch (err) {
      AM.log(1, 'Condition automation failed on a save:', err);
    }
  }

  /** The Steadfast this creature knows and has the exertion for, or null */
  static #steadfastOf(actor) {
    const item = actor.items?.find?.(i => i.flags?.[AM.ID]?.maneuverId === 'steadfast');
    return item && Number(actor.system?.attributes?.exertion?.current) >= Number(item.system?.exertionCost) ? item : null;
  }

  /**
   * A save's effects on the creature that rolled it. Failed: the card's own
   * effects (a5e's transfer: as the item holds them, the item their origin),
   * and the conditions the spell's text gives a failure that no effect of it
   * carries (SpellConditions - Grease's prone, Sunbeam's blinded for a round).
   * Passed: what the spell gives a success (Slow's rattled).
   */
  static async #applyEffects(actor, save, total, passed = false) {
    const applied = [];
    const item = save.itemUuid ? await fromUuid(save.itemUuid).catch(() => null) : null;
    if (!passed && SpellConditions.ownEffectsCount(item)) {
      for (const uuid of save.effects ?? []) {
        const effect = await fromUuid(uuid).catch(() => null);
        if (!effect || effect.system?.applyToSelf) continue;
        if (await SpellConditions.copyEffect(actor, effect, item)) applied.push(effect.name);
      }
    }
    for (const [status, lasts] of SpellConditions.forSave(item, passed)) {
      try {
        if (await SpellConditions.give(actor, item, status, lasts)) applied.push(`${SpellConditions.label(status)} (${SpellConditions.describe(lasts, item)})`);
      } catch (err) {
        AM.log(1, `Condition automation: ${status} from ${item?.name} not put on ${actor.name}:`, err);
      }
    }
    if (applied.length) {
      const ability = game.i18n.localize(CONFIG.A5E?.abilities?.[save.ability] ?? save.ability);
      await this.#note(actor, `${this.#esc(actor.name)} ${passed ? 'succeeds on' : 'fails'} the ${this.#esc(ability)} save (${total} against DC ${save.dc}): ${applied.map(n => this.#esc(n)).join(', ')}.`);
    }
  }

  static async #note(actor, html, flags = null) {
    return ChatMessage.create({
      content: `<p class="am-condition-note">${html}</p>`,
      speaker: ChatMessage.getSpeaker({ actor }),
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      ...(flags ? { flags: { [AM.ID]: flags } } : {})
    });
  }

  /* ── concentration and effects coming and going ──────────── */

  static #actorOf(effect) {
    const parent = effect?.parent;
    if (parent?.documentName === 'Actor') return parent;
    if (parent?.documentName === 'Item' && parent.parent?.documentName === 'Actor') return parent.parent;
    return null;
  }

  /** Incapacitated or dead: concentration ends. */
  static async #onEffectOn(effect, userId) {
    if (!this.on('autoConcentration') || !this.#mine(userId)) return;
    const statuses = [...(effect?.statuses ?? [])];
    if (!statuses.some(s => this.INCAPACITATING.has(s))) return;
    const actor = this.#actorOf(effect);
    if (!actor?.statuses?.has('concentration')) return;
    try {
      await actor.toggleStatusEffect('concentration', { active: false });
      const why = statuses.find(s => this.INCAPACITATING.has(s));
      await this.#note(actor, `${this.#esc(actor.name)} loses concentration: ${this.#esc(game.i18n.localize(CONFIG.A5E?.conditions?.[why] ?? why))}.`);
    } catch (err) {
      AM.log(1, 'Could not end concentration:', err);
    }
  }

  /**
   * Concentration ended: the spell's effects end with it - on every creature
   * it reached, the caster included. a5e gives a concentration its spell as
   * origin, and every effect it transfers the same. Effects only just made are
   * spared: casting the spell again ends the old concentration a moment after
   * the new cast has put its own effects on.
   */
  static async #onEffectOff(effect, userId) {
    if (!effect?.statuses?.has?.('concentration') || !effect.origin) return;
    if (!this.on('autoConcentration') || !this.#mine(userId)) return;
    const origin = effect.origin;
    const cutoff = Date.now() - 1500;
    const actors = new Set(game.actors);
    for (const scene of new Set([game.scenes?.active, canvas?.scene].filter(Boolean))) {
      for (const token of scene.tokens) if (token.actor && !token.actorLink) actors.add(token.actor);
    }
    let ended = 0;
    for (const actor of actors) {
      const gone = actor.effects.filter(e => e.origin === origin && !e.statuses?.has('concentration')
        && (e._stats?.createdTime ?? 0) < cutoff).map(e => e.id);
      if (!gone.length) continue;
      try { await actor.deleteEmbeddedDocuments('ActiveEffect', gone); ended += gone.length; } catch (err) { AM.log(2, `Could not end ${origin} on ${actor.name}:`, err); }
    }
    if (ended) {
      const spell = fromUuidSync(origin);
      const caster = this.#actorOf(effect);
      await this.#note(caster ?? null, `${this.#esc(spell?.name ?? 'The spell')} ends: concentration is over (${ended} effect${ended === 1 ? '' : 's'} removed).`);
    }
  }

  /* ── saves at the end (or start) of a turn ───────────────── */

  /**
   * "At the end of each of its turns, the target can repeat the saving throw,
   * ending the spell on a success": the turn it comes at, and the ability when
   * the sentence names one. Only sentences that end something on a success -
   * Phantasmal Killer's "makes a Wisdom saving throw or takes 4d10" is a new
   * harm each turn, not a way out.
   */
  static repeatSave(html) {
    const text = String(html ?? '').replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, '$1').replace(/\[\[[^\]]*?label="([^"]*)"[^\]]*\]\]/g, '$1')
      .replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
    const sentences = text.split(/(?<=\.)\s+/);
    /* The way out may come in the next sentence: Hideous Laughter's "...the
       target may attempt another saving throw. On a successful save, the spell
       ends." */
    const thenEnds = (i) => /^on a success(?:ful save)?\b[^.]*\b(ends?|ending)\b/i.test(sentences[i + 1] ?? '');
    const result = (sentence, timing) => {
      const named = sentence.match(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/i)?.[1];
      return { timing, ability: named ? this.ABILITIES[named.toLowerCase()] : null };
    };
    for (const [i, sentence] of sentences.entries()) {
      const turn = sentence.match(/\b(?:at the )?(end|start) of each of (?:its|their|your|the (?:target|creature)'?s?|the [a-z]+ creature'?s?) turns?\b/i);
      if (turn) {
        const save = sentence.match(/\bsav(?:ing throw|e)\b/i);
        if (save && (/\b(ending|ends?\b|to end|on a success|returning)/i.test(sentence.slice(save.index)) || thenEnds(i))) {
          return result(sentence, turn[1].toLowerCase());
        }
      }
      /* One turn, and a save made again to be free of it - not a harm that comes
         back each turn:
         - Power Word Stun: "At the end of the target's turn, it makes a
           Constitution saving throw to end the effect."
         - Sticky Situation: "may repeat their saving throw at the beginning of
           their turn and are no longer prone or restrained on a success."
         - Fear: "When the creature ends its turn in a location where it doesn't
           have line of sight to you, the creature can repeat the saving throw,
           ending the spell's effects on it" - offered each turn; the table
           decides whether it may.
         - Irresistible Dance: "On each of its turns, the target can use an
           action to repeat the saving throw". */
      const one = sentence.match(/\b(?:at the )?(end|start|beginning) of (?:its|their|the (?:target|creature)'s) turn\b/i)
        ?? sentence.match(/\b(ends) (?:its|their) turn\b/i)
        ?? sentence.match(/\bon each of (?:its|their) (turns)\b/i);
      if (!one) continue;
      const again = /\b(?:repeat|another|new)\b[^.]{0,20}\bsav(?:ing throw|e)\b/i.test(sentence)
        || /\bmakes? an? [A-Za-z]+ saving throw to end\b/i.test(sentence);
      const out = /\b(ending|to end|on a success|no longer)\b/i.test(sentence) || thenEnds(i);
      if (!again || !out) continue;
      const word = one[1].toLowerCase();
      return result(sentence, word === 'end' || word === 'ends' ? 'end' : 'start');
    }
    return null;
  }

  /** The save an effect's origin asks for, and its DC: from the item's last card. */
  static #saveFor(item) {
    const text = typeof item?.system?.description === 'string' ? item.system.description : '';
    const repeat = this.repeatSave(text);
    if (!repeat) return null;
    let ability = repeat.ability, dc = null;
    for (const message of [...game.messages].reverse()) {
      if (message.type !== 'item' || message.system?.itemId !== item.uuid) continue;
      const prompt = (message.system?.prompts ?? []).find(p => p?.type === 'savingThrow' && (!ability || p.ability === ability));
      if (!prompt) continue;
      ability ??= prompt.ability;
      dc = Number(prompt.dc) || null;
      break;
    }
    if (!ability) {
      const action = [...(item.actions?.values?.() ?? [])].find(a => Object.values(a?.prompts ?? {}).some(p => p?.type === 'savingThrow'));
      ability = Object.values(action?.prompts ?? {}).find(p => p?.type === 'savingThrow')?.ability ?? null;
    }
    return ability ? { ...repeat, ability, dc } : null;
  }

  static async #onTurn(combat, previous, current) {
    if (!this.on('autoSaveEffects') || !game.user.isActiveGM) return;
    /* An elite's second turn is no turn to its conditions (EliteTurns) */
    const real = (at) => { const c = at?.combatantId ? combat.combatants.get(at.combatantId) : null; return c?.flags?.[AM.ID]?.second ? null : c; };
    const ended = real(previous), started = real(current);
    if (ended && ended !== started) await this.#offerSaves(ended.actor, 'end');
    if (started) await this.#offerSaves(started.actor, 'start');
  }

  static async #offerSaves(actor, timing) {
    if (!actor) return;
    for (const effect of actor.effects) {
      // A magic maneuver's mark (Poison) has its own save and its own answer to it - see MagicEffects
      if (effect.disabled || !effect.origin || effect.flags?.[AM.ID]?.magicMark) continue;
      const item = await fromUuid(effect.origin).catch(() => null);
      if (!item || item.documentName !== 'Item') continue;
      // put on by the creature's own item (a spell's effect on its caster): the repeat save is a target's
      if (item.parent === actor || item.parent?.uuid === actor.uuid) continue;
      const save = this.#saveFor(item);
      if (!save || save.timing !== timing) continue;
      const ability = game.i18n.localize(CONFIG.A5E?.abilities?.[save.ability] ?? save.ability);
      const dcText = save.dc ? ` DC ${save.dc}` : '';
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        style: CONST.CHAT_MESSAGE_STYLES.OTHER,
        content: `<div class="am-save-ends"><p>${this.#esc(actor.name)} can try to end <strong>${this.#esc(effect.name)}</strong>`
          + ` (${this.#esc(item.name)}): ${this.#esc(ability)} saving throw${dcText}.</p>`
          + `<button type="button" data-am-save-ends="${effect.uuid}" data-ability="${save.ability}" data-dc="${save.dc ?? ''}">`
          + `<i class="fa-solid fa-dice-d20"></i> ${this.#esc(ability)} save${dcText}</button></div>`
      });
    }
  }

  /* ── rounds on a status ──────────────────────────────────── */

  /** Conditions whose number is a level a5e keeps (fatigue and the like), not rounds. */
  static LEVELLED = new Set(['corruption', 'fatigue', 'exhaustion', 'inebriated', 'strife']);

  /**
   * The rounds a key pressed over a status asks for: 1-9 as typed, 0 for 10
   * (a minute). Null for any other key, a key held down - its repeat would
   * take off the count it just set - one with Ctrl, Alt or Meta (Alt+digit is
   * core's macro page), and one typed into a field.
   */
  static roundsFromKey(ev) {
    if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return null;
    const target = ev.target;
    if (target instanceof Element && (target.isContentEditable || target.closest('input, textarea, select'))) return null;
    if (!/^[0-9]$/.test(ev.key ?? '')) return null;
    return ev.key === '0' ? 10 : Number(ev.key);
  }

  /**
   * Put rounds on a status, or take them off (n empty).
   *
   * A round is the rules' round: from the moment the number is set to the
   * same point of the initiative order a round later - the start of the turn
   * of whoever's turn it was. Stunned for 1 round, set on the fighter's turn,
   * holds through everyone else's turn and ends as the fighter's next one
   * begins. Set outside combat, the count starts with the next combat the
   * actor is in. Nothing counts outside combat.
   *
   * On the actor: flags.a5e-mancer.durations.<status> is the rounds left - the
   * number the token HUD, the effects panel and the sheet show - and
   * durationStart.<status> where the count started, {n, combat, round,
   * combatant, turn}.
   */
  static async setRounds(actor, id, n) {
    if (!actor || !id) return;
    if (!n) return this.clearRounds(actor, [id]);
    await actor.update({
      [`flags.${AM.ID}.durations.${id}`]: n,
      [`flags.${AM.ID}.durationStart.${id}`]: this.#mark(this.#combatOf(actor), n)
    });
    await this.#holdClocks(actor, id);
  }

  /**
   * Take the rounds off these statuses. Deleted by key: a flag object written
   * back without one keeps it, which is why a number never went away before
   * 2.92.0 - not with its status, not with its digit pressed again. An effect
   * whose own duration the number had stopped gets it back.
   */
  static async clearRounds(actor, ids) {
    const flags = actor?.flags?.[AM.ID] ?? {};
    const update = {};
    for (const id of ids) {
      if (flags.durations && id in flags.durations) update[`flags.${AM.ID}.durations.-=${id}`] = null;
      if (flags.durationStart && id in flags.durationStart) update[`flags.${AM.ID}.durationStart.-=${id}`] = null;
    }
    if (Object.keys(update).length) await actor.update(update, { amRounds: true });
    for (const id of ids) await this.#releaseClocks(actor, id);
  }

  /**
   * The rounds a status has left, as its number shows them (asked
   * 2026-10-29: "the number shows the rounds whether it came by itself or we
   * put it there"). The number put on it by hand first; else what is left of
   * the effect that put it on - a spell's invisibility for a minute shows 10,
   * a stun for one turn 1. a5e gives its effects durations, and Foundry
   * counts them down and a5e deletes them at the end (expiryAction
   * 'delete'). An item's own effect (a5e applies 'passive' ones while the
   * item is held) has no start, never counts down, and shows nothing.
   * @returns {{n: number|string, manual: boolean}|null}  n is rounds, or a
   *          time ("10m", "8h") when there are more than 99
   */
  static roundsOf(actor, id) {
    if (!actor || !id || this.LEVELLED.has(id)) return null;
    const set = Number(actor.flags?.[AM.ID]?.durations?.[id]);
    if (set > 0) return { n: set, manual: true };
    // Asked of every status a sheet draws, each read of it: most are not on at all
    if (!actor.statuses?.has?.(id)) return null;
    let best = 0;
    for (const { effect, owned } of ConditionSource.findAll(actor, id)) {
      if (!owned || !effect.start || !effect.active) continue;
      best = Math.max(best, this.#roundsLeft(effect) ?? 0);
    }
    return best > 0 ? { n: this.#shown(best), manual: false } : null;
  }

  /** What is left of one effect that carries no status, as a badge holds it. */
  static effectRounds(effect) {
    if (!effect?.start || !effect.active) return null;
    const left = this.#roundsLeft(effect) ?? 0;
    return left > 0 ? this.#shown(left) : null;
  }

  /**
   * A round is six seconds. a5e leaves Foundry's default, which is no time at
   * all, so the world's clock stood still through a fight, and an effect of "60
   * seconds" - nearly all of a5e's spells' are in seconds - never ran down in
   * combat and never ended: Hold Person read 10 round after round (found
   * 2026-10-31). Foundry moves the clock on by this at each new round, and back
   * when a round is taken back. Left alone if something else has set it.
   */
  static #roundTime() {
    if (this.on('autoStatusRounds') && CONFIG.time && !CONFIG.time.roundTime) CONFIG.time.roundTime = 6;
  }

  /** Rounds left on an effect, from the duration Foundry prepares: rounds, turns or time. */
  static #roundsLeft(effect) {
    /* As of now. Foundry refreshes a duration only at the turn events it runs
       on the active GM's client, or when the world's time moves. */
    const d = effect?.updateDuration?.() ?? effect?.duration ?? {};
    if (!Number.isFinite(d.value)) return this.#roundsOfItem(effect);
    const roundTime = CONFIG.time?.roundTime || 6;
    // rounds in combat, or anything reframed as time out of it
    if (Number.isFinite(d.secondsRemaining)) return Math.ceil(d.secondsRemaining / roundTime);
    if (d.units === 'turns') {
      const turns = Number.isFinite(d.remaining) ? d.remaining : d.value;
      return Math.ceil(turns / Math.max(1, game.combat?.turns?.length ?? 1));
    }
    return Number.isFinite(d.remaining) ? d.remaining : d.value;
  }

  /**
   * An effect with no duration of its own lasts as what made it does: a5e's
   * Bless, Bane, Hex and Black Tentacles state theirs only on the spell's action
   * ("1 minute"). A number to read and nothing more - nothing ends by it, because
   * not all of these end with the spell. For that reason a fall shows none (a
   * creature stays prone until it gets up), nor a level of fatigue or strife.
   */
  static #roundsOfItem(effect) {
    if (!effect?.origin || !Number.isFinite(effect.start?.time)) return null;
    if (effect.statuses?.has?.('prone') || /^(fatigue|strife|exhaustion)$/i.test(effect.name ?? '')) return null;
    const actions = fromUuidSync(effect.origin)?._source?.system?.actions;
    if (!actions) return null;
    const roundTime = CONFIG.time?.roundTime || 6;
    const seconds = { round: roundTime, minute: 60, hour: 3600, day: 86400 };
    const lasting = (action) => seconds[action?.duration?.unit] && Number(action.duration.value) > 0;
    const action = actions[effect.flags?.a5e?.actionId] ?? Object.values(actions).find(lasting);
    if (!lasting(action)) return null;
    const left = Number(action.duration.value) * seconds[action.duration.unit] - (game.time.worldTime - effect.start.time);
    return left > 0 ? Math.ceil(left / roundTime) : null;
  }

  /** A count as its badge holds it: rounds up to 99, then minutes, hours or days. */
  static #shown(rounds) {
    if (rounds <= 99) return rounds;
    const minutes = Math.ceil(rounds * (CONFIG.time?.roundTime || 6) / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.ceil(minutes / 60);
    return hours < 24 ? `${hours}h` : `${Math.ceil(hours / 24)}d`;
  }

  /**
   * A number put on a status that an effect with a duration of its own holds:
   * the number is what counts ("if we put it there, it counts down from what
   * we put"), so the effect's own clock is stopped - else a stun of one turn
   * given 3 would still end after the turn. Kept on the effect, and given
   * back when the number is taken off.
   */
  static async #holdClocks(actor, id) {
    for (const { effect, owned } of ConditionSource.findAll(actor, id)) {
      const d = effect.duration ?? {};
      if (!owned || !Number.isFinite(d.value) || effect.getFlag?.(AM.ID, 'heldDuration')) continue;
      try {
        await effect.update({
          'duration.value': null, 'duration.expiry': null,
          [`flags.${AM.ID}.heldDuration`]: { value: d.value, units: d.units, expiry: d.expiry ?? 'turnStart' }
        });
      } catch (err) { AM.log(2, `Could not stop the clock of ${effect.name}:`, err); }
    }
  }

  static async #releaseClocks(actor, id) {
    for (const { effect, owned } of ConditionSource.findAll(actor, id)) {
      const held = owned ? effect.getFlag?.(AM.ID, 'heldDuration') : null;
      if (!held) continue;
      try {
        await effect.update({
          'duration.value': held.value, 'duration.units': held.units, 'duration.expiry': held.expiry,
          [`flags.${AM.ID}.-=heldDuration`]: null
        });
      } catch (err) { AM.log(2, `Could not give ${effect.name} its clock back:`, err); }
    }
  }

  /** Where a count starts: this point of the combat, or nowhere yet. */
  static #mark(combat, n) {
    if (!combat?.started) return { n, combat: null };
    return { n, combat: combat.id, round: combat.round, combatant: combat.combatant?.id ?? null, turn: combat.turn ?? 0 };
  }

  /** The started combat the actor is in, the active one first. */
  static #combatOf(actor) {
    const fights = (combat) => !!combat?.started
      && combat.combatants.some(c => c.actor && (c.actor === actor || c.actor.uuid === actor.uuid));
    const active = game.combats?.active;
    return fights(active) ? active : (game.combats?.find(fights) ?? null);
  }

  /** Rounds gone since the count started: one each time the order comes back to where it was. */
  static #roundsGone(start, combat) {
    const at = combat.turns.findIndex(t => t.id === start.combatant);
    const where = at >= 0 ? at : (Number(start.turn) || 0);
    return (combat.round - start.round) - ((combat.turn ?? 0) < where ? 1 : 0);
  }

  static #counting = Promise.resolve();

  /** One count at a time: a status ending is taken off and announced once. */
  static #countSoon(combat) {
    this.#counting = this.#counting.then(() => this.#countRounds(combat))
      .catch((err) => AM.log(1, 'Could not count down the rounds:', err));
  }

  /**
   * At every turn of a combat, the rounds left on its combatants' statuses.
   * Worked out from where each count started, so a turn taken back gives the
   * round back. A number whose status has gone is taken off; one from another
   * combat, or set outside any, starts counting here from what it shows.
   */
  static async #countRounds(combat) {
    if (!this.on('autoStatusRounds') || !game.user.isActiveGM || !combat?.started) return;
    const seen = new Set();
    for (const combatant of combat.combatants) {
      const actor = combatant.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      const flags = actor.flags?.[AM.ID] ?? {};
      const left = flags.durations ?? {};
      if (!Object.keys(left).length) continue;
      const starts = flags.durationStart ?? {};
      const update = {}, ended = [], gone = [];
      for (const [id, value] of Object.entries(left)) {
        if (this.LEVELLED.has(id)) continue;
        if (!ConditionSource.find(actor, id)) { gone.push(id); continue; }
        const shown = Number(value);
        if (!Number.isFinite(shown) || shown <= 0) continue;
        const start = starts[id];
        if (!start || start.combat !== combat.id) {
          update[`flags.${AM.ID}.durationStart.${id}`] = this.#mark(combat, shown);
          continue;
        }
        const now = Math.min(Number(start.n), Number(start.n) - this.#roundsGone(start, combat));
        if (now <= 0) ended.push(id);
        else if (now !== shown) update[`flags.${AM.ID}.durations.${id}`] = now;
      }
      try {
        if (Object.keys(update).length) await actor.update(update, { amRounds: true });
        for (const id of ended) await ConditionSource.clear(actor, id);
        if (ended.length || gone.length) await this.clearRounds(actor, [...ended, ...gone]);
        if (ended.length) {
          const names = ended.map(id => this.#esc(game.i18n.localize(CONFIG.statusEffects?.find(s => s.id === id)?.name ?? id)));
          await this.#note(actor, `${names.join(', ')} on ${this.#esc(actor.name)} ${ended.length === 1 ? 'ends' : 'end'}: the rounds are up.`);
        }
      } catch (err) {
        AM.log(1, `Could not count down the rounds on ${actor.name}:`, err);
      }
    }
  }

  /* ── encumbered ──────────────────────────────────────────── */

  static #encumbranceTimers = new Map();

  static #encumbranceSoon(actor, userId) {
    if (!actor || actor.documentName !== 'Actor' || actor.type !== 'character') return;
    if (userId !== game.user.id || !actor.isOwner || !this.on('autoEncumbrance')) return;
    clearTimeout(this.#encumbranceTimers.get(actor.uuid));
    this.#encumbranceTimers.set(actor.uuid, setTimeout(() => {
      this.#encumbranceTimers.delete(actor.uuid);
      this.encumbrance(actor).catch(err => AM.log(2, 'Encumbrance:', err));
    }, 250));
  }

  /** a5e's carrying capacity: the ability (Strength unless set), times size, times 15. */
  static capacity(actor) {
    const ability = actor.getFlag?.('a5e', 'carryCapacityAbility') || 'str';
    const score = Number(actor.system?.abilities?.[ability]?.value) || 0;
    const size = actor.system?.traits?.size || 'med';
    const mult = CONFIG.A5E?.carryCapacityMultiplier?.[size] ?? 1;
    return score * mult * (actor.flags?.a5e?.doubleCarryCapacity ? 2 : 1) * 15;
  }

  /** a5e's inventory weight, as its weight track sums it. */
  static carried(actor) {
    const S = CONFIG.A5E?.EQUIPPED_STATES ?? { EQUIPPED: 2, CARRIED: 1 };
    const items = [...actor.items];
    let total = 0;
    for (const item of items) {
      const containerId = item.system?.containerId;
      if (containerId) continue;   // inside a container, whether or not it is found: a5e counts the container
      if (![S.EQUIPPED, S.CARRIED].includes(item.system?.equippedState)) continue;
      const weight = parseFloat(item.weight ?? item.system?.weight ?? 0) || 0;
      const quantity = item.system?.quantity;
      total += quantity ? weight * quantity : weight;
    }
    const ability = actor.getFlag?.('a5e', 'carryCapacityAbility') ?? 'str';
    const score = Number(actor.system?.abilities?.[ability]?.value) || 0;
    const supply = 2 * Math.abs(Math.min(score - (actor.system?.supply ?? 0), 0));
    let coins = 0;
    try {
      if (actor.flags?.a5e?.trackCurrencyWeight ?? game.settings.get('a5e', 'currencyWeight')) {
        coins = Object.values(actor.system?.currency ?? {}).reduce((n, v) => n + (Number(v) || 0), 0) * 0.02;
      }
    } catch { /* no such setting */ }
    return total + supply + coins;
  }

  static async encumbrance(actor) {
    const status = CONFIG.statusEffects?.find(s => s.id === 'encumbered');
    if (!status) return;
    const over = this.carried(actor) > this.capacity(actor);
    const current = status._id ? actor.effects.get(status._id) : actor.effects.find(e => e.statuses?.has('encumbered'));
    if (over && !actor.statuses?.has('encumbered')) {
      await actor.toggleStatusEffect('encumbered', { active: true, updates: { [`flags.${AM.ID}.auto`]: true } });
    } else if (!over && current?.getFlag?.(AM.ID, 'auto')) {
      await current.delete();
    }
  }
}
