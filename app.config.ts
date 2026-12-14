import type { ExpoConfig } from 'expo/config';
import { withEntitlementsPlist } from 'expo/config-plugins';

const baseConfig: ExpoConfig = {
  name: 'BD Tracker',
  slug: 'bd-tracker',
  version: '1.0.0',
  orientation: 'portrait',
  scheme: 'bdtracker',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0F0F0F',
  icon: './assets/icon.png',
  locales: {
    en: './src/i18n/native/en.json',
    fr: './src/i18n/native/fr.json',
    ar: './src/i18n/native/ar.json',
  },
  ios: {
    bundleIdentifier: 'com.siccalabs.bdtracker',
    supportsTablet: false,
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      CFBundleLocalizations: ['en', 'fr', 'ar'],
      NSCameraUsageDescription:
        'BD Tracker uses the camera to capture paper receipts (factures) for offline OCR extraction.',
      NSPhotoLibraryUsageDescription:
        'BD Tracker accesses your photo library to import receipt photos for offline OCR.',
      NSMicrophoneUsageDescription:
        'BD Tracker uses the microphone for offline English voice transaction entry.',
      NSSpeechRecognitionUsageDescription:
        'BD Tracker uses on-device speech recognition for offline voice transaction entry.',
      NSLocalNetworkUsageDescription:
        'BD Tracker connects to your local MCP AI bridge on your Wi-Fi network when you enable AI Agent integration.',
      NSAppTransportSecurity: {
        NSAllowsLocalNetworking: true,
      },
    },
  },
  android: {
    package: 'com.siccalabs.bdtracker',
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0F0F0F',
    },
    permissions: [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.SCHEDULE_EXACT_ALARM',
    ],
  },
  plugins: [
    ['expo-router', { root: './app' }],
    'expo-sqlite',
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#5DD62C',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission:
          'Allow BD Tracker to capture paper receipts (factures) for offline OCR.',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'Allow BD Tracker to pick receipt images from your gallery for offline OCR.',
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission:
          'Allow BD Tracker to use the microphone for offline English voice capture.',
        speechRecognitionPermission:
          'Allow BD Tracker to recognize spoken English transactions offline.',
      },
    ],
    'react-native-zip-archive',
    [
      'expo-localization',
      {
        supportsRTL: true,
      },
    ],
    [
      'expo-build-properties',
      {
        ios: {
          deploymentTarget: '18.0',
        },
        android: {
          minSdkVersion: 33,
          buildArchs: ['arm64-v8a', 'armeabi-v7a'],
          usesCleartextTraffic: true,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    tsconfigPaths: true,
  },
};

// Local notifications use UNUserNotificationCenter and do not require remote APNs;
// removing aps-environment allows free Apple Personal Development Teams to sign iOS builds.
const config = withEntitlementsPlist(baseConfig, (cfg) => {
  delete cfg.modResults['aps-environment'];
  return cfg;
});

export default config;
