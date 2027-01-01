import { AM } from '../am.js';
import { CardLook } from './cardLook.js';
import { ConditionAutomation } from './conditionAutomation.js';
import { Elite } from './elite.js';
import { EliteBlow } from './eliteBlow.js';
import { DEEDS } from './eliteDeeds.js';
import { EliteDoing } from './eliteDoing.js';
import { EliteField } from './eliteField.js';
import { EliteItems } from './eliteItems.js';
import { EliteTemper } from './eliteTemper.js';
import { EliteTies } from './eliteTies.js';
import { FallBack } from './fallBack.js';
import { MagicField } from './magicField.js';

/**
 * The card of an elite's ability, for the whole table: what it does, whom it has
 * caught, and what became of them. Its name, its words, its save and its damage are
 * those of the ability on the creature's sheet (EliteItems).
 *
 * A player saves, or answers, on the row of their own creature; the GM deals it
 * out with one button, which rolls for whoever has not. All of it is kept in the
 * message's flag `deed` (EliteDoing says what is there) and drawn out of that on
 * every client, so the card says the same after a reload.
 *
 * What a player presses reaches the GM's client as a message: their own save's,
 * marked by ConditionAutomation, or a line that says what they do (`deedSays`).
 */
export class EliteCard {

  static FLAG = 'deed';
  static SAYS = 'deedSays';

  /** (first combatant, ability) => void once it has been used; filled in by EliteActs */
  static onPlayed = null;

  static install() {
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#draw(message, html); } catch (err) { AM.log(1, 'Elite: an ability\'s card was not drawn:', err); }
    });
    Hooks.on('createChatMessage', (message) => {
      if (game.user.isActiveGM) this.#heard(message).catch(err => AM.log(1, 'Elite: an answer was not taken:', err));
    });
    document.addEventListener('click', (event) => this.#onClick(event), true);
  }

  static #say(key, data) { return EliteTies.say(`card.${key}`, data); }

  /* ── done ────────────────────────────────────────────────── */

  /** The ability used, from where everybody stands now. On a GM's client; null when it would catch nobody */
  static async play(first, id) {
    const e = EliteTemper.read(first), deed = DEEDS[id];
    if (!e || !deed) return null;
    const field = new EliteField(e), plan = deed.plan(field), title = EliteItems.name(e.actor, id), whom = field.target;
    const wrong = plan.short ? this.#say('too-far', { name: e.token.name, hero: whom?.name ?? '' }) : !plan.struck.length && !plan.empty ? this.#say('nobody', { deed: title }) : null;
    if (wrong) { ui.notifications.warn(wrong); return null; }

    const figures = EliteItems.figures(e.actor, id), state = {
      id, by: e.token.uuid, first: first.uuid, target: whom?.uuid ?? null, save: figures.save, dc: figures.dc,
      parts: [], dice: '', dealt: 0, said: '', after: '', done: false, rows: plan.struck.map(x => this.#row(x.t ? x : { t: x }))
    };
    const doing = new EliteDoing(e, state, field), rolls = [];
    if (!deed.still && (!deed.bare || deed.rolls) && (state.rows.length || deed.marks)) {
      /* Its own people strike with what they have themselves; more damage by the way it fights is for it alone */
      const sum = new Map(), more = Elite.times(e.actor);
      for (const actor of deed.strikers?.(doing, plan) ?? [e.actor]) for (const { type, formula } of actor === e.actor ? figures.damage : EliteBlow.hit(actor)) {
        const roll = await new Roll(formula, actor === e.actor ? figures.data : actor.getRollData()).evaluate();
        rolls.push(roll);
        sum.set(type, (sum.get(type) ?? 0) + Math.max(0, roll.total) * (actor === e.actor ? more : 1));
      }
      state.parts = [...sum].map(([type, n]) => ({ type, n: Math.max(1, Math.floor(n)) }));
      state.dice = rolls.map(r => r.formula).join(' + ') + (more === 1 ? '' : ` × ${more}`);
    }
    state.said = [await deed.act?.(doing, plan)].flat(2).filter(Boolean).join(' ');
    if ((deed.now && !state.save) || !state.rows.length) await doing.finish();
    const gms = e.token.hidden ? { whisper: game.users.filter(u => u.isGM).map(u => u.id) } : {};
    const message = await ChatMessage.create({
      content: CardLook.body({ img: EliteItems.picture(e.actor, id), title, text: EliteItems.rule(e.actor, id, FallBack.esc(whom?.name ?? '')) }),
      speaker: ChatMessage.getSpeaker({ actor: e.actor, alias: e.token.name }), style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      ...(rolls.length ? { rolls, sound: CONFIG.sounds.dice } : {}), ...gms,
      flags: { [AM.ID]: { [this.FLAG]: state } }
    });
    await this.onPlayed?.(first, id);
    return message;
  }

  static #row({ t, near, ...more }) {
    return { token: t.uuid, name: t.name, ...more, ...(near ? { near: near.map(o => ({ uuid: o.uuid, name: o.name })) } : {}) };
  }

  /** One change of a card after another: two players press at once */
  static #change(message, act) {
    return FallBack.inTurn(message, async () => {
      const kept = game.messages.get(message.id)?.flags[AM.ID]?.[this.FLAG];
      if (!kept || kept.done) return;
      const state = foundry.utils.deepClone(kept);
      if (await act(state) !== false) await message.update({ [`flags.${AM.ID}.${this.FLAG}`]: state });
    });
  }

  static #deal(message) {
    return this.#change(message, async (state) => {
      const e = EliteTemper.read(MagicField.doc(state.first), { down: true });
      if (!e) { ui.notifications.warn(this.#say('over')); return false; }
      await new EliteDoing(e, state).finish();
    });
  }

  /* ── what is heard from the players ──────────────────────── */

  static async #heard(message) {
    const { save, [this.SAYS]: says } = message.flags?.[AM.ID] ?? {}, card = game.messages.get((save?.kind === 'elite' ? save : says)?.card);
    if (!card) return;
    if (says) return this.#change(card, (state) => {
      const row = state.rows.find(r => r.token === says.row);
      if (!row) return false;
      const taken = /^take:(.+)$/.exec(says.what)?.[1], by = taken && row.near?.find(t => t.uuid === taken);
      if (by) Object.assign(row, { token: by.uuid, name: by.name, near: [] });
      else row.answer = says.what;
    });
    const total = Number(message.rolls?.[0]?.total);
    if (Number.isFinite(total)) return this.#change(card, (state) => {
      const row = state.rows.find(r => r.token === save.row);
      if (!row || row.save) return false;
      row.save = { total, passed: total >= state.dc };
    });
  }

  /* ── drawn ───────────────────────────────────────────────── */

  /** Something to press: a button with words, or with a picture alone and the words over it */
  static #chip(what, label, { row = null, icon = '', tip = '', cls = 'am-spell-condition', bare = false } = {}) {
    const esc = FallBack.esc, over = bare ? label : tip;
    return `<button type="button" class="${cls}" data-am-deed="${esc(what)}"${row ? ` data-row="${esc(row.token)}"` : ''}${over ? ` data-tooltip="${esc(over)}"` : ''}${bare ? ` aria-label="${esc(label)}"` : ''}>`
      + `${icon ? `<i class="fa-solid ${icon}" inert></i>` : ''}${bare ? '' : `<span>${esc(label)}</span>`}</button>`;
  }

  static #draw(message, html) {
    const state = message.flags?.[AM.ID]?.[this.FLAG], at = state && html.querySelector('.am-chat-card');
    if (!at) return;
    at.querySelector('.am-deed')?.remove();
    const esc = FallBack.esc, gm = game.user.isGM, box = document.createElement('div'), types = CONFIG.A5E?.damageTypes ?? {};
    box.className = 'am-deed';
    const deed = DEEDS[state.id] ?? {}, among = state.rows.filter(r => r.share && !r.spared).length;
    /* Counted and not rolled: one creature, and just so much */
    const list = state.parts.length ? state.parts : state.rows.filter(r => r.exact !== undefined).map(r => ({ type: deed.type, n: r.exact }));
    const damage = deed.bare ? [] : list.map(p => CardLook.row({
      n: p.n, label: this.#say('damage', { type: game.i18n.localize(types[p.type] ?? p.type ?? '') }), sub: among > 1 ? this.#say('shared', { n: among }) : state.save ? this.#say('half') : '', tip: state.dice, cls: 'am-deed-damage'
    }));
    box.innerHTML = (state.said ? `<p class="am-deed-line">${state.said}</p>` : '')
      + (damage.length ? `<ul class="rolls">${damage.join('')}</ul>` : '')
      + (state.rows.length ? `<ul class="prompts am-deed-rows">${state.rows.map(r => this.#line(state, deed, r, gm)).join('')}</ul>` : '')
      + (state.after ? `<p class="am-deed-line">${state.after}</p>` : '')
      + (gm && !state.done ? `<div class="am-chat-buttons">${this.#chip('deal', this.#say('deal'), { icon: 'fa-skull', tip: this.#say(state.save ? 'deal-save' : 'deal-hint'), cls: 'am-chat-button am-chat-button-main' })}${this.#chip('add', this.#say('add'), { icon: 'fa-plus', tip: this.#say('add-hint'), cls: 'am-chat-button' })}</div>` : '');
    at.append(box);
  }

  static #line(state, deed, row, gm) {
    const esc = FallBack.esc, token = MagicField.doc(row.token), mine = () => !!token?.actor?.isOwner, chips = [];
    const saves = state.save && !state.done && !row.spared && !row.save ? this.#say(row.mode ? 'save-advantage' : 'save', { ability: game.i18n.localize(CONFIG.A5E?.abilities?.[state.save] ?? state.save), dc: state.dc }) : '';
    const rolls = saves && mine();
    let says = '';
    if (row.save) says = `<span class="am-deed-save-${row.save.passed ? 'made' : 'failed'}">${row.save.total === null ? this.#say('fails') : this.#say(row.save.passed ? 'saved' : 'failed', { total: row.save.total })}</span>`;
    if (state.done) {
      says += `${says && row.got ? ': ' : ''}${row.got ?? ''}`;
      if (row.at && MagicField.doc(row.at) && mine()) chips.push(this.#chip('strike', this.#say('strike', { name: row.whom }), { row, icon: 'fa-burst' }));
      const tie = row.tie && MagicField.doc(row.tie);
      if (tie && EliteTies.byAction(tie)) chips.push(EliteTies.chip(tie));
    } else if (!row.spared) {
      const asks = deed.asks?.(row) ?? [], chosen = asks.find(a => a.what === row.answer);
      if (chosen) says = this.#say(`did-${chosen.say}`, { name: esc(chosen.name ?? '') });
      for (const a of asks) {
        /* A neighbour who takes it says so himself */
        const whose = a.what.startsWith('take:') ? MagicField.doc(a.what.slice(5))?.actor : token?.actor;
        if (a !== chosen && !row.save && (gm || whose?.isOwner)) chips.push(this.#chip(a.what, this.#say(a.say, { name: a.name ?? '' }), { row }));
      }
      says = [says, saves].filter(Boolean).join('; ') || (chips.length ? '' : this.#say('waits'));
    } else says = this.#say('spared');
    /* A save is rolled by the row, as on a5e's own cards */
    return CardLook.row({
      face: CardLook.face(token), label: row.name, sub: says, below: chips.join(''),
      end: (rolls ? this.#chip('save', saves, { row, icon: 'fa-dice-d20', cls: 'am-chat-round', bare: true }) : '')
        + (gm && !state.done ? this.#chip('spare', this.#say(row.spared ? 'unspare' : 'spare'), { row, icon: row.spared ? 'fa-rotate-left' : 'fa-xmark', cls: 'am-chat-quiet', bare: true }) : ''),
      cls: `am-deed-row${row.spared ? ' am-deed-spared' : ''}${rolls ? ' am-chat-live' : ''}`, attrs: rolls ? ` data-am-deed="save" data-row="${esc(row.token)}"` : ''
    });
  }

  /* ── pressed ─────────────────────────────────────────────── */

  static #onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-am-deed]') : null;
    const message = button && game.messages.get(button.closest('[data-message-id]')?.dataset.messageId), state = message?.flags?.[AM.ID]?.[this.FLAG];
    if (!state) return;
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled) return;
    button.disabled = true;
    const { amDeed: what, row: uuid } = button.dataset, row = state.rows.find(r => r.token === uuid) ?? null;
    Promise.resolve(this.#press(message, state, what, row)).catch(err => {
      AM.log(1, 'Elite: a button on its card:', err);
      ui.notifications.error(`${AM.NAME}: ${err?.message ?? err}`);
    }).finally(() => { button.disabled = false; });
  }

  static async #press(message, state, what, row) {
    const actor = MagicField.doc(row?.token)?.actor;
    if (what === 'deal') return game.user.isGM && this.#deal(message);
    if (what === 'spare') return game.user.isGM && this.#change(message, (s) => { const r = s.rows.find(x => x.token === row.token); r.spared = !r.spared; });
    if (what === 'add') {
      const more = [...(game.user.targets ?? [])].map(t => t.document).filter(t => t?.actor && !state.rows.some(r => r.token === t.uuid));
      if (!more.length) return void ui.notifications.info(this.#say('add-hint'));
      const share = state.rows.some(r => r.share);
      return game.user.isGM && this.#change(message, (s) => { for (const t of more) s.rows.push(this.#row({ t, ...(share ? { share } : {}) })); });
    }
    if (!actor) return;
    if (what === 'save') {
      ConditionAutomation.expectSave(actor, state.save, { kind: 'elite', card: message.id, row: row.token, dc: state.dc });
      return actor.rollSavingThrow(state.save, { rollMode: row.mode ?? 0 });
    }
    if (what === 'strike') return EliteBlow.attack(actor, MagicField.doc(row.at));
    const ask = DEEDS[state.id]?.asks?.(row)?.find(a => a.what === what);
    if (ask) await FallBack.note(actor, this.#say(`says-${ask.say}`, { who: FallBack.esc(row.name), name: FallBack.esc(ask.name ?? '') }), { flags: { [AM.ID]: { [this.SAYS]: { card: message.id, row: row.token, what } } } });
  }
}
