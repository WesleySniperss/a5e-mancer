import { AM } from '../am.js';

/**
 * A red cross on the dead where Foundry has a white skull (asked 2026-12-30:
 * it reads better on the map). The skull has come to mean something else here
 * besides: it is what makes a monster an elite, and an elite's flame has one.
 *
 * The cross is a5e's own icon for "dead" from then on, so it stands in the
 * token's menu and on the sheets too; an icon the GM has chosen in a5e's
 * settings is left alone. Those who died before have the skull written into
 * their effect: on the map it is drawn as the cross, and nothing is rewritten.
 */
export class DeadMark {

  static SKULL = 'icons/svg/skull.svg';
  static CROSS = `modules/${AM.ID}/assets/icons/dead.svg`;
  /** From corner to corner and a little seen through, as Roll20 has it (the user's word, 2026-12-30). Foundry's overlay covers 0.6 */
  static SIZE = 1;
  static ALPHA = 0.85;

  static install() {
    const icons = CONFIG.A5E?.conditionIconsDefault;
    if (icons?.dead === this.SKULL) icons.dead = this.CROSS;
    const proto = CONFIG.Token?.objectClass?.prototype, draw = proto?._drawOverlay, refresh = proto?._refreshEffects;
    if (typeof draw !== 'function' || typeof refresh !== 'function') return void AM.log(2, 'Dead mark: Foundry draws a token\'s big icon in another way now, left as it is');
    const cross = Symbol('the cross');
    proto._drawOverlay = async function (src, tint, ...rest) {
      const dead = src === DeadMark.SKULL || src === DeadMark.CROSS;
      const icon = await draw.call(this, dead ? DeadMark.CROSS : src, dead ? null : tint, ...rest);
      if (dead && icon) { icon.alpha = DeadMark.ALPHA; icon[cross] = true; }
      return icon;
    };
    proto._refreshEffects = function (...args) {
      const out = refresh.apply(this, args), icon = this.effects?.overlay;
      if (icon?.[cross]) {
        const { width, height } = this.document.getSize();
        icon.width = icon.height = Math.min(width, height) * DeadMark.SIZE;
      }
      return out;
    };
  }

  /** a5e builds the list of statuses at its setup; should it have done so before us, the entry is put right here */
  static ready() {
    const id = CONFIG.specialStatusEffects.DEFEATED, status = CONFIG.statusEffects.find(s => s.id === id);
    if (status?.img === this.SKULL) status.img = this.CROSS;
  }
}
