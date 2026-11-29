import { registerPlugin, PluginListenerHandle } from '@capacitor/core';

export interface AppUpdaterProgress {
  progress: number;
  downloadedMb?: number;
  totalMb?: number;
}

export interface AppUpdaterPluginInterface {
  downloadAndInstall(options: { url: string }): Promise<{
    started: boolean;
    needsPermission?: boolean;
    installedPrompted?: boolean;
    message?: string;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: AppUpdaterProgress) => void
  ): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');
