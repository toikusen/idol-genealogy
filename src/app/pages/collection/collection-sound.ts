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
  muted: boolean;
  play(): Promise<void> | void;
  pause(): void;
}

export interface PackSoundEnv {
  makeAudio(src: string): AudioLike;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** False while the page is in the background. */
  visible(): boolean;
  /** navigator.audioSession where the browser has it (Safari 16.4+), else undefined. */
  audioSession(): { type: string } | undefined;
}

const browserEnv = (): PackSoundEnv => ({
  makeAudio: src => new Audio(src),
  storage: (() => { try { return window.localStorage; } catch { return null; } })(),
  visible: () => document.visibilityState === 'visible',
  audioSession: () => (navigator as Navigator & { audioSession?: { type: string } }).audioSession,
});

/**
 * On by default, off once the player turns it off (remembered in localStorage). Each sound has one
 * element: playing it again restarts it, so quick flips never stack into noise. A play the browser
 * refuses (no user gesture yet, autoplay policy) is dropped silently. Reduced motion does not mute.
 */
export class PackSound {
  private readonly audio = new Map<PackSoundName, AudioLike>();
  private readonly primed = new Set<PackSoundName>();
  private sessionSet = false;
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
    this.ambient();
    const a = this.get(name);
    try {
      a.muted = false;
      a.pause();
      a.currentTime = 0;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* an element that cannot play stays quiet */ }
  }

  /**
   * iOS lets an element play from script only once it has played inside a gesture. A drag tear fires in
   * pointermove, which is not one, so the click that opens the pack starts `name` muted here and stops it
   * again, unless a real play() unmuted it in the meantime. A refused start (NotAllowedError, AbortError)
   * leaves it unprimed, for the next click to try again.
   */
  prime(name: PackSoundName): void {
    if (!this.on || this.primed.has(name)) return;
    this.ambient();
    const a = this.get(name);
    this.primed.add(name);
    const settle = () => {
      if (!a.muted) return; // a real play took over
      a.pause();
      a.currentTime = 0;
      a.muted = false;
    };
    try {
      a.muted = true;
      const p = a.play();
      if (p && typeof p.then === 'function') p.then(settle, () => { a.muted = false; this.primed.delete(name); });
      else settle();
    } catch {
      a.muted = false;
      this.primed.delete(name);
    }
  }

  /** Mix with other audio and follow the iOS silent switch, where the browser lets us say so. */
  private ambient(): void {
    if (this.sessionSet) return;
    this.sessionSet = true;
    try {
      const session = this.env.audioSession();
      if (session && 'type' in session) session.type = 'ambient';
    } catch { /* not supported: the browser default stays */ }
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
