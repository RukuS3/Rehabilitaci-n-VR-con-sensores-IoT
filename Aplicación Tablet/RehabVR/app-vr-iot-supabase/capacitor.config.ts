import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cl.srd.rehabvriot',
  appName: 'RehabVR',
  webDir: 'www',
  plugins: { SystemBars: { insetsHandling: 'css' } }
};

export default config;