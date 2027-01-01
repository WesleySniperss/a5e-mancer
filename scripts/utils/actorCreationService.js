import { AM } from '../am.js';
import { DocumentService } from './documentService.js';
import { EquipmentService } from './equipmentService.js';
import { ManeuverService } from './maneuverService.js';
import { SpellService } from './spellService.js';
import { GrantAbsorber } from './grantAbsorber.js';
import { ProseSpells } from './proseSpells.js';
import { OriginSpells } from './originSpells.js';
import { BuilderEquipment } from './builderEquipment.js';
import { BuilderState } from './builderState.js';
import { TokenVision } from './tokenVision.js';
import { FreshPools } from './freshPools.js';
import { applyItemIcon } from '../data/a5eIcons.js';

export class ActorCreationService {

  static async createCharacter(event, formData) {
    AM.log(3, 'createCharacter called');
    const fd = formData.object;
    const targetUser = this.#resolveTargetUser(fd);
    let actor = null;

    try {
      if (!this.#validateSelections(fd)) return null;

      const abilities = this.#extractAbilities(fd);
      actor = await this.#createActorDocument(fd, abilities, targetUser);
      if (!actor) return null;

      // Add all main items (Grants fire automatically)
      const uuids = this.#extractItemUuids(fd);
      await this.#addItemsToActor(actor, uuids, fd);

      // Apply HP choice (avg/roll) after class item sets base HP
      await this.#applyHpChoice(actor, fd);

      // Add Heritage Gift if selected
      await this.#addHeritageGift(actor, fd);

      // Apply equipment choices
      await this.#applyEquipment(actor);

      // A skill or tool in place of one that came twice
      const instead = BuilderState.twiceUpdate(actor);
      if (Object.keys(instead).length) await actor.update(instead);

      // Apply starting wealth
      await this.#applyWealth(actor, fd);

      // Apply maneuvers (if class gets them at level 1)
      await this.#applyManeuvers(actor);

      // Apply spells (for caster classes)
      await this.#applySpells(actor);

      // Spells the character's features name in their text - "you learn the
      // Guidance cantrip", a domain's spell table. a5e has no grant for them.
      if (ProseSpells.enabled) {
        try { await ProseSpells.ensure(actor); }
        catch (err) { AM.log(1, 'Spells from features could not be added:', err); }
      }
      /* And the ones picked on the spell tab. The choices are worked out again
         from the features the character now has, so a pick left over from a
         class or gift chosen and then changed is not applied. */
      try {
        const choices = [];
        if (ProseSpells.enabled) {
          const lookup = await ProseSpells.lookup();
          choices.push(...ProseSpells.owedChoices(actor.items.filter(i => ProseSpells.TYPES.has(i.type))
            .map(doc => ({ doc, isNew: true, level: ProseSpells.levelFor(actor, doc) })), lookup));
        }
        choices.push(...await OriginSpells.choices(actor.items));
        await ProseSpells.applyChoices(actor, AM.creationBonusSpells ?? {}, choices);
      } catch (err) { AM.log(1, 'Chosen feature spells could not be added:', err); }
      AM.creationBonusSpells = {};

      // Apply biography
      await this.#applyBiography(actor, fd);

      // The darkvision its heritage or culture gave, on the token as well
      try { await TokenVision.sync(actor, { force: true }); }
      catch (err) { AM.log(2, 'Token vision could not be set:', err); }

      // A new character starts rested: its current hit points at the maximum its
      // class, heritage and features have just made. The class's hit points are
      // written to the class (hp.levels), which moves the maximum and leaves the
      // current figure at the actor's default of 10: 27 of 31 characters made on a
      // copy of the user's world read 10/14, 10/8 - or 10/4, above their maximum.
      try {
        const hp = actor.system?.attributes?.hp;
        const max = Number(hp?.max);
        if (Number.isFinite(max) && max > 0 && Number(hp.value) !== max) {
          await actor.update({ 'system.attributes.hp.value': max });
        }
      } catch (err) { AM.log(2, 'Starting hit points could not be set:', err); }
      // And so are its spell slots, spell points and exertion
      await FreshPools.fill(actor);

      ui.notifications.info(
        game.i18n.format('am.app.character-created', { name: actor.name }),
        { permanent: false }
      );
      actor.sheet.render(true);
      AM.log(3, 'Character creation complete:', actor.name);
      return actor;

    } catch (err) {
      AM.log(1, 'Character creation error:', err);
      // Stopped half-way is said as such: another click would make a second one beside it
      if (actor) ui.notifications.error(game.i18n.format('am.errors.creation-stopped', { name: actor.name }), { permanent: true });
      else ui.notifications.error('am.errors.character-creation-failed', { localize: true });
      return null;
    }
  }

  /* ── Validation ─────────────────────────────────────── */

  static #resolveTargetUser(fd) {
    if (game.user.isGM && fd.player) return game.users.get(fd.player) ?? game.user;
    return game.user;
  }

  static #validateSelections(fd) {
    // AM.SELECTED is the authoritative store; fd[type] may be empty when the hidden
    // select loses its value after a partial re-render of the detail view template.
    if (!fd['class'] && !AM.SELECTED.class?.uuid) {
      ui.notifications.warn('am.errors.select-class', { localize: true }); return false;
    }
    if (!fd['character-name']?.trim()) {
      ui.notifications.warn('am.errors.enter-name', { localize: true }); return false;
    }
    return true;
  }

  /* ── Extract form data ──────────────────────────────── */

  static #extractItemUuids(fd) {
    const result = {};
    for (const type of ['heritage', 'culture', 'background', 'destiny', 'class']) {
      // Prefer form data value; fall back to AM.SELECTED when the hidden select
      // has lost its value after a partial re-render of the detail view template.
      const raw = fd[type] || AM.SELECTED[type]?.value || '';
      if (!raw) {
        if (AM.SELECTED[type]?.uuid) result[type] = AM.SELECTED[type].uuid;
        continue;
      }
      const m = raw.match(/\[([^\]]+)\]/);
      result[type] = m ? m[1] : (AM.SELECTED[type]?.uuid || null);
    }
    return result;
  }

  static #extractAbilities(fd) {
    const abilities = {};
    for (const key of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
      abilities[key] = { value: parseInt(fd[`abilities[${key}]`]) || AM.ABILITY_SCORES.DEFAULT };
    }
    return abilities;
  }

  /* ── Actor creation ─────────────────────────────────── */

  static async #createActorDocument(fd, abilities, targetUser) {
    const name = fd['character-name']?.trim() || targetUser.name;
    const img  = fd['character-art'] || 'icons/svg/mystery-man.svg';

    const actorData = {
      name, type: 'character', img,
      prototypeToken: {
        name,
        // The token's picture is its texture's, its sight an object: the old `img` and
        // `vision` are no fields of a token any more, and a token art chosen was dropped
        texture: { src: (fd['link-token-art'] === false && fd['token-art']) || img },
        displayName:  parseInt(fd.displayName)  || CONST.TOKEN_DISPLAY_MODES.OWNER,
        displayBars:  parseInt(fd.displayBars)  || CONST.TOKEN_DISPLAY_MODES.OWNER,
        bar1: { attribute: fd['bar1.attribute'] ?? 'attributes.hp' },
        actorLink: true, sight: { enabled: true }
      },
      system: {
        abilities,
        // A5e's character details schema is: age, appearance, archetype,
        // background, classes, culture, destiny, eyeColor, gender, hairColor,
        // heritage, height, level, bonds, flaws, ideals, goals, notes, prestige,
        // skinColor, weight. We were writing eyes/hair/skin/alignment/pronouns,
        // none of which exist — Foundry drops unknown paths, so every one of those
        // fields silently stayed empty. Alignment and pronouns have no home in the
        // schema at all and are folded into `appearance`.
        details: {
          gender:    fd.gender  || '',
          age:       fd.age     || '',
          height:    fd.height  || '',
          weight:    fd.weight  || '',
          eyeColor:  fd.eyes    || '',
          hairColor: fd.hair    || '',
          skinColor: fd.skin    || '',
          appearance: [
            fd.pronouns  ? `Pronouns: ${fd.pronouns}`   : '',
            fd.alignment ? `Alignment: ${fd.alignment}` : ''
          ].filter(Boolean).join(' · ')
        }
      },
      ownership: { [targetUser.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
    };

    const actor = await Actor.create(actorData);
    if (!actor) { AM.log(1, 'Actor.create returned null'); return null; }

    /* A character assigned to a player becomes the one they play, unless they
       have one already; one a player makes is theirs. A GM's own is nobody's:
       it used to be the other way round. */
    const person = {};
    if (!targetUser.isGM && (targetUser.id === game.user.id || !targetUser.character)) person.character = actor.id;
    const color = String(fd['player-color'] ?? '');
    if (color && color.toLowerCase() !== String(targetUser.color?.css ?? '').toLowerCase()) person.color = color;
    if (fd['player-pronouns'] && fd['player-pronouns'] !== targetUser.pronouns) person.pronouns = fd['player-pronouns'];
    if (fd['player-avatar'] && fd['player-avatar'] !== targetUser.avatar) person.avatar = fd['player-avatar'];
    if (Object.keys(person).length) {
      await targetUser.update(person).catch(err => AM.log(1, 'The player could not be updated:', err));
    }

    AM.log(3, 'Actor created:', actor.id);
    return actor;
  }

  /* ── Add items ──────────────────────────────────────── */

  static async #addItemsToActor(actor, uuids, fd = {}) {
    const itemDatas = [];
    for (const [type, uuid] of Object.entries(uuids)) {
      if (!uuid) continue;
      try {
        const item = await DocumentService.getItemByUuid(uuid);
        if (!item) { AM.log(2, `Missing ${type} item: ${uuid}`); continue; }
        const data = item.toObject();
        data._stats = data._stats || {};
        data._stats.compendiumSource = uuid;
        this.#stripBuilderOwnedGrants(data);
        itemDatas.push(data);
        AM.log(3, `Queued ${type}: ${item.name}`);
      } catch (err) {
        AM.log(1, `Error fetching ${type} (${uuid}):`, err);
      }
    }
    // Create one-at-a-time so A5e's grant system (skills, proficiencies) fires per item
    for (const data of itemDatas) {
      applyItemIcon(data);

      // Whatever the builder already asked for gets created with noGrant, so a5e's
      // window never opens for it, and the picks are applied through a5e's own
      // writers instead. Anything we could not fully account for still goes
      // through its grant engine untouched.
      const store = AM.itemGrants?.[data.type];
      if (store?.absorb) {
        // Mixed heritage: the gift comes from another heritage, so this one's
        // gift grant is skipped and the chosen gift added on its own below.
        // Only the gift — its traits, size and speed still apply as normal.
        const mix = AM.mixedHeritage;
        const skip = (data.type === 'heritage' && mix?.enabled && mix.giftUuid)
          ? new Set(store.features.filter(f => GrantAbsorber.isGiftGrant(f)).map(f => f.id))
          : null;

        const [created] = await actor.createEmbeddedDocuments('Item', [data], { noGrant: true });
        if (created) {
          await GrantAbsorber.apply(actor, created, store.choices ?? {},
                                    { charLevel: 1, clsLevel: 1 }, 0, { skip });

          if (skip?.size) {
            // Its own questions are asked in a tree of its own - see DOMManager.chooseMixedGift
            await GrantAbsorber.addFeatureItem(actor, mix.giftUuid, AM.itemGrants?.mixedGift?.choices ?? {},
                                               { charLevel: 1, clsLevel: 1 }, 'heritage gift');
          }
          // The class needs the non-grant tail a5e's routine ends with
          if (data.type === 'class') {
            await GrantAbsorber.applyClassTail(actor, created, {
              hpValue:   this.#level1Hp(fd),
              ability:   store.spellcastingAbility,
              charLevel: 1
            });
            await this.#applyArchetype(actor);
          }
        }
        continue;
      }

      const [plain] = await actor.createEmbeddedDocuments('Item', [data]);
      // The archetype is chosen on the class tab whether or not the class's own
      // grants were taken over, so it has to be applied on this path as well.
      // Hanging it off the absorbed branch alone meant that a class a5e still
      // handles started play with no archetype, silently.
      if (plain && data.type === 'class') await this.#applyArchetype(actor);
    }
    if (itemDatas.length) AM.log(3, `Added ${itemDatas.length} items`);
  }

  /**
   * The archetype chosen on the class tab, for classes that pick one at 1st.
   *
   * Runs after the class exists, because a5e matches an archetype to its class
   * by slug and reads `classLevels` off it — added before the class, it would
   * attach to nothing. GrantAbsorber.applyArchetype is the same call the
   * level-up dialog makes, so the two paths produce the same result.
   */
  static async #applyArchetype(actor) {
    const arch = AM.archetypes;
    if (!arch?.uuid || arch.level !== 1) return;
    try {
      // The picks made on the class tab. Without them an archetype's choice
      // grants took their base set and nothing else: a domain's two fixed
      // skills arrived, the one the player chose did not.
      const choices = AM.itemGrants?.archetype?.choices ?? {};
      const ok = await GrantAbsorber.applyArchetype(actor, arch.uuid,
                                                    { charLevel: 1, clsLevel: 1 }, choices);
      AM.log(3, ok ? `Archetype applied: ${arch.uuid}` : `Archetype not applied: ${arch.uuid}`);
    } catch (err) {
      // The character is already created at this point, so this is reported
      // rather than thrown — losing the domain is bad, losing the character
      // would be worse.
      AM.log(1, 'Could not apply the chosen archetype:', err);
      ui.notifications.warn(game.i18n.localize('am.errors.archetype-failed'));
    }
  }

  /**
   * Drop the grants the builder itself asks for, before the item data reaches
   * the actor. a5e reads grants off the item being created
   * (`t.noGrant || grants.createInitialGrants(this)`), so anything removed here
   * simply never appears in its window. Everything else still goes through a5e's
   * grant engine untouched.
   *
   *  - `item` grants  — "Starting Equipment" / "Suggested Equipment"; the
   *    Equipment tab is the single place gear is chosen.
   *  - `maneuverTraditions` trait grants — the Maneuvers tab claims a tradition
   *    as you pick maneuvers from it. Note a5e grants the *tradition* only; it has
   *    no grant type that hands out maneuver or spell items, which is why those
   *    pickers belong to the builder.
   */
  static #stripBuilderOwnedGrants(data) {
    const grants = data.system?.grants;
    if (!grants || typeof grants !== 'object') return;

    // Only from the item types whose tab really does claim them. Stripping every
    // item grant regardless of owner meant a heritage feature that grants gear
    // lost it outright: removed here and offered on no tab. Must stay in step
    // with GrantAbsorber#isOwnedElsewhere.
    const ownsEquipment = data.type === 'class' || data.type === 'background';
    const ownsTradition = data.type === 'class';

    let removed = 0;
    for (const [id, grant] of Object.entries(grants)) {
      const type = grant?.type || grant?.grantType;
      // The starting gold too: the Equipment tab sets it from the wealth (a5e 1.4's currency grant)
      const isEquipment = (type === 'item' || type === 'currency') && ownsEquipment;
      const profKeys = [...(grant?.config?.keys?.base ?? []), ...(grant?.config?.keys?.options ?? []).flatMap(o => [...(o?.candidates ?? [])])];
      // a5e 1.3: a maneuverTraditions trait; 1.4: a "tradition:" proficiency
      const isTradition = ownsTradition && (
        (type === 'trait' && (grant.config?.traits?.traitType ?? grant.traits?.traitType) === 'maneuverTraditions')
        || (type === 'proficiency' && (profKeys.some(k => String(k).startsWith('tradition:')) || grant.proficiencyType === 'tradition')));
      if (isEquipment || isTradition) { delete grants[id]; removed++; }
    }
    if (removed) AM.log(3, `Removed ${removed} builder-owned grant(s) from ${data.name}`);
  }

  /* ── Heritage Gift ──────────────────────────────────── */

  static async #addHeritageGift(actor, fd) {
    // Absorbed heritages grant the gift through their feature grant already;
    // a stale hidden field from before the switch must not add it a second time.
    if (AM.itemGrants?.heritage?.absorb) return;
    const uuid = fd['heritageGiftUuid'] || AM.SELECTED.heritageGift?.uuid;
    if (!uuid) return;
    try {
      const item = await DocumentService.getItemByUuid(uuid);
      if (!item) return;
      /* a5e's own window, for a heritage it handled, asks for the gift too and
         has made it by now: a second copy here was the doubled Prescient Vision
         (reported 2026-10-07). */
      const source = (i) => i._stats?.compendiumSource ?? i.flags?.core?.sourceId ?? '';
      if (actor.items.some(i => source(i) === uuid || (i.type === item.type && i.name === item.name))) return;
      const data = item.toObject();
      data._stats = data._stats || {};
      data._stats.compendiumSource = uuid;
      applyItemIcon(data);
      await actor.createEmbeddedDocuments('Item', [data]);
      AM.log(3, `Added heritage gift: ${item.name}`);
    } catch (err) {
      AM.log(2, 'Error adding heritage gift:', err);
    }
  }

  /* ── Equipment ──────────────────────────────────────── */

  static async #applyEquipment(actor) {
    const itemsToCreate = [];
    for (const pick of [...BuilderEquipment.chosen('class'), ...BuilderEquipment.chosen('background')]) {
      if (!pick.uuid) continue;
      try {
        const item = await fromUuid(pick.uuid);
        if (!item) continue;
        const data = item.toObject();
        data._stats = data._stats || {};
        data._stats.compendiumSource = pick.uuid;
        data.system = data.system || {};
        // The number the list shows - "20× Arrow" - not the compendium item's own 1
        data.system.quantity = pick.qty || 1;
        itemsToCreate.push(data);
      } catch (err) {
        AM.log(2, `Starting equipment ${pick.uuid} could not be read:`, err);
      }
    }

    // a5e's class and background carry optional "Starting/Suggested Equipment"
    // item grants. They default to unticked, but a player who accepts them would
    // otherwise get a second copy of everything we just added, so merge by name:
    // bump the quantity instead of creating a duplicate row.
    const qtyOf = (o) => Number(o?.system?.quantity ?? 1) || 1;

    const onActor = new Map();            // name → existing embedded item
    for (const item of actor.items) {
      if (item.type !== 'object') continue;
      onActor.set(item.name.toLowerCase(), item);
    }

    const bumps = new Map();              // existing item id → new quantity
    const fresh = new Map();              // name → item data queued for creation

    for (const data of itemsToCreate) {
      const key = (data.name ?? '').toLowerCase();

      const queued = fresh.get(key);      // same item twice in our own picks
      if (queued) {
        queued.system.quantity = qtyOf(queued) + qtyOf(data);
        continue;
      }

      const have = onActor.get(key);      // already on the actor
      if (have) {
        bumps.set(have.id, (bumps.get(have.id) ?? qtyOf(have)) + qtyOf(data));
        continue;
      }

      data.system = data.system || {};
      data.system.quantity = qtyOf(data);
      fresh.set(key, data);
    }

    if (bumps.size) {
      await actor.updateEmbeddedDocuments('Item',
        [...bumps].map(([_id, quantity]) => ({ _id, 'system.quantity': quantity })));
    }
    if (fresh.size) {
      const list = [...fresh.values()];
      list.forEach(applyItemIcon);
      await actor.createEmbeddedDocuments('Item', list);
      AM.log(3, `Added ${list.length} equipment items (${bumps.size} merged into existing)`);
    }
  }

  /* ── Wealth ─────────────────────────────────────────── */

  static async #applyWealth(actor, fd) {
    // The class's gold less the set bought with it, or what the player wrote
    const gold = parseInt(fd['startingWealth'] ?? BuilderEquipment.gold);
    if (!gold || gold <= 0) return;
    await EquipmentService.applyWealthToActor(actor, gold);
    AM.log(3, `Applied ${gold} gp starting wealth`);
  }

  /* ── HP choice ──────────────────────────────────────── */

  /**
   * Level-1 hit points from the Class tab's choice, before CON.
   * This is the per-level value a5e stores on the class item, not a total.
   */
  static #level1Hp(fd) {
    const hitDie = AM.SELECTED.class?.hitDie ?? '';
    const hitNum = parseInt(String(hitDie).replace('d', '')) || 0;
    if (!hitNum) return 0;

    // Not from a field on the page: it went with the class step whenever its cards were open
    switch (fd.hpMethod || AM.hpChoice?.method || 'max') {
      case 'roll': return parseInt(fd.hpRollResult) || AM.hpChoice?.value || Math.floor(hitNum / 2) + 1;
      case 'avg':  return Math.floor(hitNum / 2) + 1;
      case 'max':
      default:     return hitNum;   // A5e grants a full hit die at 1st level
    }
  }

  static async #applyHpChoice(actor, fd) {
    // The class tail already wrote system.hp.levels.1 when we absorbed the class
    if (AM.itemGrants?.class?.absorb) return;
    // Otherwise a5e's grant dialog asks for level-1 HP as part of applying the class.
    if (AM.deferToSystemGrants) return;

    const method = fd.hpMethod || AM.hpChoice?.method || 'max';
    if (method === 'max') return; // A5e grants full hit die at level 1 by default

    const hitDie = AM.SELECTED.class?.hitDie ?? '';
    const hitNum = parseInt(hitDie.replace('d', '')) || 0;
    if (!hitNum) return;

    const baseHp = method === 'roll'
      ? (parseInt(fd.hpRollResult) || AM.hpChoice?.value || Math.floor(hitNum / 2) + 1)
      : Math.floor(hitNum / 2) + 1; // avg

    const conScore = actor.system?.abilities?.con?.value ?? 10;
    const conMod   = Math.floor((conScore - 10) / 2);
    const totalHp  = Math.max(1, baseHp + conMod);

    try {
      const hp = actor.system?.attributes?.hp;
      const classItem = actor.items.find(i => i.type === 'class');
      // With class HP automation on — the default as soon as a class item exists —
      // Actor#prepareHitPoints derives hp.max from each class item's hp.levels plus
      // CON x level. baseMax is only consulted in the non-automated branch, so the
      // per-level value on the class item is the only thing that sticks.
      const automated = actor.classAutomationFlags?.hitPoints ?? !!classItem;

      if (automated && classItem) {
        await classItem.update({ 'system.hp.levels.1': baseHp });
        await actor.update({ 'system.attributes.hp.value': totalHp });
      } else {
        const update = { 'system.attributes.hp.value': totalHp };
        if (hp?.baseMax !== undefined) {
          const bonus = (Number(hp.max) || 0) - (Number(hp.baseMax) || 0);
          update['system.attributes.hp.baseMax'] = Math.max(1, totalHp - bonus);
        } else {
          update['system.attributes.hp.max'] = totalHp;
        }
        await actor.update(update);
      }
      AM.log(3, `HP choice (${method}): ${baseHp} + ${conMod} CON = ${totalHp}`);
    } catch (err) {
      AM.log(2, 'HP choice update failed:', err);
    }
  }

  /* ── Biography ──────────────────────────────────────── */

  static async #applyManeuvers(actor) {
    const data = AM.creationManeuvers;
    if (!data?.uuids?.length && !data?.traditions?.length) return;
    await ManeuverService.applyManeuversToActor(
      actor, data.uuids ?? [], data.traditions ?? [],
      /* Learned through an archetype feature that spends spell points - when
         the class has no maneuvers of its own, these are that feature's */
      { spellPoints: !!AM.archetypeManeuverInfo?.spellPoints
                     && !ManeuverService.getClassManeuverInfo(AM.SELECTED.class?.name ?? '', 1) }
    );
    AM.creationManeuvers = null;
  }

  static async #applySpells(actor) {
    const data = AM.creationSpells;
    if (!data) return;
    const all = [...(data.cantrips ?? []), ...(data.spells ?? [])];
    if (all.length) {
      await SpellService.applySpellsToActor(actor, all, { prepareRoom: SpellService.preparedRoom(actor) });
    }
    AM.creationSpells = null;
  }

  /**
   * Everything the Biography and Destiny tabs collected.
   *
   * A5e's details schema only has bonds, flaws, ideals, goals and notes for prose,
   * so backstory, connections, mementos and the destiny table results have no
   * native home and used to be concatenated into one `notes` blob — which is why
   * they read as "not carried over" on the sheet.
   *
   * Each piece is now ALSO stored verbatim under our own flag, so the sheet can
   * show it as its own field, while the native a5e fields still get a readable
   * composed version for the system's own sheet and for anything else that reads
   * them.
   */
  static async #applyBiography(actor, fd) {
    const clean = (v) => (typeof v === 'string' ? v.trim() : '');

    // Every lore table the destiny/background offered, with its own heading —
    // there are several per destiny and previously only two ever reached here.
    const lore = [];
    for (const [source, tables] of Object.entries(AM.loreTables ?? {})) {
      for (const table of (tables ?? [])) {
        const text = clean(fd[`lore[${table.key}]`] ?? AM.loreRolls?.[table.key]);
        if (text) lore.push({ source, heading: table.heading, text });
      }
    }

    /* A rolled table result belongs with the field it answers, not in a pile
       of its own. A background's Connections table is the character's
       connections, its Mementos table their mementos; a destiny's own table
       ("Table: Atonement Destiny") is the source of motivation, and "Fulfilling
       Your Destiny" the way it is fulfilled. Every roll used to be written into
       Notes under its table's heading, beside whatever the player typed for the
       same thing - so a connection read as notes, and the Connections row it
       answered stayed empty. What matches none of these keeps its heading in
       Notes. */
    const into = { connections: [], mementos: [], motivation: [], fulfillment: [] };
    const otherLore = [];
    for (const l of lore) {
      const h = l.heading ?? '';
      if (/connection/i.test(h))                                           into.connections.push(l.text);
      else if (/memento/i.test(h))                                          into.mementos.push(l.text);
      else if (/fulfil/i.test(h))                                           into.fulfillment.push(l.text);
      else if (l.source === 'destiny' && /motivation|^table:.*destiny/i.test(h)) into.motivation.push(l.text);
      else otherLore.push(l);
    }
    // What the player typed first, then the roll, each once
    const merge = (typed, rolled) => [...new Set([typed, ...rolled].map(clean).filter(Boolean))].join('\n\n');

    const bio = {
      lore,
      traits:      clean(fd.traits),
      ideals:      clean(fd.ideals),
      bonds:       clean(fd.bonds),
      flaws:       clean(fd.flaws),
      connections: merge(fd.connections, into.connections),
      backstory:   clean(fd.backstory),
      mementos:    merge(fd.mementos, into.mementos),
      destiny: {
        motivation:  merge(fd.destinyMotivation, into.motivation),
        goals:       clean(fd.destinyGoals),
        connection:  clean(fd.destinyConnection),
        fulfillment: merge(fd.destinyFulfillment, into.fulfillment),
        inspiration: clean(fd.destinyInspiration)
      }
    };

    const para    = (t) => `<p>${t.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>')}</p>`;
    const section = (heading, body) => (body ? `<h4>${heading}</h4>${para(body)}` : '');

    const bondsHtml = [
      bio.bonds       ? para(bio.bonds) : '',
      section('Connections', bio.connections),
      section('Destiny Connection', bio.destiny.connection)
    ].filter(Boolean).join('\n');

    /* The destiny, whole, in Goals: its source of motivation, the goals, how
       it is fulfilled and the inspiration it gives. Motivation and inspiration
       used to go to Notes, apart from the rest of the same destiny. */
    const goalsHtml = [
      section('Source of Motivation', bio.destiny.motivation),
      bio.destiny.goals ? para(bio.destiny.goals) : '',
      section('Fulfillment', bio.destiny.fulfillment),
      section('Inspiration Feature', bio.destiny.inspiration)
    ].filter(Boolean).join('\n');

    /* Notes holds what a5e has no field for: personality traits, mementos and
       any table that answers none of the fields above. The backstory is not
       among them any more - it has a5e's own Backstory page. */
    const notesHtml = [
      section('Personality Traits',   bio.traits),
      section('Mementos',             bio.mementos),
      ...otherLore.map(l => section(l.heading, l.text))
    ].filter(Boolean).join('\n');

    const updates = {
      /* a5e's Backstory page is system.details.bio. The builder never wrote it,
         so the page stayed empty and the backstory sat in Notes under a heading. */
      'system.details.bio':    bio.backstory ? para(bio.backstory) : '',
      'system.details.ideals': bio.ideals ? para(bio.ideals) : '',
      'system.details.bonds':  bondsHtml,
      'system.details.flaws':  bio.flaws ? para(bio.flaws) : '',
      'system.details.goals':  goalsHtml,
      'system.details.notes':  notesHtml,
      [`flags.${AM.ID}.biography`]: bio
    };

    try {
      await actor.update(updates);
      AM.log(3, 'Biography applied:', Object.keys(bio).filter(k => bio[k]).join(', '));
    } catch (err) {
      // Loud: a silent failure here is exactly how these fields went missing before
      AM.log(1, 'Biography update failed:', err);
      ui.notifications.warn(`${AM.NAME}: could not save the biography fields — see the console.`);
    }
  }
}
