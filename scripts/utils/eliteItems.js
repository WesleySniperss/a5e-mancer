import { AM } from '../am.js';
import { deedPicture, ELITE_PICTURE, KINDS, kindOf } from '../data/eliteKinds.js';
import { Elite } from './elite.js';
import { EliteBlow } from './eliteBlow.js';
import { DEEDS } from './eliteDeeds.js';
import { EliteTurns } from './eliteTurns.js';
import { FallBack } from './fallBack.js';

/**
 * What an elite has on its sheet (2026-12-31: "these abilities have to be on the
 * character sheet", not in a window of their own, and "make them maneuvers").
 *
 * The skull puts them there: the three abilities of its kind as elite maneuvers,
 * each with its save, its damage and its area; a trait that says whom it goes for;
 * Elite Recovery. All are favourites, as what a5e's own monsters use in a fight
 * is, so they stand on the front page. Pressed again, all of them go.
 *
 * An elite maneuver is a maneuver as a5e has them, of a degree of its own: that is
 * what gives it a heading of its own on the page of maneuvers. The degree is in no
 * list to choose from, so no hero ever comes across it, and there is no exertion to
 * pay: its second turn is the price. So that none is lost among the attacks, all
 * that is the elite's is marked in the elite's red and stands under a heading on
 * the front page too. a5e draws that page itself, as one list: the styles know our
 * rows by their pictures (MARK).
 *
 * What stands on the sheet is what is played: the name and the picture, the save
 * and what it has to beat, the damage, the words. An ability weakened, renamed or
 * deleted there is so in the fight as well, and one dragged over from another
 * elite's sheet is its fourth. Only what no sheet can hold is in eliteDeeds.js:
 * whom it catches, who is moved, what is left behind. The flag `deed` ties the two.
 *
 * An elite made before this, or one of the book, gets them when its sheet is
 * opened or its fight begins. Once (`given`): what the GM has deleted stays so.
 */
const around = (feet) => ({ self: true, area: { shape: 'emanation', radius: feet } });
const strip = (length, width) => ({ self: true, area: { shape: 'line', length, width } });
const ball = (radius) => ({ area: { shape: 'sphere', radius } });
/** What the sheet says of its reach; one that is not here takes one creature, wherever that is */
const REACH = {
  quake: around(30), gaze: around(60), bellow: around(60), gale: around(20), slaughter: around(10), arms: around(30), dawn: around(60), motion: around(60),
  magnet: around(40), rest: around(5), slick: around(20), roots: around(30), drink: around(60), lights: around(60),
  run: strip('speed', 'size'), wall: strip(60, 5), through: strip(60, 'size'), torrent: strip(60, 10), eye: { self: true, area: { shape: 'cone', length: 60 } },
  bury: ball(10), breath: ball(10), maw: ball(20), eruption: ball(10), dance: ball(5), spores: ball(10),
  swallow: { feet: 10 }, acid: { feet: 60 }, rise: { feet: 30 }
};
const NUMBERS = 'am-deed-numbers';
/** After the last degree a5e has */
const DEGREE = 6;
/** At the end of a picture's path: the file is the same, and the styles find the row, and the maneuvers among them */
const MARK = '?elite', MANEUVER = '?elite-maneuver';

export class EliteItems {

  static install() {
    Elite.give = (actor) => this.give(actor);
    /* Read by number wherever a5e names a degree, and left out where it lists them */
    if (CONFIG.A5E?.maneuverDegrees) Object.defineProperty(CONFIG.A5E.maneuverDegrees, DEGREE, { configurable: true, enumerable: false, get: () => game.i18n.localize('am.elite.degree') });
    /* The heading on a5e's front page is drawn by the styles, with a skull before it */
    Hooks.once('ready', () => document.documentElement.style.setProperty('--am-elite-heading', JSON.stringify(this.heading)));
    /* The styles look for our rows on such a sheet alone */
    Hooks.on('renderActorSheetV2', (app) => {
      if (app.element instanceof HTMLElement) app.element.classList.toggle('am-elite-sheet', !!app.document?.items?.some(i => this.own(i)));
    });
    /* a5e's sheet, and ours */
    for (const hook of ['renderActorSheetV2', 'renderActorSheet']) Hooks.on(hook, (app) => {
      this.ensure(app.document ?? app.actor)?.catch(err => AM.log(1, 'Elite: its abilities were not put on its sheet:', err));
    });
  }

  static #say(key, data) {
    return data ? game.i18n.format(`am.deed.${key}`, data) : game.i18n.localize(`am.deed.${key}`);
  }

  static #flag(item, key = Elite.ITEM) { return item?.flags?.[AM.ID]?.[key]; }

  /** What they are called together, on the page of maneuvers as well */
  static get heading() { return game.i18n.localize(`A5E.maneuvers.degrees.${DEGREE}`); }

  /* ── what is there ───────────────────────────────────────── */

  /** Of the fifteen kinds, the one chosen for it, or the one its creature type says */
  static kind(actor) {
    const id = Elite.of(actor)?.kind;
    return KINDS[id] ? id : kindOf(actor);
  }

  static #items(actor) {
    return (actor?.items ?? []).filter(i => DEEDS[this.#flag(i, 'deed')]);
  }

  /** Is it the elite's own: a maneuver of these, whom it goes for, Elite Recovery */
  static own(item) { return !!this.#flag(item); }
  static isManeuver(item) { return item?.type === 'maneuver' && !!DEEDS[this.#flag(item, 'deed')]; }

  /** Its save for a table on our sheet: "DEX 14" */
  static save(actor, item) {
    const id = this.#flag(item, 'deed'), { save, dc } = DEEDS[id] ? this.figures(actor, id) : {};
    return save ? `${game.i18n.localize(CONFIG.A5E?.abilityAbbreviations?.[save] ?? save).toUpperCase()} ${dc}` : '';
  }

  /** The abilities on its sheet, in the order they stand there */
  static deeds(actor) {
    return [...new Set(this.#items(actor).sort((a, b) => a.sort - b.sort).map(i => this.#flag(i, 'deed')))];
  }

  static item(actor, id) {
    return actor?.items?.find(i => this.#flag(i, 'deed') === id) ?? null;
  }

  static name(actor, id) { return this.item(actor, id)?.name ?? this.#say(`${id}.name`); }
  static picture(actor, id) { return this.item(actor, id)?.img ?? deedPicture(id); }

  /** An ability in words, with whom it is for in place of "its target". Markup, as `whom` is */
  static rule(actor, id, whom) {
    const item = this.item(actor, id), text = item ? this.#words(actor, item) : '';
    if (!text) return this.#say(`${id}.rule`, { target: whom });
    return FallBack.esc(text).replaceAll(this.#say('item.target'), () => whom);
  }

  /** Its text without the figures, which a card shows by themselves, and without what is for the GM alone */
  static #words(actor, item) {
    const html = String(item.system.description ?? '').replace(/\[\[\/ref ([\w.]+)\]\]/g, (all, path) => String(foundry.utils.getProperty({ actor, item }, path) ?? ''));
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    for (const part of body.querySelectorAll(`.${NUMBERS}, .secret`)) part.remove();
    const parts = body.children.length ? [...body.children].map(p => p.textContent) : [body.textContent];
    return parts.map(t => t.trim()).filter(Boolean).join(' ');
  }

  /** What an ability rolls: { save, dc, damage: [{ type, formula }], data }. Off the sheet; reckoned anew for one that is not there */
  static figures(actor, id) {
    const item = this.item(actor, id), action = Object.values(item?.system.actions ?? {})[0];
    if (!action) return { save: DEEDS[id].save ?? null, dc: EliteBlow.dc(actor), damage: this.damage(actor, id), data: actor.getRollData() };
    const prompt = Object.values(action.prompts ?? {}).find(p => p?.type === 'savingThrow'), data = actor.getRollData(item);
    return {
      save: prompt?.ability || null, dc: this.#dc(actor, data, prompt?.saveDC), data,
      damage: Object.values(action.rolls ?? {}).filter(r => r?.type === 'damage' && r.formula).map(r => ({ type: r.damageType || 'bludgeoning', formula: r.formula }))
    };
  }

  /** As a5e counts it, for whichever of its ways the GM has chosen on the sheet */
  static #dc(actor, data, { type = '', bonus = '' } = {}) {
    const { abilities, attributes } = actor.system, ability = abilities?.[type];
    const own = type === 'spellcasting' ? data.spellDC : type === 'maneuver' ? attributes.maneuverDC : ability ? 8 + (Number(attributes.prof) || 0) + (Number(ability.check?.mod) || 0) : 0;
    return Math.round((Number(own) || 0) + (String(bonus).trim() ? EliteBlow.average(bonus, data) : 0)) || EliteBlow.dc(actor);
  }

  /* ── their figures ───────────────────────────────────────── */

  /** The damage of an ability, worked out from one hit of its main attack: [{ type, formula }] */
  static damage(actor, id) {
    const deed = DEEDS[id], own = deed.type === 'element' ? EliteBlow.element(actor) : deed.type;
    if (deed.still || (deed.bare && !deed.rolls)) return [];
    const hit = EliteBlow.hit(actor), list = own ? [{ type: own, formula: hit.map(h => h.formula).join(' + ') }] : hit;
    return list.map(({ type, formula }) => ({ type, formula: this.scale(formula, deed.times ?? 1, actor.getRollData()) }));
  }

  /** So many times a formula, in dice one can throw: twice "2d8 + 4" is "4d8 + 8", half of it "1d8 + 2" */
  static scale(formula, times, data = {}) {
    const { Die, OperatorTerm } = foundry.dice.terms, dice = new Map(), parts = [{ sign: 1, terms: [] }];
    /* What is added up: dice, or numbers among themselves, as in a horde's "5d6 + 5*@str.mod" */
    for (const term of new Roll(String(formula), data).terms) {
      if (term instanceof OperatorTerm && '+-'.includes(term.operator)) parts.push({ sign: term.operator === '-' ? -1 : 1, terms: [] });
      else parts.at(-1).terms.push(term);
    }
    let flat = 0, plain = true;
    for (const { sign, terms } of parts.filter(p => p.terms.length)) {
      const [die] = terms;
      if (terms.every(t => t.isDeterministic)) flat += sign * this.#sum(terms);
      else if (terms.length === 1 && die instanceof Die && sign > 0 && Number.isInteger(die.number) && Number.isInteger(die.faces) && !die.modifiers.length) dice.set(die.faces, (dice.get(die.faces) ?? 0) + die.number);
      else plain = false;
    }
    if (!Number.isFinite(flat)) plain = false;
    flat = Math.floor(flat);
    if (!plain) return times === 1 ? String(formula) : `floor((${formula}) * ${times})`;
    const average = (d) => [...d].reduce((n, [faces, number]) => n + number * (faces + 1) / 2, 0);
    let more = new Map([...dice].map(([faces, number]) => [faces, Math.floor(number * times)]).filter(([, number]) => number > 0));
    if (Number.isInteger(times)) flat *= times;
    else {
      /* One die alone becomes a smaller one */
      if (!more.size && dice.size) more = new Map([[[12, 10, 8, 6, 4].find(faces => faces <= Math.max(...dice.keys()) / 2) ?? 4, 1]]);
      flat = Math.max(0, Math.round((average(dice) + flat) * times - average(more)));
    }
    const thrown = [...more].sort((a, b) => b[0] - a[0]).map(([faces, number]) => `${number}d${faces}`).join(' + ');
    return !thrown ? String(Math.max(1, flat)) : flat ? `${thrown} ${flat < 0 ? '-' : '+'} ${Math.abs(flat)}` : thrown;
  }

  static #sum(terms) {
    try { return Number(Roll.safeEval(terms.map(t => t.expression).join(' '))); } catch { return NaN; }
  }

  /* ── made ────────────────────────────────────────────────── */

  /** What an ability costs it: a legendary creature its legendary actions, any other its action */
  static #cost(actor) {
    return EliteTurns.way(actor) === 'legendary' ? { type: 'legendaryAction', cost: 2 } : { type: 'action', cost: 1 };
  }

  static #area(actor, { shape, ...size } = {}) {
    if (!shape) return {};
    const feet = { speed: () => EliteBlow.speed(actor), size: () => 5 * (Number(actor.token?.width ?? actor.prototypeToken?.width) || 1) };
    return { shape, quantity: 1, ...Object.fromEntries(Object.entries(size).map(([key, n]) => [key, feet[n]?.() ?? n])) };
  }

  static #deed(actor, id) {
    const deed = DEEDS[id], { self, feet, area } = REACH[id] ?? {}, name = this.#say(`${id}.name`), key = () => foundry.utils.randomID();
    const at = key(), prompt = key(), half = deed.save && (!deed.bare || !!deed.pass), damage = this.damage(actor, id).map(d => [key(), d]), types = CONFIG.A5E?.damageTypes ?? {};
    const action = {
      name, activation: this.#cost(actor), area: this.#area(actor, area), target: area ? { type: '', quantity: 0 } : { type: 'creature', quantity: 1 },
      ranges: self || feet ? { [key()]: self ? { range: 'self' } : { range: feet, unit: 'feet' } } : {},
      /* A plain number, as a5e's own monsters have it: there for the GM to change */
      prompts: deed.save ? { [prompt]: { type: 'savingThrow', ability: deed.save, default: true, saveDC: { type: 'custom', bonus: String(EliteBlow.dc(actor)) }, onSave: this.#say(half ? 'item.on-half' : 'item.on-none') } } : {},
      rolls: Object.fromEntries(damage.map(([roll, { type, formula }]) => [roll, { type: 'damage', formula, damageType: type, canCrit: false, default: true }]))
    };
    /* The figures in the text are read off the action itself, and follow it */
    const ref = (path) => `[[/ref item.system.actions.${at}.${path}]]`, dealt = damage.map(([roll, { type }]) => `${ref(`rolls.${roll}.formula`)} ${game.i18n.localize(types[type] ?? type).toLowerCase()}`).join(', ');
    const figures = [
      deed.save ? this.#say(deed.still ? 'item.dc-half' : 'item.dc', { dc: ref(`prompts.${prompt}.saveDC.bonus`), ability: game.i18n.localize(CONFIG.A5E?.abilities?.[deed.save] ?? deed.save) }) : '',
      dealt ? this.#say(half ? 'item.damage-half' : 'item.damage', { damage: dealt }) : ''
    ].filter(Boolean).join(' ');
    return {
      name, type: 'maneuver', img: deedPicture(id) + MANEUVER,
      system: {
        /* Whose it is, in words: a tradition of our own, as a5e's sheet lets anyone write one */
        degree: DEGREE, tradition: this.#say(`kind.${Object.keys(KINDS).find(k => KINDS[k].deeds.includes(id))}`), exertionCost: 0, favorite: true, actions: { [at]: action },
        description: `<p>${this.#say(`${id}.rule`, { target: this.#say('item.target') })}</p>${figures ? `<p class="${NUMBERS}">${figures}</p>` : ''}`,
        secretDescription: `<p>${this.#say('item.answer', { text: this.#say(`${id}.answer`) })}</p>`
      },
      flags: { [AM.ID]: { [Elite.ITEM]: 'deed', deed: id } }
    };
  }

  /** Whom it goes for and how it fights, for the whole table to hear; null when there is nothing to say */
  static #trait(actor) {
    const { who, answer } = Elite.of(actor) ?? {}, way = EliteTurns.way(actor), goes = who && Elite.WHO.includes(who), say = (key) => game.i18n.localize(`am.elite.${key}`);
    const words = [goes ? say(`rule.${who}`) : '', ['acts', 'twice', 'legendary'].includes(way) ? say(`rule.${way}`) : '', answer ? say('rule.answer') : ''].filter(Boolean);
    return words.length ? {
      name: say(`trait.${goes ? who : ['acts', 'twice'].includes(way) ? 'turns' : 'none'}`), type: 'feature', img: ELITE_PICTURE + MARK,
      system: { featureType: 'monster', favorite: true, description: words.map(w => `<p>${w}</p>`).join(''), secretDescription: goes ? `<p>${say(`hint-${who}`)}</p>` : '' },
      flags: { [AM.ID]: { [Elite.ITEM]: 'temper' } }
    } : null;
  }

  /** Each behind the last that is there: a5e lists them by this number, and they come back in any order */
  static #behind(actor, list) {
    const last = Math.max(0, ...actor.items.map(i => i.sort || 0));
    return list.map((data, i) => ({ ...data, sort: last + (i + 1) * CONST.SORT_INTEGER_DENSITY }));
  }

  /* ── given ───────────────────────────────────────────────── */

  /** All that an elite should have and has not, in one go */
  static async give(actor) {
    if (!Elite.of(actor)) return;
    const list = KINDS[this.kind(actor)].deeds.filter(id => !this.item(actor, id)).map(id => this.#deed(actor, id));
    if (!actor.items.some(i => this.#flag(i) === 'temper')) list.push(this.#trait(actor));
    const recovery = await Elite.recovery(actor);
    if (recovery) list.push({ ...recovery, img: recovery.img + MARK });
    const made = this.#behind(actor, list.filter(Boolean));
    if (made.length) await actor.createEmbeddedDocuments('Item', made);
  }

  /** For one that never got them: its monster, when the mark is that one's and not the token's own. Null when there is nothing to do */
  static ensure(actor) {
    if (!game.user.isGM || !Elite.on || actor?.type !== 'npc' || !actor.system?.details?.elite) return null;
    const own = !actor.isToken || typeof actor.token._source.delta?.system?.details?.elite === 'boolean', at = own ? actor : actor.token.baseActor ?? actor;
    const kept = () => at.flags?.[AM.ID]?.[Elite.FLAG], wants = () => !at.pack && !!at.system.details?.elite && !kept()?.given;
    if (!wants()) return null;
    return FallBack.inTurn(at, async () => {
      if (!wants()) return;
      /* A legendary one made elite before had no abilities at all */
      if (kept()?.who === undefined) await Elite.adopt(at);
      else await at.update({ [`flags.${AM.ID}.${Elite.FLAG}`]: { given: true, ...(!kept().strike && Elite.legendary(at) ? { strike: 'legendary' } : {}) } });
      await Elite.takeBlow(at);
      await this.give(at);
    });
  }

  /** After a choice of the GM's (EliteDialog): `key` is what was chosen */
  static async sync(actor, key) {
    if (key === 'kind') {
      const old = this.#items(actor), list = KINDS[this.kind(actor)].deeds;
      const made = this.#behind(actor, list.filter(id => !this.item(actor, id)).map(id => this.#deed(actor, id))), gone = old.filter(i => !list.includes(this.#flag(i, 'deed'))).map(i => i.id);
      /* First the new ones: there is always something to get ready */
      if (made.length) await actor.createEmbeddedDocuments('Item', made);
      if (gone.length) await actor.deleteEmbeddedDocuments('Item', gone);
      return;
    }
    if (key === 'strike') {
      const cost = this.#cost(actor), changed = this.#items(actor).flatMap(i => Object.entries(i._source.system.actions ?? {})
        .filter(([, a]) => ['action', 'legendaryAction'].includes(a.activation?.type) && a.activation.type !== cost.type).map(([id]) => ({ _id: i.id, [`system.actions.${id}.activation`]: cost })));
      if (changed.length) await actor.updateEmbeddedDocuments('Item', changed);
    }
    if (!['who', 'strike', 'answer'].includes(key)) return;
    const trait = this.#trait(actor), had = actor.items.find(i => this.#flag(i) === 'temper');
    if (trait && had) await had.update({ name: trait.name, 'system.description': trait.system.description, 'system.secretDescription': trait.system.secretDescription });
    else if (trait) await actor.createEmbeddedDocuments('Item', this.#behind(actor, [trait]));
    else if (had) await had.delete();
  }
}
