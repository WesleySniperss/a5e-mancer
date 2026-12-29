/**
 * Who stands where, who is whose enemy, and whose turn it is: what the magic
 * maneuvers ask of the table (magicEffects.js, magicCast.js).
 *
 * Read from the documents, not from the canvas, so the GM's client answers for
 * a scene it does not have on view. A creature is kept on a card as
 * { token, actor, name }: a token's uuid finds an unlinked monster again.
 */
export class MagicField {

  static doc(uuid) {
    if (!uuid) return null;
    try { return fromUuidSync(uuid) ?? null; } catch { return null; }
  }

  /** The spell a card was posted for: its own item, or the cantrip rolled into a weapon's card (WeaponSpells) */
  static spellOf(card) {
    const item = this.doc(card?.system?.itemId);
    if (item?.type === 'spell') return item;
    const cantrip = this.doc(card?.flags?.['a5e-mancer']?.weaponSpell);
    return cantrip?.type === 'spell' ? cantrip : null;
  }

  /** Of a weapon's card, the damage types that are the cantrip's; null when the whole card is the spell's */
  static cantripTypes(card) {
    const spell = this.spellOf(card);
    if (!spell || spell.uuid === card.system.itemId) return null;
    return new Set(Object.values(spell.system.actions ?? {}).flatMap(a => Object.values(a?.rolls ?? {})).filter(r => r?.type === 'damage' && r.damageType).map(r => r.damageType));
  }

  /** A token as a card keeps it */
  static creature(token) {
    return token?.actor ? { token: token.uuid, actor: token.actor.uuid, name: token.name || token.actor.name } : null;
  }

  static actorOf(creature) {
    const doc = this.doc(creature?.token) ?? this.doc(creature?.actor);
    return doc?.documentName === 'Token' ? doc.actor : doc?.documentName === 'Actor' ? doc : null;
  }

  /** The token an actor stands as: its own when unlinked, else one on this scene */
  static tokenOf(actor, scene = null) {
    if (!actor) return null;
    if (actor.token) return actor.token;
    const here = scene ?? globalThis.canvas?.scene ?? game.scenes?.active ?? null;
    return here?.tokens?.find(t => t.actorId === actor.id && t.actorLink) ?? here?.tokens?.find(t => t.actorId === actor.id) ?? null;
  }

  /** Whose side a creature is on when it has no token here: what its tokens would be */
  static side(actor, scene = null) {
    return this.tokenOf(actor, scene) ?? (actor?.prototypeToken ? { disposition: actor.prototypeToken.disposition } : null);
  }

  static standing(actor) {
    return !!actor && (Number(actor.system?.attributes?.hp?.value) || 0) > 0;
  }

  /** Is this token an enemy of that one? A hostile's enemies are the friendly, anyone else's are the hostile */
  static foes(a, b) {
    const { FRIENDLY = 1, HOSTILE = -1 } = CONST.TOKEN_DISPOSITIONS ?? {};
    if (!a || !b) return false;
    return a.disposition <= HOSTILE ? b.disposition >= FRIENDLY : b.disposition <= HOSTILE;
  }

  /**
   * Feet between two creatures as squares are counted: side by side is 5, and a
   * large creature is as near as its nearest square. While a token walks, Foundry
   * keeps the place it is drawn at in the document itself; where it is going is
   * in the document's source.
   */
  static feet(a, b) {
    const grid = a?.parent?.grid ?? b?.parent?.grid;
    if (!grid || a.parent !== b.parent) return Infinity;
    const size = grid.size || 100, unit = grid.distance || 5;
    const box = (t) => { const { x, y, width, height } = t._source ?? t; return { x, y, w: (width || 1) * size, h: (height || 1) * size }; };
    const p = box(a), q = box(b);
    const apart = (from, wide, to, wideTo) => Math.max(0, to - (from + wide), from - (to + wideTo)) / size;
    const side = Math.max(apart(p.x, p.w, q.x, q.w), apart(p.y, p.h, q.y, q.h));
    const up = Math.abs((Number(a.elevation) || 0) - (Number(b.elevation) || 0));
    return Math.max((Math.ceil(side - 0.05) + 1) * unit, up);
  }

  /** The caster's enemies on their feet within so many feet of a creature, that creature left out, nearest first */
  static foesNear(caster, near, feet) {
    return [...(near?.parent?.tokens ?? [])]
      .filter(t => t !== near && t.actor && this.foes(caster, t) && this.standing(t.actor))
      .map(t => ({ t, d: this.feet(near, t) })).filter(({ d }) => d <= feet)
      .sort((x, y) => x.d - y.d).map(({ t }) => t);
  }

  /** Creatures inside the area this caster drew for a spell of this name, on the scene on view */
  static inArea(actor, name) {
    const scene = globalThis.canvas?.scene;
    const drawn = [...(scene?.regions ?? [])].filter(r => r.flags?.a5e?.actorId === actor?.id && r.name === name).at(-1);
    return [...(drawn?.tokens ?? [])].filter(t => t?.actor);
  }

  /* ── turns ───────────────────────────────────────────────── */

  /** The started encounter one of these creatures is in */
  static fight(...actors) {
    return [game.combat, game.combats?.active, ...(game.combats ?? [])]
      .find(c => c?.started && actors.some(a => a && c.getCombatantsByActor?.(a)?.length)) ?? null;
  }

  /** The start of this creature's previous turn, as { r, u }; null outside an encounter */
  static previousTurn(combat, actor) {
    const at = combat?.turns?.findIndex(c => c.actor?.uuid === actor?.uuid) ?? -1;
    if (at < 0) return null;
    return { r: combat.round - ((combat.turn ?? 0) > at ? 0 : 1), u: at };
  }

  static later(stamp, start) {
    return !!stamp && !!start && (stamp.r > start.r || (stamp.r === start.r && stamp.u >= start.u));
  }
}
