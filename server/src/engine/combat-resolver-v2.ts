import { DeterministicRng } from '../rng/deterministic-rng.js';
import type { GameConfig } from '../config/yaml-loader.js';

export type CrisisTactic = 'FIGHT' | 'COUNTERMEASURE' | 'RETREAT_FORTIFY' | 'NEGOTIATE';
export type CombatResult = 'VICTORY' | 'PARTIAL_WIN' | 'RETREATED' | 'DEFEATED';

export interface CrisisCombatOutcome {
  result: CombatResult;
  defenseDelta: number;
  hpDelta: number;
  radiationDelta: number;
  damagedBuildingId?: string;
  buildingCondition?: 'DAMAGED' | 'CONTAMINATED';
  lootItems: Record<string, number>;
  seed: string;
}

export function resolveBaseCrisis(config: GameConfig, input: {
  threatSystem: 'mutant_beast' | 'mutant_flora' | 'roaming_raiders';
  severity: number;
  tactic: CrisisTactic;
  baseDefense: number;
  defenseMax: number;
  defender: { hp: number; combatPower: number; evasion: number; radResist: number } | null;
  mitigationPct: number;
  seed: string;
}): CrisisCombatOutcome {
  const rng = new DeterministicRng(input.seed);
  const rating = config.phase2.combat.threat_ratings[input.threatSystem]!;
  const tactic = config.phase2.combat.tactics[input.tactic]!;
  const threat = rating.base_rating * (1 + Math.max(0, input.severity - 1) * rating.severity_step_pct / 100);
  const perimeter = Math.min(1.5, input.baseDefense / Math.max(1, threat));
  const defenderPower = input.defender ? input.defender.combatPower + input.defender.evasion * 0.25 + input.defender.radResist * 0.15 : 0;
  const force = (defenderPower + perimeter * 20) * tactic.force_mult + input.mitigationPct / 3;
  const roll = 0.85 + rng.nextFloat() * 0.3;
  const ratio = force * roll / Math.max(1, threat);
  let result: CombatResult = ratio >= 1.15 ? 'VICTORY' : ratio >= 0.85 ? 'PARTIAL_WIN' : ratio >= 0.55 ? 'RETREATED' : 'DEFEATED';
  if (input.tactic === 'RETREAT_FORTIFY' && result === 'DEFEATED') result = 'RETREATED';
  if (input.tactic === 'NEGOTIATE') result = 'PARTIAL_WIN';
  const defenseDelta = result === 'VICTORY' || result === 'PARTIAL_WIN' && perimeter >= 0.8 ? 0 : -Math.max(0, Math.round(tactic.defense_loss_base * (1 - input.mitigationPct / 100)));
  const hpDelta = input.defender && result !== 'VICTORY' ? -Math.max(1, Math.round((threat / 12) * tactic.damage_mult * (1 - input.defender.evasion / 200))) : 0;
  const radiationDelta = input.defender && input.threatSystem === 'mutant_flora' && result !== 'VICTORY' ? Math.max(0, Math.round(5 * (1 - input.defender.radResist / 100))) : 0;
  const outcome: CrisisCombatOutcome = { result, defenseDelta, hpDelta, radiationDelta, lootItems: {}, seed: input.seed };
  if (result === 'VICTORY' || result === 'PARTIAL_WIN') {
    const item = rng.pickWeighted(rating.loot_table);
    outcome.lootItems[item.item_id] = rng.nextInt(item.min, item.max);
  }
  if (result === 'PARTIAL_WIN' || result === 'DEFEATED') {
    const buildings = input.threatSystem === 'mutant_flora' ? ['water_purifier', 'hydroponic_garden'] : ['solar_grid', 'workbench'];
    outcome.damagedBuildingId = rng.pickOne(buildings);
    outcome.buildingCondition = input.threatSystem === 'mutant_flora' ? 'CONTAMINATED' : 'DAMAGED';
  }
  return outcome;
}
