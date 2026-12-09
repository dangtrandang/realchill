export type ThreatSystem = 'mutant_beast' | 'mutant_flora' | 'roaming_raiders';

export interface ScavengerCombatInput {
  scavengerId: string;
  hp: number;
  stamina: number;
  radiation: number;
  backgroundId: string;
  gearBonuses: {
    combatPowerPct: number;
    evasionPct: number;
    radResistPct: number;
    durabilitySavePct: number;
  };
  consumableUsedId?: string;
}

export interface BaseDefenseInput {
  /** Năng lực phòng thủ hạ tầng/công trình — ĐƠN VỊ RIÊNG, không cộng thẳng với combatPowerPct */
  baseDefenseScore: number;
  buildingLevels: Record<string, number>;
  /** Null nếu Scavenger đang đi thám hiểm, trọng thương (hp <= 30), hoặc không đủ trang bị */
  scavengerDefender: ScavengerCombatInput | null;
  /** Để mở cho GĐ3: số cư dân được phân công bảo vệ */
  assignedGuardCount: number;
}

export interface CombatOutcome {
  result: 'VICTORY' | 'PARTIAL_WIN' | 'RETREATED' | 'DEFEATED';
  hpDelta: number;
  radiationDelta: number;
  durabilityLossBySlot: Partial<Record<'weapon' | 'armor' | 'accessory', number>>;
  buildingDamageApplied: boolean;
  baseResourceDeltas: Partial<Record<'water' | 'food' | 'power' | 'defense', number>>;
  factsForNarrator: Record<string, unknown>;
}

export interface ICombatResolver {
  resolveFieldEncounter(
    input: ScavengerCombatInput,
    threatSystem: ThreatSystem,
    tacticId: string,
    seed: string
  ): CombatOutcome;

  resolveBaseCrisis(
    input: BaseDefenseInput,
    threatSystem: ThreatSystem,
    severity: number,
    tacticId: string,
    seed: string
  ): CombatOutcome;
}

export function isEligibleBaseDefender(
  scavenger: {
    status: string;
    hp: number;
    weapon_gear_id: string | null;
    armor_gear_id: string | null;
    accessory_gear_id: string | null;
  },
  equippedDurabilities: number[]
): boolean {
  if (scavenger.status !== 'IDLE') return false;
  if (scavenger.hp <= 30) return false;
  return equippedDurabilities.some((d) => d > 0);
}

export class NoopPhase1CombatResolver implements ICombatResolver {
  resolveFieldEncounter(
    _input: ScavengerCombatInput,
    threatSystem: ThreatSystem,
    tacticId: string,
    seed: string
  ): CombatOutcome {
    return {
      result: 'RETREATED',
      hpDelta: 0,
      radiationDelta: 0,
      durabilityLossBySlot: {},
      buildingDamageApplied: false,
      baseResourceDeltas: {},
      factsForNarrator: { phase: 1, threatSystem, tacticId, seed },
    };
  }

  resolveBaseCrisis(
    _input: BaseDefenseInput,
    threatSystem: ThreatSystem,
    severity: number,
    tacticId: string,
    seed: string
  ): CombatOutcome {
    return {
      result: 'RETREATED',
      hpDelta: 0,
      radiationDelta: 0,
      durabilityLossBySlot: {},
      buildingDamageApplied: false,
      baseResourceDeltas: {},
      factsForNarrator: { phase: 1, threatSystem, severity, tacticId, seed },
    };
  }
}
