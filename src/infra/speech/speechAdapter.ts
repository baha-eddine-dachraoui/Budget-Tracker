import type { OfflineSpeechPort } from '@domain/ports';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

const VOICE_SILENCE_TIMEOUT_MS = 6_000;

export class ExpoOfflineSpeechAdapter implements OfflineSpeechPort {
  private subscriptions: Array<{ remove: () => void }> = [];
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private committedSegments: string[] = [];
  private currentInterim = '';
  private activeCallbacks: {
    onInterim: (transcript: string) => void;
    onFinal: (transcript: string) => void;
    onError: (message: string) => void;
  } | null = null;
  private finalized = false;

  async checkReadiness(): Promise<{
    supported: boolean;
    localeInstalled: boolean;
    platform: 'ios' | 'android' | 'other';
  }> {
    const platform =
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'other';

    try {
      const supported = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
      if (!supported) {
        return { supported: false, localeInstalled: false, platform };
      }
      const { installedLocales, locales } =
        await ExpoSpeechRecognitionModule.getSupportedLocales({
          androidRecognitionServicePackage: undefined,
        });
      const pool = installedLocales.length > 0 ? installedLocales : locales;
      const localeInstalled = pool.some((l) => l.toLowerCase().startsWith('en-us'));
      return { supported: true, localeInstalled, platform };
    } catch {
      return { supported: false, localeInstalled: false, platform };
    }
  }

  async triggerAndroidOfflineDownload(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      const result = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({
        locale: 'en-US',
      });
      return result.status === 'opened_dialog' || result.status === 'download_success';
    } catch {
      return false;
    }
  }

  private getCombinedTranscript(): string {
    return [...this.committedSegments, this.currentInterim]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ')
      .trim();
  }

  private resetSilenceTimer(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.silenceTimer = setTimeout(() => {
      this.finalizeSession();
    }, VOICE_SILENCE_TIMEOUT_MS);
  }

  private finalizeSession(): void {
    if (this.finalized) return;
    this.finalized = true;
    const transcript = this.getCombinedTranscript();
    const cbs = this.activeCallbacks;
    this.clearResources();
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // ignore if already stopped
    }
    cbs?.onFinal(transcript);
  }

  async startListening(params: {
    contextualStrings: string[];
    onInterim: (transcript: string) => void;
    onFinal: (transcript: string) => void;
    onError: (message: string) => void;
  }): Promise<void> {
    this.clearResources();
    this.finalized = false;
    this.committedSegments = [];
    this.currentInterim = '';
    this.activeCallbacks = params;

    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      this.activeCallbacks = null;
      params.onError('Microphone and speech recognition permissions are required.');
      return;
    }

    // Start initial 6-second wait so user has comfortable time to think and begin speaking
    this.resetSilenceTimer();

    const resultSub = ExpoSpeechRecognitionModule.addListener('result', (event) => {
      if (this.finalized) return;
      const transcript = (event.results[0]?.transcript ?? '').trim();
      if (!transcript) return;

      // Every spoken update resets the 6-second countdown from zero
      this.resetSilenceTimer();

      if (event.isFinal) {
        this.committedSegments.push(transcript);
        this.currentInterim = '';
      } else {
        this.currentInterim = transcript;
      }

      const combined = this.getCombinedTranscript();
      if (combined) {
        this.activeCallbacks?.onInterim(combined);
      }
    });

    const endSub = ExpoSpeechRecognitionModule.addListener('end', () => {
      if (this.finalized) return;
      this.finalizeSession();
    });

    const errorSub = ExpoSpeechRecognitionModule.addListener('error', (event) => {
      if (this.finalized) return;
      const code = String(event.error ?? '').toLowerCase();
      // Treat timeout/no-speech/aborted cleanly when stopping or if we already captured words
      if (
        code === 'no-speech' ||
        code === 'aborted' ||
        code === 'speech-timeout' ||
        this.getCombinedTranscript().length > 0
      ) {
        this.finalizeSession();
        return;
      }
      this.finalized = true;
      const cbs = this.activeCallbacks;
      this.clearResources();
      cbs?.onError(event.message || event.error);
    });

    this.subscriptions.push(resultSub, endSub, errorSub);

    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      androidIntentOptions: {
        EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: VOICE_SILENCE_TIMEOUT_MS,
        EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: VOICE_SILENCE_TIMEOUT_MS,
        EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: VOICE_SILENCE_TIMEOUT_MS,
      },
      contextualStrings: [
        'TND',
        'dinar',
        'millimes',
        'USD',
        'EUR',
        '1k',
        'project',
        ...params.contextualStrings,
      ],
    });
  }

  async stopListening(): Promise<void> {
    if (!this.finalized && this.activeCallbacks) {
      this.finalizeSession();
      return;
    }
    try {
      ExpoSpeechRecognitionModule.stop();
    } finally {
      this.clearResources();
    }
  }

  private clearResources(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    for (const sub of this.subscriptions) {
      sub.remove();
    }
    this.subscriptions = [];
    this.activeCallbacks = null;
  }
}
