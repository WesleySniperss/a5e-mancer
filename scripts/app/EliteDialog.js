import { AM } from '../am.js';
import { Elite } from '../utils/elite.js';
import { EliteBlow } from '../utils/eliteBlow.js';
import { EliteTemper } from '../utils/eliteTemper.js';
import { FallBack } from '../utils/fallBack.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * An elite's two choices: whom it goes for and what it strikes with.
 *
 * It opens beside the sheet when the skull has made a creature elite, with
 * everything chosen already, so closing it is an answer too. Afterwards it is
 * reached from the sheet's own menu, or by the right button on the skull: most
 * monsters here open in a5e's sheet, where nothing else of ours stands.
 * Every choice is written at once. One window for all elites, not one apiece.
 */
export class EliteDialog extends HandlebarsApplicationMixin(ApplicationV2) {

  static #open = null;

  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
  }

  static DEFAULT_OPTIONS = {
    id: 'a5e-mancer-elite',
    tag: 'div',
    classes: ['a5e-mancer-app', 'am-app', 'am-elite-dialog'],
    position: { width: 440, height: 'auto' },
    window: { icon: 'fa-solid fa-skull', resizable: false, minimizable: true },
    actions: { eliteTell: EliteDialog.#onTell, eliteOrdinary: EliteDialog.#onOrdinary }
  };

  static PARTS = { main: { template: 'modules/a5e-mancer/templates/elite-dialog.hbs' } };

  get title() {
    return game.i18n.format('am.elite.title', { name: this.actor?.token?.name ?? this.actor?.name ?? '' });
  }

  /* ── reaching it ─────────────────────────────────────────── */

  static install() {
    Elite.onTurned = async (actor) => {
      const elite = !!actor.system.details?.elite, strike = Elite.of(actor)?.strike;
      if (elite && EliteBlow.KINDS.includes(strike) && !(await EliteBlow.give(actor, strike))) {
        await actor.update({ [`flags.${AM.ID}.${Elite.FLAG}.strike`]: 'half' });
      }
      if (elite && actor.system.details.elite) await this.show(actor);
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
    const actor = this.actor, elite = Elite.of(actor) ?? {}, made = !!elite.hp, strike = elite.strike ?? '', who = elite.who ?? '';
    const blow = EliteBlow.of(actor), size = actor.system.traits?.size, main = EliteBlow.mainAttack(actor);
    const options = (list) => list.map(([value, label]) => ({ value, label, selected: value === strike }));
    const groups = [];
    const own = EliteBlow.own(actor);
    if (main) groups.push({ label: say('group-blow'), options: options([
      ['sweep', say('strike-sweep', { cone: EliteBlow.CONE[size] ?? 15 })],
      ['leap', say('strike-leap', { feet: EliteBlow.BURST })],
      ['share', say('strike-share', { feet: EliteBlow.BURST })]]) });
    if (own.length) groups.push({ label: say('group-own'), options: options(own.map(b => [b.item.id, b.item.name])) });
    groups.push({ label: say('group-more'), options: options(made ? [['half', say('strike-half')], ['double', say('strike-double')]] : [['', say('strike-none')]]) });
    const figures = blow ? EliteBlow.figures(actor, blow) : '';
    return {
      got: [made ? say('got', { hp: elite.hp.set, was: elite.hp.base }) : say('got-book'), elite.healed ? say('got-healed', elite.healed) : ''].filter(Boolean).join(' '),
      who: ['', ...EliteTemper.WHO].map(value => ({ value, label: say(`who-${value || 'none'}`), selected: value === who })),
      whoHint: say(`hint-${who || 'none'}`),
      groups, figures,
      timed: !!blow?.item.system.requiresBloodied || (!!blow?.kind && elite.from === 'start'),
      start: elite.from === 'start', answer: !!elite.answer, look: elite.look !== false,
      rule: EliteTemper.rule(actor)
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
    const path = (k) => `flags.${AM.ID}.${Elite.FLAG}.${k}`;
    if (!actor.system.details?.elite) return;
    if (key === 'strike') {
      const from = Elite.of(actor)?.from;
      /* The new blow is there before it is named, the old one goes after */
      if (EliteBlow.KINDS.includes(value) && !(await EliteBlow.give(actor, value, { from }))) value = 'half';
      await actor.update({ [path('strike')]: value });
      if (!EliteBlow.KINDS.includes(value)) await EliteBlow.give(actor, null);
    } else if (key === 'start') {
      await actor.update({ [path('from')]: value ? 'start' : 'bloodied' });
      const blow = EliteBlow.of(actor);
      if (blow?.kind) await blow.item.update({ 'system.requiresBloodied': !value });
    } else await actor.update({ [path(key)]: value });
  }

  static async #onTell() {
    await EliteTemper.tell(this.actor);
  }

  static async #onOrdinary() {
    await this.close();
    await Elite.toggle(this.actor);
  }
}
