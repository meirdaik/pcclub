export type PcStatus = 'FREE' | 'BUSY' | 'PAUSED' | 'ALERT' | 'OFFLINE' | 'RESERVED';

export interface PcHardwareSpecs {
  cpu?: string;
  gpu?: string;
  ram?: string;
  storage?: string;
  monitor?: string;
}

export interface ProcessItem {
  name: string;
  pid?: number;
  memoryMb?: number;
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

export interface ClubPc {
  id: string;
  pc_id: string;
  label: string;
  name: string;
  zone: 'Standard' | 'VIP' | string;
  status: PcStatus;
  online: boolean;
  current_user: string | null;
  remaining_seconds: number;
  current_game: string | null;
  alert: string | null;
  is_paused?: boolean;
  specs?: PcHardwareSpecs;
  cpu_usage?: number;
  memory_usage?: number;
  gpu_usage?: number;
  thermal_alert?: boolean;
  processes?: Array<ProcessItem | string>;
  power_plan?: string;
  maintenance_mode?: boolean;
  mac_address?: string;
  security?: BiosSecurityInfo;
  reservation?: { user: string; starts_at: string; ends_at: string };
  last_heartbeat?: number;
}

export interface SnackOrder {
  id: string;
  pc_id: string;
  items: Array<{ name: string; quantity: number; price_kzt: number }>;
  amount_kzt: number;
  description: string;
  status: 'PENDING' | 'DELIVERED' | 'CANCELLED';
  created_at: string;
}

export interface CashierShift {
  id: string;
  cashier_name: string;
  opened_at: string;
  closed_at?: string | null;
  total_sessions: number;
  session_revenue_kzt: number;
  total_orders: number;
  order_revenue_kzt: number;
  total_revenue_kzt: number;
  is_active: boolean;
  notes?: string | null;
}

export interface ChatMessage {
  id: string;
  pc_id: string;
  sender: string;
  text: string;
  timestamp: number;
}

export interface Tariff {
  id: string;
  name: string;
  zone?: string;
  zone_name?: string;
  duration_minutes: number;
  price_kzt: number;
  is_package?: boolean;
}

export interface AdminConfig {
  serverIp: string;
  serverPort: number;
  serverUrl: string;
  clubName: string;
  cashierName: string;
  authToken: string;
  pollIntervalMs: number;
}

export interface AdminAlert {
  id: string;
  pc_id: string;
  pc_label: string;
  message: string;
  timestamp: number;
  type: 'help' | 'order' | 'warning';
}

export interface ClubUser {
  id: string;
  username: string;
  phone: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  birth_date?: string | null;
  balance_kzt: number;
  loyalty_tier?: string;
  cashback_pct?: number;
  role: string;
  is_blocked: boolean;
  identity_status?: string;
  active_pc?: string | null;
  total_sessions: number;
  created_at?: string | null;
}

export interface UserTransaction {
  id: string;
  username?: string;
  amount_kzt: number;
  type: string;
  description: string;
  status?: string;
  created_at?: string | null;
}

export interface ClubAnalytics {
  active_shift: CashierShift | null;
  totals: {
    all_time_revenue_kzt: number;
    session_revenue_kzt: number;
    order_revenue_kzt: number;
    deposits_total_kzt: number;
    total_sessions: number;
    total_users: number;
    pending_orders: number;
    delivered_orders: number;
  };
  occupancy: {
    total_pcs: number;
    active_sessions: number;
    occupancy_pct: number;
    counts: Record<string, number>;
    zones: Record<string, { total: number; busy: number; free: number; offline: number }>;
  };
  top_games: Array<{ name: string; active_players: number }>;
  top_snacks: Array<{ name: string; quantity: number; revenue_kzt: number }>;
  top_players: Array<{ id: string; username: string; balance_kzt: number }>;
  recent_transactions: UserTransaction[];
}

export interface PromoCodeItem {
  id: string;
  code: string;
  reward_type: 'BONUS_KZT' | 'BONUS_MINUTES' | string;
  value: number;
  max_uses: number;
  used_count: number;
  expires_at?: string | null;
  is_active: boolean;
  created_at?: string | null;
}

export interface BarProductItem {
  id: string;
  name: string;
  category: string;
  price_kzt: number;
  stock_qty: number;
  low_stock_threshold: number;
  low_stock: boolean;
  emoji: string;
  description: string;
  is_active: boolean;
}

export interface TournamentMatch {
  id: string;
  team_a: string | null;
  team_b: string | null;
  winner: string | null;
  status: 'READY' | 'PENDING' | 'BYE' | 'COMPLETED' | string;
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
  created_at?: string | null;
}

export interface MinorCurfewStatus {
  timezone: string;
  club_local_time: string;
  curfew_window: string;
  curfew_active: boolean;
  total_registered_minors: number;
  seated_minors: Array<{ user_id: string; username: string; birth_date: string; pc_label: string | null; pc_id: string | null }>;
}

export interface AuditLogItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  created_at?: string | null;
}

export interface MaintenanceTicketItem {
  id: string;
  pc_id: string;
  pc_label: string;
  reported_by: string;
  category: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | string;
  resolution_note?: string | null;
  created_at?: string | null;
  resolved_at?: string | null;
}

export interface SecurityStatus {
  environment: string;
  version: string;
  security_headers: boolean;
  rate_limiter: boolean;
  admin_token_enforced: boolean;
  ws_strict_token: boolean;
  curfew_shield: boolean;
  audit_events_count: number;
}

export interface AdminElectronAPI {
  getConfig: () => Promise<AdminConfig>;
  saveConfig: (config: Partial<AdminConfig>) => Promise<{ success: boolean; error?: string }>;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
  openExternal: (url: string) => Promise<{ success: boolean }>;
}

declare global {
  interface Window {
    adminAPI?: AdminElectronAPI;
  }
}
