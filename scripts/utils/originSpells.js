import { AM } from '../am.js';
import { SpellService } from './spellService.js';
import { SiteText } from './siteText.js';

/**
 * Spells an origin lets the character choose from a list: "You know one cantrip
 * of your choice from the wizard spell list" (the Orc's Magic Adept gift), "two
 * 1st-level spells of your choice. These spells must have the ritual tag" (the
 * Stoic Orc culture). Eight heritages and cultures in a5e do it, and a5e
 * records none of it: there is no grant behind the sentence.
 *
 * They used to be added to the class's own count on the Spells step. That was
 * wrong three ways (found 2026-12-24):
 *   - the origin's text repeats its feature's, and both were read, so a High
 *     Elf had two cantrips for the one it is given;
 *   - the Orc's text lists every gift, so an orc was given Magic Adept's
 *     cantrip whichever gift was taken;
 *   - the picker offered the class's list, so a cleric with a wizard cantrip
 *     chose it from the cleric's.
 *
 * So each is a choice of its own, shown with the other spells features let the
 * character pick, read off the features the character really has and offering
 * the list the sentence names. The shape is ProseSpells': its decorate, toggle
 * and applyChoices are used as they are.
 */
export class OriginSpells {

  static #NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };

  /** Options by "level|lists|ritual"; the packs do not change under a session. */
  static #options = new Map();

  static #plain(html) {
    return String(html ?? '').replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, '$1')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&rsquo;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
  }

  /**
   * What one feature's text lets the character choose at 1st level.
   * @returns {{count: number, level: number, lists: string[], ritual: boolean}[]}
   *   `lists` is empty when the text allows any list
   */
  static read(html) {
    const out = [];
    const sentences = this.#plain(html).split(/(?<=[.!?])\s+(?=[A-Z])/);
    sentences.forEach((s, i) => {
      const m = /\byou (?:know|learn) (one|two|three|four|a|an) (?:(\d)(?:st|nd|rd|th)-level )?(cantrips?|spells?)\b([^.]*)/i.exec(s);
      if (!m || !/\bof your choice\b/i.test(m[0])) return;
      // "At 3rd level, you learn ..." is not a 1st-level character's yet
      const gate = /\b(?:at|reach(?:ing)?|once you are) (\d+)(?:st|nd|rd|th) level\b/i.exec(s.slice(0, m.index));
      if (gate && Number(gate[1]) > 1) return;
      const cantrip = /^cantrip/i.test(m[3]);
      if (!cantrip && !m[2]) return;                       // "one spell of your choice", of no level named
      const from = /\bfrom the ([a-z, ]+?) spell lists?\b/i.exec(m[4])?.[1] ?? '';
      const next = sentences[i + 1] ?? '';
      out.push({
        count:  this.#NUM[m[1].toLowerCase()] ?? 1,
        level:  cantrip ? 0 : Number(m[2]),
        lists:  from.split(/,\s*|\s+or\s+|\s+and\s+/).map(x => x.replace(/^(?:the|or|and)\s+/i, '').trim()).filter(Boolean),
        ritual: /\bmust have the ritual tag\b/i.test(next) || /\britual\b/i.test(m[4])
      });
    });
    return out;
  }

  /** Does this document belong to an origin, not to a class? */
  static #isOrigin(doc) {
    return doc?.type === 'feature'
      && ['heritage', 'culture', 'background', 'destiny'].includes(doc.system?.featureType);
  }

  static async #optionsFor({ level, lists, ritual }) {
    const key = `${level}|${lists.join(',').toLowerCase()}|${ritual}`;
    if (this.#options.has(key)) return this.#options.get(key);

    /* Not a rare one: a5e's rare spells are found or researched, never chosen.
       Read with nothing added to any list - an expanded list a warlock's patron
       opened belongs to the class's own spells, not to an origin's. */
    const allows = (sys, uuid) => {
      if (sys?.rare) return false;
      if (ritual && !sys?.ritual) return false;
      return !lists.length || lists.some(l => SpellService.onClassList(sys, l, uuid));
    };
    allows.label = `an origin's ${lists.join(' or ') || 'any'} list`;
    const byLevel = await SpellService.loadSpells(allows, level);
    const seen = new Set();
    const options = (byLevel.get(level) ?? [])
      .filter(s => { const n = s.name.toLowerCase(); if (seen.has(n)) return false; seen.add(n); return true; })
      .map(s => ({ uuid: s.uuid, name: s.name, img: s.img }));
    this.#options.set(key, options);
    return options;
  }

  /**
   * The choices a set of features owes, shaped as ProseSpells.owedChoices gives
   * them. Asked of the features chosen in the builder, and again of the ones the
   * new character has, so a pick made for a gift since changed is not applied.
   * @param {Item[]} docs
   */
  static async choices(docs) {
    const out = [];
    for (const doc of docs ?? []) {
      if (!this.#isOrigin(doc)) continue;
      const source = doc._stats?.compendiumSource || doc.uuid || doc.name;
      const rows = this.read(SiteText.stored(doc));
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const key = `origin::${source}::${i}`;
        if (out.some(c => c.key === key)) continue;
        let options = [];
        try { options = await this.#optionsFor(row); }
        catch (err) { AM.log(2, `The spells ${doc.name} offers could not be read:`, err); }
        if (!options.length) continue;
        out.push({
          key, source: doc.name, count: Math.min(row.count, options.length), cantrip: row.level === 0, options,
          note: row.lists.length
            ? game.i18n.format('am.spells.origin-from', { lists: row.lists.join(' / ') })
            : game.i18n.localize(row.ritual ? 'am.spells.origin-ritual' : 'am.spells.origin-any')
        });
      }
    }
    return out;
  }
}
