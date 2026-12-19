import { BuildingDefData } from '../types/data';
import { BusinessUnitState, GameState, GridBuilding } from '../types/game';
import { addLog, formatKRW } from '../core/finance';

export function recomputeGridConnectivity(grid: GridBuilding[]): void {
  if (grid.length === 0) return;
  for (const b of grid) b.connected = false;

  const root = grid.find((b) => b.type === 'hq') ?? grid[0];
  const queue: GridBuilding[] = [root];
  root.connected = true;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const other of grid) {
      if (other.connected) continue;
      const dist = Math.abs(other.x - cur.x) + Math.abs(other.y - cur.y);
      if (dist === 1) {
        other.connected = true;
        queue.push(other);
      }
    }
  }
}

export function calcGridLogisticsBonus(
  grid?: GridBuilding[],
  map?: string[][]
): {
  materialCostMul: number;
  salesCapMul: number;
  cityDemandMul: number;
  label: string;
} {
  if (!grid || grid.length === 0) return { materialCostMul: 1, salesCapMul: 1, cityDemandMul: 1, label: '기본 물류' };
  const hubs = grid.filter((g) => g.type === 'material_hub' && g.connected);
  const factories = grid.filter((g) => g.type === 'factory' && g.connected);
  const stores = grid.filter((g) => g.type === 'store' && g.connected);
  const warehouses = grid.filter((g) => g.type === 'warehouse' && g.connected);

  let matMul = 1.0;
  let salesMul = 1.0;
  let cityDemandMul = 1.0;
  const notes: string[] = [];

  if (hubs.length > 0 && factories.length > 0) {
    const nearHub = factories.some((f) => hubs.some((h) => Math.abs(f.x - h.x) + Math.abs(f.y - h.y) <= 2));
    if (nearHub) {
      matMul -= 0.08;
      notes.push('원자재-공장 인접(원가 -8%)');
    }
  }

  if (factories.length > 0 && stores.length > 0) {
    const nearStore = factories.some((f) => stores.some((s) => Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 2));
    if (nearStore) {
      salesMul += 0.12;
      notes.push('공장-매장 인접(판매 +12%)');
    } else if (warehouses.length === 0) {
      salesMul -= 0.05;
      notes.push('원거리 유통(-5%)');
    }
  }

  if (warehouses.length > 0) {
    salesMul += 0.05;
    notes.push('물류창고(+5%)');
  }

  // 도시 주거지(city) 인접 매장 보너스 (인접 시 판매 용량·수요 효율 대폭 상승)
  if (stores.length > 0 && map && map.length > 0) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let maxAdjCities = 0;
    let cityAdjStoreCount = 0;
    for (const s of stores) {
      const adj = dirs.filter(([dx, dy]) => map[s.y + dy]?.[s.x + dx] === 'city').length;
      if (adj > 0) {
        cityAdjStoreCount += 1;
        if (adj > maxAdjCities) maxAdjCities = adj;
      }
    }
    if (cityAdjStoreCount > 0) {
      const cityBoost = Math.min(0.45, 0.18 + (maxAdjCities >= 2 ? 0.07 : 0) + (cityAdjStoreCount - 1) * 0.06);
      salesMul += cityBoost;
      cityDemandMul += Number((cityBoost * 0.6).toFixed(2));
      notes.push(`🏙️ 도심 상권 인접(매장 효율 +${Math.round(cityBoost * 100)}%)`);
    }
  }

  return {
    materialCostMul: matMul,
    salesCapMul: salesMul,
    cityDemandMul,
    label: notes.length > 0 ? notes.join(' · ') : '기본 물류',
  };
}

export function syncGridToBusinessCounts(biz: BusinessUnitState): void {
  if (!biz.grid || biz.grid.length === 0) return;
  recomputeGridConnectivity(biz.grid);
  biz.factories = biz.grid.filter((b) => b.type === 'factory' && b.connected).reduce((s, b) => s + b.level, 0);
  biz.stores = biz.grid.filter((b) => b.type === 'store' && b.connected).reduce((s, b) => s + b.level, 0);
  biz.rdLabs = biz.grid.filter((b) => b.type === 'rd_lab' && b.connected).reduce((s, b) => s + b.level, 0);
}

export function getEffectiveTileType(
  map: string[][] | undefined,
  clearedForests: string[] | undefined,
  x: number,
  y: number
): 'land' | 'sea' | 'forest' | 'port' | 'road' | 'city' {
  const raw = map?.[y]?.[x] ?? 'land';
  if (raw === 'forest' && clearedForests?.includes(`${x},${y}`)) return 'land';
  if (raw === 'sea' || raw === 'forest' || raw === 'port' || raw === 'road' || raw === 'city') return raw;
  return 'land';
}

export function isAdjacentToSea(map: string[][] | undefined, x: number, y: number): boolean {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  return dirs.some(([dx, dy]) => map?.[y + dy]?.[x + dx] === 'sea');
}

export function canPlaceBuildingAt(
  map: string[][] | undefined,
  clearedForests: string[] | undefined,
  _type: BuildingDefData['type'],
  x: number,
  y: number,
  purchasedLand?: string[]
): { ok: boolean; reason?: string } {
  const tile = getEffectiveTileType(map, clearedForests, x, y);
  if (tile === 'sea') return { ok: false, reason: '바다 위에는 건물을 지을 수 없습니다.' };
  if (tile === 'port') return { ok: false, reason: '기존 항구입니다. 클릭해서 원자재를 매입하세요.' };
  if (tile === 'city') return { ok: false, reason: '도시 주거지입니다. 인접한 회색 부지에 매장을 지으면 판매 효율이 올라갑니다!' };
  if (tile === 'forest') return { ok: false, reason: '숲 타일입니다. 선택 모드에서 먼저 벌목해 주세요.' };
  if (tile === 'road') return { ok: true };
  const owned = purchasedLand ?? [];
  if (!owned.includes(`${x},${y}`) && x !== 5 && y !== 3) {
    return { ok: false, reason: '미매입 녹색 부지입니다. 선택 모드에서 부지를 먼저 매입하세요.' };
  }
  return { ok: true };
}

export function buyLandTile(
  state: GameState,
  biz: BusinessUnitState,
  x: number,
  y: number,
  cost = 50_000_000
): { ok: boolean; msg: string } {
  if (state.corpCash < cost) {
    return { ok: false, msg: `부지 매입 비용이 부족합니다. (${formatKRW(cost)})` };
  }
  state.corpCash -= cost;
  if (!Array.isArray(biz.purchasedLand)) biz.purchasedLand = [];
  biz.purchasedLand.push(`${x},${y}`);
  addLog(state, `🏗️ (${x + 1},${y + 1}) 부지를 매입해 건설 가능(회색) 상태로 만들었습니다. (-${formatKRW(cost)})`, 'info');
  return { ok: true, msg: '부지 매입 완료' };
}

export function clearForestTile(
  state: GameState,
  biz: BusinessUnitState,
  x: number,
  y: number,
  cost = 50_000_000
): { ok: boolean; msg: string } {
  if (state.corpCash < cost) {
    return { ok: false, msg: `벌목 비용이 부족합니다. (필요: ${formatKRW(cost)})` };
  }
  state.corpCash -= cost;
  if (!Array.isArray(biz.clearedForests)) biz.clearedForests = [];
  biz.clearedForests.push(`${x},${y}`);
  if (!Array.isArray(biz.purchasedLand)) biz.purchasedLand = [];
  if (!biz.purchasedLand.includes(`${x},${y}`)) biz.purchasedLand.push(`${x},${y}`);
  addLog(state, `🪓 (${x + 1},${y + 1}) 숲을 벌목하여 건설 가능(회색) 부지로 개간했습니다. (-${formatKRW(cost)})`, 'info');
  return { ok: true, msg: '벌목 완료' };
}

export function placeBuildingOnGrid(
  state: GameState,
  biz: BusinessUnitState,
  def: BuildingDefData,
  x: number,
  y: number,
  map?: string[][]
): { ok: boolean; msg: string } {
  if (!Array.isArray(biz.grid)) biz.grid = [];
  if (biz.grid.some((b) => b.x === x && b.y === y)) {
    return { ok: false, msg: '이미 건물이 배치된 타일입니다.' };
  }
  const terrainCheck = canPlaceBuildingAt(map, biz.clearedForests, def.type, x, y, biz.purchasedLand);
  if (!terrainCheck.ok) {
    addLog(state, `⚠️ ${terrainCheck.reason}`, 'warn');
    return { ok: false, msg: terrainCheck.reason ?? '건설 불가' };
  }
  if (state.corpCash < def.cost) {
    return { ok: false, msg: `법인 자금이 부족합니다. (필요: ${formatKRW(def.cost)})` };
  }

  state.corpCash -= def.cost;
  const newId = `bld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  biz.grid.push({
    id: newId,
    type: def.type,
    x,
    y,
    level: 1,
    connected: true,
  });
  syncGridToBusinessCounts(biz);
  addLog(state, `🏗️ [${def.name}] (${x + 1},${y + 1}) 부지에 배치 완료 (-${formatKRW(def.cost)})`, 'good');
  return { ok: true, msg: newId };
}

export function demolishBuildingOnGrid(
  state: GameState,
  biz: BusinessUnitState,
  def: BuildingDefData,
  buildingId: string,
  refundRatio = 0.5
): { ok: boolean; refund: number } {
  const idx = biz.grid?.findIndex((g) => g.id === buildingId) ?? -1;
  if (idx < 0 || !biz.grid) return { ok: false, refund: 0 };
  const b = biz.grid[idx];
  const refund = Math.round(def.cost * b.level * refundRatio);
  biz.grid.splice(idx, 1);
  state.corpCash += refund;
  syncGridToBusinessCounts(biz);
  addLog(state, `🗑️ [${def.name}] 철거 완료 (+${formatKRW(refund)} 환급)`, 'warn');
  return { ok: true, refund };
}

export function moveBuildingOnGrid(
  state: GameState,
  biz: BusinessUnitState,
  def: BuildingDefData,
  buildingId: string,
  newX: number,
  newY: number,
  moveCostRatio = 0.1
): { ok: boolean; msg: string } {
  if (!biz.grid) return { ok: false, msg: '건물이 없습니다.' };
  if (biz.grid.some((g) => g.x === newX && g.y === newY)) {
    return { ok: false, msg: '이미 건물이 있는 타일입니다.' };
  }
  const b = biz.grid.find((g) => g.id === buildingId);
  if (!b) return { ok: false, msg: '건물을 찾을 수 없습니다.' };
  const cost = Math.round(def.cost * moveCostRatio);
  if (state.corpCash < cost) {
    return { ok: false, msg: `이동 비용이 부족합니다. (${formatKRW(cost)})` };
  }
  state.corpCash -= cost;
  b.x = newX;
  b.y = newY;
  syncGridToBusinessCounts(biz);
  addLog(state, `🚚 [${def.name}] (${newX + 1},${newY + 1})로 이동 (-${formatKRW(cost)})`, 'info');
  return { ok: true, msg: '이동 완료' };
}

export function upgradeBuildingOnGrid(
  state: GameState,
  biz: BusinessUnitState,
  def: BuildingDefData,
  buildingId: string
): { ok: boolean; msg: string } {
  const b = biz.grid?.find((g) => g.id === buildingId);
  if (!b) return { ok: false, msg: '건물을 찾을 수 없습니다.' };
  if (b.level >= 5) return { ok: false, msg: '최대 레벨(Lv.5)입니다.' };

  const upCost = Math.round(def.cost * 0.7 * b.level);
  if (state.corpCash < upCost) {
    return { ok: false, msg: `자금이 부족합니다. (필요: ${formatKRW(upCost)})` };
  }
  state.corpCash -= upCost;
  b.level += 1;
  syncGridToBusinessCounts(biz);
  addLog(state, `⬆️ [${def.name}] Lv.${b.level} 증축 완료 (-${formatKRW(upCost)})`, 'good');
  return { ok: true, msg: '증축 완료' };
}
