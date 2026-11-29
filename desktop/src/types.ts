export type AppState = 'locked' | 'unlocked' | 'admin';

export interface SessionInfo {
  username: string;
  remainingSeconds: number;
  balanceKzt?: number;
  isAdmin?: boolean;
  isPaused?: boolean;
}

export interface StationOrder {
  id: string;
  pc_id: string;
  description: string;
  amount_kzt: number;
  status: 'PENDING' | 'DELIVERED' | 'CANCELLED' | string;
  created_at?: string | null;
}

export interface ServerMessage {
  action?: 'UNLOCK' | 'LOCK' | 'EXTEND' | string;
  type?: 'auth_ok' | 'heartbeat_ack' | 'alert_received' | string;
  username?: string;
  remaining_seconds?: number;
  added_seconds?: number;
  is_admin?: boolean;
  balance?: number;
  [key: string]: unknown;
}

export interface ClientMessage {
  type: 'auth' | 'heartbeat' | 'status' | 'call_admin' | 'order_snack' | 'clear_alert' | 'chat_message';
  token?: string;
  pc_id?: string;
  status?: string;
  remaining_seconds?: number;
  active_game?: string;
  current_user?: string;
  message?: string;
  text?: string;
  sender?: string;
  description?: string;
  timestamp?: number;
  [key: string]: unknown;
}

export interface ChatMessage {
  id: string;
  pc_id: string;
  sender: string;
  text: string;
  timestamp: number;
}

export interface GameItem {
  id: string;
  name: string;
  category: 'Popular' | 'Steam' | 'Shooter' | 'MOBA' | 'App';
  icon: string;
  exePath: string;
  uriScheme?: string;
  banner?: string;
  popular?: boolean;
  isWebEmbed?: boolean;
  embedUrl?: string;
}

export interface CartItem {
  id: string;
  name: string;
  priceKzt: number;
  quantity: number;
  category: string;
  imageEmoji: string;
}

export interface MenuItem {
  id: string;
  name: string;
  category: string;
  priceKzt: number;
  imageEmoji: string;
  description: string;
  stockQty?: number;
  lowStock?: boolean;
  inStock?: boolean;
}

export interface LoyaltyProfile {
  username: string;
  balance_kzt: number;
  tier: string;
  cashback_pct: number;
  badge_color: string;
  lifetime_spend_kzt: number;
  next_tier: string | null;
  next_threshold_kzt: number | null;
  progress_pct: number;
  total_sessions: number;
  birth_date?: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  tier: string;
  badge_color: string;
  lifetime_spend_kzt: number;
  total_sessions: number;
  cashback_pct: number;
}

export interface TournamentMatch {
  id: string;
  team_a: string | null;
  team_b: string | null;
  winner: string | null;
  status: string;
}

export interface TournamentRound {
  round_index: number;
  round_name: string;
  matches: TournamentMatch[];
}

export interface TournamentItem {
  id: string;
  name: string;
  game: string;
  format: string;
  entry_fee_kzt: number;
  prize_pool_kzt: number;
  max_teams: number;
  status: 'REGISTRATION' | 'LIVE' | 'COMPLETED' | string;
  champion?: string | null;
  entries: Array<{ id: string; team_name: string; captain_username: string; seed: number }>;
  bracket: TournamentRound[];
}

export interface SystemStats {
  pcId: string;
  pcLabel: string;
  hostname: string;
  osRelease: string;
  totalMemoryGb: number;
  freeMemoryGb: number;
  cpuModel: string;
}

export interface AdminPcItem {
  id: string;
  pc_id: string;
  label: string;
  name: string;
  zone: string;
  status: 'FREE' | 'BUSY' | 'OFFLINE' | 'ALERT';
  online: boolean;
  current_user?: string | null;
  remaining_seconds: number;
  current_game?: string | null;
  alert?: string | null;
  specs?: Record<string, any>;
}

export interface AdminTariffItem {
  id: string;
  name: string;
  zone: string;
  duration_minutes: number;
  price_kzt: number;
}

export interface AppConfig {
  serverIp: string;
  serverPort: number;
  serverUrl: string;
  wsUrl: string;
  pcId: string;
  pcNumber: number;
  pcLabel: string;
  authToken: string;
}

export interface BiosSecurityInfo {
  secureBoot: 'ENABLED' | 'DISABLED' | 'UNSUPPORTED';
  tpmPresent: boolean;
  biosSerial: string;
  hwUuid: string;
  vanguardInstalled: boolean;
  faceitInstalled: boolean;
  antiCheatReady: boolean;
}

export interface ElectronAPI {
  getConfig: () => Promise<AppConfig>;
  saveConfig?: (cfg: Partial<AppConfig>) => Promise<{ success: boolean; config: AppConfig }>;
  launchApp: (exePathOrUri: string) => Promise<{ success: boolean; error?: string }>;
  getPcInfo: () => Promise<{ pcId: string; pcLabel: string }>;
  getSystemStats: () => Promise<SystemStats>;
  minimizeWindow: () => void;
  restoreWindow: () => void;
  setKioskMode: (enabled: boolean) => void;
  setKioskLocked: (locked: boolean) => void;
  killGameProcesses: () => Promise<{ success: boolean }>;
  getRealTelemetry?: () => Promise<{
    cpu_usage: number;
    memory_usage: number;
    power_plan: string;
    processes: Array<{ name: string; pid: number; memoryMb: number }>;
    mac_address: string;
    maintenance_mode: boolean;
    security?: BiosSecurityInfo;
  }>;
  setPowerPlan?: (plan: string) => Promise<{ success: boolean; plan: string; message: string }>;
  killProcess?: (payload: { pid?: number; name?: string }) => Promise<{ success: boolean; error?: string }>;
  setMaintenanceMode?: (enabled: boolean) => Promise<{ success: boolean; maintenance_mode: boolean }>;
  cleanSessionData?: () => Promise<{ success: boolean }>;
  openExternal: (url: string) => void;
  systemReboot?: () => Promise<{ success: boolean }>;
  systemShutdown?: () => Promise<{ success: boolean }>;
  exitKiosk: () => void;
  adminUnlockToWindows?: (pin: string) => Promise<{ success: boolean; lockedSeconds?: number; error?: string }>;
  updateHudState?: (state: { pcLabel?: string; remainingSeconds?: number; username?: string }) => void;
  returnToLauncher?: () => void;
  onOpenAdminPinModal?: (callback: () => void) => () => void;
  onOpenSetupModal?: (callback: () => void) => () => void;
  onHudAction?: (callback: (action: string) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
    __APP_CONFIG__?: AppConfig;
  }
}
