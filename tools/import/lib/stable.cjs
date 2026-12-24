const fs = require('fs');
const path = require('path');
const P = require('./paths.cjs');

/* What a rebuild would change only because a5e's own lists grew stays as the last build had it. The icons
   are voted for by the names of a5e's documents, so a5e's new gear and maneuvers moved ten of them (an
   Armored Corset drawn as a saw). And a grant's id is hashed over its keys, so a5e's new tools gave two
   tool grants new ids; a character's applied grants are known by id. A document new to this build, or a
   grant of a kind the last build did not have, is made as before. */
module.exports = function stable(name, iconOk = () => true) {
  const LAST = (() => {
    try { return new Map(JSON.parse(fs.readFileSync(path.join(P.OUT, `${name}.json`), 'utf8')).map((d) => [d._id, d])); }
    catch { return new Map(); }
  })();
  function keepStable(d) {
    const last = LAST.get(d._id);
    if (!last) return;
    if (last.img && last.img !== d.img && iconOk(last.img)) d.img = last.img;
    const now = d.system?.grants;
    if (!now) return;
    const before = Object.values(last.system?.grants ?? {});
    const kind = (g) => `${g.grantType}|${g.proficiencyType ?? ''}|${g.label ?? ''}|${g.level ?? 0}`;
    for (const [gid, g] of Object.entries({ ...now })) {
      if (last.system?.grants?.[gid]) continue;
      const was = before.filter((x) => kind(x) === kind(g) && !now[x._id]);
      if (was.length !== 1 || Object.values(now).filter((x) => kind(x) === kind(g)).length !== 1) continue;
      delete now[gid];
      now[was[0]._id] = { ...g, _id: was[0]._id };
    }
  }

  /** A whole build: each document, and the pictures its grants show of the others. */
  function keepAll(docs) {
    for (const d of docs) keepStable(d);
    const img = new Map(docs.map((d) => [d._id, d.img]));
    for (const d of docs) for (const g of Object.values(d.system?.grants ?? {})) {
      for (const e of [...(g.features?.base ?? []), ...(g.features?.options ?? [])]) {
        const now = img.get(String(e.uuid ?? '').split('.').pop());
        if (now && e.img) e.img = now;
      }
    }
  }
  return { keepStable, keepAll };
};
