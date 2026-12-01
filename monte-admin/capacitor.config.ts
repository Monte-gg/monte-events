import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.monteevents.admin',
  appName: 'Monte Admin',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
