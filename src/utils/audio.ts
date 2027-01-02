/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SoundEffect =
  | 'badge_unlocked'
  | 'goal_achieved'
  | 'toast_motivation'
  | 'notification_alert';

const SOUND_PREF_KEY = 'corridas_de_rua_sound_enabled_v1';

const SOUND_PRIORITY: Record<SoundEffect, number> = {
  toast_motivation: 1,
  notification_alert: 2,
  badge_unlocked: 3,
  goal_achieved: 4,
};

let audioCtx: AudioContext | null = null;
let lastPlayedAt = 0;
let lastPlayedPriority = 0;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

let speechUnlocked = false;

/**
 * Primes Web Speech API on a user gesture so mobile browsers (iOS Safari / Android Chrome)
 * allow subsequent automatic voice cues during a live GPS run.
 */
export function unlockSpeechSynthesis(): void {
  if (typeof window === 'undefined' || speechUnlocked) return;
  try {
    if (!('speechSynthesis' in window) || !window.speechSynthesis) return;
    // Trigger asynchronous voice list loading on Chrome/Safari
    window.speechSynthesis.getVoices();
    if (typeof SpeechSynthesisUtterance !== 'undefined' && !window.speechSynthesis.speaking) {
      const primer = new SpeechSynthesisUtterance('');
      primer.lang = 'pt-BR';
      primer.volume = 0;
      window.speechSynthesis.speak(primer);
      window.speechSynthesis.cancel();
    }
    speechUnlocked = true;
  } catch {
    // Gracefully ignore when browser blocks or lacks SpeechSynthesis
  }
}

/**
 * Synchronously unlocks both Web Audio and SpeechSynthesis during an explicit user
 * action (such as tapping "Iniciar Corrida").
 */
export function unlockAudioForActivity(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio context errors
  }
  unlockSpeechSynthesis();
}

/**
 * Unlocks Web Audio and SpeechSynthesis on the first user gesture so iOS Safari and
 * Android Chrome allow subsequent chimes and voice feedback.
 */
export function initAudioUnlock(): () => void {
  if (typeof window === 'undefined' || unlockBound) return () => {};
  unlockBound = true;

  const unlock = () => {
    unlockAudioForActivity();
    cleanup();
  };

  const cleanup = () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
    unlockBound = false;
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return cleanup;
}

/**
 * Cancels any queued or active speech synthesis safely.
 */
export function cancelSpeech(): void {
  if (typeof window === 'undefined') return;
  try {
    if ('speechSynthesis' in window && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore browser speech errors
  }
}

/**
 * Speaks running metrics in Brazilian Portuguese (pt-BR) using the Web Speech API.
 * Cancels any pending speech before speaking to prevent queue buildup and never throws.
 */
export function speakMetricPtBr(
  text: string,
  options?: { force?: boolean; rate?: number; pitch?: number; volume?: number }
): boolean {
  if (!text || !text.trim()) return false;
  if (!options?.force && !isSoundEnabled()) return false;
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = options?.rate ?? 1.0;
    utterance.pitch = options?.pitch ?? 1.0;
    utterance.volume = options?.volume ?? 1.0;

    try {
      const voices = synth.getVoices();
      const ptBrVoice =
        voices.find((v) => v.lang.toLowerCase() === 'pt-br') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptBrVoice) {
        utterance.voice = ptBrVoice;
      }
    } catch {
      // Fall back to default browser voice for pt-BR
    }

    synth.speak(utterance);
    return true;
  } catch {
    // Never interrupt GPS tracking if speech fails or permission is denied
    return false;
  }
}

interface ToneSpec {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
  harmonic?: number;
}

function scheduleTones(ctx: AudioContext, tones: ToneSpec[]): void {
  const baseTime = ctx.currentTime + 0.01;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = tone.type || 'triangle';
    osc.frequency.setValueAtTime(tone.freq, baseTime + tone.start);

    const tStart = baseTime + tone.start;
    const tAttack = tStart + 0.012;
    const tEnd = tStart + tone.duration;

    env.gain.setValueAtTime(0.0001, tStart);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, tone.gain), tAttack);
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(tStart);
    osc.stop(tEnd + 0.02);

    if (tone.harmonic && tone.harmonic > 0) {
      const overtone = ctx.createOscillator();
      const overGain = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(tone.freq * 2, tStart);
      overGain.gain.setValueAtTime(0.0001, tStart);
      overGain.gain.exponentialRampToValueAtTime(
        Math.max(0.001, tone.gain * tone.harmonic),
        tAttack
      );
      overGain.gain.exponentialRampToValueAtTime(0.0001, tEnd * 0.99);
      overtone.connect(overGain);
      overGain.connect(ctx.destination);
      overtone.start(tStart);
      overtone.stop(tEnd + 0.02);
    }
  }
}

const SOUND_PATTERNS: Record<SoundEffect, ToneSpec[]> = {
  // Celebratory rising fanfare (C5 - E5 - G5 - C6 shimmer)
  goal_achieved: [
    { freq: 523.25, start: 0.0, duration: 0.22, gain: 0.16, type: 'triangle', harmonic: 0.28 },
    { freq: 659.25, start: 0.11, duration: 0.22, gain: 0.17, type: 'triangle', harmonic: 0.28 },
    { freq: 783.99, start: 0.22, duration: 0.26, gain: 0.18, type: 'triangle', harmonic: 0.3 },
    { freq: 1046.5, start: 0.35, duration: 0.62, gain: 0.2, type: 'sine', harmonic: 0.35 },
    { freq: 783.99, start: 0.35, duration: 0.55, gain: 0.1, type: 'sine' },
    { freq: 659.25, start: 0.35, duration: 0.5, gain: 0.09, type: 'sine' },
  ],
  // Crisp achievement medal chime (G5 - B5 - D6 - G6)
  badge_unlocked: [
    { freq: 783.99, start: 0.0, duration: 0.18, gain: 0.14, type: 'sine', harmonic: 0.25 },
    { freq: 987.77, start: 0.085, duration: 0.2, gain: 0.15, type: 'sine', harmonic: 0.25 },
    { freq: 1174.66, start: 0.17, duration: 0.24, gain: 0.15, type: 'sine', harmonic: 0.22 },
    { freq: 1567.98, start: 0.26, duration: 0.44, gain: 0.13, type: 'sine', harmonic: 0.18 },
  ],
  // Soft upbeat motivational toast pop (E5 - A5)
  toast_motivation: [
    { freq: 659.25, start: 0.0, duration: 0.14, gain: 0.1, type: 'sine', harmonic: 0.18 },
    { freq: 880.0, start: 0.085, duration: 0.22, gain: 0.11, type: 'sine', harmonic: 0.15 },
  ],
  // Clean alert ping for notifications (A5 - C#6)
  notification_alert: [
    { freq: 880.0, start: 0.0, duration: 0.16, gain: 0.12, type: 'sine', harmonic: 0.2 },
    { freq: 1108.73, start: 0.11, duration: 0.28, gain: 0.12, type: 'sine', harmonic: 0.2 },
  ],
};

export function playSound(soundName: SoundEffect, options?: { force?: boolean }): void {
  if (!options?.force && !isSoundEnabled()) return;

  const now = Date.now();
  const priority = SOUND_PRIORITY[soundName] ?? 1;
  // Prevent a lower-priority toast chime from stepping over a celebration/badge fanfare
  if (!options?.force && now - lastPlayedAt < 650 && priority < lastPlayedPriority) {
    return;
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const trigger = () => {
      try {
        scheduleTones(ctx, SOUND_PATTERNS[soundName]);
        lastPlayedAt = Date.now();
        lastPlayedPriority = priority;
      } catch {
        // Ignore unexpected audio scheduling errors
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  } catch {
    // Gracefully ignore when browser blocks autoplay before user interaction
  }
}
