import { AM } from '../am.js';
import { BuilderState } from './builderState.js';
import { BuilderEquipment } from './builderEquipment.js';
import { GrantAbsorber } from './grantAbsorber.js';

/**
 * The builder's last step: the character as it will be made, and what is still
 * to choose. Data only; the template draws it.
 *
 * It used to be patched together from the page, and told only half: scores not
 * assigned were printed as 10, an archetype, skills, spells and gear were not
 * there at all, and nothing said that a choice was still open.
 */
export class BuilderReview {

  static async build() {
    const fields = BuilderState.formData();
    const L = (k) => game.i18n.localize(k);
    const step = (id) => L(`am.app.tab-names.${id}`);
    const text = (name) => String(fields[name] ?? '').trim();
    const short = (s) => s.length > 220 ? `${s.slice(0, 220).trimEnd()}…` : s;

    const steps = new Map();
    for (const p of BuilderState.pending()) {
      if (!steps.has(p.tab)) steps.set(p.tab, { step: p.tab, label: step(p.tab), items: [] });
      steps.get(p.tab).items.push(p.text);
    }

    const nameOf = (type) => AM.SELECTED[type]?.name ?? '';
    const archetype = AM.archetypes?.options?.find(a => a.uuid === AM.archetypes.uuid)?.name ?? '';
    const origins = ['heritage', 'culture', 'background', 'destiny', 'class'].map(type => {
      const picks = this.#picks(type);
      let name = nameOf(type);
      if (type === 'heritage') {
        const mix = AM.mixedHeritage;
        if (mix?.enabled && mix.giftUuid) {
          picks.push(`${mix.options?.find(o => o.key === mix.giftUuid)?.label ?? ''} (${mix.sourceName})`, ...this.#picks('mixedGift'));
        } else if (AM.SELECTED.heritageGift?.name) picks.push(AM.SELECTED.heritageGift.name);
      }
      if (type === 'class' && archetype) { name = `${name} · ${archetype}`; picks.push(...this.#picks('archetype')); }
      return { step: type, label: step(type), name, picks: picks.filter(Boolean).join(', ') };
    });

    let increases = {};
    try { increases = AM.app?.constructor?.originAbilityIncreases?.() ?? {}; } catch { increases = {}; }
    const scores = BuilderState.scores();
    const abilities = BuilderState.ABILITIES.map(key => {
      const inc = increases[key];
      return {
        abbr: key.toUpperCase(),
        score: scores[key] === null ? '—' : scores[key] + (inc?.bonus ?? 0),
        bonus: inc?.bonus ? `+${inc.bonus}` : '', from: inc?.sources?.join('; ') ?? ''
      };
    });

    const con = scores.con === null ? null : Math.floor((scores.con + (increases.con?.bonus ?? 0) - 10) / 2);
    const choices = AM.builderSpellChoices ?? [];
    const spellNames = [...(AM.creationSpells?.names ?? []),
      ...choices.flatMap(c => (AM.creationBonusSpells?.[c.key] ?? []).map(u => c.options.find(o => o.uuid === u)?.name))].filter(Boolean).sort();
    const gear = ['class', 'background'].flatMap(s => BuilderEquipment.chosen(s)).map(i => i.qty > 1 ? `${i.qty}× ${i.name}` : i.name);

    const tables = Object.values(AM.loreTables ?? {}).flat().filter(Boolean);
    const story = [
      ...['gender', 'pronouns', 'age', 'height', 'weight', 'eyes', 'hair', 'skin', 'alignment'].map(n => [L(`am.app.biography.${n}`), text(n)]),
      ...['traits', 'ideals', 'bonds', 'flaws', 'backstory'].map(n => [L(`am.app.biography.${n}`), text(n)]),
      [L('am.app.biography.connections-label'), text('connections')], [L('am.app.biography.mementos'), text('mementos')],
      ...tables.map(t => [t.heading, text(`lore[${t.key}]`) || String(AM.loreRolls?.[t.key] ?? '')]),
      [L('am.app.biography.destiny-motivation'), text('destinyMotivation')], [L('am.app.biography.destiny-goals'), text('destinyGoals')],
      [L('am.app.biography.destiny-connection'), text('destinyConnection')], [L('am.app.biography.destiny-fulfillment'), text('destinyFulfillment')],
      [L('am.app.biography.destiny-inspiration-feature'), text('destinyInspiration')]
    ].filter(([, v]) => v).map(([label, value]) => ({ label, value: short(value) }));

    return {
      name: text('character-name') || '—',
      img: text('character-art') || 'icons/svg/mystery-man.svg',
      summary: origins.map(o => o.name).filter(Boolean).join('  ·  '),
      pending: [...steps.values()], count: [...steps.values()].reduce((n, s) => n + s.items.length, 0),
      origins, abilities,
      hp: this.#hp(con),
      maneuvers: (AM.creationManeuvers?.names ?? []).join(', '),
      spells: spellNames.join(', '),
      gear: gear.join(', '),
      gold: AM.SELECTED.class?.uuid ? BuilderEquipment.gold : null,
      story
    };
  }

  /** The labels picked among one source's grants. */
  static #picks(type) {
    const store = AM.itemGrants?.[type];
    if (!store?.absorb) return [];
    const mixed = type === 'heritage' && AM.mixedHeritage?.enabled;
    return [...(store.features ?? []), ...(store.grants ?? [])]
      .filter(g => !(mixed && GrantAbsorber.isGiftGrant(g)))
      .flatMap(g => (store.choices?.[g.id] ?? []).map(k => g.options?.find(o => o.key === k)?.label));
  }

  static #hp(con) {
    const die = parseInt(String(AM.SELECTED.class?.hitDie ?? '').replace('d', ''), 10) || 0;
    if (!die) return '';
    const { method = 'max', value = 0 } = AM.hpChoice ?? {};
    const base = method === 'max' ? die : method === 'avg' ? Math.floor(die / 2) + 1 : value;
    if (!base) return '—';
    if (con === null) return `${base} + CON`;
    return `${base} ${con < 0 ? '−' : '+'} ${Math.abs(con)} CON = ${Math.max(1, base + con)}`;
  }
}
