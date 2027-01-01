/**
 * The forty-five abilities of elites (KINDS says whose they are; am.deed has
 * their words). Everything about one is in one place:
 *
 *   plan(f)   whom and what it would catch now, out of an EliteField:
 *             { struck: tokens or { t, ... }, ground: polygons, safe: polygons,
 *               lines: [from, to], short: it does not get there }. Asked at every
 *             redrawing of the map, so it only looks.
 *   fits(f)   whether it makes sense to get it ready now (left out: always)
 *   save      the ability saved with; without one nobody saves
 *   type      damage of this type instead of its main attack's: whoever is thrown at a
 *             wall is not hurt by its teeth; 'element' is its own
 *   times     how many times the damage of one hit of its main attack
 *   bare      no damage to whoever it catches: whatever it does is in the rest.
 *             With `rolls` a hit is rolled all the same, for that rest to use
 *   act(c, p) what the elite does at once, before anybody has saved
 *   fail, pass, always (c, row)   what a creature gets besides the damage: whole on
 *             a failed save and half on a success. They return the words for the card
 *   before(c) before anybody is dealt with, done(c) after everybody has been
 *   asks(row) what a creature's player can answer instead of a save
 *   now       nobody saves and nobody answers: it is over as soon as it is pressed
 *   still     no dice at all: its damage is counted, not rolled
 *   marks     its place is marked when it gets ready, and stays
 *
 * `c` is an EliteDoing. Of a row, besides its creature: `mode` 1 is advantage on
 * the save, `exact` its damage whatever was rolled, `share` that it is shared.
 */
const hp = (t) => Number(t.actor?.system?.attributes?.hp?.value) || 0;
const went = (list, t) => new Map(list ?? []).get(t.id);
/* Nearest first: whoever is drawn or thrown does not stop at one that goes after him */
const ring = (f, feet, only = () => true, list = f.heroes) => { const g = f.around(feet); return { ground: [g], struck: f.near(Infinity, f.under(g, list).filter(only)) }; };
const burst = (f, feet) => {
  if (!f.target) return { struck: [] };
  const g = f.around(feet, f.target);
  return { ground: [g], struck: [f.target, ...f.near(Infinity, f.under(g), f.target)], lines: [[f.me, f.target]] };
};
const one = (f, more = {}, ok = true) => (f.target ? { struck: ok ? [{ t: f.target, ...more }] : [], lines: [[f.me, f.target]], short: !ok } : { struck: [] });
const strip = (f, feet, width) => {
  if (!f.target) return { struck: [] };
  const g = f.line(f.target, feet, width), struck = f.under(g);
  return { ground: [g], struck, short: !struck.includes(f.target) };
};
const hurters = (f) => { const n = new Map(f.kept.hurt ?? []); return f.heroes.filter(h => n.get(h.id) > 0).sort((a, b) => n.get(b.id) - n.get(a.id)).map(t => ({ t, exact: n.get(t.id) })); };
const weak = (t) => ['restrained', 'poisoned'].some(s => t.actor.statuses.has(s));

export const DEEDS = {

  /* ── giants ──────────────────────────────────────────────── */
  hurl: {
    save: 'dex', type: 'bludgeoning',
    plan: (f) => {
      if (!f.target) return { struck: [] };
      const held = f.near(10, [...f.heroes, ...f.friends].filter(t => t !== f.target))[0] ?? null;
      return { struck: [f.target, ...(held ? [{ t: held, thrown: true }] : [])], lines: [[held ?? f.me, f.target]], held };
    },
    act: async (c, p) => {
      if (!p.held) return c.did('rock');
      await c.move([[p.held, c.beside(p.held, c.target)]]);
    },
    always: (c, row) => (row.thrown ? c.status(row, 'prone') : null)
  },
  quake: { save: 'dex', type: 'bludgeoning', times: 0.5, plan: (f) => ring(f, 30, t => (Number(t.elevation) || 0) <= (Number(f.me.elevation) || 0)), fail: (c, row) => c.status(row, 'prone') },
  bury: { save: 'dex', type: 'bludgeoning', plan: (f) => burst(f, 10), fail: (c, row) => c.tie(row, 'buried', { statuses: ['restrained'] }) },

  /* ── beasts ──────────────────────────────────────────────── */
  scent: {
    save: 'dex',
    plan: (f) => {
      const prey = f.heroes.reduce((a, b) => (!a || hp(b) < hp(a) ? b : a), null);
      return prey ? { struck: [{ t: prey, near: f.near(5, f.heroes, prey) }], lines: [[f.me, prey]], prey } : { struck: [] };
    },
    act: (c, p) => c.leap(p.prey),
    asks: (row) => (row.near ?? []).map(t => ({ what: `take:${t.uuid}`, say: 'takes', name: t.name })),
    fail: (c, row) => c.tie(row, 'held', { statuses: ['grappled'] })
  },
  run: { save: 'dex', type: 'bludgeoning', plan: (f) => strip(f, f.speed, 5 * f.me.width), act: (c) => c.dash(c.target, c.field.speed), fail: (c, row) => c.status(row, 'prone') },
  drag: {
    save: 'str',
    plan: (f) => one(f, { mode: f.target && f.near(5, f.heroes, f.target).length ? 1 : 0 }, !!f.target && f.comes(f.target)),
    act: (c) => c.leap(c.target),
    fail: (c, row) => c.drag(row, 30)
  },

  /* ── monstrosities ───────────────────────────────────────── */
  gaze: {
    bare: true, plan: (f) => ring(f, 60),
    asks: () => [{ what: 'look', say: 'looks' }, { what: 'away', say: 'looks-away' }],
    fail: (c, row) => (row.answer === 'away' ? c.tie(row, 'away', { lasts: 'next' })
      : c.tie(row, 'frozen', { lasts: 'next', changes: [{ key: 'flags.a5e.effects.movement.allDistances', value: 0, type: 'override' }] }))
  },
  bellow: {
    save: 'wis', bare: true,
    plan: (f) => { const p = ring(f, 60); return { ...p, struck: p.struck.map(t => ({ t, mode: f.near(5, f.heroes, t).length ? 1 : 0 })) }; },
    fail: (c, row) => c.status(row, 'frightened', 'next')
  },
  swallow: { save: 'dex', type: 'acid', plan: (f) => ({ ...one(f, {}, !!f.target && f.feet(f.me, f.target) <= 10), ground: [f.around(10)] }), fail: (c, row) => c.swallow(row) },

  /* ── dragons ─────────────────────────────────────────────── */
  wall: { save: 'dex', type: 'element', plan: (f) => strip(f, 60, 5), act: (c, p) => c.lay('fire', p.ground?.[0], 'second') },
  gale: {
    save: 'str', type: 'bludgeoning', bare: true, rolls: true, plan: (f) => { const p = ring(f, 20); return { ...p, struck: p.struck.reverse() }; },
    fail: async (c, row) => {
      const to = await c.push(row, 20);
      return [c.did('pushed', to.feet), ...(to.wall ? [await c.hurt(row), await c.status(row, 'prone')] : [])];
    },
    done: (c) => c.rise(20)
  },
  breath: {
    save: 'dex', type: 'element', times: 3,
    plan: (f) => { const p = burst(f, 10); return { ...p, struck: p.struck.map(t => ({ t, share: true })) }; }
  },

  /* ── aberrations ─────────────────────────────────────────── */
  face: {
    bare: true, now: true,
    plan: (f) => {
      const at = f.target && f.near(Infinity, [...f.heroes, ...f.friends, f.me], f.target)[0];
      return at ? { struck: [{ t: f.target, at: at.uuid, whom: at.name }], lines: [[f.target, at]] } : { struck: [] };
    },
    always: (c, row) => c.did('must-strike', row.whom)
  },
  eye: {
    bare: true, now: true,
    plan: (f) => { if (!f.target) return { struck: [] }; const g = f.cone(f.target, 60); return { ground: [g], struck: f.under(g) }; },
    act: (c, p) => c.lay('null', p.ground?.[0], 'second'),
    always: async (c, row) => [c.did('inside'), await c.unfocus(row)]
  },
  mind: {
    save: 'wis', type: 'psychic', fits: (f) => f.heroes.length > 1,
    plan: (f) => {
      const lines = [];
      f.heroes.forEach((a, i) => { for (const b of f.heroes.slice(i + 1)) if (f.feet(a, b) <= 10) lines.push([a, b]); });
      return { struck: f.heroes.filter(h => lines.some(l => l.includes(h))), lines };
    }
  },

  /* ── demons ──────────────────────────────────────────────── */
  torment: { save: 'con', type: 'necrotic', plan: (f) => one(f), act: (c) => c.passOn(c.target) },
  slaughter: { save: 'dex', plan: (f) => ring(f, 10, undefined, f.everyone) },
  maw: { save: 'str', type: 'fire', plan: (f) => burst(f, 20), fail: (c, row) => (c.tokenOf(row) === c.target ? null : c.pull(row, c.target)) },

  /* ── devils ──────────────────────────────────────────────── */
  pays: {
    type: 'fire', times: 2,
    plan: (f) => (f.target ? { ...one(f), struck: [{ t: f.target, near: f.near(Infinity, f.heroes, f.target) }] } : { struck: [] }),
    asks: (row) => [{ what: `pay:${row.token}`, say: 'pays-self' }, ...(row.near ?? []).map(t => ({ what: `pay:${t.uuid}`, say: 'pays', name: t.name }))],
    /* The named one pays; nobody named, and two do */
    before: (c) => {
      const [asked] = c.rows, who = asked.answer?.slice(4), friend = asked.near?.[0];
      const row = (t) => ({ token: t.uuid, name: t.name });
      c.rows = who ? [who === asked.token ? row({ uuid: asked.token, name: asked.name }) : row(asked.near.find(t => t.uuid === who))]
        : [row({ uuid: asked.token, name: asked.name }), ...(friend ? [row(friend)] : [])];
    }
  },
  chain: {
    bare: true, rolls: true, type: 'fire', now: true, fits: (f) => f.heroes.length > 1,
    plan: (f) => {
      const to = f.target && f.near(Infinity, f.heroes, f.target)[0];
      return to ? { struck: [{ t: f.target, to: to.uuid }, { t: to, to: f.target.uuid }], lines: [[f.target, to]] } : { struck: [] };
    },
    always: (c, row) => c.tie(row, 'chain', { until: 'second', to: row.to, n: c.whole })
  },
  reckoning: { save: 'dex', type: 'fire', plan: (f) => { const struck = hurters(f).map(({ t }) => t); return { struck, lines: struck.map(t => [t, f.me]) }; } },

  /* ── celestials ──────────────────────────────────────────── */
  judgement: { save: 'cha', type: 'radiant', still: true, plan: (f) => { const struck = hurters(f).slice(0, 1); return { struck, lines: struck.map(({ t }) => [f.me, t]) }; } },
  arms: { save: 'wis', type: 'radiant', plan: (f) => ring(f, 30, t => f.armed(t)), fail: (c, row) => c.status(row, 'disarmed', 'next') },
  dawn: { save: 'con', type: 'radiant', plan: (f) => ({ ...ring(f, 60, t => f.feet(f.me, t) > 5), safe: [f.around(5)] }) },

  /* ── constructs ──────────────────────────────────────────── */
  motion: { save: 'dex', plan: (f) => ring(f, 60, t => went(f.kept.went, t) > 0) },
  through: {
    save: 'str', type: 'bludgeoning',
    plan: (f) => {
      if (!f.target) return { struck: [] };
      const g = f.line(f.target, Math.min(60, f.feet(f.me, f.target)), 5 * f.me.width), first = f.near(Infinity, f.under(g))[0];
      return { ground: [g], struck: first ? [first] : [], lines: [[f.me, first ?? f.target]], first, short: !first };
    },
    act: (c, p) => c.leap(p.first),
    fail: async (c, row) => c.did('pushed', (await c.push(row, 15)).feet)
  },
  magnet: {
    save: 'str', type: 'bludgeoning', bare: true, rolls: true, fits: (f) => f.heroes.some(t => f.metal(t)),
    plan: (f) => {
      const p = ring(f, 40);
      return { ...p, struck: p.struck.map(t => ({ t, metal: f.metal(t) })).filter(r => r.metal || f.feet(f.me, r.t) <= 5) };
    },
    fail: async (c, row) => [row.metal && !c.near(row) ? await c.pull(row, c.me, 20) : null, c.near(row) ? await c.hurt(row) : null],
    pass: (c, row) => (c.near(row) ? c.hurt(row) : null)
  },

  /* ── elementals ──────────────────────────────────────────── */
  eruption: {
    save: 'dex', type: 'element', marks: true,
    plan: (f) => {
      const at = f.act.spot ?? (f.target ? f.at(f.target) : null);
      if (!at) return { struck: [] };
      const g = f.spot(at, 10);
      return { ground: [g], struck: f.under(g), empty: true };
    },
    act: (c, p) => c.lay('fire', p.ground?.[0], 'fight')
  },
  arc: {
    save: 'dex', type: 'element',
    plan: (f) => {
      const struck = [];
      for (let last = f.target; last; last = f.near(10, f.heroes.filter(h => !struck.includes(h)), last)[0]) struck.push(last);
      return { struck, lines: struck.map((t, i) => [struck[i - 1] ?? f.me, t]) };
    }
  },
  torrent: {
    save: 'str', type: 'element',
    plan: (f) => { const p = strip(f, 60, 10); return { ...p, struck: p.struck.map(t => ({ t, mode: f.holds(t) ? 1 : 0 })) }; },
    act: (c) => c.dash(c.target, 60),
    fail: (c, row) => c.carry(row)
  },

  /* ── fey ─────────────────────────────────────────────────── */
  trade: { bare: true, now: true, plan: (f) => one(f), act: (c) => c.swap(c.target), always: (c) => c.did('traded') },
  dance: {
    save: 'wis', bare: true,
    plan: (f) => { const p = burst(f, 5); return f.target ? { ...p, struck: [f.target, ...f.near(5, f.heroes, f.target)] } : p; },
    fail: (c, row) => c.tie(row, 'dance', { statuses: ['incapacitated'], lasts: 'next' })
  },
  voice: { save: 'cha', bare: true, fits: (f) => f.heroes.some(t => t.actor.items.some(i => i.type === 'spell')), plan: (f) => one(f), fail: (c, row) => c.tie(row, 'voice') },

  /* ── humanoids ───────────────────────────────────────────── */
  get: {
    save: 'dex',
    plan: (f) => {
      const men = f.target ? f.near(60, f.friends, f.target).slice(0, 3) : [];
      return f.target ? { struck: [f.target], lines: men.length ? men.map(m => [m, f.target]) : [[f.me, f.target]], men } : { struck: [] };
    },
    act: async (c, p) => {
      if (!p.men.length) return c.did('alone');
      const moves = [];
      for (const m of p.men) if (!c.near({ token: m.uuid }, c.target)) moves.push([m, c.beside(m, c.target, moves)]);
      await c.move(moves, { own: moves.map(([m]) => m) });
      return c.did('men', p.men.map(m => m.name).join(', '));
    },
    strikers: (c, p) => (p.men.length ? p.men.map(m => m.actor) : [c.actor, c.actor])
  },
  shield: { save: 'str', bare: true, plan: (f) => one(f, {}, !!f.target && f.comes(f.target)), act: (c) => c.leap(c.target), fail: (c, row) => c.tie(row, 'shield', { statuses: ['grappled'], until: 'second' }) },
  rest: {
    save: 'dex', fits: (f) => hp(f.me) < (f.me.actor.system.attributes.hp.max ?? 0),
    plan: (f) => ({ ground: [f.around(5)], struck: f.near(5).slice(0, 1), empty: true }),
    act: (c, p) => (p.struck.length ? null : c.heal(Math.ceil((c.actor.system.attributes.hp.max ?? 0) / 4)))
  },

  /* ── oozes ───────────────────────────────────────────────── */
  divide: { bare: true, now: true, fits: (f) => hp(f.me) > 1, plan: (f) => (f.target ? { struck: [], lines: [[f.me, f.target]], empty: true } : { struck: [] }), act: (c) => c.divide(c.target) },
  acid: { save: 'dex', type: 'acid', plan: (f) => one(f, {}, !!f.target && f.feet(f.me, f.target) <= 60), fail: (c, row) => c.tie(row, 'acid', { changes: [{ key: 'system.attributes.ac.changes.bonuses.value', value: '-2', type: 'add' }] }) },
  slick: { bare: true, now: true, plan: (f) => ({ ground: [f.around(20)], struck: [], empty: true }), act: (c, p) => c.lay('slick', p.ground[0], 'second') },

  /* ── plants ──────────────────────────────────────────────── */
  roots: { save: 'str', plan: (f) => ring(f, 30, t => went(f.kept.own, t) < 10), fail: (c, row) => c.tie(row, 'rooted', { statuses: ['restrained'] }) },
  spores: { bare: true, now: true, plan: (f) => (f.target ? { ground: [f.around(10, f.target)], struck: [f.target], lines: [[f.me, f.target]] } : { struck: [] }), always: (c, row) => c.tie(row, 'spores', { until: 'second' }) },
  drink: {
    save: 'con', type: 'necrotic', fits: (f) => f.heroes.some(weak),
    plan: (f) => { const p = ring(f, 60, weak); return { ...p, lines: p.struck.map(t => [t, f.me]) }; },
    done: (c) => c.heal(c.dealt)
  },

  /* ── undead ──────────────────────────────────────────────── */
  rise: {
    bare: true, now: true, fits: (f) => DEEDS.rise.plan(f).body,
    plan: (f) => {
      const body = f.near(30, f.fallen).find(b => !f.heroes.some(h => f.on(h, b))) ?? null;
      return { struck: [], lines: body ? [[f.me, body]] : [], body, empty: !!body };
    },
    act: (c, p) => c.raise(p.body)
  },
  due: { bare: true, now: true, plan: (f) => one(f), always: (c, row) => c.tie(row, 'due') },
  lights: {
    save: 'con', type: 'cold',
    plan: (f) => {
      const g = f.around(60), lit = f.lit, safe = lit.map(t => f.around(10, t));
      return { ground: [g], safe, struck: f.under(g).filter(t => !lit.some(l => l === t || f.feet(l, t) <= 10)), empty: true };
    },
    act: (c) => c.darken(60),
    fail: (c, row) => c.status(row, 'frightened', 'next')
  }
};
