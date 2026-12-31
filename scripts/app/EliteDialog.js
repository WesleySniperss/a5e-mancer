import { AM } from '../am.js';
import { deedPicture, KINDS } from '../data/eliteKinds.js';
import { Elite } from '../utils/elite.js';
import { EliteCard } from '../utils/eliteCard.js';
import { EliteTemper } from '../utils/eliteTemper.js';
import { EliteTies } from '../utils/eliteTies.js';
import { EliteTurns } from '../utils/eliteTurns.js';
import { FallBack } from '../utils/fallBack.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * An elite's choices: whom it goes for, how it fights, and of what kind its three
 * abilities are; each of them is told there, with what the party can do about it.
 *
 * It opens beside the sheet when the skull has made a creature elite, with
 * everything chosen already, so closing it is an answer too. Afterwards it is
 * reached from the sheet's own menu, or by the right button on the skull: most
 * monsters here open in a5e's sheet, where nothing else of ours stands.
 * Every choice is written at once. One window for all elites, not one apiece.
 *
 * It is one of Foundry's own forms, and has no style of this module (2026-12-30: "the
 * interface, please, make it match the general interface"): Carolingian UI, or any other
 * theme, paints it as it paints Foundry's.
 */
export class EliteDialog extends HandlebarsApplicationMixin(ApplicationV2) {

  static #open = null;

  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
  }

  static DEFAULT_OPTIONS = {
    id: 'a5e-mancer-elite',
    tag: 'form',
    classes: ['am-elite-dialog'],
    position: { width: 600, height: 'auto' },
    window: { icon: 'fa-solid fa-skull', resizable: false, minimizable: true, contentClasses: ['standard-form'] },
    actions: { eliteTell: EliteDialog.#onTell, eliteOrdinary: EliteDialog.#onOrdinary }
  };

  static PARTS = {
    main: { template: 'modules/a5e-mancer/templates/elite-dialog.hbs', scrollable: [''] },
    footer: { template: 'templates/generic/form-footer.hbs' }
  };

  get title() {
    return game.i18n.format('am.elite.title', { name: this.actor?.token?.name ?? this.actor?.name ?? '' });
  }

  /* ── reaching it ─────────────────────────────────────────── */

  static install() {
    Elite.onTurned = async (actor) => {
      if (actor.system.details?.elite) await this.show(actor);
      else if (this.#open?.actor?.uuid === actor.uuid) await this.#open.close();
    };
    Hooks.on('getHeaderControlsActorSheetV2', (app, controls) => {
      const actor = app.document;
      if (!this.#minds(actor)) return;
      controls.push({ icon: 'fa-solid fa-skull', label: 'am.elite.open', action: 'amElite', onClick: () => this.show(actor) });
    });
    Hooks.on('renderActorSheetV2', (app, element) => this.#hint(app.document, element));
    for (const hook of ['updateActor', 'createItem', 'updateItem', 'deleteItem']) {
      Hooks.on(hook, (doc) => {
        const open = this.#open, actor = doc.documentName === 'Item' ? doc.parent : doc;
        if (hook === 'updateActor') for (const app of Object.values(actor.apps ?? {})) if (app.element instanceof HTMLElement) this.#hint(actor, app.element);
        if (!open?.rendered || actor?.uuid !== open.actor?.uuid) return;
        if (Elite.of(actor)) open.render();
        else if (!actor.system.details?.elite) open.close();
      });
    }
    document.addEventListener('contextmenu', (event) => this.#onRight(event), true);
  }

  static #minds(actor) {
    return game.user.isGM && Elite.on && actor?.documentName === 'Actor' && actor.type === 'npc' && !!actor.system?.details?.elite;
  }

  static #skull(element) {
    return element?.querySelector?.('.a5e-actor-details-box__button .fa-skull')?.closest('button') ?? null;
  }

  /** What the skull on a5e's own sheet does, said on the skull */
  static #hint(actor, element) {
    const skull = game.user.isGM && Elite.on && actor?.type === 'npc' ? this.#skull(element) : null;
    if (skull) skull.dataset.tooltip = game.i18n.localize(actor.system.details?.elite ? 'am.elite.skull-off' : 'am.elite.skull-on');
  }

  static #onRight(event) {
    const button = event.target instanceof Element ? event.target.closest('.a5e-actor-details-box__button, .am-skull') : null;
    if (!button?.querySelector('.fa-skull')) return;
    const id = button.closest('.application, .app')?.id;
    const app = foundry.applications.instances.get(id) ?? Object.values(ui.windows ?? {}).find(w => w.id === id);
    const actor = app?.document ?? app?.actor;
    if (!this.#minds(actor)) return;
    event.preventDefault();
    event.stopPropagation();
    this.show(actor);
  }

  static async show(actor) {
    if (!actor || !game.user.isGM) return null;
    await Elite.adopt(actor);
    await Elite.takeBlow(actor);
    const open = this.#open?.rendered ? this.#open : (this.#open = new EliteDialog(actor));
    open.actor = actor;
    return open.render({ force: true, position: open.rendered ? {} : this.#beside(actor), window: { title: open.title } });
  }

  /** Next to the creature's sheet, when that is open; on a small screen at the edge where the skull stays in sight and the least of the sheet is hidden */
  static #beside(actor) {
    /* Where it stands on the page, not whether it is "rendered": it is being drawn anew with the items just given */
    const root = actor.sheet?.element, sheet = root instanceof HTMLElement ? root : root?.[0]; // a5e's is a <form>: its [0] is a field
    const wide = this.DEFAULT_OPTIONS.position.width, gap = 8;
    if (!sheet?.isConnected) return {};
    const at = sheet.getBoundingClientRect(), right = at.right + gap, left = at.left - wide - gap;
    const skull = (this.#skull(sheet) ?? sheet.querySelector('.am-skull'))?.getBoundingClientRect();
    const hides = (x) => (skull && x < skull.right && x + wide > skull.left ? window.innerWidth : 0) + Math.min(x + wide, at.right) - Math.max(x, at.left);
    const x = right + wide <= window.innerWidth ? right : left >= 0 ? left : [window.innerWidth - wide - gap, gap].reduce((a, b) => hides(b) < hides(a) ? b : a);
    return { left: Math.max(0, x), top: Math.max(0, at.top) };
  }

  _onClose(options) {
    super._onClose(options);
    if (EliteDialog.#open === this) EliteDialog.#open = null;
  }

  /* ── what it shows ───────────────────────────────────────── */

  async _prepareContext() {
    const say = (key, data) => data ? game.i18n.format(`am.elite.${key}`, data) : game.i18n.localize(`am.elite.${key}`);
    const actor = this.actor, elite = Elite.of(actor) ?? {}, made = !!elite.hp, who = elite.who ?? '', way = EliteTurns.way(actor), kind = EliteTemper.kind(actor);
    const goes = EliteTemper.goes(actor), deed = (id) => ({
      img: deedPicture(id), name: EliteTies.say(`${id}.name`), rule: EliteCard.rule(id, goes), answer: say('answers-with', { text: EliteTies.say(`${id}.answer`) })
    });
    /* Its figures are its own damage, or the book's: more damage goes only with those doubled here */
    const rule = EliteTemper.rule(actor), legendary = Elite.legendary(actor), ways = made ? [...(legendary || way === '' ? [''] : []), 'acts', 'twice', 'half', 'double'] : ['', 'acts', 'twice'];
    return {
      id: this.id,
      got: [made ? say('got', { hp: elite.hp.set, was: elite.hp.base }) : say('got-book'), elite.healed ? say('got-healed', elite.healed) : ''].filter(Boolean).join(' '),
      who: ['', ...EliteTemper.WHO].map(value => ({ value, label: say(`who-${value || 'none'}`), selected: value === who })),
      whoHint: say(`hint-${who || 'none'}`),
      wayHint: legendary && way === '' ? say('hint-legendary') : '',
      ways: ways.map(value => ({ value, label: say(`way-${value || 'none'}`), selected: value === way })),
      kinds: way === 'acts' ? Object.keys(KINDS).map(value => ({ value, label: EliteTies.say(`kind.${value}`), selected: value === kind })) : null,
      deeds: way === 'acts' ? EliteTemper.deeds(actor).map(deed) : null,
      answer: !!elite.answer, look: elite.look !== false,
      buttons: [
        { type: 'button', action: 'eliteOrdinary', icon: 'fa-solid fa-rotate-left', label: 'am.elite.ordinary' },
        ...(rule ? [{ type: 'button', action: 'eliteTell', icon: 'fa-solid fa-comment', label: 'am.elite.tell', tooltip: FallBack.esc(rule) }] : [])
      ]
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    for (const field of this.element.querySelectorAll('[data-elite]')) {
      field.addEventListener('change', () => this.#choose(field.dataset.elite, field.type === 'checkbox' ? field.checked : field.value));
    }
  }

  /* ── choosing ────────────────────────────────────────────── */

  async #choose(key, value) {
    const actor = this.actor;
    try { await FallBack.inTurn(actor, () => this.#write(actor, key, value)); } catch (err) {
      AM.log(1, 'Elite, a choice:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    }
    this.render();
  }

  async #write(actor, key, value) {
    if (actor.system.details?.elite) await actor.update({ [`flags.${AM.ID}.${Elite.FLAG}.${key}`]: value });
  }

  static async #onTell() {
    await EliteTemper.tell(this.actor);
  }

  static async #onOrdinary() {
    await this.close();
    await Elite.toggle(this.actor);
  }
}
