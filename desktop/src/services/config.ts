import { AppConfig } from '../types';

let cachedConfig: AppConfig = {
  serverIp: window.location.hostname && window.location.hostname !== 'localhost' ? window.location.hostname : '127.0.0.1',
  serverPort: 8000,
  serverUrl: `http://${window.location.hostname && window.location.hostname !== 'localhost' ? window.location.hostname : '127.0.0.1'}:8000`,
  wsUrl: `ws://${window.location.hostname && window.location.hostname !== 'localhost' ? window.location.hostname : '127.0.0.1'}:8000`,
  pcId: 'pc-002',
  pcNumber: 2,
  pcLabel: 'PC #2',
  authToken: 'dev-pc-token',
};

export async function initAppConfig(): Promise<AppConfig> {
  if (window.electronAPI?.getConfig) {
    try {
      const cfg = await window.electronAPI.getConfig();
      cachedConfig = cfg;
      console.log('[Config] Initialized configuration from Electron:', cfg);
      return cfg;
    } catch (err) {
      console.warn('[Config] Error loading electron config:', err);
    }
  }

  // Parse URL query parameters if present (e.g. ?pc_id=pc-002&server_ip=192.168.1.50)
  const params = new URLSearchParams(window.location.search);

  // Restore saved web configuration from localStorage if no explicit URL override
  let savedLocal: Partial<AppConfig> = {};
  try {
    const raw = localStorage.getItem('pcclub_kiosk_config');
    if (raw) savedLocal = JSON.parse(raw);
  } catch {}

  const defaultHost =
    window.location.hostname && window.location.hostname !== 'localhost'
      ? window.location.hostname
      : '127.0.0.1';
  const qServerIp =
    params.get('server_ip') ||
    params.get('serverIp') ||
    savedLocal.serverIp ||
    defaultHost;
  const qServerPort = Number(
    params.get('server_port') || params.get('serverPort') || savedLocal.serverPort || 8000,
  );
  const qPcId = params.get('pc_id') || params.get('pcId') || savedLocal.pcId || 'pc-001';
  const qPcLabel =
    params.get('pc_label') ||
    params.get('pcLabel') ||
    (params.get('pc_id') || params.get('pcId')
      ? `PC #${qPcId.replace(/\D/g, '') || '1'}`
      : savedLocal.pcLabel || `PC #${qPcId.replace(/\D/g, '') || '1'}`);

  cachedConfig = {
    serverIp: qServerIp,
    serverPort: qServerPort,
    serverUrl: `http://${qServerIp}:${qServerPort}`,
    wsUrl: `ws://${qServerIp}:${qServerPort}`,
    pcId: qPcId,
    pcNumber: Number(qPcId.replace(/\D/g, '') || 1),
    pcLabel: qPcLabel,
    authToken: savedLocal.authToken || 'dev-pc-token',
  };

  console.log('[Config] Initialized configuration from Environment/URL:', cachedConfig);
  return cachedConfig;
}

export function getAppConfig(): AppConfig {
  return cachedConfig;
}

export async function updateAndSaveAppConfig(newPartial: Partial<AppConfig>): Promise<AppConfig> {
  const sIp = (newPartial.serverIp || cachedConfig.serverIp).trim();
  const sPort = Number(newPartial.serverPort) || cachedConfig.serverPort || 8000;
  const pcNum =
    newPartial.pcNumber ||
    (newPartial.pcId ? Number(String(newPartial.pcId).replace(/\D/g, '') || 1) : cachedConfig.pcNumber);
  const pcId = newPartial.pcId || `pc-${String(pcNum).padStart(3, '0')}`;
  const pcLabel = newPartial.pcLabel || `PC #${pcNum}`;

  cachedConfig = {
    ...cachedConfig,
    ...newPartial,
    serverIp: sIp,
    serverPort: sPort,
    serverUrl: `http://${sIp}:${sPort}`,
    wsUrl: `ws://${sIp}:${sPort}`,
    pcId,
    pcNumber: pcNum,
    pcLabel,
  };

  if (window.electronAPI?.saveConfig) {
    try {
      await window.electronAPI.saveConfig(cachedConfig);
      console.log('[Config] Config saved persistently via Electron IPC:', cachedConfig);
    } catch (err) {
      console.warn('[Config] Failed to save config to Electron:', err);
    }
  }

  try {
    localStorage.setItem('pcclub_kiosk_config', JSON.stringify(cachedConfig));
  } catch {}

  return cachedConfig;
}
