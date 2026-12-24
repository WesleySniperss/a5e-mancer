import { AM } from '../am.js';
import { PackFilter } from './packFilter.js';
import { iconForItem } from '../data/a5eIcons.js';
import { SiteText } from './siteText.js';

/** Resolve an equipment item's display icon (site override → compendium → default). */
function equipImg(doc) {
  if (!doc) return 'icons/svg/item-bag.svg';
  return iconForItem(doc.name, doc.type, doc.img ?? '') ?? doc.img ?? 'icons/svg/item-bag.svg';
}

/**
 * Handles starting equipment and wealth for a5e character creation.
 *
 * In a5e, starting equipment is stored via the grant system:
 *  - Class/Background items have `system.grants` (an object keyed by grant ID)
 *  - Equipment grants have `grantType: "item"` with:
 *    - `items.base[]`    — mandatory items (each has { uuid, quantityOverride })
 *    - `items.options[]` — choosable items (same shape)
 *    - `items.total`     — how many to pick from options
 *  - Starting wealth is `system.wealth` (a dice formula string like "5d4*10")
 */
export class EquipmentService {

  /* --------------------------------------------------------
     Heritage Gift loading
     -------------------------------------------------------- */

  /**
   * Given a heritage item UUID, find all available Heritage Gifts for it.
   * In a5e, heritage grants are stored in `system.grants` as an object
   * keyed by grant ID. We look for feature grants (optional ones are gifts).
   *
   * @param {string} heritageUuid
   * @returns {Promise<Array<{uuid, name, description}>>}
   */
  static async loadHeritageGifts(heritageUuid) {
    if (!heritageUuid) return [];
    try {
      const heritage = await fromUuid(heritageUuid);
      if (!heritage) return [];

      const grants = heritage.system?.grants;
      if (!grants) return [];

      // grants is an object keyed by grant ID
      const grantEntries = (grants instanceof Map)
        ? [...grants.values()]
        : Object.values(grants);

      const results = [];
      for (const grant of grantEntries) {
        if ((grant.type || grant.grantType) !== 'feature') continue;

        // Collect features from base and options arrays - a5e 1.4's config, or the old fields
        const lists = (grant.config?.features?.base?.length || grant.config?.features?.options?.length)
          ? grant.config.features : grant.features;
        const featureUuids = [
          ...(lists?.base ?? []),
          ...(lists?.options ?? [])
        ];

        for (const entry of featureUuids) {
          const uuid = entry?.uuid ?? entry;
          if (!uuid) continue;
          try {
            const doc = await fromUuid(uuid);
            if (doc) results.push({
              id: doc.id,
              uuid,
              name: doc.name,
              description: doc.system?.description?.value ?? doc.system?.description ?? ''
            });
          } catch {}
        }
      }

      if (results.length) return await this.#enrichGifts(results);

      // Fallback: scan compendiums for feature items that match the heritage
      return await this.#enrichGifts(await this.#scanForHeritageGifts(heritage));

    } catch (err) {
      AM.log(2, 'Error loading heritage gifts:', err);
      return [];
    }
  }

  /**
   * The gifts' text as it reads: its links and conditions resolved. The tab
   * prints it as HTML, and written as-is it showed them as @UUID[...] and
   * [[/condition ...]] (reported 2026-10-17).
   */
  static async #enrichGifts(gifts) {
    const TE = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
    for (const g of gifts) {
      if (!g.description || !TE?.enrichHTML) continue;
      try { g.description = await TE.enrichHTML(g.description, {}); } catch { /* the words as written */ }
    }
    return gifts;
  }

  /**
   * Scan item compendiums for feature-type items whose name or system data
   * references the given heritage.
   */
  static async #scanForHeritageGifts(heritage) {
    const heritageName = heritage.name.toLowerCase();
    const packId = heritage.pack; // e.g. "a5e.a5e-heritages"
    const results = [];

    // Prefer the same pack first, then all item packs
    const packs = [
      ...(packId ? [game.packs.get(packId)].filter(Boolean) : []),
      ...PackFilter.itemPacks().filter(p => p.collection !== packId)
    ];

    for (const pack of packs) {
      try {
        /* The description is all this reads that the plain index lacks, and
           a5e's own index carries it. Asking for 'system' fetched every item
           pack whole, one after another, until three gifts turned up. */
        const index = await PackFilter.indexOf(pack, ['name', 'type', 'system.description'], { types: ['feature'] });
        for (const entry of index) {
          if (entry.type !== 'feature') continue;
          const entryName = entry.name.toLowerCase();

          const isGift = entryName.includes('heritage gift') ||
                         entryName.includes('gift:') ||
                         (entryName.includes(heritageName) &&
                           (entryName.includes('gift') || entryName.includes('trait')));

          const sysHeritage = entry.system?.prerequisites?.heritage ?? entry.system?.heritage ?? '';
          const matchesHeritage = sysHeritage &&
            (sysHeritage.toLowerCase().includes(heritageName) ||
             heritageName.includes(sysHeritage.toLowerCase()));

          if (isGift || matchesHeritage) {
            results.push({
              id:   entry._id,
              uuid: `Compendium.${pack.collection}.${entry._id}`,
              name: entry.name,
              description: entry.system?.description?.value ?? entry.system?.description ?? ''
            });
          }
        }
        if (results.length >= 3) break;
      } catch (err) {
        AM.log(2, `Error scanning pack ${pack.collection} for gifts:`, err);
      }
    }

    return results;
  }

  /* --------------------------------------------------------
     Starting Equipment loading (a5e grant system)
     -------------------------------------------------------- */

  /**
   * Load starting equipment options from a class or background item.
   * In a5e, these are stored as grants with grantType "item".
   *
   * @param {string} uuid  – UUID of class or background item
   * @param {'class'|'background'} sourceType
   * @returns {Promise<EquipmentPackage>}
   */
  static async loadStartingEquipment(uuid, sourceType) {
    if (!uuid) return { fixed: [], choices: [], raw: '' };
    try {
      const item = await fromUuid(uuid);
      if (!item) return { fixed: [], choices: [], raw: '' };

      const grants = item.system?.grants;
      if (grants) {
        const result = await this.#parseGrantEquipment(grants, item, sourceType);
        if (result.fixed.length || result.choices.length) return result;
      }

      // Fallback: extract from description text
      const desc = SiteText.stored(item);
      if (desc) {
        return this.#parseEquipmentFromDescription(desc, sourceType, item.name);
      }

      return { fixed: [], choices: [], raw: '', sourceName: item.name };
    } catch (err) {
      AM.log(2, `Error loading ${sourceType} equipment from ${uuid}:`, err);
      return { fixed: [], choices: [], raw: '' };
    }
  }

  /**
   * Parse equipment from a5e's grant system.
   * Grants is an object keyed by ID; we look for grantType === "item".
   */
  static async #parseGrantEquipment(grants, item, sourceType) {
    const sourceName = item.name;
    const fixed = [];
    const choices = [];
    const sentence = sourceType === 'background' ? this.suggestedText(SiteText.stored(item)) : '';

    const grantEntries = (grants instanceof Map)
      ? [...grants.values()]
      : Object.values(grants);

    for (const grant of grantEntries) {
      if ((grant.type || grant.grantType) !== 'item') continue;
      /* a5e 1.4 keeps the lists in `config.items`. Its migrated content still
         carries the old `items` too, but a class made in 1.4 - the Marshal
         (Revised), a5e 1.4.10 - has only the new ones, and its packages were
         not offered. */
      const lists = (grant.config?.items?.base?.length || grant.config?.items?.options?.length)
        ? grant.config.items : grant.items;

      // Fixed/mandatory items (items.base)
      for (const entry of (lists?.base ?? [])) {
        const entryUuid = entry?.uuid ?? entry;
        if (!entryUuid) continue;
        const qty = entry?.quantityOverride || 1;
        try {
          const doc = await fromUuid(entryUuid);
          const isContainer = doc?.system?.objectType === 'container';
          if (!doc) continue;
          fixed.push({
            name:      doc.name,
            uuid:      entryUuid,
            img:       equipImg(doc),
            price:     this.#gp(doc),
            qty,
            isContainer,
            contents:  isContainer ? await this.#getContainerContents(doc) : null
          });
        } catch (err) {
          AM.log(2, `Starting equipment ${entryUuid} could not be read:`, err);
        }
      }

      // Choice items (items.options) — player picks items.total from these
      const options = lists?.options ?? [];
      if (options.length) {
        const total = Number(lists?.total) > 0 ? Number(lists.total) : 1;
        const opts = [];
        for (const entry of options) {
          const entryUuid = entry?.uuid ?? entry;
          if (!entryUuid) continue;
          const qty = entry?.quantityOverride || 1;
          try {
            const doc = await fromUuid(entryUuid);
            const isContainer = doc?.system?.objectType === 'container';
            if (!doc) continue;
            opts.push({
              name:      doc.name,
              uuid:      entryUuid,
              img:       equipImg(doc),
              price:     this.#gp(doc),
              qty,
              isContainer,
              contents:  isContainer ? await this.#getContainerContents(doc) : null
            });
          } catch (err) {
            AM.log(2, `Starting equipment ${entryUuid} could not be read:`, err);
          }
        }
        if (!opts.length) continue;
        if (sourceType === 'background' && this.#givesAll(sentence, opts, total)) fixed.push(...opts);
        else choices.push({ options: opts, total: Math.min(total, opts.length) });
      }
    }

    /* a5e's Urchin is given horse barding: its "Common clothes" is linked to
       "Cloth, Padded Barding". The sentence is right and the link is not. */
    for (let i = 0; i < fixed.length; i++) {
      if (!/barding/i.test(fixed[i].name) || /barding/i.test(sentence)) continue;
      const clothes = await this.#gearNamed(/common clothes/i.test(sentence) ? 'Clothes (Common)' : '');
      if (clothes) fixed[i] = clothes; else fixed.splice(i--, 1);
    }

    return { fixed, choices, raw: '', sourceName, sentence };
  }

  /** An item of a5e's adventuring gear by its exact name, shaped as the lists hold them. */
  static async #gearNamed(name) {
    if (!name) return null;
    const pack = game.packs.get('a5e.a5e-adventuring-gear');
    const entry = pack?.index?.find?.(e => e.name === name);
    const doc = entry ? await pack.getDocument(entry._id) : null;
    return doc ? { name: doc.name, uuid: doc.uuid, img: equipImg(doc), price: this.#gp(doc), qty: 1, isContainer: false, contents: null } : null;
  }

  /** The background's own words: "Suggested Equipment (Cost 31 gold): Holy symbol, ...". */
  static suggestedText(html) {
    const text = String(html ?? '').replace(/<\/(?:p|li|h\d|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, '$1').replace(/&nbsp;/g, ' ').replace(/&rsquo;|&#39;/g, '’').replace(/&ndash;/g, '–').replace(/&amp;/g, '&');
    const m = /Suggested Equipment[^\n]*/i.exec(text);
    return m ? m[0].split(/\s(?=Feature:)/)[0].replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  }

  /**
   * Is every option of this group given, not one of them chosen?
   *
   * a5e's packs write "Common clothes, halberd, uniform" (Guard) and nine more
   * backgrounds as a choice of one from the list, so a sage was offered ink OR
   * a pen OR parchment OR clothes. The sentence tells the two apart: a real
   * choice is joined by "or", next to the things it is between ("a prayer book,
   * prayer wheel, or prayer beads"). A long list is always a choice - eighteen
   * sets of artisan's tools stand for "one set of artisan's tools".
   */
  static #givesAll(sentence, options, total) {
    if (total >= options.length) return true;
    if (options.length > 4 || !sentence) return false;
    const text = sentence.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[’']/g, '');
    if (/\bone set of\b|\bone of\b/.test(text)) return false;
    const words = options.flatMap(o => o.name.toLowerCase().replace(/[’']/g, '').split(/[^a-z]+/)).filter(w => w.length > 3);
    for (const m of text.matchAll(/\bor\b/g)) {
      const near = text.slice(Math.max(0, m.index - 28), m.index + 30);
      if (words.some(w => near.includes(w))) return false;
    }
    return true;
  }

  /** An item's price in gold. */
  static #gp(doc) {
    const price = doc?.system?.price;
    const value = Number(price?.value ?? price) || 0;
    return value * ({ cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 }[price?.denomination] ?? 1);
  }

  /**
   * Extract container contents from a container item.
   * A5e stores pack contents either as sub-items or in the description.
   * Returns an array of { name, qty } or null.
   */
  static async #getContainerContents(containerDoc) {
    if (!containerDoc) return null;
    // Try system.items (some versions store contents here)
    const sysItems = containerDoc.system?.items;
    if (sysItems && typeof sysItems === 'object') {
      const entries = Object.values(sysItems);
      if (entries.length) {
        // The larger of the two: a5e writes ten torches as quantity 1, quantityOverride 10
        const list = entries.map(e => {
          let name = e.name ?? '';
          if (!name) { try { name = fromUuidSync(e.uuid)?.name ?? ''; } catch { /* gone from its pack */ } }
          return { name, qty: Math.max(Number(e.quantity) || 1, Number(e.quantityOverride) || 1) };
        }).filter(e => e.name);
        if (list.length) return list;
      }
    }
    // Fall back to parsing the description
    const desc = SiteText.stored(containerDoc);
    if (!desc) return null;
    const text = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    // Look for bullet-list style contents: "• Item name" or "- Item name" or "* Item"
    const lines = text.split(/[•\-\*\n]/).map(l => l.trim()).filter(l => l.length > 2 && l.length < 60);
    if (lines.length >= 2) return lines.slice(0, 12).map(l => ({ name: l, qty: 1 }));
    return null;
  }

  static #parseEquipmentFromDescription(desc, sourceType, sourceName) {
    const text = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    const equipIdx = text.search(/\bequipment\b|\bstarting gear\b|\bstarting equipment\b/i);
    if (equipIdx === -1) return { fixed: [], choices: [], raw: '', sourceName };

    if (sourceType === 'background') {
      const sentence = this.suggestedText(desc);
      if (sentence) return { fixed: [], choices: [], raw: sentence, sourceName };
    }

    const raw = text.slice(equipIdx, equipIdx + 800).split(/\b(proficien|skill|tool|feature|background)\b/i)[0];

    return { fixed: [], choices: [], raw: raw.trim(), sourceName };
  }

  /* --------------------------------------------------------
     Starting Wealth
     -------------------------------------------------------- */

  /**
   * Get the starting wealth formula from a class item.
   * In a5e, wealth is stored directly as `system.wealth` (a string formula).
   *
   * @param {string} classUuid
   * @returns {Promise<string|null>} dice formula like "5d4*10" or null
   */
  static async getStartingWealthFormula(classUuid) {
    if (!classUuid) return null;
    try {
      const item = await fromUuid(classUuid);
      if (!item) return null;

      const sys = item.system;
      // a5e stores wealth as a plain string on system.wealth
      if (typeof sys?.wealth === 'string' && sys.wealth.trim()) {
        return sys.wealth.trim();
      }
      // Fallbacks for other possible locations
      return sys?.startingWealth?.formula
          ?? sys?.wealth?.formula
          ?? sys?.startingWealth
          ?? this.#extractWealthFromDescription(sys?.description?.value ?? sys?.description ?? '');
    } catch {
      return null;
    }
  }

  static #extractWealthFromDescription(desc) {
    if (!desc) return null;
    const text = desc.replace(/<[^>]+>/g, ' ');
    const m = text.match(/(\d+d\d+[\s×x*]\s*\d+)\s*(?:gp|gold|coins?)/i)
           ?? text.match(/(\d+d\d+)\s*(?:gp|gold)/i);
    return m ? m[1].replace(/\s/g, '') : null;
  }

  /**
   * A class's starting gold, read. a5e writes it both ways - "125" for the
   * cleric, "115 gp" for the druid - and the second was rolled as a formula and
   * came to 0 for seven classes, and was shown as "115 gp gp".
   * @returns {{amount: number|null, dice: string}}  dice is '' for a plain figure
   */
  static readWealth(formula) {
    const text = String(formula ?? '').replace(/,(?=\d{3})/g, '').replace(/\s*(?:gp|gold(?: pieces?)?|coins?)\b\.?/gi, '').replace(/[×x]/g, '*').trim();
    if (!text) return { amount: null, dice: '' };
    if (/^\d+(?:\.\d+)?$/.test(text)) return { amount: Math.floor(Number(text)), dice: '' };
    return { amount: null, dice: text.replace(/\s/g, '') };
  }

  /**
   * Roll a starting wealth formula and return gold amount.
   * @param {string} formula
   * @returns {Promise<number>}
   */
  static async rollWealth(formula) {
    try {
      const { amount, dice } = this.readWealth(formula);
      if (!dice) return amount ?? 0;
      const roll = new Roll(dice);
      await roll.evaluate();
      return Math.floor(roll.total);
    } catch (err) {
      AM.log(2, 'Error rolling wealth:', err);
      return 0;
    }
  }

  /**
   * Apply gold to an actor's currency.
   * @param {Actor} actor
   * @param {number} gold
   */
  static async applyWealthToActor(actor, gold) {
    if (!gold || gold <= 0) return;
    try {
      await actor.update({ 'system.currency.gp': gold });
    } catch {
      try {
        await actor.update({ 'system.wealth.gp': gold });
      } catch (err) {
        AM.log(2, 'Could not set actor wealth:', err);
      }
    }
  }
}
