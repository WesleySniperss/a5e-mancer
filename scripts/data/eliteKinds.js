/**
 * The fifteen kinds of elites: whom each goes for, and the three abilities no
 * other kind has (agreed with the user 2026-12-30, "at least three unique ones,
 * and all three from the start"). What an ability does is in eliteDeeds.js, its
 * words in the language file under am.deed.
 */
export const KINDS = {
  giant: { who: 'last', deeds: ['hurl', 'quake', 'bury'] },
  beast: { who: 'alone', deeds: ['scent', 'run', 'drag'] },
  monstrosity: { who: 'last', deeds: ['gaze', 'bellow', 'swallow'] },
  dragon: { who: 'most', deeds: ['wall', 'gale', 'breath'] },
  aberration: { who: 'most', deeds: ['face', 'eye', 'mind'] },
  demon: { who: 'most', deeds: ['torment', 'slaughter', 'maw'] },
  devil: { who: 'most', deeds: ['pays', 'chain', 'reckoning'] },
  celestial: { who: 'most', deeds: ['judgement', 'arms', 'dawn'] },
  construct: { who: 'moved', deeds: ['motion', 'through', 'magnet'] },
  elemental: { who: 'moved', deeds: ['eruption', 'arc', 'torrent'] },
  fey: { who: 'alone', deeds: ['trade', 'dance', 'voice'] },
  humanoid: { who: 'most', deeds: ['get', 'shield', 'rest'] },
  ooze: { who: 'moved', deeds: ['divide', 'acid', 'slick'] },
  plant: { who: 'moved', deeds: ['roots', 'spores', 'drink'] },
  undead: { who: 'alone', deeds: ['rise', 'due', 'lights'] }
};

/** Each ability's picture, out of the set the sheets draw items with (assets/icons/actions) */
const PICTURES = {
  hurl: 'corpse-explosion', quake: 'stomp', bury: 'cavern', scent: 'wolf', run: 'charge', drag: 'claws', gaze: 'angry-eye', bellow: 'aura', swallow: 'trap',
  wall: 'dragon-breath', gale: 'dragon-wing', breath: 'fire-bolt', face: 'mask', eye: 'eye-occult', mind: 'psychic-damage', torment: 'heart-stab', slaughter: 'bloody-sword', maw: 'evil-fire',
  pays: 'coin', chain: 'chains', reckoning: 'skull-fire', judgement: 'divine-smite', arms: 'disarm', dawn: 'sun', motion: 'foot-steps', through: 'ram', magnet: 'force-damage',
  eruption: 'explosion', arc: 'lightning-chain', torrent: 'ocean', trade: 'teleportation', dance: 'musical-double-note', voice: 'compliment', get: 'three-swords', shield: 'grab', rest: 'recovery',
  divide: 'twin-spell', acid: 'acid-damage', slick: 'wound', roots: 'vines', spores: 'mushroom', drink: 'vampire', rise: 'raise-dead', due: 'skull-hand', lights: 'lantern'
};
const SET = 'modules/a5e-mancer/assets/icons/actions/';
export const deedPicture = (id) => `${SET}${PICTURES[id]}.svg`;
/** An elite itself, where no ability is meant */
export const ELITE_PICTURE = `${SET}death-knight.svg`;

const LAWFUL = /\blawful evil\b|devil|infernal|erinyes|\bimp\b|lemure|rakshasa|hell hound/i;

/** What a creature is, by its type. a5e has one type for demons and devils: its alignment, which a monster carries as a trait, tells them apart, or its name */
export function kindOf(actor) {
  const types = [...(actor?.system?.details?.creatureTypes ?? [])].map(t => String(t).toLowerCase());
  for (const type of types) {
    if (type === 'fiend') return [actor.name, ...actor.items.filter(i => i.type === 'feature').map(i => i.name)].some(n => LAWFUL.test(n)) ? 'devil' : 'demon';
    if (KINDS[type]) return type;
    if (type === 'thoughtform') return 'aberration';
    const within = Object.keys(KINDS).find(k => type.startsWith(k)); // "humanoid (shapechanger)"
    if (within) return within;
  }
  return 'humanoid';
}
