import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pegi4.backstack',
  appName: 'Back Stack',
  webDir: 'dist',
  backgroundColor: '#9fdcff',
  android: {
    allowMixedContent: false,
  },
};

export default config;
