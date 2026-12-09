import type { ThreatSystem } from './combat-resolver.js';

export interface CrisisSummary {
  id: string;
  threatSystem: ThreatSystem;
  causeChainKey: string;
  severity: number;
  status: 'CRISIS_PENDING' | 'RESOLVED' | 'MERGED';
  title: string;
  createdAtUtcMs: number;
}

/**
 * Khung mở rộng cho Phase 2:
 * - Tối đa 2 khủng hoảng CRISIS_PENDING đồng thời
 * - Cooldown 48h tính riêng từng hệ đe dọa
 * - Hàng đợi đầy phải giữ/đóng băng áp lực mới, không xóa và không tự thua
 */
export interface ICrisisQueueService {
  getPendingCrises(worldId: string): CrisisSummary[];
  canTriggerThreat(worldId: string, threatSystem: ThreatSystem, nowUtcMs: number): boolean;
}

export class NoopPhase1CrisisQueueService implements ICrisisQueueService {
  getPendingCrises(): CrisisSummary[] {
    return [];
  }

  canTriggerThreat(): boolean {
    return false;
  }
}
