import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeOcrBlock {
  text: string;
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  confidence: number;
  source: 'apple_vision' | 'mlkit' | 'paddle_arabic';
}

export interface NativeOcrResult {
  blocks: NativeOcrBlock[];
  engine: 'apple_vision' | 'paddle_onnx' | 'mlkit_paddle_onnx';
  durationMs: number;
}

export interface NativeOcrHealthStatus {
  ready: boolean;
  arabicSupported: boolean;
  modelSha256?: string;
}

interface BdOcrNativeModule {
  recognizeReceipt(imageUri: string): Promise<NativeOcrResult>;
  getHealthStatus(): Promise<NativeOcrHealthStatus>;
}

const nativeModule = requireOptionalNativeModule<BdOcrNativeModule>('BdOcr');

export async function recognizeReceipt(imageUri: string): Promise<NativeOcrResult> {
  if (!nativeModule) {
    throw new Error('BdOcr native module is unavailable in this runtime.');
  }
  return nativeModule.recognizeReceipt(imageUri);
}

export async function getHealthStatus(): Promise<NativeOcrHealthStatus> {
  if (!nativeModule) {
    return { ready: false, arabicSupported: false };
  }
  return nativeModule.getHealthStatus();
}
