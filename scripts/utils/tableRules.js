import { AM } from '../am.js';
import { HouseRules } from './houseRules.js';

/**
 * Press the Attack and Fall Back as the table plays them, and the two class
 * features that lean on them: their words, and their masters in the world's
 * House Rules folder (HouseRules carries a master to every actor's copy and to
 * what a compendium shows).
 *
 * One idea for the pair (agreed with the user 2026-12-24, "the two are
 * connected, so rework them together"): whoever comes forward opens up.
 * Exposed is one state with one meaning - the next attack against the
 * creature, by anyone, has advantage, until the start of its next turn.
 *   - Press the Attack: an expertise die on melee attacks against one
 *     creature, and the one pressing is Exposed (a5e: every attack against it
 *     has advantage).
 *   - Fall Back answers it, or any melee attack: a press by that creature ends
 *     - no die, and not Exposed from it. The attacker follows and is Exposed,
 *     or stays and can turn the attack on another.
 *   - Pressing Bravado (Scout) and Reaction Time (Gunslinger) said "advantage
 *     to attackers"; they now say what they do to Exposed.
 * Rage, Living Stampede and Four Nations Defense read right as they are.
 *
 * Seeded once per world (setting fallBackSeeded holds the version). A master
 * the table has edited is left as it is, and the GM is told.
 */
const VERSION = 2;

const RAGE = '@UUID[Compendium.a5e.a5e-class-features.Item.htgvror5v9twusgs]{Rage}';
const PRESS = '@UUID[Compendium.a5e.a5e-interactions.Item.uvXydteIZ242VIX4]{Press the Attack}';
const FALL_BACK = '@UUID[Compendium.a5e.a5e-interactions.Item.KiXaYpeI9bAk1BDP]{Fall Back}';
const EXPOSED = '<p><strong>Exposed.</strong> The next attack roll made against an exposed creature, by anyone, before the start of its next turn, has advantage.</p>';

const FALL_BACK_TRIGGER = 'A creature makes a melee attack against you, or takes the Press the Attack bonus action against you';

const FALL_BACK_TEXT = '<p>When a creature makes a melee attack against you, or takes the Press the Attack bonus action against you, you can use your reaction to fall back before the attack is rolled. You move 5 feet away from it. You need a speed above 0 and a free space to move into.</p>'
  + `<p>If the creature was using ${PRESS} against you, that ends: it gains no expertise die from it, and is not exposed by it.</p>`
  + '<p>The creature then chooses:</p>'
  + '<ul><li><p><strong>Follow.</strong> It moves up to 5 feet towards you as part of its action, attacks you as normal, and is exposed.</p></li>'
  + '<li><p><strong>Stay.</strong> If you are now out of its reach, it doesn\'t make this attack against you, but it can make it against another creature within its reach.</p></li></ul>'
  + '<p>Neither movement provokes opportunity attacks.</p>'
  + EXPOSED
  + `<p>A creature using the ${RAGE} class feature can't choose to Fall Back.</p>`;

const PRESS_TEXT = '<p>Before you take the Attack action, you can use a bonus action to press one creature within your reach that isn\'t currently the target of another Press the Attack. Until the start of your next turn, your melee attacks against that creature gain an expertise die, and you are exposed.</p>'
  + EXPOSED
  + '<p>You can\'t gain an expertise die in this way on attacks made with disadvantage.</p>'
  + `<p>When you Press the Attack, your target can use its reaction to ${FALL_BACK}. If it does, your Press the Attack ends: you gain no expertise die from it, and are not exposed by it.</p>`;

const BRAVADO = 'On a failure, if Press the Attack leaves you exposed, the next attack against you gains an expertise die instead of advantage.';
const REACTION = 'If they attempted to press the attack, they do not gain the expertise die against you, but are still exposed.';

/** What version 1 (2.99.9) wrote in the Fall Back master: replaced where it still stands */
const FALL_BACK_1 = 'Whenever a creature makes a melee attack against you, or takes the Press the Attack bonus action against you, you can use your reaction to fall back before the attack is rolled. You move backwards 5 feet, and your attacker can move 5 feet towards you as part of its action. Neither of you provokes opportunity attacks from this movement. Against Press the Attack, your attacker also does not gain an expertise die from it.'
  + 'If your attacker follows you, it is exposed: the next attack roll made against it, by anyone, before the start of its next turn, has advantage.'
  + 'A creature using the Rage class feature can\'t choose to Fall Back.';

/** Words only: how an editor saves a text (spaces, quotes, markup) is no change of it */
const words = (html) => String(html ?? '')
  .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&(nbsp|#160);/g, ' ').replace(/&(rsquo|lsquo|#39|apos);/g, "'")
  .replace(/[’‘`]/g, "'")
  .replace(/\s+/g, '').toLowerCase();

const RULES = [
  {
    name: 'Fall Back', type: 'interaction', pack: 'a5e.a5e-interactions', id: 'KiXaYpeI9bAk1BDP',
    ours: [FALL_BACK_1],
    says: (html) => words(html) === words(FALL_BACK_TEXT),
    write: (system) => {
      system.description = FALL_BACK_TEXT;
      for (const action of Object.values(system.actions ?? {})) {
        if (action?.activation?.type === 'reaction') action.activation.reactionTrigger = FALL_BACK_TRIGGER;
      }
      return true;
    }
  },
  {
    name: 'Press the Attack', type: 'interaction', pack: 'a5e.a5e-interactions', id: 'uvXydteIZ242VIX4',
    says: (html) => words(html) === words(PRESS_TEXT),
    write: (system) => {
      system.description = PRESS_TEXT;
      /* a5e's own effect here changes nothing and tells the old rule: PressAttack puts on the real one */
      for (const action of Object.values(system.actions ?? {})) if (action) action.effects = [];
      return true;
    }
  },
  {
    name: 'Pressing Bravado', type: 'feature', pack: 'a5e.a5e-class-features', id: '2FWyDL0ggxg2Pfvj',
    says: (html) => words(html).includes(words(BRAVADO)),
    write: (system) => {
      const was = String(system.description ?? '');
      system.description = was.replace(/On a failure, attacks made against you[^<]*?\(instead of advantage\)\./i,
        BRAVADO);
      return system.description !== was;
    }
  },
  {
    name: 'Reaction Time', type: 'feature', pack: 'a5e.a5e-class-features', id: 'XOJcE92SZhbnmkMW',
    says: (html) => words(html).includes(words(REACTION)),
    write: (system) => {
      const was = String(system.description ?? '');
      system.description = was.replace(/If they attempted to press the attack, they continue[^<]*?expertise die against you\./i,
        REACTION);
      return system.description !== was;
    }
  }
];

export class TableRules {

  static get on() {
    try { return game.settings.get(AM.ID, 'fallBackRule') !== false; } catch { return true; }
  }

  /**
   * a5e's own item, as its compendium stores it. By its id first: an entry of
   * a book the world hides (Pressing Bravado's Voidrunner's Codex) is not in
   * the index. @returns {Promise<{source: object, uuid: string}|null>}
   */
  static async #a5eItem(rule) {
    const pack = game.packs.get(rule.pack);
    const key = rule.name.toLowerCase();
    const is = (d) => d?.type === rule.type && String(d.name).trim().toLowerCase() === key;
    let doc = await pack?.getDocument(rule.id).catch(() => null);
    if (!is(doc)) {
      const entry = pack?.index.find(is);
      doc = entry ? await pack.getDocument(entry._id) : null;
    }
    if (doc) return { source: doc.toObject(), uuid: doc.uuid };
    for (const actor of game.actors ?? []) {
      const item = actor.items.find(is);
      if (item) return { source: item.toObject(), uuid: item._stats?.compendiumSource ?? null };
    }
    return null;
  }

  /**
   * Fill In: Press the Attack and Fall Back given to an actor that has none.
   * a5e adds its basic actions only as an actor is made, so one from before
   * them never got any (13 of the 93 characters of the user's world). Only
   * when asked by that button: one taken off a sheet on purpose does not come
   * back by itself. Made from the masters, so with the table's words.
   * @returns {Promise<string[]>} the names given
   */
  static async giveMissing(actor) {
    if (!this.on || !actor?.isOwner) return [];
    const data = [];
    for (const rule of RULES.filter(r => r.type === 'interaction')) {
      const key = HouseRules.key(rule.name, rule.type);
      if (actor.items.some(i => HouseRules.key(i.name, i.type) === key)) continue;
      const master = HouseRules.masterOf(rule.name, rule.type)?.item;
      const source = master?.toObject() ?? (await this.#a5eItem(rule))?.source;
      if (!source) continue;
      for (const k of ['_id', 'folder', 'ownership', 'sort']) delete source[k];
      data.push(source);
    }
    if (!data.length) return [];
    return (await actor.createEmbeddedDocuments('Item', data)).map(i => i.name);
  }

  /**
   * The masters, made or brought to this version, once per world on the active
   * GM's client. From then on they are the table's: edited there, every copy
   * follows; deleted, they are not made again until the rule itself changes,
   * or the GM asks (a5eMancer.reseedRules(), `again`).
   */
  static async seed({ again = false } = {}) {
    if (!this.on || !game.user?.isActiveGM) return;
    let done = 0;
    try { done = Number(game.settings.get(AM.ID, 'fallBackSeeded')) || 0; } catch { return; }
    if (done >= VERSION && !again) return;
    const folder = await HouseRules.ensureFolder();
    const kept = [];
    let missed = 0;
    for (const rule of RULES) {
      const master = HouseRules.masterOf(rule.name, rule.type)?.item ?? null;
      if (master) {
        const system = master.toObject().system;
        if (rule.says(system.description)) continue;
        if (!(rule.ours ?? []).some(text => words(text) === words(system.description))) { kept.push(rule.name); continue; }
        if (!rule.write(system)) continue;
        await master.update({ system: { description: system.description, actions: system.actions } });
        AM.log(3, `House Rules: ${rule.name} brought to the table's new rule`);
        continue;
      }
      const found = await this.#a5eItem(rule);
      if (!found) { AM.log(2, `House Rules: a5e's own ${rule.name} not found, no master made`); missed++; continue; }
      const data = foundry.utils.deepClone(found.source);
      delete data._id;
      delete data.ownership;
      if (data.flags?.[AM.ID]) delete data.flags[AM.ID];
      data.folder = folder.id;
      data._stats = found.uuid ? { compendiumSource: found.uuid } : {};
      data.system ??= {};
      /* a5e has rewritten the sentence this changes: its own words stay */
      if (!rule.write(data.system)) { AM.log(2, `House Rules: ${rule.name} reads differently in this a5e, left as it is`); continue; }
      await Item.create(data);
      AM.log(3, `House Rules: ${rule.name} made`);
    }
    /* The pair itself not found (a pack that did not answer): tried again at the next load */
    if (missed && !HouseRules.masterOf('Press the Attack', 'interaction')) return;
    await game.settings.set(AM.ID, 'fallBackSeeded', VERSION);
    if (kept.length) {
      ui.notifications.warn(game.i18n.format('am.houseRules.kept', { names: kept.join(', ') }), { permanent: true });
    }
  }
}
