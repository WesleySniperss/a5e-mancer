# Checks

`node tools/checks/<name>.mjs`, from the module root.

Most need nothing. The ones that render the sheet — `fireall`, `controls`,
`truedom`, `tabsync`, `npcsync`, `roundtrip`, `settingsdo` — want `handlebars`
and `parse5` reachable, and a `world-chars.json` in the module root: the real
characters out of the world, which is what makes their answers worth anything.

The rule the whole directory exists to enforce is at the bottom of
`actions.mjs` below, and it is worth reading first: **a static check says where
to look, never what is true.**

## `loadorder.mjs`

Loads exactly what `module.json` declares in `esmodules`, in the order it
declares them, against a stub of Foundry.

This is the check that was missing when the NPC sheet came to extend the
character sheet. `module.json` listed `scripts/app/A5eCharacterSheet.js` first,
so Foundry reached it before the entry point, and a class that extends
something needs it initialised at that moment:

    ReferenceError: Cannot access 'A5eCharacterSheet' before initialization

before a single hook ran. Nothing else would have caught it — every file parses,
every template compiles, and importing the entry point by hand happens to work.
**Only the declared order fails.**

## `cycles.mjs`

Static import cycles, and which of them cross an `extends`.

A cycle where every use is inside a function body resolves by luck of ordering
and is reported as `soft`. One where a class extends something it imports from
its own ring does not resolve at all, and is reported as `HARD` — a non-zero
exit.

There were 32 cycles here, all of them formed with `a5e-mancer.js`, because it
is both the entry point and the home of `AM`. `AM` now lives in `scripts/am.js`
and imports nothing, so there are none.

## `stubs.mjs`

Enough of Foundry — `foundry.utils`, `ActorSheet`, `Hooks`, `ui`, a DOM — for a
module to load and for `activateListeners` to run its whole length. Each gap in
it used to end a run early with a bare "x is not defined", which read as a pass
because nothing after the throw was ever reached.

## `anyfirst.mjs`

Loads every script in the module as if it were the first thing loaded, each in
its own process.

`module.json`'s order is one order. A browser holding half the module in cache,
a manifest a running world read before the last change, another module importing
one of these files — each picks a different first file, and a class that extends
one from another module only survives some of them.

That is how the NPC sheet broke the character sheet: the module threw at load,
before anything registered, so the symptom was not an error in a sheet but a
sheet that would not open. Re-create the pre-fix shape and this check says

    CANNOT BE FIRST  scripts/app/A5eCharacterSheet.js
                     ReferenceError: Cannot access 'A5eCharacterSheet' before initialization

`hooks.mjs` fires the module's `init`, `setup` and `ready` hooks and reports what
throws, plus whether both sheets ended up registered. `loadorder.mjs` proves the
files import; only this proves a line of hook code runs.

## `dupmembers.mjs`

Two methods with the same name in one class body.

JavaScript does not complain: the later one replaces the earlier, and everything
the earlier did stops happening. `A5eCharacterSheet` had two `close()` methods
three thousand lines apart. The second won, so the `ResizeObserver` the first
disconnected was never disconnected — every sheet opened and closed left one
behind, still firing its layout callback against an element no longer in the
document.

Nothing else here would find that. It parses, it runs, and it shows up only as a
session that gets slower the longer it goes on.

## `cascade.mjs`

Which declarations actually win for an element, across quadrone.css and every
stylesheet `module.json` declares, in load order, by specificity.

    node tools/checks/cascade.mjs value|max|sep|label

I twice "fixed" the counter figures by writing rules and reasoning about what
they would override, and both times the reasoning was wrong. Resolving the
cascade instead found it in one run: Tidy styles a number input as a **flex box
1.75rem tall** while its neighbours are inline-blocks 1.375rem tall, so the
current value and the maximum were drawn at different heights. Three boxes, two
heights, two display types — the figures were never a typeface problem.

Its own first version was wrong too, in a way worth keeping in mind: it parsed
comments as declarations, so a comment containing `display: flex` was reported
as the winning rule. A check that can be wrong quietly is worse than no check.

## `tabsync.mjs` and `npcsync.mjs`

What a5e holds with content, against what the sheet actually renders. Not
"does it parse" — does the writing reach the screen.

They need a dump of real actors beside them (`world-chars.json`, and a copy of
a5e's monster pack), so they run from the scratch directory rather than here;
they are kept for the method, which is the part worth repeating. What they found:

- Our own builder writes `system.details.ideals/bonds/flaws/goals` at creation,
  and the sheet read a flag of its own instead. Eleven characters carried them
  and **nine saw none of it**.
- `system.details.appearance` — a5e's Notes page has an editor for it; we had the
  seven short fields and not the editor.
- Damage immunities, resistances, vulnerabilities and condition immunities were
  read by nothing at all. **373 of a5e's 982 creatures carry damage immunities
  and 387 carry condition immunities.** On a statblock that is not a detail.

Both of my first attempts at these checks reported failures that were the
check's own fault — one stripped HTML tags to an empty string on one side and to
a space on the other. Read a failure twice before believing it.

## `truedom.mjs`, `roundtrip.mjs`, `singlebind.mjs`

Three ways a control can be dead while everything parses.

**`truedom.mjs`** runs `activateListeners` against a DOM built from the HTML the
sheet actually rendered. Every earlier harness here answered *every*
`querySelector` with a node; a browser answers `null` for anything not in the
markup, and 49 of the selectors this sheet asks for match nothing on a real
character. One of those used without `?.` throws and kills every listener bound
after it — the padlock is bound at line 2544, a long way down that list.

**`roundtrip.mjs`** writes what each handler writes, rebuilds the context, and
checks the sheet reads it back. A switch that writes to a path nothing reads
looks exactly like a switch that does nothing.

**`singlebind.mjs`** finds handlers bound with `querySelector` — the singular —
over markup that holds more than one of that element. `querySelector` returns
the first match; if the control the player uses is the second, the click does
nothing and there is no error anywhere.

All three pass for the padlock and for all 15 settings switches, which is worth
recording: when those were reported dead, the fault was not in this code.

## `settingsdo.mjs`

Does each switch on the Settings tab actually **change** the sheet?

`roundtrip.mjs` answers a different question, and answering it was not enough:
`showSpellTab` and `showManeuverTab` round-tripped perfectly while doing
nothing, because the sheet computed `flag || hasItems` — which lets a flag *add*
a tab and never take one away. Ticking worked; unticking did not, so the switch
was a lie for anyone who carried a spell.

This flips each switch, renders the sheet both ways, and reports whether the
HTML differs. A switch whose two renders are identical does nothing here.

Note what it does NOT claim: seventeen of the twenty-five settings are a5e's
own flags, read by the system rather than by this sheet — hit dice, spell
resources, macros, carrying capacity, crit thresholds. Those change a5e's
behaviour, not this page's appearance, and the Settings tab now says so under
each heading.

## `actions.mjs`

Every `data-action` the sheets draw, against every one they listen for. A button
whose action nobody binds does nothing and says nothing; a listener for an
action nobody draws is dead code that reads as coverage.

**It cost more than it found on its first run, and that is the lesson.** It
looked only for `data-action="…"` spelled out in the script, and reported
`cycle-fatigue` and `cycle-strife` as unbound — while a handler three hundred
lines further down bound both through `` `[data-action="${action}"]` `` in a
loop. Acting on that report added a second handler to each button, so one click
would have moved the track by two. A functional test caught it before release;
the check had not.

The same day, a quick partial-reference check reported 21 missing partials, all
of which are registered in a loop over a list of names. Two false positives from
two naive scans.

So: **a static check says where to look, never what is true.** Fire the handler
before changing anything.

## `fireall.mjs`

Clicks every action the sheet draws.

Static checks have twice told me a control was dead when it was not, and the
correction cost a release. So this one presses the buttons: build a DOM from the
sheet's own HTML, bind the listeners, then for each `data-action` call its
handlers and record whether anything happened — a document write, an a5e API
call, a re-render — or nothing at all.

On the largest character in the world, 51 distinct actions: **37 did something,
5 threw only where the harness has no dialog or no `ChatMessage.getSpeaker`, and
9 were silent for reasons that check out** — a confirm dialog the harness cannot
answer, a value already at its floor, a panel that toggles in the DOM without
writing.

"Silent" is not proof of a bug. It is a list of places to look, which is all any
check is.

## `a5eapi.mjs`

Every a5e method this module reaches for, against the methods a5e declares.

Nearly all of them are called with `?.` — `actor.configureSenses?.()` — so a
wrong name does not throw. The control simply does nothing, silently, which is
the most common shape of bug reported on this project.

Checked against the system's own source: all 23 actor methods and all 7 primary
item methods exist. `item.use`, `item.roll`, `item.toChat` and `item.share` do
not, and are only ever reached as fallbacks after the real method is found
missing.

Note the scanner is deliberately loose and will name this module's own methods
too; read its list as candidates, not findings.

## `lib/sheetdom.mjs`

Not a check. The DOM `fireall` and `controls` both drive: the real template
rendered for a real character out of the world, the real `activateListeners`
bound over it, and an actor that records the path of every write.

It answers questions about wiring, not about appearance. There is no layout
here and no CSS, so it can say whether a click reaches a handler and what that
handler writes, and it can say nothing at all about whether the result is
legible on screen.

## `controls.mjs`

Named controls, pressed, against what each is actually for.

`fireall` asks the weaker question — did anything happen — and cannot ask a
stronger one. That turned out not to be enough. The coin fields "did
something": they called `update`. They had also been writing
`system.currency.undefined` for the whole life of the Quadrone sheet, because
the input carries `data-denom` and the handler read `dataset.currency`. a5e
drops an unknown field without a word, so the coin simply snapped back on the
next render.

So each case here states what must be true afterwards — the exact path
written, the exact rows hidden — and every one of them is a bug that shipped:
the coins, the features search that filtered markup the rewrite had already
replaced, and `+5` / `-3` in the hit-point field reaching a5e’s own
`applyHealing` and `applyDamage`. It also settles two of `fireall`’s standing
"no listener" reports: the inventory and effects searches listen for `input`,
which that pass never sends.

## `dangling.mjs`

Selectors and `dataset` keys the JS reaches for that no markup ever writes.

This is the shape almost every bug reported on this project has taken: the
handler is bound, it runs, it finds nothing, and it fails in silence. Nothing
in the console, nothing on screen, and from the outside it looks exactly like
"it doesn’t click".

Deliberately narrow — our own `.am-*` classes and every `dataset` read, and
nothing of Foundry’s or Tidy’s markup, which we do not own and cannot judge.
Its first run found eleven, of which two were live bugs (the coins, the
features search) and the rest were handlers still bound to markup the Quadrone
rewrite had removed: the feat search and its filter buttons, three sets of
collapse arrows, and the fatigue, exertion and spell-slot pip rows that bars
and stepper buttons replaced.

It reads comments as prose, not code — the first version did not, and
immediately reported a class named in a comment that said the class was gone.

## `v2actions.mjs`

The builder windows dispatch clicks through ApplicationV2’s `actions` map, and
that map **is** the dispatch table: a `data-action` with no entry has nowhere
to go. Unlike the sheet, where a handler name can be built from a variable —
which is what made two earlier checks lie — this one is exact.

Three idioms are not entries in that map and are not counted against it:
`submit` and `saveOptions` sit on `<button type="submit">` and are told apart
by `event.submitter.dataset.action`; `tab` is ApplicationV2’s own. All three
were reported as missing handlers on the first run, and all three were fine.
It also has to gather `templates/tab-*.hbs` from the directory, because
`A5eMancer` builds those paths from a name and no literal ever appears.

What it did find, once it stopped lying: `toggleEquipmentChoice`, declared in
the map, defined on the class, drawn nowhere — and stale twice over, stripping
a class the template does not use and reading a dataset key the button does
not carry. Removed.

## `bench.mjs`

What one redraw costs — `getData()` and the template — on every character in the
world.

The headline is not the milliseconds. Those wander: the mean over all 61
characters moved between 11.9 ms and 15.8 ms on one unchanged tree, which is
more than several of the changes measured against it, and one reading made a
change look like a 26% win that a rerun did not support. **The markup size does
not wander.** It is the same bytes every time, it is what the browser parses and
lays out on every redraw, and it is what a change should be argued from.

It also warms both halves before timing either. The first version warmed only
`getData`, so whichever character came first paid for compiling the template and
reported three times its real cost — it named a six-item character as the most
expensive sheet in the world.

## `tabcost.mjs`

What each tab costs on its own, for deciding whether to build only the tab that
is open.

On the heaviest sheet in this world: the header, sidebar and tab strip together
are **0.21 ms and 71 kB**; the ten tab panels are **3.42 ms and 400 kB**, of
which Features alone is **2.18 ms and 287 kB**.

So a redraw while sitting on Favorites would cost 0.21 ms and 72 kB instead of
3.63 ms and 471 kB — and a tab switch, which is free today because Foundry
toggles one class, would cost a full re-render.

**Three attempts at this measurement were wrong before one was right**, and they
are worth knowing about because the first produced a number that nearly got
acted on:

1. It timed the whole sheet first, cold, and got 14.8 ms. A later script that
   had already run seventeen templates got 4.2 ms for the same template. The
   difference was V8 warming up on the Handlebars runtime, and the conclusion
   drawn from it — *"the chrome costs 11 of the 15 ms, so lazy tabs would make
   things worse"* — was pure artifact.
2. It built the stripped template with `String.replace()` against a source with
   CRLF endings, using text that had been split and rejoined with LF. Nothing
   matched, nothing was stripped, and "the chrome" was measured as the whole
   sheet — 473 kB of it.
3. Only the third, warming everything first and cutting by line index, agreed
   with itself twice.

Timing is the least trustworthy thing in this directory. Prefer a number that
cannot drift.

## `spellrowlook.mjs` and `lib/png.mjs`

A spell row in the browser: C and R as coloured letters with no ring, readable
at 4.5:1 or better on a plain, prepared and always-prepared row; those rows in
a5e's own green and purple; and the prepare button among the row's buttons,
reachable, in a5e's active colours. Colours are read back from a5e's custom
properties; legibility from the screenshot's pixels, which `lib/png.mjs` decodes
— a computed style cannot say what is behind a letter once a gradient and a
textured window are stacked there.

Two things this check got wrong before it got them right, both worth knowing:
sampling the pixels *beside* a letter read the other letter (C and R sit
together), and every button in a row read as unreachable until the row was
scrolled to — Tidy gives row containers `content-visibility: auto`, and headless
Edge hit-tests straight through one that has not been. Neither was the sheet.

## `components.mjs`

V S M on the spells this world's actors actually carry. `spellrowlook.mjs`
passed the whole time components were reported missing, because it drew spells
straight from a5e's pack. Most spells on actors are stubs — 190 of 211, their
actions and nothing else — so there was nothing to draw. Components now come
from the compendium entry a stub records, for display only; this renders the
world's characters with the pack copy behind `game.packs` and counts. Against
the released code, 0 of 49 such spells showed components; now 49 of 49.

A stub is judged by its components being all unset, not absent: Foundry fills a
stub's missing fields with the schema's defaults when it loads, so the check's
close case is built that way.

It also counts what the sheet asks the server for. The first release read each
source through `fromUuid`, which for a compendium entry is a request and a whole
Item apiece, all before the sheet could draw — 52 across these sheets, 21 on
one. Now: 15 requests, one per pack a sheet's stubs name, none on a redraw.

## `worldload.mjs`

What the module asks the server for while a world loads — reported as
"something takes long to load". Two loaders run at `ready` for every user. The
check runs both over copies of a5e's 21 Item packs (`packcopy2/`, copied from
`systems/a5e/packs`) behind a pack that does what Foundry's
`CompendiumCollection.getIndex` does, including not sharing a request still in
flight, and counts requests and the JSON they would carry.

- `DocumentService`, the builder's origin lists, asked every Item pack for its
  index with `system` — every field of every item — for five types side by side,
  so each pack about five times: 105 requests, 119.2 MB of JSON, kept in memory
  for the session, when it reads only `_id`, name, type and img. Now it takes the
  index Foundry already holds: no requests.
- `SpellService.loadSpellcastingFeatures` read its 31 features one request at a
  time. Now one request per pack: 2.

The lists and the spell tables it reads are hashed and must match what the
released code read. `AM_SCRIPTS=<dir> node tools/checks/worldload.mjs --digest`
runs another tree's `scripts/` and prints its numbers.

## `bannercolor.mjs`

The colour under the sheet's banner, in headless Edge. Reported as "it was grey
and is red now", then "let it follow the player's colour, 10–20% over the grey".
Nothing of ours had changed: Tidy paints the root its red, and the grey was
Carolingian UI's glass effect (a client setting), whose `.window-app` rule
outranks Tidy's. Measured before: rgb(116, 27, 43) without the glass, rgba(11,
10, 19, 0.95) with it. Now Tidy's own basic-theme grey, #1a1b20, with 15% of the
owning player's `--user-color-<id>` (the viewer's when no player owns the
actor), the same with the glass on or off. `--shots` writes a PNG per case.

## `notesdup.mjs`

Every character in the world, rendered locked, with the text of every block on
the Details, Backstory and Notes pages compared: a block whose text another
block already holds is shown twice. The builder writes what it asked for into
a5e's fields and again onto its own flag, and the sheet drew both — against the
released code, 49 doubled blocks. It also turned up bonds, flaws and ideals that
hold the literal text "[object Object]", written by an earlier builder, shown
three times on one page; those now read as empty.

## `livecontrols.mjs` and `lib/livebrowser.mjs`

The sheet's own script, running in headless Edge on a real DOM. The module is
served over HTTP, `A5eCharacterSheet` loads with the stand-ins from
`stubs.mjs` (which leave a real `document` and `window` alone),
`activateListeners` is called with the jQuery-shaped wrapper Foundry v1 passes,
and the probe dispatches real pointer events.

It answers what neither of the other two harnesses can: does every listener
bind in a real browser, and does a real click reach its handler and write?
Reported as "the stars neither spend nor restore", it found both do — 2 → 1 on
a lit star, 2 → 4 on a spent one, a Settings box writing its flag — so what
fails in a world lies between the click and the saved document. The stars now
say so: drawn at once, put back with the reason when a write is refused, which
this also checks.

## `exertion.mjs`

Where exertion can be typed in. A character's pool size is a5e's figure while
it has a class to work it out from, and a field when it has none — a5e's own
rule. A monster has no `attributes.exertion` in a5e's data model at all, so its
exertion is kept on this module's flag, both fields and the steps writing there.
Against the released code all seven cases failed.

Then reported: unlocked, it still cannot be corrected. Unlocked, the pool size
is a field on every sheet now. Where a5e works the pool out, a stored max is
overwritten on every prepare (`prepareMaxExertion` in `character.ts`), so a
typed size becomes one exertion bonus of this sheet's (`amSheetExertion1`),
counted from a5e's own figure, which a5e adds itself and lists under Bonuses —
and is removed, not left at 0, when the size is set back.

## `hpedit.mjs`

Hit points, locked and unlocked. Locked, clicking the figure offers only the
current value, to be replaced or healed and hurt by `+N`/`-N`; unlocked, the
maximum and temporary pool as well. A sign goes to a5e's `applyHealing` and
`applyDamage`, the latter taking temporary hit points first.

It also checks that a starred item's star is lit on every tab it is drawn on,
on two characters so Inventory, Magic, Martial and Features are all covered.
Only the Favorites tab's rows used to carry `starred`; with that taken out
again, both star cases fail.

## `vitals.mjs`

The HP bar and the initiative badge in headless Edge, with and without
Carolingian UI's stylesheet. Carolingian gives every button in an old-style
window's form a 15% black wash; the HP figure is a button over 148px of the
176px bar, which left its last 28px reading as a pale square — a brightness step
of 39 at +147px, against 3 for a clean gradient. And Tidy's initiative column is
3rem with `overflow: hidden` around a 3.25rem badge, which cut 2px off each side
of the hexagon on both sheets. With the two rules taken out, five of six cases
fail.

Then the slot stars, reported a third time as not working. The world's own
actor log (read from the LevelDB `.log` in write order) had every click writing
the right count — 1 → 2 → 1 on a cleric — and nothing on the sheet changing:
the same Carolingian rule outweighed the lit and spent styles and drew both
alike, and even without it the star glyph kept Tidy's icon colour in both
states. The sheet now carries the class `default`, which that rule excludes,
and the glyph takes the pip's colour. The check compares a lit and a spent
star, and every button on both sheets with and without Carolingian: before,
180 of 211 on the character sheet differed.

## `spellbooks.mjs`

The Magic tab's spell books against a5e's Spells page: the strip drawn when
unlocked or when there is more than one book; one book's spells at a time, the
pick surviving a redraw; a book's `showSpellSlots` deciding the stars and its
points shown with it; unlocked, the plus adding a book through
`SpellBookManager.add` and opening its settings, the cog opening a5e's fields,
the bin asking — naming the spells that go with the book — before `remove`.

And moving a spell between books, which a5e has no control for: dropped on a
book in the strip, picked in the spell's summary, or — for every spell that
names no book — filed as the actor's own copy in a5e's compendium keeps it.
Run over the pack-imported monsters in this world, that last sorts Archfey
Enchanter's 42 loose spells 12 into Innate Spellcasting and 30 into
Spellcasting, exactly as a5e's pack has them, with none left unmatched.

A spell naming no book is listed under the first book. a5e files those under
"none" and never draws them; in the saved copy of this world's characters 74 of
92 spells name no book, so copying that would empty most spell lists.

## `dropspell.mjs`

Drops a5e's Fireball on the sheet. On Magic it must go into a spell book
through that book's own `addSpell`; on Inventory it must become a Spell Scroll
with the scroll's save DC and consumers pointing at itself — both as a5e's own
drop does. The sheet had ported only the object branch of that drop, so a spell
fell through to Foundry's plain create and a5e refused it: *"You must select a
spell book to create a spell."* The stand-in actor's create refuses the same
way, which is how the check printed that exact message against the released
code.

## `featpicker.mjs`

Opens **Add Feat** on the Features tab against a5e's real feats pack
(`packcopy2/feats`, a copy with `LOCK` removed), served by a stand-in that
behaves as Foundry does on it: the plain index has no system data, and asking
`getIndex` for more throws. Against the released code it printed exactly what
was reported — *"No feat compendiums found"* — because the window kept items of
type `feat`, which a5e never uses, after a `getIndex` call that had already
thrown and been swallowed. It now reads through `FeatService`, as the level-up
does: 625 feats.

Writing it turned up a harness gap too: the stub `Collection` had no `some` or
`every`, which Foundry's does, so the prerequisite check threw here and only
here.

## `settingsa5e.mjs`

The Settings tab against a5e's own settings pages, read out of `a5e.js.map`:
which boxes a character and a monster are offered, and how each is ticked for
an actor that has never set anything. The list had been written from memory,
and against the released code this check reported it wrong three ways —
eight boxes unticked where a5e reads them as on, seven character-only boxes
drawn on a monster (one of them, experience, forced on and so impossible to
untick), and a5e's one NPC option missing. `settingsflip.mjs` passed through
all of it, because it only ever flipped boxes on a character.

## `slotroom.mjs` and `lib/browser.mjs`

The only checks here that look at the sheet the way a person does: laid out in
headless Edge, inside the window Foundry wraps a v1 sheet in, under Foundry's
`foundry2.css`, a5e's stylesheet and this module's in `module.json` order. A
probe runs in the page and returns JSON; `--shots` also saves a picture.

Every other check reads markup through a DOM of our own, which knows what an
element is and nothing about where it lands. That is how *"the stars are too
small, there is no room for them"* survived `controls.mjs`, which proved the
star's handler writes what a5e writes — by calling it. It never asked whether
the star was 18px, or whether two of the four columns beside it had been hidden
outright for width. In the browser, at the default 820px window, the answer
was: `Cast Time=112 | Range=112 | Duration=0 | Save=0`.

It renders all 895 spells in a5e's pack, not a sample: a short column fits or
not by its longest value. Its first run over the pack found seven free-text
ranges cut to an ellipsis that a dozen hand-picked spells had not.

What it is not: Foundry. None of Foundry's or the sheet's JavaScript runs, so
anything a listener would do to the layout — opening a tab — the probe does
itself, and says so. The window's 700px minimum width is Foundry's CSS, and
applies here as there.

## `livepatch.mjs` and `lib/cdp.mjs` — live checks

The one check here that runs against **Foundry itself**: a real world, real
documents, a5e's own automation, Foundry's own render pipeline. Everything else
stands Foundry in; this is what those stand-ins cannot answer.

Reported as: *the map background hangs whenever something changes on the
sheet.* Measured in the browser, one point of damage cost 133–170 ms inside
`_render` — getData 44–66, the template 29–49, innerHTML 5–7, listeners 44–51 —
on the thread the canvas draws on. And taking a character to 0 hit points cost
**four** of those in 1.1 s: the write, then a5e removing Bloodied and adding
Unconscious and Incapacitated, one document write each, each redrawing the lot.

`_render` now draws a change in place where `scripts/utils/livePatch.js` has a
rule for everything that moved — hit points, exertion, a spell slot — and
gathers a burst of other requests into one redraw. This check holds that to
account: for each case it draws the actor the slow way at the new state, and
compares that markup, character by character, with the patched sheet. Both
come out of the same browser and the same template, so a difference is a
number left stale. It also counts redraws, and a change no rule claims must
still cost one.

Two things it found that nothing else would have:

- **What was written is not what changed.** On a monster, one point of damage
  put `deafened` into `actor.statuses` — no effect created, nothing in the diff
  but the hit points — and the patched conditions strip showed it hearing. A
  patch now also compares a snapshot of the prepared data the sheet was drawn
  from (0.15–0.31 ms, 585–863 leaves) and redraws when anything unowned moved.
- **Foundry drops a render that arrives mid-render.** v1 `_render` returns at
  once while `_state` is RENDERING, so a burst could end on a sheet still
  showing Bloodied. Gathered requests are redrawn after the one running.

Needs a Foundry serving a **copy** of the world — it writes, and puts back what
it wrote — and Edge. A data path of its own with **copies** of every package
the world needs (the a5e system, this module - `git archive HEAD` is enough -
and whatever the check touches), the copied world in `Data/worlds/a5e`, and
`Config/license.json`, served with `node main.js --dataPath=<copy>
--port=<a free port> --world=a5e --noupdate --noupnp`. Stop it when the check
is done.

Never links to the real `Data/systems` or `Data/modules`, as this recipe once
said: a second server holds a LevelDB lock on every pack it opens, and when the
desktop Foundry updated a5e meanwhile it deleted the system's files, stopped at
the locked packs with EBUSY, and left `systems/a5e` holding only `packs` - the
system had to be reinstalled. Then:

    node tools/checks/livepatch.mjs --user <a GM's user id>
    node tools/checks/livepatch.mjs --user <id> --only "nothing|stunned" --type character

The two heaviest characters and a monster are tested at the same time, each on a
sheet of its own: nearly all of a case is waiting for the sheet to go quiet.
Run it as well when a change moves *prepared* data and never touches the sheet.
From 2.99.11 the conditions act on the rolls, nobody owned the roll modes they
move, and until 2.99.16 every drop to 0 redrew the sheet once.

`lib/cdp.mjs` starts Edge with extensions off. Edge signed in to Windows brings
its extensions into even a fresh profile, and their welcome pages opened in
front of the Foundry tab: `document.hidden`, every timer throttled to as much
as a minute, and a check of a few minutes ran for ten before anyone looked. The
check now refuses to run in a hidden tab.

## `prosespells.mjs`

What a feature's prose grants, offers or skips, through the real
`ProseSpells.parse`, and what the spell pickers let through from an expanded
list, through the real `SpellService.collectExpandedLists`. 37 sentences as a5e
and the imported content write them, then a5e's own features: the cleric's
Thaumaturgy, the six artificer archetypes whose tables are written as lines,
the Elemental Priest's chosen list, the Air list's short-form links, Mythfire's
list, a herald oath's added schools.

Every probe was a spell lost or wrongly given before it was fixed. Run against
the code before those fixes it passes 21 of 44; the ones it failed were real:
every a5e cleric without Thaumaturgy, six artificer archetypes without one of
their ten spells, a 1st-level warlock never offered their patron's list.

What decided the rules, found by running the parser over all 6,907 features in
a5e's packs and the imported content, old against new:

- **"Or" is a choice only when you learn.** "You learn the Dancing Lights,
  Light, or Produce Flame cantrip" is picked once; "you can cast either
  Counterspell or Dispel Magic once per rest" is picked at each casting, so
  both are the character's; "you learn the Sleep spell, or another bard spell
  if you already know it" grants Sleep.
- **"Count as artificer spells for you" is a grant.** An artificer archetype's
  table says it of spells always prepared; read as an expanded list, it took
  ten spells from each of nine archetypes. A warlock's list is known by its
  name instead.
- **A row number is a spell level when the rows run 1, 2, 3...** Labyrinth
  Priest's and Stone Heart's tables, and the Court Magician's "Spell Level"
  column, are reached at 1st, 3rd, 5th... class level.

Reads a5e's packs from `tools/import/.cache`: run `tools/import/prepare.cjs`
once.

## `hiddensources.mjs`

a5e's "Hidden Compendium Sources", applied (`scripts/utils/hiddenSources.js`),
against a5e's heritages, classes and feats and the Imported challenges, behind
stub packs that behave as Foundry v14's do: `getIndex({fields})` merges the
server's answer - the whole pack - into the loaded index, and
`database.get({index: true})` answers without merging.

a5e applies the setting at `setup`, when no pack index is loaded yet, so on
Foundry v13 and later it has never hidden anything. Two things decided the
shape of the fix:

- **Only a saved value hides.** a5e registers the setting with Voidrunner's
  Codex ticked, but its own code reads the value saved in the world and not
  the default. Read the same way here, a world with Psions and a Psyknight in
  it keeps them until a GM saves the setting.
- **Every index request brings the pack back.** A picker's, the browser's
  enrichment, a rebuilt Imported pack: each gets every entry from the server,
  hidden ones included, so each drops them again.

The stub server once answered a raw `database.get` index request with `_id`
and `name` it had not been asked for. Foundry's answers with exactly the fields
named, so the load-time pass - which reads the sources that way - found no
entry to take out on a real server, and the released 2.77.0 hid nothing until
the browser's enrichment ran. The stub now answers as Foundry does; against
that code it fails 3 of 8.

## `featprereqs.mjs`

The Add Feat filter's verdict on a prerequisite - met, not met (hidden under
"only ones I qualify for"), or unknown (always shown) - for 24 prerequisites as
a5e and the imported feats write them, and the unjudged count over every feat:
a5e's 61 of 640 fell to 35, the imported feats' 26 of 112 to 4.

The imported feats name a feat without the word ("Steel Protector" where a5e
writes "War Dancer feat"), so a clause that is exactly the name of a loaded
feat is read as one. The case to guard is the reverse of a gap: a shape newly
read must not turn a feat the character qualifies for into "not met". "Alpha
Wereboar, Eye of the Tiger, Moonhowler, or Werebear Emerged" is any one of
them; split at its commas it asked for all four. A list with a name that is no
feat stays unknown, and shown.

## `yftexture.mjs`

Your Flavor's Foundry overlay and its chat texture - its chat tint over
Foundry's parchment - as the bridge carries it (`YourFlavorService.
_watchChatTexture`, "The Foundry overlay's chat texture" in
`styles/your-flavor.css`): when the texture counts as live, and the value
handed to the CSS.

Reported as "the colours work, the background texture does not". Measured in
a copied world, with the overlay switched on through Your Flavor's own preview:
its texture rule matched every message and `background-image` was still
`none` on every one, plain messages as much as a5e cards. The browser's
cascade (`CSS.getMatchedStylesForNode`) said why. The rule is `!important`
from a `<style>` outside any cascade layer, and Foundry v13+ loads module
stylesheets in `@layer modules` and the system's in `@layer system`; an
`!important` in a layer beats one outside it. Your Flavor's own
`.chat-message.yf-card { background: ... !important }` resets the texture on
every message, a5e's `.a5e-chat-card` on every card. Official 5.0.1 has both
rules.

The first fix read Your Flavor's variable straight into our rules and drew
nothing: a relative `url("ui/parchment.jpg")` read through `var()` resolves
against the stylesheet that uses it - `/systems/a5e/ui/parchment.jpg`,
`/modules/a5e-mancer/styles/ui/parchment.jpg`. The texture is now read off the
body and its URLs made absolute against the page, a route prefix kept. Live
after that: the parchment loads on plain messages and a5e cards, and is gone
with the overlay off, the chat area switched off, or the preview ended.

## `a5eupdate.mjs`

Run after every a5e update: `node tools/checks/a5eupdate.mjs --packs`.

a5e 1.4.9 and 1.4.10 were content releases, and they still broke things that
threw nothing: the Marshal (Revised) and four Arcane Power feats choose from
pool grants - compendium filters, no list of options - which the builder read
as nothing to pick; the new class keeps its grants only in 1.4's `config`
shape, which the Equipment tab and three readers never looked at; and two
index fields the browser filters followers by were missing from ours.

This reads the installed a5e's own sources out of `a5e.js.map` and lists what
moved in what the module copies or leans on: the index fields
(`compendiumIndexFix`), the browser's filters the pools are read through
(`grantPools`), the grant types and their selection modes, the count slip in
a5e's feature and item grants that `grantAbsorber` works around (it says when
a5e has fixed it), and the a5e methods the module wraps or calls. `--packs`
copies the packs (a running Foundry holds their locks) and tallies every grant
shape and every item and actor type against the ones known at a5e 1.4.10. Run
against 1.4.8 it names the vehicle as new; against 1.4.10, nothing.

It also lays the text the module adds from a5e.tools over a5e's text as it is
now: the blocks a5e has since added itself (left out on their own - matched by
their first words or by most of their four-word runs, so a start a5e words its
own way does not bring them twice), the words a5e now links itself, and what
moved under an addition - a block whose place is gone, a link whose words are.
On 1.4.10: 826 documents, 161 blocks, 1341 links, all as they were made for.

When it flags something, bring the module up to date, then the lists at the
top of the file - `CHECKED_WITH` and the known shapes and types.

Since 1.5.0 it also says, for each fault of 1.5.0's that `a5eFixes` puts right,
whether a5e still has it: its roll classes renamed ("e" in 1.4, "_" in 1.5.0),
a resource read whole in a formula giving an object, the quantity consumer filed
under hit dice (a5e's #714), and with `--packs` the resource grants its packs
ship marked applied (132 of 132 in 1.5.0). The grant files are read as
`XGrant.ts` and `XGrants.ts`: 1.5.0's resource grant is the second, and was
missed as "none new" until it was.

## `links.mjs` — live

    node tools/checks/links.mjs --url <a copy's url> --user <a GM's user id> [--packs]

Asked 2026-10-27: "links to creatures and spells lead nowhere, in every
description", and "why can't I drag things from the compendium browser onto
the sheet". Four causes, each a case here:

- links into packs that are not there. a5e's packs of 5e content link the
  dnd5e system's packs (`@Compendium[dnd5e.monsters...]{Clay Golem}`, `{Wish}`,
  `{Charm Person}`), some texts link paid modules. Foundry draws them broken.
  `linkMend.js` sends each to the document of its name and kind (`namedDocs.js`:
  a5e's own packs first, packs of the link's own kind first, "Invocation: X"
  answers to "X" there); a condition's name becomes a5e's condition;
- links kept in a text as HTML, without `data-link`, which Foundry's handler
  passes by (`documentLinks.js`), while another module's link of that shape,
  carrying data of its own (Campaign Codex), is left to it;
- the panel under the cards in the builder, the level-up, the feat window and
  a5e's grant dialog went back to its hint as the pointer left the cards, and
  every card crossed on the way replaced it: its links could not be reached
  (`hoverPanel.js`; the timer is run by hand, a hidden tab throttles it);
- the character sheet took a drop only on its tab content.

`--packs` enriches every description in a5e's Item packs and lists the links
still broken. On 1.4.10: 26 labels, all into paid modules, typos ("unconcious")
or a family of items with no document of its own ("Bag of Tricks"). Creature
links with Monk's Enhanced Journal on were tried by hand on a copy of MEJ 14.01
(scratchpad live/mejclick): every one opens the actor's sheet.

## `freshscripts.mjs` — live

    node tools/checks/freshscripts.mjs --url <a copy's url> --user <a GM's user id> [--only <case text>]

2.96.0 reached the user as "nothing works, no sheet, no numbers": the Forge
serves a module's files under the same URL for every version with no
`Cache-Control`, so a browser keeps what it thinks is still good, and a new
`a5e-mancer.js` importing a name from last version's `livePatch.js` stops the
whole module at link time. No check here could see it: they all load one
version's files. `scripts/fresh-scripts.js` is the answer, and this runs it the
way it is met: a proxy stands in for the Forge in front of a copy of the world,
sends the scripts with a day's max-age and can answer with an older version's
file out of git, until the browser asks with `cache: 'reload'`.

Each case is a new browser profile: the state that reached the user, the same
behind a redirect to another host (the shape of a CDN), an older file that
breaks nothing at link time, every script a whole version behind with one of
them gone from the server, and nothing old, where the page must not load twice.
Before any browser it checks the walk against the files: it reaches every
script and asks for none that is not there.

Sync the working tree to the copy first. A new name imported from a file that
already exists is what makes a release lethal; these cases are why that no
longer takes the module down for more than one reload.

## `residue.mjs` — live, with the canvas

    node tools/checks/residue.mjs --url <a copy's url> --user <a GM's user id>

Residue costs exertion equal to the level of the spell it follows (2026-11-06,
the user's pick against "a bonus-action attack after every spell"). a5e charges
what the activation's consumption data says, and `MagicManeuverPack` sets that to
the level on the actor's last spell card. This casts Fireball and Magic Missile
from the compendium and reads the exertion after Residue (3, then 1), uses
Residue with no spell before it (nothing, and a warning), and gives a character a
copy as 2.97.0 had it for `refreshLearned`, which Fill In runs: brought to the
catalogue once, and left alone the second time.

## `builder.mjs` — live, no canvas

    node tools/checks/builder.mjs --url <a copy's url> --user <a GM's user id>

"Check the builder: is it logical, is nothing doubled" (2026-12-24). It clicks the
character builder through as a player would: the button under the steps walks to
the review with a heritage chosen and every step fits the window; of two cards
clicked at once the last one counts; a change of background keeps the biography,
closing the window keeps the draft, the sidebar's button brings an open builder
forward; open choices are listed before a character is made and nothing is made
without a name. Then what came twice: a language the archetype gives cannot be
picked again, a skill and a tool from two sides offer another in their place (a5e's
own rule), combat traditions are asked on the Maneuvers step only and the fighter
gets two, Wild Talent is asked once and gives one power, a double click makes one
character, and no item, spell or proficiency is on it twice. And the gold: a set
is paid for out of it, and the character has what the builder said. About a minute
and a quarter; run it with no other GM logged in.

## `containers.mjs` — live, no canvas

    node tools/checks/containers.mjs --url <a copy's url> --user <a GM's user id>

Objects dragged on our sheet: into a container and out of it, and from one actor
to another (`scripts/utils/itemMove.js`). a5e keeps containers in two ways, a
list up to 1.5.4 and only `system.containerId` after it, so run it on both when
that code changes. It found that a batch of actors does not come back from
`Actor.create` in the order it was asked for, and that a5e looks for what was in
a deleted box: contents go first, the innermost box before the outer one.

## `partrolls.mjs` — live, with the canvas

    node tools/checks/partrolls.mjs --url <a copy's url> --user <a GM's user id> [--shots <dir>]

"A crit on a 20 was not counted and not shown properly." The Attack and Damage
figures in an item's Actions table (the Favourites tab, where the sheet opens)
rolled Foundry's plain dice: a natural 20 was a plain number and the damage after
it never critical. `PartRolls` rolls each half through a5e with the other half
taken out of its roll state. This stars a Longsword, expands its row and presses
the figures with the dice forced: a natural 20 and its damage, applied to a token
(16, not 8); a plain roll and its damage; a natural 1; a crit range of 19. Then it
checks that the halves spend nothing and start no concentration, against the
whole action, which does both. On 2.96.2 it fails 7 of 9. Point `--shots` at a
directory to look at the cards. Since 2026-12-27 also what helps an attack: a5e forgot
Bless's d4 whenever no window came (`A5eFixes.attackBonuses`), so an attack is rolled
both ways without one, with a d4 that is on by itself and a d6 that is not.

## `pressattack.mjs` — live, with the canvas

    node tools/checks/pressattack.mjs --url <a copy's url> --user <a GM's user id>

Press the Attack and Fall Back as the table plays them (about a minute): the four
masters in House Rules and what a5e's compendiums show of them with their stored
text untouched; the expertise die only for the one pressing, on melee attacks
against the pressed creature, not at disadvantage; Exposed spent by one attack;
Fall Back ending the press, Followed exposing; both gone at the start of the next
turn; an older master rewritten and a hand-edited one kept. The folder itself, and
how long an edit takes to reach every copy, is `fallback.mjs` (several minutes).

## `conditions.mjs` — live, with the canvas

    node tools/checks/conditions.mjs --url <a copy's url> --user <a GM's user id> [--shots <folder>]

Conditions change the rolls their rules say (about a minute after the world is up).
a5e writes many of them to keys it never reads; `EffectKeys` reads those as the
working ones. Every condition with rules about rolls is put on and all the figures
it moves are compared with its text; then real attacks and a save. After an a5e
update a failure here means a5e changed its keys. Also Exposed as a status: in the
token's menu the FIRST time it is opened (a sort in place used to drop the keys of
statuses modules add), on our sheet, spent by one attack, complete however it was
put on.

## `initiative.mjs` — live, a GM's client and a player's

    node tools/checks/initiative.mjs --url <a copy's url> --user <a GM's user id>

"A roll from Foundry, and the character from Foundry was not added to the
initiative." Pressed for real, the sheet's initiative button adds the token in
every state of an encounter but one: a player whose scene has no encounter gets
Foundry's "There is no active Combat Encounter in your currently viewed Scene"
and nothing else, since only a GM may start one. `InitiativeRelay` sends that
roll to the active GM's client. This presses the button and the dialog's Roll as
a person does, one dialog at a time, and reads the GM's tracker against the
number on the card. Cases: a player with no encounter, with and without the
dialog; two of their characters at once (one encounter); a natural 20; the dialog
closed without rolling (nothing); a player with an encounter and a GM with none
(Foundry's own roll); no GM connected (Foundry's warning). Its first version
passed in a bare world and failed with the user's modules: Monk's Combat Details
wraps `getInitiativeRoll` and asks the combatant for a flag, so the roll needs a
real (unsaved) combatant.

## `beyond20.mjs` — live, with the extension's own script

    node tools/checks/beyond20.mjs --url <a copy's url> --user <a GM's user id> [--script <fvtt_script.js>]

Initiative reported as not reaching the tracker four times, and critical damage
as not passed on, while every test posted a copy of Beyond20's card. A copy can't
see what its script does around the card. This one loads the extension's real
`fvtt_script.js` (from Chrome's default profile, or `--script`) into a GM's page
and a player's, sends it the events the D&D Beyond tab sends, with the dice forced
where it matters, and reads the tracker, what reached `ui.notifications.notify`
and the HP. Initiative by exact name, by a short one, by a name nobody has, for a
token selected, whispered, as a card D&D Beyond's digital dice already rendered,
with no encounter. A natural 20 with one damage roll and with two, and with
Beyond20's automatic damage off, pressing "Roll Damages" on the chat log's copy
of the card and on the copy that pops up while the sidebar is shut. The control:
with our initiative setting off, Beyond20's own warning has to be back.

Run it on the code before a fix too: on 2.96.2 it fails where the fix is.

## `statusrounds.mjs` — live, with the canvas

    node tools/checks/statusrounds.mjs --url <a copy's url> --user <a GM's user id> [--shots <dir>]

The numbers on the status icons in the corner of the screen (a5e's effects
panel), asked for and "never done" twice. Twice the check that said they were
there had read only that a class was set. This one reads the badge the browser
would paint on each icon, after what a table does: a digit over a status in the
token HUD, a spell's effect as its card's button puts it on, the tracker's own
buttons, "next round" past a combatant who never had a turn, a number put by
hand on a spell's status and taken off again, a level of fatigue, another token,
two tokens, a scene drawn again - and from a player's client, since the GM's
counts and the player's has to show it. Point `--shots` at a directory to look
at the icons yourself; a number in a screenshot is what was asked for.

## `graphics.mjs` — live, with the canvas

    node tools/checks/graphics.mjs --url <a copy's url> --user <a GM's user id>

"Every round the page reloaded, or stopped counting, or showed a white screen"
(2026-11-10, the GM's weak laptop, in a fight). The console had every WebGL
context of the page lost at once, then Dice So Nice unable to make a new one,
which holds every roll's card behind an animation it never runs. A browser cannot
be made to crash its graphics on request, so the losses are made with WebGL's own
`WEBGL_lose_context` and held for as long as a case needs. It checks the Graphics
Guard with the canvas on: a context taken straight back draws nothing again; one
gone for three seconds is said, and the scene drawn again (the screen read back);
one not back after ten is said with what to do; twice in twenty minutes offers
light graphics, and "no" changes nothing; the dice box rebuilt with no context to
be had shows the held roll and every later one at once; light graphics sets core's
four settings and makes no dice canvas after a reload, and off puts every one back
without having written to the user; the connection lost for seven seconds makes
Foundry reload, and the next page says why; a page that ended without closing is
told apart. It writes this browser's client settings only, and puts them back.

## `a5e150.mjs` — live

    node tools/checks/a5e150.mjs --url <a copy's url> --user <a GM's user id>

What a5e 1.5.0 broke that the module puts right, on characters the builder makes
the way a player does (`DOMManager.loadItemGrants`, then `createCharacter`):
every message stored under 1.4 keeps its rolls (151 of 1052 in a copy of the
user's world) and one written as 1.4 wrote it is read with its total; a Berserker
starts with Rage stored and full and both start with full hit points (the
builder left the actor's default of 10), a5e's own spending of it is kept, and with its
entry taken away a write is dropped - what 1.5.0 does - until `resourceEntries`
stores it again; `((@resource.sneak-attack)d6)` is 1d6 at 1st level and a dagger
attack with Sneak Attack ticked rolls it; a Potion of Healing drunk leaves two of
three (#714); and on the sheet Rage is a tracker stepped in place, by its minus
and by a5e, Rage Hit Points is shown as its figure, and unlocked a tracker is
made, named and taken away. On an a5e before 1.5 it says so and stops.

Run the whole set on a copy with only one browser logged in as the GM: a check's
browser left behind by an interrupted run stays logged in, and a5e's createActor
hook then adds the basic actions once per GM client (159 items, not 53), and every
write is answered twice.

## `windowblur.mjs` — live

    node tools/checks/windowblur.mjs --url <a copy's url> --user <a GM's user id>

Foundry blurs the map behind every window and works the blur out again each time
the map is drawn; a dialog took the graphics card from 24 W to 45 W (Firefox,
2026-12-26), on a laptop played on its battery. With a dialog, a5e's own sheet, a
journal and a tooltip open it checks that nothing on the page blurs what is
behind it, that the setting `windowBlur` brings Foundry's blur back and takes it
off with no reload, that every window still has a background of its own, and that
a theme's glass windows keep theirs. No canvas; under a minute.

## `quietcanvas.mjs` and `quietcanvaslive.mjs`

    node tools/checks/quietcanvas.mjs
    node tools/checks/quietcanvaslive.mjs --url <a copy's url> --user <a GM's user id>

"Can we make Foundry not work like a game engine?" (2026-12-26). Foundry draws the
whole map sixty times a second with nothing on it moving; `quietCanvas.js` draws it
when it has changed, and `quietPage.js` moves the page's endless little animations
in steps, for one of them had the browser put the whole page together 144 times a
second. The first check has the logic, on a clock and a stage of its own. The
second has everything that moves on a real map - tokens, pings, the view, floating
numbers, a torch, the turn marker, clouds, rain, a video, Sequencer, a token
dragged by the mouse - and at the skipped ticks draws after all and compares with
the screen pixel by pixel: a difference is a change that was missed.

## `design.mjs` — live, no canvas

    node tools/checks/design.mjs --url <a copy's url> --user <a GM's user id>[,<another>]
         [--looks theme+yf,theme,plain,plain-light,theme-light] [--parts builder,levelup,pickers,elite,cards] [--shots <folder>]

Written with the Material look (2026-12-27). Walks every step and mode of the
builder, the level-up window and the pickers, also as small as a laptop makes them,
what an elite has on its sheet (ours and a5e's), its settings, its cards in a fight (what it gets
ready with the GM's part, its second turn, an ability before and after, a hero held), and one chat
card of each kind the world has, and asks of every text whether it can
be read against what is behind it (4.5:1, large ones and icons 3:1), whether its box
cuts it, and of every control whether a press in its middle lands on it. Of the elite it
asks one thing more (2026-12-30: "the interface, please, make it match the general
interface"): its settings are laid beside Foundry's Prototype Token form, its cards beside
a5e's own card of a greatclub, and the heading over its maneuvers, which the styles draw on
a5e's sheet, beside a5e's own headings; fonts, colours, corners and sizes must be the same
part by part, in every look. A look is a
set of modules and an interface scheme: the user's own is `theme+yf`. The world's
module setting is changed for a look and put back at the end; a run that is killed
leaves it changed. What it found the first time: the footer of a small builder wider
than its column, tables cut in descriptions, a grey button with a grey name on it.
The row of magic maneuvers is drawn for ten minutes after its card: the check makes the
newest spell a moment old in its own page, and says how many rows it measured.

## `magicuse.mjs` — live, no canvas

    node tools/checks/magicuse.mjs --url <a copy's url> --user <a GM's user id> [--say]

Every magic maneuver used once by a 12th-level wizard who knows them all: a card comes
and the exertion it names is spent. Then Steadfast: a failed save to concentrate waits
for whoever knows it and can pay (ours ended the spell at once, so it could never be
used), and ends the spell for anyone else. Last it lists the choices of schools with
fewer maneuvers than a level gives, as a note until the catalogue fills them. The wizard
needs its class: a5e works no exertion pool out for a character without one. Half a
minute; `--say` prints each card's first words.

## `magiccast.mjs` — live, a GM's client and a player's, with the canvas

    node tools/checks/magiccast.mjs --url <a copy's url> --user <a GM's user id>

The magic maneuvers as a table uses them (`MagicCast`, `MagicEffects`, `MagicDamage`,
`MagicField`): a player casts plain spells of each type at creatures 5, 15 and 45 feet
apart in an encounter, presses what the card offers, and the GM's client does it. It
has what is offered and what is not, that the GM does not see a player's row, the
choice between creatures, every mark and when it goes, Stay on an elite that runs by
its own maneuver (2027-01-02: it was taken for one thrown, and the damage for nobody's),
Exchange within 60 feet and behind one Constitution save (the same day: "it sounds overpowered too"),
damage pressed whole and by half, whom Foresight tells, the reactions that come by themselves, exertion too low,
the setting off, a maneuver used from the sheet, and a level-up pick no open school can
fill. `mc.d20(n, …)` makes every d20 show n, and saves roll without their window. Three to
five minutes. Both browsers draw the map, so nothing heavy beside it.

## `managemaneuvers.mjs` — live, no canvas

    node tools/checks/managemaneuvers.mjs --url <a copy's url> --user <a GM's user id> [--shot <png>]

The sheet's "Manage Maneuvers", and a pool that is there to be used (2027-01-02, "what about the last magic maneuvers we added?"). They worked, and a hero could still meet none of them: the six schools stood by the alphabet among forty combat traditions, and the exertion pool a caster's first one brings came 0/6, so a spell's card offered nothing. A wizard's window opens on the schools, a fighter's on the combat traditions, each with a count against the class tables that follows the ticks; the first magic maneuver brings a full pool; one that was there before keeps what is left in it; a rogue who gets the pool by levelling up has it full as well. The new character's own slots and exertion are in `builder.mjs`.

It makes its own characters and removes them. Half a minute.

## `chatcards.mjs` — live, no canvas

    node tools/checks/chatcards.mjs --url <a copy's url> --user <a GM's user id>

a5e mounts a component on every drawing of a chat card and takes down one in all, so
every notification, update and closed chat window left a whole card in memory: 1400
nodes and 631 KB for a card posted and updated twice (2026-12-27). `A5eFixes.chatCards`
takes a drawing down once its element has left the page. This has both sides of it:
what was thrown away is emptied, and what somebody still has - the log, a message in a
window of its own, one held outside the page - keeps its text and answers a click.
It has the cards a5e drew blank as well: an effect since deleted, one kept as a bare id,
and a card whose item is gone drawn twice at once.

## `cardlook.mjs` — live, no canvas

    node tools/checks/cardlook.mjs --url <a copy's url> --user <a GM's user id>

Our own messages in a5e's clothes (`utils/cardLook.js`): a note gets a portrait, the
name, the time and the bin; a whisper says whom it is for; what stood over a message, a
name with markup in it and the button of a repeated save survive; a chat line, somebody
else's card and a5e's own are let be; after a reload it is all the same. Half a minute.
A trap it was written after: `.am-card` is a card of the builder's, with no window before
it in the rule, so the chat's parts are `am-chat-…`.

## `elite.mjs` — live, a GM's client and a player's, with the canvas

    node tools/checks/elite.mjs --url <a copy's url> --user <a GM's user id>

The skull that makes any monster an elite (`Elite`), what it then has on its sheet
(`EliteItems`), whom it goes for (`EliteTemper`) and the flame round its token
(`EliteLook`). It presses the skull on a5e's sheet and on ours, looks for the red group of
elite maneuvers on the front page and on the page of maneuvers of each, opens the settings
by the right button and
has the monster back to the letter, one given half of its hit points back as well; turns
a token alone and a sidebar actor with its tokens, also twice and three times in a hurry;
rolls its damage as each way of fighting has it; then fights a round with four heroes: who the
temper names, the legendary answer, and what the player sees. An elite of the book must never
be doubled, one of 2.99.16 to 2.99.18 is given its maneuvers once and loses the blow made for
it then, and a legendary creature has them as legendary actions.
What the maneuvers do and the second turn have a check of their own, `eliteacts.mjs`.

How the group is known: a5e draws the front page of its sheet itself, as one list with no
place for a heading, and nothing of an item reaches the page but its name and its picture. So
the pictures of what is the elite's end in `?elite` (`?elite-maneuver`), which is the same
file to the browser and to Foundry, and the styles go by that. The degree 6 of the maneuvers
is defined on `CONFIG.A5E.maneuverDegrees` as not enumerable: a5e reads it by number for a
heading and never lists it, so no hero is offered such a maneuver.

A token's document holds the place it is *drawn* at while it walks, `_source` where it
is going: zones and distances are reckoned from the second, only the drawing from the
first. a5e's sheet is a `<form>`, so `sheet.element[0]` is a field of it, not the sheet.
Whatever is changed on a sidebar's monster, Foundry builds every token of it anew, on all
scenes and on every client: a quarter of a second apiece with a5e's 56 items. So the press
gives both items in one operation, and a wait in the check is for the tokens' own figures,
never for the monster's.
Two minutes, half of it two clients loading. The checks for the sheet itself are in
`livepatch.mjs` ("the skull pressed", "an elite of another temper").

## `eliteacts.mjs` — live, a GM's client and a player's, with the canvas

    node tools/checks/eliteacts.mjs --url <a copy's url> --user <a GM's user id> [--only deeds|turns] [--deed <id>,<id>...]

An elite's maneuvers and its second turn (`EliteItems`, `EliteTurns`, `EliteActs`,
`EliteDeeds`, `EliteDoing`, `EliteCard`, `EliteTies`, `EliteMap`). `deeds` does all forty-five,
with the figures that stand on the sheet, and asks whom each caught and what became of them;
`turns` what they leave behind (fire, slime, a chain, a swallowed hero), the second turn in the
order of turns, the word a round ahead, the GM's three chips, the player's save on the card, a
maneuver used from the sheet, changed, deleted and dragged over there, the legendary way, the
zone on the map, and that the end of the fight leaves nothing. A minute and a half each. `--deed` runs only the abilities named.

The dice are held: a page's `CONFIG.Dice.randomUniform` is Foundry's own way to it, so a hit of
the ogre's club is 6 or 20. A token's place is asked of `_source`: `document.x` follows the picture
while it slides. A failure lists which parts of what was expected were not so. An ability is asked
about in `eliteDeeds.js` alone; a new one needs a case here, or the last line of `deeds` fails.

## `quicktokens.mjs` — live, a GM's client and a player's, with the canvas

    node tools/checks/quicktokens.mjs --url <a copy's url> --user <a GM's user id>

A wound to a monster's token (`QuickTokens`). Foundry writes the change onto the token's
actor and then puts that whole actor together from nothing once more, which held the page
still for 0.15 to 0.45 seconds at every hit, on every client. The check counts how often
an actor is built, and after each of 17 changes builds one anew and holds the two side by
side, the prepared data too. It ends with a quick way made to come out wrong: that has to be
seen, put right and not used again.

It counts through `ActorDelta#apply`, which every building goes through. Items are held
together by id: one given to a token stands last on its actor, and first when Foundry
builds the actor anew. The last case asks the server what it keeps of a new token's first
change: Foundry 14.370 forgets it when the token is named like its monster (its difference is
`null` then), so an elite made of a fresh token was an ordinary one after the next reload.
`A5eFixes.ownDelta` gives every such token an empty difference; the check says when Foundry
no longer needs it. If a Foundry update makes this fail, the setting **No Hitch When a
Monster Is Hit** turns the whole thing off.

## `deadbelow.mjs` — live, a GM's client and a player's, with the canvas

    node tools/checks/deadbelow.mjs --url <a copy's url> --user <a GM's user id> [--shot <file.png>]

A dead creature's token lies under every other (`DeadBelow`, asked 2026-12-29: players
stepped onto the dead and vanished under them). The hero has to come out on top both in
the picture and for a click, on both clients, after a drag, after the scene is drawn anew,
and nothing may be written to the world for it. Tokens are given their `sort` by hand: made
through the API they all have 0, dropped by a person the next one is higher. Smooth Move
walks a token for a second after its update, so the check waits until nobody walks.
On isometric scenes the order is made by the isometric-perspective module itself.

The mark on the dead is looked at here too (`DeadMark`, asked 2026-12-30): a red cross over the
whole token in place of the white skull, also where an old effect still has the skull's
picture, and gone when the creature is healed. An icon the GM has chosen in a5e is kept.

## `lesswork.mjs` — live, a GM's client and a player's, no canvas

    node tools/checks/lesswork.mjs --url <a copy's url> --user <a GM's user id>

"Why does Foundry write everything anew when something small changes?" (2026-12-30).
`LessWork` leaves out what Foundry does twice when it builds a document. The check makes
every actor and every scene of the world with it and without, and compares all their data
and all that the system works out, some 60 MB; then broken data in 14 ways and three
manners of making (refused, repaired, set aside), wrong changes, and the time it takes.
A new monster with three tokens put down at once is made both ways: a5e writes into the
effects of each of its 47 basic actions whose they are, 17 updates, and Foundry rebuilt
every token at each (five ogres held the page for 14 seconds). One update now, and the
same outcome for the monster, its tokens and the player's page.
The system gives a new spell book a random id each time, so ids the data did not have are
numbered as they come. **Run it first after a Foundry or an a5e update**: a difference in
"every actor" means the short way is no longer the same way, and the setting **Less Work
for Small Changes** has to be switched off by default until it is.
