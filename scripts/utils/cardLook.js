import { AM } from '../am.js';

const HEAD = 'a5e-chat-card__header', NAME = 'a5e-chat-card__body__header';

/**
 * Our own messages, drawn as a5e draws its cards.
 *
 * Asked for on 2026-12-30: "the interface, please, make it match the general
 * interface". What an elite does, and every note this module writes, stood in the
 * chat as Foundry's plain message: slanted words and round buttons beside a5e's
 * cards with their portrait, picture, name and rows.
 *
 * Nothing is painted here. The parts carry a5e's own class names, so whoever paints
 * a5e's cards paints these too: the system, am-material.css, Your Flavor, Carolingian
 * UI. a5e lays its rows out by rules that hold only for parts with Svelte's marks;
 * those few are said again in am-material.css.
 *
 * What a message keeps is its body. The line of who and when is Foundry's until the
 * message is drawn, and a5e's from then on.
 */
export class CardLook {

  /** What is ours in a message: a card made by `body`, or a note */
  static OURS = ':scope > :is(.am-chat-card, .am-condition-note, .am-save-ends, .am-ability-watch)';

  static esc(s) { return foundry.utils.escapeHTML(String(s ?? '')); }

  /* ── the parts ───────────────────────────────────────────── */

  /** A card: its picture, its name, a line under that, its words, and what comes below. `text` and `more` are markup, the rest is plain text */
  static body({ img = '', title = '', sub = '', text = '', more = '' }) {
    const esc = this.esc;
    return '<article class="a5e-chat-card__body am-chat-card">'
      + (title ? `<header class="${NAME}">${img ? `<img class="${NAME}__img" src="${esc(img)}" width="40" height="40" alt="">` : ''}<span class="${NAME}__title-container"><h2 class="${NAME}__title">${esc(title)}</h2>`
        + `${sub ? `<h3 class="${NAME}__subtitle">${esc(sub)}</h3>` : ''}</span></header>` : '')
      + (text ? `<section class="description-block"><p>${text}</p></section>` : '') + more + '</article>';
  }

  /** A row, as a5e draws a roll: a number or a face, what it is, what came of it, a button at the end, and more of them on a line below. `sub`, `below` and `end` are markup, `attrs` too */
  static row({ n = null, face = '', label = '', sub = '', below = '', end = '', tip = '', cls = '', attrs = '' }) {
    const esc = this.esc, hint = tip ? ` data-tooltip="${esc(tip)}"` : '';
    return `<li class="roll-container${cls ? ` ${cls}` : ''}"${attrs}>${n !== null ? `<div class="roll"${hint}>${n}</div>` : `<img class="am-chat-face" src="${esc(face)}" alt="">`}`
      + `<div class="roll-header"><h3 class="roll-label">${esc(label)}</h3>${sub ? `<span class="roll-sublabel">${sub}</span>` : ''}</div>${end}${below ? `<div class="am-spell-conditions">${below}</div>` : ''}</li>`;
  }

  /** A row to press, as a5e draws a save: a picture, what it is, a line under that */
  static press({ img, label, sub = '', tip = '', cls = '', attrs = '' }) {
    const esc = this.esc;
    return `<button type="button" class="am-chat-press${cls ? ` ${cls}` : ''}"${attrs}${tip ? ` data-tooltip="${esc(tip)}"` : ''}><img src="${esc(img)}" width="36" height="36" alt="">`
      + `<span class="am-chat-press-words"><span class="title">${esc(label)}</span>${sub ? `<span class="subtitle">${esc(sub)}</span>` : ''}</span></button>`;
  }

  /** The picture of a token, or of its actor where that is a film */
  static face(token) {
    const src = token?.texture?.src;
    return src && !foundry.helpers.media.VideoHelper.hasVideoExtension(src) ? src : token?.baseActor?.img ?? game.actors.get(token?.actorId)?.img ?? 'icons/svg/mystery-man.svg';
  }

  /* ── a message drawn ─────────────────────────────────────── */

  /** Before every other hook of ours: they put their rows into what this makes */
  static install() {
    Hooks.on('renderChatMessageHTML', (message, html) => {
      try { this.#dress(message, html); } catch (err) { AM.log(1, 'A card of ours is left as Foundry draws it:', err); }
    });
  }

  static #dress(message, html) {
    if (message.type !== 'base' || !(html instanceof HTMLElement)) return;
    const content = html.querySelector(':scope > .message-content'), head = html.querySelector(':scope > .message-header');
    if (!head || !content?.querySelector(this.OURS)) return;
    let body = content.querySelector(':scope > .am-chat-card');
    if (!body) {
      body = document.createElement('article');
      body.className = 'a5e-chat-card__body am-chat-card';
      body.append(...content.childNodes);
    }
    const over = head.querySelector('.flavor-text');
    if (over?.textContent.trim()) body.prepend(over);
    content.replaceWith(body);
    head.replaceWith(this.#head(message, head));
    html.classList.add('a5e-chat-card', 'a5e-chat-card--background-regular');
    if (message.blind) html.classList.add('a5e-chat-card--background-blind');
    if (message.whisper?.length) html.classList.add('a5e-chat-card--background-whisper');
    const scheme = game.settings.get('core', 'uiConfig')?.colorScheme?.applications;
    if (scheme) html.classList.add('themed', `theme-${scheme}`);
    /* Your Flavor has been here already, and took it for a plain message: our bridge paints it as the card it is now */
    html.classList.remove('yf-processed');
  }

  /** a5e's line of who and when, made of what stood in Foundry's */
  static #head(message, was) {
    const bar = document.createElement('header'), color = message.author?.color, { scene, token: id, actor } = message.speaker ?? {};
    bar.className = `${HEAD} ${HEAD}--item`;
    if (color?.css) {
      const [r, g, b] = color.rgb;
      bar.style.setProperty('--a5e-user-background-color', color.css);
      bar.style.setProperty('--a5e-user-text-color', r * 0.2126 + g * 0.7152 + b * 0.0722 >= 0.6 ? 'hsl(50, 14%, 9%)' : 'hsl(38, 38%, 94%)'); // a5e's own two
    }
    /* Never the token's own actor: it would be built for a picture */
    const token = game.scenes.get(scene)?.tokens.get(id), img = document.createElement('img'), name = document.createElement('span');
    const said = was.querySelector('.message-sender')?.textContent.trim() || message.alias;
    img.className = `${HEAD}__img`;
    img.src = token ? this.face(token) : game.actors.get(actor)?.img ?? message.author?.avatar ?? 'icons/svg/mystery-man.svg';
    img.alt = said;
    name.className = `${HEAD}__title`;
    name.textContent = said;
    const to = was.querySelector('.whisper-to')?.textContent.trim();
    if (to) name.dataset.tooltipText = to;
    const time = was.querySelector('.message-timestamp'), buttons = document.createElement('span');
    time?.classList.add(`${HEAD}__time`);
    buttons.className = `${HEAD}__buttons`;
    for (const old of was.querySelectorAll('.message-delete, .message-dismiss')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `${old.classList.contains('message-delete') ? 'message-delete' : 'message-dismiss'} ${HEAD}__button--delete`;
      button.dataset.action = old.dataset.action;
      button.setAttribute('aria-label', old.getAttribute('aria-label') ?? '');
      button.append(...old.childNodes);
      buttons.append(button);
    }
    bar.append(img, name, ...(time ? [time] : []), buttons);
    return bar;
  }
}
