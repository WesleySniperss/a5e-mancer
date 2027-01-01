import { AM } from '../am.js';
import { KINDS, kindOf } from '../data/eliteKinds.js';
import { FallBack } from './fallBack.js';

/**
 * The skull at the top of a monster's sheet makes it an elite, and back
 * (asked 2026-12-28: "pressing it should turn any enemy into an elite one").
 *
 * a5e's button writes system.details.elite and leaves the figures as they were:
 * only the XP doubles. Here the mark brings the book's Elite template with it
 * (a5e.tools/rules/templates; the book's own pairs agree: Ogre 59 hit points,
 * Cave Ogre 119, both CR 2):
 *   - twice the hit points, the wounds in proportion. One that had less than
 *     half left gets half of its hit points back on top of that (asked
 *     2026-12-29), be it down already: an enemy that rises as an elite in the
 *     middle of the fight;
 *   - three abilities of its kind, on its sheet like any other of its features
 *     (EliteItems), and a second turn in the round to use one of them on
 *     (EliteTurns, EliteActs; asked 2026-12-30). A legendary creature has them as
 *     legendary actions instead. Or, if the GM would rather, what the book gives
 *     an elite in place of the second turn: half as much damage again, or twice
 *     the damage once bloodied. One of these and not two, as in the book;
 *   - Elite Recovery, from a5e's own compendium.
 * It hangs on the mark and not on a button, so it is the same from a5e's sheet,
 * from ours and for one token on the map. Pressed again, everything is as it
 * was: what was changed is kept in the actor's flag `elite`.
 *
 * A monster that is elite in the book comes with the mark and is not doubled:
 * only turning it on here does that. Turned off, it is remembered as the
 * book's (`book`), so that turned on again it is not doubled then either. It
 * goes for somebody and has its three abilities like any other, to use in place
 * of its attacks: its strength is in its figures already, and a second turn is
 * the GM's to give.
 *
 * The damage is worked out as the dice are rolled, on a5e's own damage roll, so
 * no formula on the monster is rewritten and every way of attacking has it.
 */
const RECOVERY = 'Compendium.a5e.a5e-monster-features.Item.gqo01o1Q2qLjNc7U';
const HP = 'system.attributes.hp';

export class Elite {

  static FLAG = 'elite';
  static ITEM = 'eliteItem';
  /** Whom one may go for (EliteTemper) */
  static WHO = ['last', 'most', 'alone', 'moved'];
  /** Marks the roll data of an elite: how many times its damage */
  static TIMES = 'amElite';

  static get on() {
    try { return game.settings.get(AM.ID, 'eliteRule') !== false; } catch { return true; }
  }

  /** What this module keeps on an elite: { hp, healed, kind, who, strike: how it fights (EliteTurns.way), answer, look, book, given: whether its abilities were put on its sheet }; null for a creature it has nothing to do with, and for all of them with the rule off. `hp` is there when it was made elite here */
  static of(actor) {
    const kept = actor?.system?.details?.elite && actor.flags?.[AM.ID]?.[this.FLAG];
    return kept && this.on ? kept : null;
  }

  static install() {
    Hooks.on('preUpdateActor', (actor, changes) => {
      try { this.#before(actor, changes); } catch (err) { AM.log(1, `Elite: ${actor?.name} was not changed with its mark:`, err); }
    });
    Hooks.on('updateActor', (actor, changes, options, userId) => {
      if (actor.type !== 'npc' || typeof changes.system?.details?.elite !== 'boolean' || 'items' in changes) return;
      if (userId !== game.user.id) return void this.#carried.delete(actor);
      /* One press after another: on a double click the second finds what the first was still giving, and takes it */
      const elite = changes.system.details.elite, kept = actor.flags?.[AM.ID]?.[this.FLAG];
      if (!this.#carried.has(actor)) this.#carried.set(actor, !elite && !kept?.book);
      FallBack.inTurn(actor, () => this.#after(actor, elite, kept)).catch(err => {
        AM.log(1, `Elite: ${actor.name}:`, err);
        ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
      });
    });
    Hooks.on('createToken', (token, options, userId) => {
      if (userId === game.user.id && !token.actorLink && this.of(token.actor)?.hp) this.#fresh.set(token.uuid, Date.now());
    });
    this.#wrapDamage();
  }

  /** The skull, for our own sheet and for macros (a5eMancer.elite) */
  static toggle(actor) {
    return actor?.type === 'npc' ? actor.update({ 'system.details.elite': !actor._source.system.details.elite }) : null;
  }

  /* ── the figures ─────────────────────────────────────────── */

  static #fresh = new Map();   // tokens just made, whose hit points a5e is about to roll

  static #before(actor, changes) {
    if (actor?.type !== 'npc' || 'items' in changes) return; // a whole actor at once: an import, a token's copy thrown away
    const get = (path) => foundry.utils.getProperty(changes, path);
    const to = get('system.details.elite'), is = !!actor._source.system.details?.elite;
    if (typeof to === 'boolean' && to !== is) {
      /* With the rule off nobody is made elite here any more, but whoever was gets everything back */
      if (!game.user.isGM || (to && !this.on)) return;
      this.#merge(changes, to ? this.#raise(actor, changes) : this.#lower(actor, changes));
      return;
    }
    /* a5e rolls a new token's hit points (its setting) from the ordinary creature's hit dice */
    const at = actor.isToken ? this.#fresh.get(actor.token.uuid) : null;
    if (!at) return;
    const max = get(`${HP}.baseMax`);
    if (max === undefined) return;
    this.#fresh.delete(actor.token.uuid);
    if (Date.now() - at > 20000 || max !== get(`${HP}.value`)) return;
    this.#merge(changes, { [`${HP}.baseMax`]: 2 * max, [`${HP}.value`]: 2 * max, [`flags.${AM.ID}.${this.FLAG}.hp`]: { base: max, set: 2 * max } });
  }

  static #merge(changes, more) {
    if (more) foundry.utils.mergeObject(changes, foundry.utils.expandObject(more));
  }

  /** The hit points as they are being written: base maximum, what is left, and what bonuses add on top */
  static #points(actor, changes) {
    const read = (key) => Number(foundry.utils.getProperty(changes, `${HP}.${key}`) ?? foundry.utils.getProperty(actor._source, `${HP}.${key}`)) || 0;
    const { max = 0, baseMax = 0 } = actor.system.attributes.hp;
    return { base: read('baseMax'), value: read('value'), extra: max - baseMax };
  }

  static #raise(actor, changes) {
    const flag = `flags.${AM.ID}.${this.FLAG}`, { base, value, extra } = this.#points(actor, changes), whole = base + extra, hurt = value < whole / 2;
    if (actor.flags?.[AM.ID]?.[this.FLAG]?.book) {
      const now = value + Math.floor(whole / 2);
      return { [`${flag}.given`]: true, ...(hurt ? { [`${HP}.value`]: now, [`${flag}.healed`]: { was: value, now } } : {}) };
    }
    const set = 2 * base + extra; // twice the whole, and the bonuses come on top once more
    const now = 2 * value + (hurt ? whole : 0); // half of what it can have now is all it could have before
    return {
      [`${HP}.baseMax`]: set, [`${HP}.value`]: now,
      /* Written with the mark itself, so that nobody else begins to give it the same */
      [flag]: { hp: { base, set }, ...(hurt ? { healed: { was: value, now } } : {}), answer: false, given: true, ...this.propose(actor) }
    };
  }

  static #lower(actor, changes) {
    const flag = `flags.${AM.ID}.${this.FLAG}`, was = actor.flags?.[AM.ID]?.[this.FLAG], { base: now, value, extra } = this.#points(actor, changes);
    /* Healed as it turned and not touched since: it gets back what it had */
    const had = was?.healed && value === was.healed.now ? was.healed.was : null;
    if (!was?.hp) return { [`${flag}.book`]: true, [`${flag}.given`]: false, ...(was?.healed ? { [`${flag}.healed`]: null } : {}), ...(had === null ? {} : { [`${HP}.value`]: had }) };
    const base = now === was.hp.set ? was.hp.base : Math.max(1, Math.round(now / 2)); // set anew by hand meanwhile
    const left = Math.round(value * (base + extra) / Math.max(1, now + extra));
    /* null and not "-=": a token's copy cannot leave out what its actor has */
    return { [flag]: null, [`${HP}.baseMax`]: base, [`${HP}.value`]: had ?? (value > 0 ? Math.max(1, left) : value) };
  }

  /** What a creature just made elite starts with, by its kind. A legendary one has turns of its own to use its abilities on, one of the book its figures instead of a second turn */
  static propose(actor, book = false) {
    const kind = kindOf(actor);
    return { kind, who: KINDS[kind].who, strike: this.legendary(actor) ? 'legendary' : book ? '' : 'acts' };
  }

  /** Does it act out of turn already, by legendary actions of its own? */
  static legendary(actor) {
    return actor.items.some(i => !i.flags?.[AM.ID]?.[this.ITEM] && Object.values(i._source.system?.actions ?? {}).some(a => a?.activation?.type === 'legendaryAction'));
  }

  /** (actor) => Promise: puts on its sheet what an elite has there; filled in by EliteItems */
  static give = null;

  /* ── what goes with them ─────────────────────────────────── */

  /** `kept`: what was kept on it at the press. By now it may have been pressed again, and what follows from that waits for its turn */
  static async #after(actor, elite, kept) {
    if (!game.user.isGM || (elite && !this.on) || !!actor.system.details?.elite !== elite) return;
    if (elite && kept?.healed?.was <= 0) await this.#stand(actor);
    if (elite && !kept?.hp) await this.adopt(actor);
    if (elite) await this.give?.(actor);
    else await this.takeItems(actor);
    if (!elite && kept?.book) {
      /* Ordinary in the book, and marked before the mark did anything: the next press doubles it like any other */
      const from = actor._stats?.compendiumSource, printed = from ? await fromUuid(from).catch(() => null) : null;
      if (printed?.system?.details?.elite === false) await actor.update({ [`flags.${AM.ID}.${this.FLAG}`]: null });
    }
    if (!actor.isToken && !actor.pack && this.#carried.get(actor) !== elite) {
      await this.#tokens(actor, elite, kept);
      this.#carried.set(actor, elite);
    }
  }

  /** It was down, and is not: a5e takes its own mark of that off, the encounter's is taken off here */
  static async #stand(actor) {
    const down = CONFIG.specialStatusEffects?.DEFEATED;
    for (let i = 0; i < 10 && actor.statuses.has(down); i++) await new Promise(r => setTimeout(r, 250));
    if (actor.statuses.has(down)) await actor.toggleStatusEffect(down, { active: false });
    for (const combat of game.combats) for (const c of combat.getCombatantsByActor(actor)) if (c.defeated) await c.update({ defeated: false });
  }

  /** An elite of the book has nothing of its own changed: only whom it goes for is chosen. Once: after that it is the GM's */
  static async adopt(actor) {
    if (!this.on || !game.user.isGM || !actor?.system?.details?.elite || actor.flags?.[AM.ID]?.[this.FLAG]?.who !== undefined) return;
    await actor.update({ [`flags.${AM.ID}.${this.FLAG}`]: { book: true, answer: false, given: true, ...this.propose(actor, true) } });
  }

  /** Items this module gave the creature as an elite */
  static async takeItems(actor, which = () => true) {
    const ids = actor.items.filter(i => i.flags?.[AM.ID]?.[this.ITEM] && which(i)).map(i => i.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('Item', ids);
  }

  /** Up to 2.99.17 an elite had a blow made for it, which its three abilities have replaced */
  static takeBlow(actor) {
    return this.takeItems(actor, i => ['sweep', 'leap', 'share'].includes(i.flags[AM.ID][this.ITEM]));
  }

  /** Elite Recovery for one made elite here, unless it has that */
  static async recovery(actor) {
    if (!this.of(actor)?.hp || actor.items.some(i => /^elite recovery\b/i.test(i.name))) return null;
    const own = (await fromUuid(RECOVERY).catch(() => null))?.toObject() ?? { name: 'Elite Recovery', type: 'feature', img: 'icons/magic/fire/flame-burning-fist-strike.webp', system: {} };
    delete own._id;
    const id = foundry.utils.randomID();
    foundry.utils.mergeObject(own, { system: {
      description: `<p>${game.i18n.localize('am.elite.recovery')}</p>`,
      /* a5e's entry says only while bloodied; the template has no such limit */
      requiresBloodied: false, favorite: true, uses: { value: 0, max: '', per: '' },
      actions: { [id]: { name: own.name, img: own.img, activation: { type: 'bonusAction', cost: 1 }, target: { type: 'self' }, ranges: { [foundry.utils.randomID()]: { range: 'self' } } } }
    }, flags: { [AM.ID]: { [this.ITEM]: 'recovery' } } });
    return own;
  }

  /**
   * The creature's tokens on the maps follow it by themselves, but for what
   * they have of their own: hit points a5e rolled for one, or wounds. Those that
   * have fallen stay down, else a whole field of them would rise at one press. A
   * token whose skull was pressed itself goes its own way, and keeps the abilities
   * it has, or has not, whatever its monster was given.
   */
  static async #tokens(actor, elite, kept) {
    for (const token of actor.getDependentTokens?.({ linked: false }) ?? []) {
      /* One taken off the map meanwhile does not keep the rest from it */
      try { await this.#carry(token, elite, kept); } catch (err) { AM.log(1, `Elite: ${token.name} did not follow its monster:`, err); }
    }
  }

  static #carried = new WeakMap(); // a sidebar's monster => whether its tokens are an elite's by now: pressed twice in a hurry it may have turned back before they were reached

  /** Of what a token whose skull was pressed itself has from its monster, only that stays which it has not of its own */
  static async #settle(actor) {
    const what = (i) => `${i.flags[AM.ID][this.ITEM]}|${i.flags[AM.ID].deed ?? ''}`, own = new Set((actor.token._source.delta?.items ?? []).map(i => i._id));
    const all = actor.items.filter(i => i.flags?.[AM.ID]?.[this.ITEM]), mine = new Set(all.filter(i => own.has(i.id)).map(what));
    const ids = all.filter(i => !own.has(i.id) && (!actor.system.details.elite || mine.has(what(i)))).map(i => i.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('Item', ids);
  }

  static async #carry(token, elite, kept) {
    const has = (key) => typeof hp[key] === 'number', own = token._source.delta?.system, hp = own?.attributes?.hp ?? {}, copy = token.actor;
    if (copy && typeof own?.details?.elite === 'boolean') return this.#settle(copy);
    /* The figures of one of the book are not touched, its tokens' neither */
    if (!copy || (elite ? !kept?.hp : kept?.book) || (!has('value') && !has('baseMax'))) return;
    const flag = `flags.${AM.ID}.${this.FLAG}`, mine = token._source.delta.flags?.[AM.ID]?.[this.FLAG], changes = {};
    if (elite) {
      const all = copy.system.attributes.hp, whole = (has('baseMax') ? hp.baseMax : kept.hp.base) + all.max - all.baseMax;
      if (has('baseMax')) { changes[`${HP}.baseMax`] = 2 * hp.baseMax; changes[`${flag}.hp`] = { base: hp.baseMax, set: 2 * hp.baseMax }; }
      if (has('value')) {
        const hurt = hp.value > 0 && hp.value < whole / 2, now = 2 * hp.value + (hurt ? whole : 0);
        changes[`${HP}.value`] = now;
        if (hurt) changes[`${flag}.healed`] = { was: hp.value, now };
      }
    } else {
      const was = mine?.hp, healed = mine?.healed, Gone = foundry.data?.operators?.ForcedDeletion;
      if (has('baseMax')) changes[`${HP}.baseMax`] = was && was.set === hp.baseMax ? was.base : Math.max(1, Math.round(hp.baseMax / 2));
      if (has('value')) changes[`${HP}.value`] = healed && healed.now === hp.value ? healed.was : hp.value > 0 ? Math.max(1, Math.round(hp.value / 2)) : hp.value;
      /* Its own part goes for good, and it has its monster's again: a null here would hide the temper from it the next time */
      if (mine !== undefined) changes[Gone ? flag : `flags.${AM.ID}.-=${this.FLAG}`] = Gone ? new Gone() : null;
    }
    await copy.update(changes);
  }

  /* ── the damage ──────────────────────────────────────────── */

  static bloodied(actor) {
    const hp = actor?.system?.attributes?.hp;
    return !!hp && hp.value <= hp.max / 2;
  }

  /** How many times its damage this creature deals now. The book's elites have theirs in their figures */
  static times(actor) {
    const elite = this.of(actor);
    if (!elite?.hp) return 1;
    return elite.strike === 'half' ? 1.5 : elite.strike === 'double' && this.bloodied(actor) ? 2 : 1;
  }

  static #wrapDamage() {
    const actor = CONFIG.Actor?.documentClass?.prototype, roll = CONFIG.Dice?.DamageRoll?.prototype;
    if (!actor?.getRollData || !roll?.evaluate || roll.evaluate.amElite) {
      if (!roll?.evaluate) AM.log(1, 'Elite: a5e has no damage roll of its own any more, an elite rolls ordinary damage');
      return;
    }
    const data = actor.getRollData;
    actor.getRollData = function (...args) {
      const out = data.apply(this, args);
      if (this.type === 'npc' && out && typeof out === 'object') {
        const n = Elite.times(this);
        if (n !== 1) Object.defineProperty(out, Elite.TIMES, { value: n, configurable: true });
      }
      return out;
    };
    const evaluate = roll.evaluate, evaluateSync = roll.evaluateSync;
    roll.evaluate = async function (...args) {
      const out = await evaluate.apply(this, args);
      Elite.#more(this);
      return out;
    };
    roll.evaluate.amElite = true;
    if (evaluateSync) roll.evaluateSync = function (...args) {
      const out = evaluateSync.apply(this, args);
      Elite.#more(this);
      return out;
    };
  }

  /** What being elite adds, as one more term of the roll: seen in its formula, and in the total whoever reads it */
  static #more(roll) {
    const times = roll.data?.[this.TIMES], total = Number(roll._total);
    if (!(times > 0) || times === 1 || !roll._evaluated || roll.options[this.TIMES]) return;
    const n = Math.floor(total * times) - total;
    if (!(n > 0)) return;
    const { OperatorTerm, NumericTerm } = foundry.dice.terms;
    const terms = [new OperatorTerm({ operator: '+' }), new NumericTerm({ number: n, options: { flavor: game.i18n.localize('am.npc.elite') } })];
    for (const term of terms) term._evaluated = true;
    roll.terms.push(...terms);
    roll.options[this.TIMES] = times;
    roll._total = total + n;
    roll.resetFormula();
  }
}
