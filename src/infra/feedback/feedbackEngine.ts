import { playSound, type SoundEffectName } from '@modules/bd-platform/src';
import * as Haptics from 'expo-haptics';

let soundEnabled = true;
let hapticsEnabled = true;

export function setFeedbackPreferences(prefs: {
  soundEnabled?: boolean;
  hapticsEnabled?: boolean;
}): void {
  if (typeof prefs.soundEnabled === 'boolean') {
    soundEnabled = prefs.soundEnabled;
  }
  if (typeof prefs.hapticsEnabled === 'boolean') {
    hapticsEnabled = prefs.hapticsEnabled;
  }
}

export function getFeedbackPreferences(): {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
} {
  return { soundEnabled, hapticsEnabled };
}

function triggerSound(effect: SoundEffectName): void {
  if (!soundEnabled) return;
  playSound(effect);
}

/**
 * Non-blocking tactile sound + vibration feedback engine.
 * All calls fire asynchronously so UI frames stay locked at 60fps.
 */
export const feedback = {
  tap(): void {
    triggerSound('tap');
    if (hapticsEnabled) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  },
  select(): void {
    triggerSound('select');
    if (hapticsEnabled) {
      void Haptics.selectionAsync().catch(() => {});
    }
  },
  confirm(): void {
    triggerSound('confirm');
    if (hapticsEnabled) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  },
  transfer(): void {
    triggerSound('transfer');
    if (hapticsEnabled) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  },
  undo(): void {
    triggerSound('undo');
    if (hapticsEnabled) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(() => {});
    }
  },
  warning(): void {
    triggerSound('warning');
    if (hapticsEnabled) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
  },
  error(): void {
    triggerSound('error');
    if (hapticsEnabled) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  },
  /**
   * Signature 3-act Chaos-to-Clarity opening sound + choreographed haptic beats
   * synchronized with VaultIntroSplash:
   *  - 0ms: light tactile wake-up
   *  - 1120ms: medium magnetic snap as scattered cards align into ledger
   *  - 1960ms: success double-pulse as organized clarity card locks in
   */
  intro(): () => void {
    triggerSound('intro');
    if (!hapticsEnabled) return () => {};
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const t1 = setTimeout(() => {
      if (hapticsEnabled) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }
    }, 1360);
    const t2 = setTimeout(() => {
      if (hapticsEnabled) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }, 2120);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  },
};
