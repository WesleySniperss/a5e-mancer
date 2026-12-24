import { AM } from '../am.js';
import { EquipmentService } from './equipmentService.js';

/**
 * What the Equipment step holds, and what it costs.
 *
 * a5e: "You begin the game with 125 gold which you can spend on your
 * character's starting weapons, armor, and adventuring gear. You can select
 * your own gear or choose one of the following equipment packages", each with
 * its cost, and a5e.tools' worked example of a set ends "plus 35 gold". The
 * gold is a budget and the set is bought from it. The step used to give the set
 * and, beside it, the whole of the gold (found 2026-12-24).
 *
 * The background's suggested equipment stays free, as it was: a5e lists it with
 * a price, and nowhere says it comes out of the class's gold.
 *
 * Nothing is picked beforehand. The first set and the first tool of eighteen
 * used to be, and a character went out with them unasked. What is not chosen is
 * on the Review step's list.
 */
export class BuilderEquipment {

  /** The group index that means "no set: keep the gold". */
  static GOLD_ONLY = -1;

  static get picks() {
    AM.equipmentPicks ??= { class: {}, background: {}, gold: null, rolled: null };
    return AM.equipmentPicks;
  }

  static reset(source = null) {
    const p = this.picks;
    if (!source) { AM.equipmentPicks = null; return; }
    p[source] = {};
    if (source === 'class') { p.gold = null; p.rolled = null; }
  }

  static #groups(source) { return AM.equipmentData?.[source]?.choices ?? []; }

  /** The option indexes picked in one group. */
  static picked(source, group) { return this.picks[source]?.[group] ?? []; }

  /** Pick or unpick. A class's set, and a group of one, is swapped; the rest count up to the group's total. */
  static toggle(source, group, idx) {
    const g = this.#groups(source)[group];
    if (!g) return;
    const list = [...this.picked(source, group)];
    const at = list.indexOf(idx);
    if (at >= 0) list.splice(at, 1);
    else if ((g.total ?? 1) <= 1) list.splice(0, list.length, idx);
    else {
      if (list.length >= g.total) {
        ui.notifications.warn(game.i18n.format('am.grants.limit-reached', { n: g.total }));
        return;
      }
      list.push(idx);
    }
    this.picks[source][group] = list;
    // The gold follows the set, unless the player has written a figure of their own
  }

  /** How many picks each group still waits for. */
  static pending(source) {
    return this.#groups(source).reduce((n, g, i) => {
      const list = this.picked(source, i);
      if (list.includes(this.GOLD_ONLY)) return n;
      return n + Math.max(0, Math.min(g.total ?? 1, g.options.length) - list.length);
    }, 0);
  }

  /** Everything the step gives: the fixed list and what was picked. */
  static chosen(source) {
    const data = AM.equipmentData?.[source];
    if (!data) return [];
    const out = [...(data.fixed ?? [])];
    this.#groups(source).forEach((g, i) => {
      for (const idx of this.picked(source, i)) if (g.options[idx]) out.push(g.options[idx]);
    });
    return out;
  }

  /**
   * The class's gold and what is left of it.
   * @returns {{start: number|null, dice: string, cost: number, left: number|null}}
   *   start is null while a dice formula has not been rolled, or the class names no gold
   */
  static budget() {
    const { amount, dice } = EquipmentService.readWealth(AM.equipmentData?.wealthFormula);
    const start = dice ? (this.picks.rolled ?? null) : amount;
    const cost = this.#groups('class').reduce((sum, g, i) =>
      sum + this.picked('class', i).reduce((n, idx) => n + (g.options[idx]?.price ?? 0), 0), 0);
    return { start, dice, cost, left: start === null ? null : Math.max(0, Math.floor(start - cost)) };
  }

  /** The gold the character starts with: what the player wrote, or what is left. */
  static get gold() { return this.picks.gold ?? this.budget().left ?? 0; }

  /** For the template. */
  static context() {
    const view = (source) => {
      const data = AM.equipmentData?.[source];
      if (!data) return null;
      return {
        ...data,
        choices: this.#groups(source).map((g, i) => {
          const list = this.picked(source, i);
          return {
            index: i, source, total: g.total ?? 1,
            chosen: list.filter(x => x !== this.GOLD_ONLY).length,
            many: (g.total ?? 1) > 1,
            complete: list.includes(this.GOLD_ONLY) || list.length >= (g.total ?? 1),
            goldOnly: source === 'class',
            goldOnlySelected: list.includes(this.GOLD_ONLY),
            options: g.options.map((o, idx) => ({ ...o, idx, selected: list.includes(idx) }))
          };
        })
      };
    };
    const budget = this.budget();
    return {
      classEquipment: view('class'),
      backgroundEquipment: view('background'),
      wealth: {
        known: budget.start !== null, start: budget.start, dice: budget.dice, cost: budget.cost, left: budget.left,
        over: budget.start !== null && budget.cost > budget.start,
        typed: this.picks.gold !== null, value: this.picks.gold ?? budget.left ?? ''
      }
    };
  }
}
