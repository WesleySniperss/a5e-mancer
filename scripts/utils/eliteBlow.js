import { AM } from '../am.js';
import { Elite } from './elite.js';

/**
 * What an elite strikes with besides its ordinary attacks.
 *
 * The book's elites have an attack of their own once bloodied, and it is as a
 * rule the main attack dealt to everyone in an area: an Ogre has a greatclub,
 * the Cave Ogre a Greatclub Sweep of the same dice. So one can be made for any
 * creature that rolls an attack (965 of the book's 997):
 *   - sweep: a cone out of the creature;
 *   - leap: it lands on the hero, everyone within 10 feet is under it;
 *   - share: too much for one to bear. Twice the dice, split among everybody
 *     within 10 feet of the hero. The one blow to stand together for.
 * Or it strikes with an ability it has already, with that ability's own limits.
 *
 * `strike` on the elite says which: 'half' and 'double' are damage and no blow
 * (Elite), one of KINDS a blow made here, anything else the id of its own item.
 */
export class EliteBlow {

  static KINDS = ['sweep', 'leap', 'share'];
  static ICONS = {
    sweep: 'icons/skills/melee/strike-slashes-red.webp',
    leap: 'icons/creatures/abilities/cougar-pounce-stalk-black.webp',
    share: 'icons/magic/earth/projectile-boulder-debris.webp'
  };
  static CONE = { tiny: 10, sm: 15, med: 15, lg: 20, huge: 30, grg: 40, titan: 60 };
  static BURST = 10;
  /** Wider than this is a storm over the whole field, not a blow at somebody */
  static WIDEST = 120;

  /** Whom a creature goes for by what it is, until the GM says otherwise */
  static GOES = {
    beast: 'last', monstrosity: 'last', giant: 'last',
    dragon: 'most', fiend: 'most', aberration: 'most', humanoid: 'most', celestial: 'most',
    fey: 'alone', undead: 'alone',
    construct: 'moved', ooze: 'moved', plant: 'moved', elemental: 'moved'
  };
  static #LEAPS = new Set(['beast', 'monstrosity', 'fiend', 'undead', 'fey', 'aberration']);

  static install() {
    Elite.propose = (actor, book) => this.propose(actor, book);
    Elite.shares = (actor, item) => this.#shares(actor, item);
    Elite.blow = (actor) => this.#wanted(actor);
  }

  /** What a creature just made elite gets, by what it is and how it fights. One of the book strikes with the worst of what it has over an area, its spells left to the GM */
  static propose(actor, book = false) {
    const types = [...(actor.system.details?.creatureTypes ?? [])].map(t => String(t).toLowerCase());
    const who = this.GOES[types.find(t => this.GOES[t])] ?? 'last';
    if (book) {
      const own = this.own(actor).filter(b => b.item.type !== 'spell').map(b => ({ id: b.item.id, n: this.#hurts(actor, b) }));
      return { who, strike: own.reduce((a, b) => b.n > (a?.n ?? 0) ? b : a, null)?.id ?? '' };
    }
    const main = this.mainAttack(actor);
    return { who, strike: !main ? 'half' : main.ranged ? 'share' : types.some(t => this.#LEAPS.has(t)) ? 'leap' : 'sweep' };
  }

  static #hurts(actor, blow) {
    const data = actor.getRollData(blow.item);
    return Object.values(blow.action.rolls ?? {}).filter(r => r?.type === 'damage' && r.formula).reduce((n, r) => n + this.average(r.formula, data), 0);
  }

  /* ── the main attack ─────────────────────────────────────── */

  static average(formula, data) {
    try {
      const at = (how) => new Roll(String(formula), data).evaluateSync({ ...how, strict: false }).total;
      return (at({ minimize: true }) + at({ maximize: true })) / 2;
    } catch { return 0; }
  }

  /** The rolled attack that hurts the most: { item, rolls: [{type, formula, n}], average, ranged, spell, range } */
  static mainAttack(actor) {
    let best = null;
    for (const item of actor?.items ?? []) {
      if (item.flags?.[AM.ID]?.[Elite.ITEM]) continue;
      if (!['object', 'feature'].includes(item.type) && !(item.type === 'spell' && !item.system.level)) continue;
      const data = actor.getRollData(item);
      for (const [, action] of item.actions?.entries?.() ?? []) {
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
        best = { item, rolls: [...rolls.values()], average, ranged: /^ranged/i.test(how), spell: item.type === 'spell' || /spell/i.test(how), range: this.range(action) };
      }
    }
    return best;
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

  /* ── the blow it has now ─────────────────────────────────── */

  /** An action's area as the map needs it; null when there is none to speak of */
  static area(action) {
    const a = action?.area, n = (v, spare = 0) => Number.parseInt(v, 10) || spare;
    if (!a?.shape || a.shape === 'none') return null;
    const own = Object.values(action.ranges ?? {}).some(r => r?.range === 'self');
    const area = a.shape === 'cone' ? { shape: 'cone', feet: n(a.length) }
      : a.shape === 'line' ? { shape: 'line', feet: n(a.length), width: n(a.width, 5) }
        : a.shape === 'emanation' ? { shape: 'around', feet: n(a.radius) }
          : ['sphere', 'circle', 'cylinder'].includes(a.shape) ? { shape: own ? 'around' : 'burst', feet: n(a.radius) }
            : ['cube', 'square'].includes(a.shape) ? { shape: 'square', feet: n(a.width) } : null;
    return area?.feet > 0 && area.feet <= this.WIDEST ? area : null;
  }

  static #read(item, kind = '') {
    for (const [actionId, action] of item?.actions?.entries?.() ?? []) {
      const rolls = Object.values(action.rolls ?? {}), area = this.area(action);
      if (!area || !rolls.some(r => r?.type === 'damage') || rolls.some(r => r?.type === 'attack')) continue;
      const actor = item.parent;
      const reach = kind === 'leap' ? this.speed(actor) : ['burst', 'square'].includes(area.shape) ? this.range(action) || 60 : 0;
      return { item, actionId, action, area, kind, reach };
    }
    return null;
  }

  /** Abilities of its own that lie over an area and hurt: what a blow can be chosen from */
  static own(actor) {
    return (actor?.items ?? []).filter(i => ['feature', 'object', 'spell'].includes(i.type) && !i.flags?.[AM.ID]?.[Elite.ITEM])
      .map(i => this.#read(i)).filter(Boolean)
      .sort((a, b) => (a.item.type === 'spell') - (b.item.type === 'spell') || a.item.name.localeCompare(b.item.name));
  }

  static of(actor) {
    const strike = Elite.of(actor)?.strike;
    if (!strike || strike === 'half' || strike === 'double') return null;
    return this.KINDS.includes(strike) ? this.#read(this.made(actor, strike), strike) : this.#read(actor.items.get(strike));
  }

  static made(actor, kind) {
    return actor?.items?.find(i => i.flags?.[AM.ID]?.[Elite.ITEM] === kind) ?? null;
  }

  /** The blow, if it could be dealt this turn: bloodied when it has to be, and not spent */
  static ready(actor) {
    const blow = this.of(actor);
    if (!blow) return null;
    if (blow.item.system.requiresBloodied && Elite.of(actor).from !== 'start' && !Elite.bloodied(actor)) return null;
    const spent = (uses) => !!uses?.per && String(uses.max ?? '') !== '' && !(Number(uses.value) > 0);
    return spent(blow.item.system.uses) || spent(blow.action.uses) ? null : blow;
  }

  /** In words: "13 (2d8 + 4) bludgeoning, DC 14 Dexterity" */
  static figures(actor, blow) {
    if (!blow) return '';
    const data = actor.getRollData(blow.item), types = CONFIG.A5E?.damageTypes ?? {};
    const damage = Object.values(blow.action.rolls ?? {}).filter(r => r?.type === 'damage' && r.formula).map(r => {
      const plain = String(r.formula).replace(/@([a-z0-9_.]+)/gi, (all, path) => foundry.utils.getProperty(data, path) ?? 0).replace(/\s*\+\s*/g, ' + ');
      return `${Math.floor(this.average(r.formula, data))} (${plain}) ${game.i18n.localize(types[r.damageType] ?? r.damageType ?? '').toLowerCase()}`.trim();
    });
    const save = Object.values(blow.action.prompts ?? {}).find(p => p?.type === 'savingThrow');
    const dc = save ? this.#dc(actor, save.saveDC, data) : 0;
    const out = [damage.join(', ')];
    if (save) out.push(`${dc ? `DC ${dc} ` : ''}${game.i18n.localize(CONFIG.A5E?.abilities?.[save.ability] ?? save.ability ?? '')}`);
    return out.filter(Boolean).join(', ');
  }

  static #dc(actor, saveDC, data) {
    const type = saveDC?.type ?? 'custom';
    if (type === 'custom') return Math.floor(this.average(saveDC?.bonus || '0', data));
    if (type === 'maneuver') return Number(data.maneuverDC) || 0;
    if (type === 'spellcasting') return Number(data.spellDC) || 0;
    return 8 + (Number(data.prof) || 0) + (Number(data[type]?.mod) || 0);
  }

  /* ── making one ──────────────────────────────────────────── */

  static #wanted(actor) {
    const { strike, from } = Elite.of(actor) ?? {}, main = this.KINDS.includes(strike) && !this.made(actor, strike) ? this.mainAttack(actor) : null;
    return main ? this.#data(actor, strike, main, from) : null;
  }

  /** A blow of this kind on the creature, and no other of ours; null when it has no attack to make one of */
  static async give(actor, kind, { from = 'bloodied' } = {}) {
    await Elite.takeItems(actor, i => this.KINDS.includes(i.flags[AM.ID][Elite.ITEM]) && i.flags[AM.ID][Elite.ITEM] !== kind);
    if (!this.KINDS.includes(kind)) return null;
    const there = this.made(actor, kind);
    if (there) return there;
    const main = this.mainAttack(actor);
    if (!main) return null;
    const [item] = await actor.createEmbeddedDocuments('Item', [this.#data(actor, kind, main, from)]);
    return item ?? null;
  }

  /** @mod and the like mean something only on the attack they came from: there they become numbers */
  static #settle(actor, item, formula) {
    const own = actor.getRollData(item), bare = actor.getRollData();
    return String(formula).replace(/@([a-z0-9_.]+)/gi, (all, path) => {
      const mine = foundry.utils.getProperty(own, path), plain = foundry.utils.getProperty(bare, path);
      return plain !== undefined && plain === mine ? all : String(Number(mine) || 0);
    });
  }

  static #data(actor, kind, main, from) {
    const say = (key, data) => data ? game.i18n.format(`am.elite.${key}`, data) : game.i18n.localize(`am.elite.${key}`);
    const id = () => foundry.utils.randomID();
    const attack = main.item.name.replace(/\s*\(.*\)\s*$/, '').replace(/[.\s]+$/, '');
    const cone = this.CONE[actor.system.traits?.size] ?? 15, reach = kind === 'leap' ? this.speed(actor) : Math.max(30, main.ranged ? Math.min(main.range || 60, 120) : 60);
    const name = say(`blow.${kind}.name`, { attack });
    const rolls = {}, actionId = id();
    for (const roll of main.rolls) {
      const f = this.#settle(actor, main.item, roll.formula);
      rolls[id()] = { type: 'damage', default: true, canCrit: false, damageType: roll.type, formula: kind === 'share' ? `${f} + ${f}` : f };
    }
    return {
      name, type: 'feature', img: this.ICONS[kind],
      system: {
        description: `<p>${say(`blow.${kind}.text`, { cone, reach, feet: this.BURST })}</p>`,
        featureType: 'naturalWeapon', requiresBloodied: from !== 'start', favorite: true,
        actions: { [actionId]: {
          name, img: this.ICONS[kind],
          activation: { type: 'bonusAction', cost: 1 },
          area: kind === 'sweep' ? { shape: 'cone', length: cone, quantity: 1, placeTemplate: false } : { shape: 'circle', radius: this.BURST, quantity: 1, placeTemplate: false },
          ranges: { [id()]: kind === 'sweep' ? { range: 'self' } : { range: reach, unit: 'feet' } },
          rolls,
          prompts: { [id()]: { type: 'savingThrow', default: true, ability: 'dex', onSave: say('half-on-save'), saveDC: { type: main.spell ? 'spellcasting' : 'maneuver', bonus: '' } } }
        } }
      },
      flags: { [AM.ID]: { [Elite.ITEM]: kind } }
    };
  }

  /** How many bear a shared blow: filled in by EliteZone, which knows who is under it */
  static bearers = null;

  static #shares(actor, item) {
    if (item?.flags?.[AM.ID]?.[Elite.ITEM] !== 'share') return 1;
    return Math.max(1, this.bearers?.(actor) ?? game.user.targets?.size ?? 1);
  }
}
