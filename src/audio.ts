import { Howl, Howler } from 'howler';
import place from './assets/audio/place.wav?url';
import mine from './assets/audio/mine.wav?url';
import shot from './assets/audio/shot.wav?url';
import loot from './assets/audio/loot.wav?url';
import ocean from './assets/audio/ocean.wav?url';
export class GameAudio {
  muted = false; private paused = false; private unlocked = false; private previousShot = 0;
  private ambient = new Howl({ src: [ocean], loop: true, volume: .35, preload: true });
  private effects = { place: new Howl({ src: [place], volume: .2 }), mine: new Howl({ src: [mine], volume: .14 }), shot: new Howl({ src: [shot], volume: .09, pool: 8 }), loot: new Howl({ src: [loot], volume: .16 }) };
  unlock() { if (this.unlocked) return; this.unlocked = true; void Howler.ctx?.resume(); this.ambient.play(); }
  play(name: keyof GameAudio['effects']) { if (!this.unlocked || this.muted) return; if (name === 'shot') { const now = performance.now(); if (now - this.previousShot < 70) return; this.previousShot = now; } this.effects[name].play(); }
  pause(paused: boolean) { if (!this.unlocked || paused === this.paused) return; this.paused = paused; if (paused) this.ambient.pause(); else if (!this.ambient.playing()) this.ambient.play(); }
  toggle() { this.muted = !this.muted; Howler.mute(this.muted); return this.muted; }
}
