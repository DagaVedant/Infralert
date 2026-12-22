import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.infralert.app',
  appName: 'Infralert',
  webDir: 'app/dist',
  android: { path: 'app/android', backgroundColor: '#E9ECE6' },
};

export default config;
