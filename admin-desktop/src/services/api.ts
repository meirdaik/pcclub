import {
  AuditLogItem,
  BarProductItem,
  CashierShift,
  ClubAnalytics,
  ClubPc,
  ClubUser,
  MaintenanceTicketItem,
  MinorCurfewStatus,
  PromoCodeItem,
  SecurityStatus,
  Tariff,
  TournamentItem,
  UserTransaction,
} from '../types';
import { getAdminConfig } from './config';

class AdminApiClient {
  private get baseUrl(): string {
    return getAdminConfig().serverUrl;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    const token = getAdminConfig().authToken;
    return {
      Accept: 'application/json',
      ...(token ? { 'X-Admin-Token': token } : {}),
      ...extra,
    };
  }

  async testConnection(testUrl?: string): Promise<boolean> {
    const url = (testUrl || this.baseUrl).replace(/\/+$/, '');
    // Try system info first (lightweight, zero DB load)
    try {
      const resp = await fetch(`${url}/api/system/info`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (resp.ok) return true;
    } catch {}

    // Fallback to health endpoint
    try {
      const resp = await fetch(`${url}/health`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (resp.ok) return true;
    } catch {}

    // Fallback to admin pcs endpoint
    try {
      const resp = await fetch(`${url}/api/admin/pcs`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(3500),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async fetchPcs(): Promise<ClubPc[]> {
    const res = await fetch(`${this.baseUrl}/api/admin/pcs`, {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch PCs`);
    return res.json();
  }

  async fetchTariffs(): Promise<Tariff[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/tariffs`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch tariffs`);
      const data = await res.json();
      return (data || []).map((t: any) => ({
        ...t,
        id: String(t.id || Math.random()),
        name: t.name || 'Tariff',
        zone: t.zone || t.zone_name || 'Standard',
        zone_name: t.zone_name || t.zone || 'Standard',
        duration_minutes: Number(t.duration_minutes) || 60,
        price_kzt: Number(t.price_kzt) || 1000,
        is_package: Boolean(t.is_package),
      }));
    } catch (e) {
      console.warn('[Admin API] fetchTariffs error, returning empty list:', e);
      return [];
    }
  }

  async unlockPc(
    pcId: string,
    username: string,
    remainingSeconds: number,
    isVip = false,
    opts?: { tariffId?: string; chargeBalance?: boolean; paymentMethod?: string },
  ): Promise<{ ok: boolean; detail?: string }> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/unlock`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/unlock`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            remaining_seconds: remainingSeconds,
            is_vip: isVip,
            tariff_id: opts?.tariffId || undefined,
            charge_balance: Boolean(opts?.chargeBalance),
            payment_method: opts?.paymentMethod || 'CASH',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) return { ok: true, detail: data.detail };
        const msg = data?.error?.message || data?.detail || `HTTP ${res.status}`;
        return { ok: false, detail: msg };
      } catch {
        // try fallback
      }
    }
    return { ok: false, detail: 'Network error unlocking station' };
  }

  async pausePc(pcId: string): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/pause`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, detail: data?.detail || data?.error?.message };
    } catch {
      return { ok: false, detail: 'Network error pausing session' };
    }
  }

  async resumePc(pcId: string): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/resume`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, detail: data?.detail || data?.error?.message };
    } catch {
      return { ok: false, detail: 'Network error resuming session' };
    }
  }

  async reservePc(pcId: string, username: string, durationMinutes = 30): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, duration_minutes: durationMinutes }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, detail: data?.detail || data?.error?.message };
    } catch {
      return { ok: false, detail: 'Network error placing reservation' };
    }
  }

  async cancelReservePc(pcId: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/reserve`, {
        method: 'DELETE',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async lockPc(pcId: string): Promise<boolean> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/lock`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/lock`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        if (res.ok) return true;
      } catch {
        // try fallback
      }
    }
    return false;
  }

  async transferPcSession(fromPcId: string, toPcId: string): Promise<{ ok: boolean; detail?: string }> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(fromPcId)}/transfer/${encodeURIComponent(toPcId)}`,
      `${this.baseUrl}/api/admin/pcs/${encodeURIComponent(fromPcId)}/transfer/${encodeURIComponent(toPcId)}`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(fromPcId)}/transfer/${encodeURIComponent(toPcId)}`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        const data = await res.json();
        if (res.ok) return { ok: true, detail: data.detail };
        return { ok: false, detail: data.detail || 'Transfer failed' };
      } catch {
        // try fallback
      }
    }
    return { ok: false, detail: 'Network error transferring player session' };
  }

  async extendPc(pcId: string, additionalSeconds: number): Promise<boolean> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/extend`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/extend`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ additional_seconds: additionalSeconds }),
        });
        if (res.ok) return true;
      } catch {
        // try fallback
      }
    }
    return false;
  }

  async rebootPc(pcId: string): Promise<boolean> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/reboot`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/reboot`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { method: 'POST' });
        if (res.ok) return true;
      } catch {
        // fallback
      }
    }
    return false;
  }

  async shutdownPc(pcId: string): Promise<boolean> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/shutdown`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/shutdown`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { method: 'POST' });
        if (res.ok) return true;
      } catch {
        // fallback
      }
    }
    return false;
  }

  async clearAlert(pcId: string): Promise<boolean> {
    const urls = [
      `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/clear-alert`,
      `${this.baseUrl}/v1/pc/${encodeURIComponent(pcId)}/clear-alert`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { method: 'POST' });
        if (res.ok) return true;
      } catch {
        // fallback
      }
    }
    return false;
  }

  async setPowerPlan(pcId: string, plan: 'high_performance' | 'balanced' | 'power_saver'): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/power-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async killProcess(pcId: string, payload: { pid?: number; name?: string }): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/kill-process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async launchApp(pcId: string, path: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/launch-app`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async setMaintenanceMode(pcId: string, enabled: boolean): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/maintenance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async wakeOnLan(pcId: string, macAddress: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/wake-on-lan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mac_address: macAddress }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async broadcastToPc(pcId: string, message: string, title = 'Admin Notification'): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, title }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async broadcastToAll(message: string, title = 'Club Broadcast'): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/broadcast-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, title }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async fetchChat(pcId?: string): Promise<any[]> {
    try {
      const url = pcId ? `${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/chat` : `${this.baseUrl}/api/admin/chat`;
      const res = await fetch(url, { headers: this.authHeaders() });
      if (!res.ok) return [];
      return res.json();
    } catch {
      return [];
    }
  }

  async sendChat(pcId: string, message: string, sender = 'Admin'): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/chat`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ message, sender }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async fetchOrders(): Promise<any[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/orders`, { headers: this.authHeaders() });
      if (!res.ok) return [];
      return res.json();
    } catch {
      return [];
    }
  }

  async updateOrderStatus(orderId: string, status: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async fetchShiftCurrent(): Promise<any> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/shift/current`, { headers: this.authHeaders() });
      if (!res.ok) return null;
      return res.json();
    } catch {
      return null;
    }
  }

  async closeShift(cashierName?: string, notes?: string): Promise<any> {
    const res = await fetch(`${this.baseUrl}/api/admin/shift/close`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ cashier_name: cashierName, notes }),
    });
    if (!res.ok) throw new Error('Failed to close shift');
    return res.json();
  }

  async fetchShifts(): Promise<CashierShift[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/shifts`, { headers: this.authHeaders() });
      if (!res.ok) return [];
      return res.json();
    } catch {
      return [];
    }
  }

  async fetchAnalytics(): Promise<ClubAnalytics | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/analytics`, { headers: this.authHeaders() });
      if (!res.ok) return null;
      return res.json();
    } catch {
      return null;
    }
  }

  async fetchUsers(q?: string): Promise<ClubUser[]> {
    try {
      const qs = q && q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await fetch(`${this.baseUrl}/api/admin/users${qs}`, { headers: this.authHeaders() });
      if (!res.ok) return [];
      return res.json();
    } catch {
      return [];
    }
  }

  async createUser(payload: {
    username: string;
    phone: string;
    password: string;
    first_name?: string;
    last_name?: string;
    birth_date?: string;
    initial_balance_kzt: number;
    payment_method: string;
  }): Promise<{ ok: boolean; user?: ClubUser; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/users`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, user: data.user };
      return { ok: false, detail: data?.error?.message || data?.detail || 'Registration failed' };
    } catch {
      return { ok: false, detail: 'Network error creating user' };
    }
  }

  async topupUser(
    userId: string,
    amountKzt: number,
    method: string,
    note?: string,
  ): Promise<{ ok: boolean; balance_kzt?: number; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/users/${encodeURIComponent(userId)}/topup`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ amount_kzt: amountKzt, method, note: note || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, balance_kzt: data?.data?.balance_kzt, detail: data?.detail };
      return { ok: false, detail: data?.error?.message || data?.detail || 'Top-up failed' };
    } catch {
      return { ok: false, detail: 'Network error during top-up' };
    }
  }

  async fetchUserTransactions(userId: string): Promise<UserTransaction[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/users/${encodeURIComponent(userId)}/transactions`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return [];
      return res.json();
    } catch {
      return [];
    }
  }

  async blockUser(userId: string, isBlocked: boolean): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/users/${encodeURIComponent(userId)}/block`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ is_blocked: isBlocked }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, detail: data?.detail || data?.error?.message };
    } catch {
      return { ok: false, detail: 'Network error updating user status' };
    }
  }

  async createTariff(payload: {
    name: string;
    zone: string;
    duration_minutes: number;
    price_kzt: number;
  }): Promise<Tariff | null> {
    const res = await fetch(`${this.baseUrl}/api/admin/tariffs`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return res.json();
  }

  async updateTariff(
    tariffId: string,
    payload: Partial<{ name: string; zone: string; duration_minutes: number; price_kzt: number; is_active: boolean }>,
  ): Promise<Tariff | null> {
    const res = await fetch(`${this.baseUrl}/api/admin/tariffs/${encodeURIComponent(tariffId)}`, {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return res.json();
  }

  async deleteTariff(tariffId: string): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/tariffs/${encodeURIComponent(tariffId)}`, {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    return res.ok;
  }

  // --- Phase 2: Promos, Bar Inventory POS, Curfew, Tournaments, Audit, Bulk ---

  async fetchPromos(): Promise<PromoCodeItem[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/promos`, { headers: this.authHeaders() });
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  }

  async createPromo(payload: {
    code: string;
    reward_type: 'BONUS_KZT' | 'BONUS_MINUTES';
    value: number;
    max_uses: number;
    expires_days?: number;
  }): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/promos`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail || data?.error?.message };
  }

  async deactivatePromo(promoId: string): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/promos/${encodeURIComponent(promoId)}`, {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    return res.ok;
  }

  async fetchBarProducts(): Promise<BarProductItem[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/bar/products`, { headers: this.authHeaders() });
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  }

  async createBarProduct(payload: {
    name: string;
    category: string;
    price_kzt: number;
    stock_qty: number;
    low_stock_threshold: number;
    emoji: string;
    description: string;
  }): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/bar/products`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail || data?.error?.message };
  }

  async restockBarProduct(productId: string, deltaQty: number): Promise<{ ok: boolean; stock_qty?: number; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/bar/products/${encodeURIComponent(productId)}/restock`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ delta_qty: deltaQty }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, stock_qty: data?.stock_qty, detail: data?.detail };
  }

  async updateBarProduct(productId: string, payload: Partial<BarProductItem>): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/bar/products/${encodeURIComponent(productId)}`, {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    return res.ok;
  }

  async fetchCurfewStatus(): Promise<MinorCurfewStatus | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/compliance/minors`, { headers: this.authHeaders() });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async enforceCurfew(): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/compliance/enforce-curfew`, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail };
  }

  async updateUserBirthDate(userId: string, birthDate: string | null): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/users/${encodeURIComponent(userId)}/birth-date`, {
      method: 'PATCH',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ birth_date: birthDate || null }),
    });
    return res.ok;
  }

  async fetchTournaments(): Promise<TournamentItem[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tournaments`, { headers: this.authHeaders() });
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  }

  async createTournament(payload: {
    name: string;
    game: string;
    format: string;
    entry_fee_kzt: number;
    prize_pool_kzt: number;
    max_teams: number;
  }): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/tournaments`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    return res.ok;
  }

  async registerTournamentTeam(
    tournamentId: string,
    teamName: string,
    captainUsername: string,
  ): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/tournaments/${encodeURIComponent(tournamentId)}/register`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ team_name: teamName, captain_username: captainUsername }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail || data?.error?.message };
  }

  async startTournament(tournamentId: string): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/tournaments/${encodeURIComponent(tournamentId)}/start`, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail || data?.error?.message };
  }

  async advanceTournamentMatch(
    tournamentId: string,
    matchId: string,
    winner: string,
  ): Promise<{ ok: boolean; champion?: string | null; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/tournaments/${encodeURIComponent(tournamentId)}/advance`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ match_id: matchId, winner }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, champion: data?.champion, detail: data?.detail || data?.error?.message };
  }

  async deleteTournament(tournamentId: string): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/admin/tournaments/${encodeURIComponent(tournamentId)}`, {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    return res.ok;
  }

  async fetchAuditLogs(): Promise<AuditLogItem[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/audit-logs`, { headers: this.authHeaders() });
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  }

  async verifyCashierPin(pin: string): Promise<{ ok: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/verify-pin`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, detail: data?.detail || data?.error?.message };
    } catch {
      return { ok: false, detail: 'Unable to reach Club Server to verify Cashier PIN.' };
    }
  }

  async fetchSecurityStatus(): Promise<SecurityStatus | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/system/security-status`, {
        headers: this.authHeaders(),
      });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async bulkWakeOffline(): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/bulk/wake-offline`, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail };
  }

  async bulkLockAll(): Promise<{ ok: boolean; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/bulk/lock-all`, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, detail: data?.detail };
  }

  async bulkExtendZone(
    zone: 'ALL' | 'Standard' | 'VIP',
    minutes: number,
    reason: string
  ): Promise<{ ok: boolean; affected_count?: number; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/pcs/bulk-extend`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ zone, minutes, reason }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, affected_count: data?.affected_count, detail: data?.detail };
  }

  async saveShiftNotes(
    notes: string,
    cashierName: string
  ): Promise<{ ok: boolean; notes?: string; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/shift/notes`, {
      method: 'PATCH',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ notes, cashier_name: cashierName }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, notes: data?.notes, detail: data?.detail };
  }

  async fetchExecutiveDigest(): Promise<any | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/reports/executive-digest`, {
        headers: this.authHeaders(),
      });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async runDiagnostics(pcId: string): Promise<any | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/pc/${encodeURIComponent(pcId)}/diagnostics`, {
        method: 'POST',
        headers: this.authHeaders(),
      });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async fetchHappyHour(): Promise<{ active: boolean; discount_pct: number; label: string } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/arena/happy-hour`, { headers: this.authHeaders() });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async updateHappyHour(
    active: boolean,
    discountPct: number,
    label: string
  ): Promise<{ ok: boolean; active?: boolean; discount_pct?: number; label?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/happy-hour`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ active, discount_pct: discountPct, label }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, ...data };
  }

  async fetchPlayerHistory(username: string): Promise<{
    username: string;
    total_sessions: number;
    sessions: Array<{
      id: string;
      pc_label: string;
      start_time?: string | null;
      remaining_seconds: number;
      status: string;
      active_game?: string | null;
    }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/players/${encodeURIComponent(username)}/history`, {
        headers: this.authHeaders(),
      });
      return res.ok ? res.json() : null;
    } catch {
      return null;
    }
  }

  async fetchTickets(status?: string): Promise<MaintenanceTicketItem[]> {
    try {
      const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
      const res = await fetch(`${this.baseUrl}/api/admin/tickets${qs}`, {
        headers: this.authHeaders(),
      });
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  }

  async updateTicket(
    ticketId: string,
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED',
    resolutionNote?: string
  ): Promise<{ ok: boolean; ticket?: MaintenanceTicketItem; detail?: string }> {
    const res = await fetch(`${this.baseUrl}/api/admin/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        status,
        resolution_note: resolutionNote?.trim() || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, ticket: res.ok ? data : undefined, detail: data?.detail };
  }

  getLobbyTvUrl(): string {
    return `${this.baseUrl}/tv`;
  }

  async downloadLedgerCsv(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/reports/export-csv`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return false;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arena-financial-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return true;
    } catch {
      return false;
    }
  }

  async downloadPlayersCsv(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/players/export-csv`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return false;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arena-members-crm-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return true;
    } catch {
      return false;
    }
  }

  async fetchHealthMatrix(): Promise<any | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/system/health-matrix`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async fetchPromoRedemptions(
    limit = 50,
  ): Promise<
    Array<{
      id: string;
      code: string;
      reward_type: string;
      value: number;
      username: string;
      redeemed_at: string | null;
    }>
  > {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/promos/redemptions?limit=${limit}`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return [];
      return await res.json();
    } catch {
      return [];
    }
  }

  async fetchBarLowStock(threshold = 5): Promise<{
    version: string;
    total_skus: number;
    low_stock_count: number;
    out_of_stock_count: number;
    total_inventory_kzt: number;
    items: Array<{ id: string; name: string; emoji: string; stock_qty: number }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/bar/low-stock?threshold=${threshold}`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async fetchHourlyActivity(): Promise<{
    version: string;
    timezone: string;
    total_sessions: number;
    peak_hour: string;
    peak_sessions: number;
    hours: Array<{ hour: number; label: string; sessions: number; revenue_kzt: number }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/analytics/hourly-activity`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async refundUser(
    userId: string,
    amountKzt: number,
    mode: 'DEDUCT_REFUND' | 'COMPENSATION_CREDIT',
    reason: string,
  ): Promise<{ ok: boolean; balance_kzt?: number; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/users/${encodeURIComponent(userId)}/refund`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ amount_kzt: amountKzt, mode, reason: reason || 'Cashier adjustment' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, balance_kzt: data.balance_kzt, detail: data.detail };
      return { ok: false, detail: data?.error?.message || data?.detail || 'Adjustment failed' };
    } catch {
      return { ok: false, detail: 'Network error adjusting wallet' };
    }
  }

  async fetchTvBanner(): Promise<{
    active: boolean;
    message: string;
    accent: 'cyan' | 'gold' | 'crimson';
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/arena/tv-banner`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async updateTvBanner(payload: {
    active: boolean;
    message: string;
    accent: 'cyan' | 'gold' | 'crimson';
  }): Promise<{ ok: boolean; active?: boolean; detail?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/tv-banner`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, active: data?.active, detail: data?.detail };
    } catch {
      return { ok: false, detail: 'Failed to update Lobby TV banner' };
    }
  }

  async fetchDailyGoal(): Promise<{
    current_revenue_kzt: number;
    target_revenue_kzt: number;
    revenue_pct: number;
    current_sessions: number;
    target_sessions: number;
    sessions_pct: number;
    remaining_kzt: number;
    status: string;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/daily-goal`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async updateDailyGoal(targetRevenueKzt: number, targetSessions: number): Promise<any | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/daily-goal`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          target_revenue_kzt: targetRevenueKzt,
          target_sessions: targetSessions,
        }),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async fetchFleetReadiness(): Promise<{
    readiness_score_pct: number;
    total_pcs: number;
    ready_pcs: number;
    maintenance_pcs: number;
    open_tickets: number;
    high_priority_tickets: number;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/maintenance/readiness`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async downloadComplianceReport(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/security/compliance-report`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return false;
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arena-compliance-report-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return true;
    } catch {
      return false;
    }
  }

  async fetchBarSalesBreakdown(): Promise<{
    version: string;
    total_orders: number;
    total_revenue_kzt: number;
    categories: Array<{
      category: string;
      orders_count: number;
      units_sold: number;
      revenue_kzt: number;
      share_pct: number;
    }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/bar/sales-breakdown`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async cloneTournament(
    tournamentId: string,
  ): Promise<{ ok: boolean; tournament?: any; detail?: string }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/admin/tournaments/${encodeURIComponent(tournamentId)}/clone`,
        {
          method: 'POST',
          headers: this.authHeaders(),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.tournament) return { ok: true, tournament: data.tournament };
      return { ok: false, detail: data?.detail || 'Clone failed' };
    } catch {
      return { ok: false, detail: 'Network error cloning tournament' };
    }
  }

  async fetchShiftSummary(): Promise<{
    version: string;
    shift_id: string | null;
    cashier_name: string;
    cash_kzt: number;
    kaspi_kzt: number;
    card_kzt: number;
    bonus_kzt: number;
    refunds_kzt: number;
    expected_drawer_cash_kzt: number;
    net_revenue_kzt: number;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/shift/summary`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async estimateTariffPrice(
    zone: string,
    minutes: number,
  ): Promise<{
    zone: string;
    minutes: number;
    matched_tariff: string;
    base_price_kzt: number;
    happy_hour_discount_pct: number;
    final_price_kzt: number;
  } | null> {
    try {
      const qs = `zone=${encodeURIComponent(zone)}&minutes=${minutes}`;
      const res = await fetch(`${this.baseUrl}/api/tariffs/estimate?${qs}`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async fetchTopGames(): Promise<{
    version: string;
    total_sessions: number;
    live_gamers: number;
    games: Array<{ game: string; sessions_count: number; share_pct: number; live_now: number }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/analytics/top-games`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async fetchUpcomingBirthdays(daysAhead = 30): Promise<{
    count: number;
    upcoming: Array<{
      id: string;
      username: string;
      phone: string;
      birth_date: string;
      days_until: number;
      is_today: boolean;
      balance_kzt: number;
    }>;
  } | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/admin/players/birthdays?days_ahead=${daysAhead}`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async clearAllMaintenance(resolveOpenTickets = false): Promise<{
    ok: boolean;
    restored_pcs?: number;
    resolved_tickets?: number;
    detail?: string;
  }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/admin/maintenance/clear-all?resolve_open_tickets=${resolveOpenTickets}`,
        {
          method: 'POST',
          headers: this.authHeaders(),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { ok: false, detail: err?.detail || 'Failed to restore maintenance stations' };
      }
      const data = await res.json();
      return {
        ok: true,
        restored_pcs: data?.restored_pcs ?? 0,
        resolved_tickets: data?.resolved_tickets ?? 0,
      };
    } catch {
      return { ok: false, detail: 'Network error' };
    }
  }
}

export const api = new AdminApiClient();
