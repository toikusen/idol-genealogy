/** The pack-opening sounds (IDOL-032). Sources and licences: public/collection/sound/CREDITS.md. */
export type PackSoundName = 'tear' | 'flip' | 'revealAll' | 'newCard';

const FILES: Record<PackSoundName, string> = {
  tear: '/collection/sound/tear.m4a',
  flip: '/collection/sound/flip.m4a',
  revealAll: '/collection/sound/reveal-all.m4a',
  newCard: '/collection/sound/new-card.m4a',
};

export const SOUND_KEY = 'idolmaps.collection.sound';

/** The part of HTMLAudioElement a sound needs; tests pass a fake. */
export interface AudioLike {
  currentTime: number;
  preload: string;
  play(): Promise<void> | void;
  pause(): void;
}

export interface PackSoundEnv {
  makeAudio(src: string): AudioLike;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** False while the page is in the background. */
  visible(): boolean;
}

const browserEnv = (): PackSoundEnv => ({
  makeAudio: src => new Audio(src),
  storage: (() => { try { return window.localStorage; } catch { return null; } })(),
  visible: () => document.visibilityState === 'visible',
});

/**
 * On by default, off once the player turns it off (remembered in localStorage). Each sound has one
 * element: playing it again restarts it, so quick flips never stack into noise. A play the browser
 * refuses (no user gesture yet, autoplay policy) is dropped silently. Reduced motion does not mute.
 */
export class PackSound {
  private readonly audio = new Map<PackSoundName, AudioLike>();
  private on: boolean;

  constructor(private readonly env: PackSoundEnv = browserEnv()) {
    let stored: string | null = null;
    try { stored = env.storage?.getItem(SOUND_KEY) ?? null; } catch { /* storage blocked: default on */ }
    this.on = stored !== 'off';
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
    try { this.env.storage?.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* kept for this visit only */ }
    if (!on) this.audio.forEach(a => a.pause());
  }

  /** Loads the files ahead of the first tap (call when a pack opens). */
  warm(): void {
    if (this.on) (Object.keys(FILES) as PackSoundName[]).forEach(name => this.get(name));
  }

  play(name: PackSoundName): void {
    if (!this.on || !this.env.visible()) return;
    const a = this.get(name);
    try {
      a.pause();
      a.currentTime = 0;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* an element that cannot play stays quiet */ }
  }

  private get(name: PackSoundName): AudioLike {
    let a = this.audio.get(name);
    if (!a) {
      a = this.env.makeAudio(FILES[name]);
      a.preload = 'auto';
      this.audio.set(name, a);
    }
    return a;
  }
}
