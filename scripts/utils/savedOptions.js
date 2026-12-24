import { AM } from '../am.js';

/**
 * The builder's draft, kept on this computer between two evenings. What goes in
 * it and how it is put back: BuilderState.snapshot and DOMManager.restore.
 */
export class SavedOptions {

  static async saveOptions(draft) {
    try {
      await game.settings.set(AM.ID, 'savedOptions', draft);
      AM.log(3, 'Draft saved');
    } catch (err) {
      AM.log(1, 'The draft could not be saved:', err);
    }
  }

  /** @returns {object|null} null when there is none */
  static read() {
    try {
      const saved = game.settings.get(AM.ID, 'savedOptions');
      return saved && Object.keys(saved).length ? foundry.utils.deepClone(saved) : null;
    } catch { return null; }
  }

  static async clear() { await this.saveOptions({}); }
}
