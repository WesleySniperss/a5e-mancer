import { AM } from '../am.js';
import { Elite } from './elite.js';

/**
 * How hard a creature strikes: its main attack, read off its sheet. An elite's
 * abilities are dealt in it (eliteDeeds.js: "half the damage" is half of one such
 * hit), so they fit a goblin as well as a dragon and need no figures of their
 * own. 965 of the book's 997 monsters roll an attack; the rest are reckoned by
 * their challenge rating.
 */
export class EliteBlow {

  static average(formula, data) {
    try {
      const at = (how) => new Roll(String(formula), data).evaluateSync({ ...how, strict: false }).total;
      return (at({ minimize: true }) + at({ maximize: true })) / 2;
    } catch { return 0; }
  }

  /** The rolled attack that hurts the most: { item, action: its id, rolls: [{type, formula, n}], average, ranged, spell, range } */
  static mainAttack(actor) {
    let best = null;
    for (const item of actor?.items ?? []) {
      if (item.flags?.[AM.ID]?.[Elite.ITEM]) continue;
      if (!['object', 'feature'].includes(item.type) && !(item.type === 'spell' && !item.system.level)) continue;
      /* A hero has more weapons with them than in hand */
      if (item.type === 'object' && actor.type === 'character' && item.system.equippedState !== (CONFIG.A5E?.EQUIPPED_STATES?.EQUIPPED ?? 2)) continue;
      const data = actor.getRollData(item);
      for (const [id, action] of item.actions?.entries?.() ?? []) {
        const all = Object.values(action.rolls ?? {}), attack = all.find(r => r?.type === 'attack');
        if (!attack) continue;
        const damage = all.filter(r => r?.type === 'damage' && r.formula);
        const usual = damage.filter(r => r.default !== false);
        /* One roll of each type: two of the same are a weapon held in one hand and in two */
        const rolls = new Map();
        for (const roll of usual.length ? usual : damage) {
          const n = this.average(roll.formula, data);
          if (n > (rolls.get(roll.damageType)?.n ?? 0)) rolls.set(roll.damageType, { type: roll.damageType || 'bludgeoning', formula: roll.formula, n });
        }
        const average = [...rolls.values()].reduce((s, r) => s + r.n, 0);
        if (!(average > (best?.average ?? 0))) continue;
        const how = attack.attackType ?? '';
        best = { item, action: id, rolls: [...rolls.values()], average, ranged: /^ranged/i.test(how), spell: item.type === 'spell' || /spell/i.test(how), range: this.range(action) };
      }
    }
    return best;
  }

  /** Its main attack at a creature, in a5e's own dialog, for whoever presses */
  static async attack(actor, token) {
    const main = this.mainAttack(actor);
    if (!main) { ui.notifications.warn(game.i18n.format('am.elite.no-attack', { name: actor.token?.name ?? actor.name })); return; }
    if (globalThis.canvas?.scene === token.parent) canvas.tokens.setTargets([token.id]);
    await main.item.activate(main.action);
  }

  /** One hit of it, ready to be rolled: [{ type, formula }] */
  static hit(actor) {
    const main = this.mainAttack(actor);
    if (main) return main.rolls.map(r => ({ type: r.type, formula: this.#settle(actor, main.item, r.formula) }));
    return [{ type: 'bludgeoning', formula: `1d8 + ${Math.max(1, Math.round(2 * (Number(actor?.system?.details?.cr) || 0)))}` }];
  }

  /** @mod and the like mean something only on the attack they came from: there they become numbers */
  static #settle(actor, item, formula) {
    const own = actor.getRollData(item), bare = actor.getRollData();
    return String(formula).replace(/@([a-z0-9_.]+)/gi, (all, path) => {
      const mine = foundry.utils.getProperty(own, path), plain = foundry.utils.getProperty(bare, path);
      return plain !== undefined && plain === mine ? all : String(Number(mine) || 0);
    });
  }

  /** What saves against its abilities have to beat */
  static dc(actor) {
    const data = actor.getRollData(), main = this.mainAttack(actor), own = Number(main?.spell ? data.spellDC : data.maneuverDC) || 0;
    return own || 8 + (Number(data.prof) || 2) + Math.max(0, ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => Number(data[k]?.mod) || 0));
  }

  static #RAW = new Set(['fire', 'cold', 'lightning', 'acid', 'poison', 'thunder', 'necrotic', 'radiant', 'psychic', 'force']);
  static #NAMED = [['lightning', /\bair\b|storm|wind|thunder|lightning|blue|bronze|spark|cloud/i], ['cold', /water|\bice\b|frost|snow|winter|white|silver|wave|\bsea\b/i], ['acid', /black|copper|acid|ooze/i], ['poison', /green|poison/i], ['fire', /fire|flame|magma|lava|\bred\b|gold|brass|ember|ash\b/i]];

  /** The element a creature breathes or is made of */
  static element(actor) {
    const types = (items) => items.flatMap(i => Object.values(i.system.actions ?? {})).flatMap(a => Object.values(a?.rolls ?? {}))
      .filter(r => r?.type === 'damage' && this.#RAW.has(r.damageType)).map(r => r.damageType);
    const items = [...(actor?.items ?? [])], main = this.mainAttack(actor);
    return types(items.filter(i => /breath/i.test(i.name)))[0] ?? (main ? types([main.item])[0] : null) ?? this.#NAMED.find(([, name]) => name.test(actor.name))?.[0] ?? types(items.filter(i => i.type === 'feature'))[0]
      ?? [...(actor?.system?.traits?.damageImmunities ?? [])].find(t => this.#RAW.has(t) && t !== 'poison') ?? 'fire';
  }

  /** The farthest an action reaches, in feet */
  static range(action) {
    const values = CONFIG.A5E?.rangeValues ?? {};
    return Math.max(0, ...Object.values(action?.ranges ?? {}).map(r => Number(values[r?.range]) || Number(String(r?.range ?? '').match(/\d+/)?.[0]) || 0));
  }

  static speed(actor) {
    const m = actor?.system?.attributes?.movement ?? {};
    return Math.max(0, ...['walk', 'fly', 'climb', 'swim', 'burrow'].map(k => Number(m[k]?.distance) || 0)) || 30;
  }

  static flies(actor) {
    return (Number(actor?.system?.attributes?.movement?.fly?.distance) || 0) > 0;
  }
}
