import { BalanceData, IndustryData } from '../types/data';
import { BusinessUnitState, GameState } from '../types/game';
import { formatKRW, formatUnitKRW, addLog } from '../core/finance';
import { getEconomyDemandMul, getEconomyMaterialMul } from '../core/bank';
import { getCompetitorStakePct } from './competitors';
import { calcGridLogisticsBonus } from './grid';

export function createBusinessUnit(industry: IndustryData): BusinessUnitState {
  return {
    industryId: industry.id,
    factories: 0,
    stores: 0,
    rdLabs: 0,
    employees: 0,
    factoryStaff: 0,
    storeStaff: 0,
    researchers: 0,
    salaryPerEmployee: 3_000_000,
    employeeSkill: 50,
    employeeMorale: 65,
    materialStock: 0,
    productStock: 0,
    sellingPrice: industry.baseMarketPrice,
    quality: 50,
    brand: 20,
    rdBudgetMonthly: 10_000_000,
    marketingBudgetMonthly: 15_000_000,
    lastMonthProduced: 0,
    lastMonthSold: 0,
    lastMonthRevenue: 0,
    lastMonthCogs: 0,
    lastMonthOpex: 0,
    marketShare: 0,
  };
}

export function buildFacility(
  state: GameState,
  biz: BusinessUnitState,
  industry: IndustryData,
  type: 'factory' | 'store' | 'rd'
): { ok: boolean; msg: string } {
  const cost =
    type === 'factory'
      ? industry.factoryBuildCost
      : type === 'store'
      ? industry.storeBuildCost
      : industry.rdBuildCost;

  if (state.corpCash < cost) {
    return { ok: false, msg: `법인 자금이 부족합니다. (필요: ${formatKRW(cost)})` };
  }

  state.corpCash -= cost;
  if (type === 'factory') biz.factories += 1;
  else if (type === 'store') biz.stores += 1;
  else biz.rdLabs += 1;

  const label = type === 'factory' ? '공장' : type === 'store' ? '백화점(매장)' : 'R&D 연구소';
  const msg = `🏗️ [${industry.name}] ${label} 1동 건설 완료! (-${formatKRW(cost)})`;
  state.logs.unshift({ month: state.month, text: msg, type: 'good' });
  return { ok: true, msg };
}

export type StaffRole = 'factory' | 'store' | 'researcher';

export function getStaffHireCost(role: StaffRole): number {
  return role === 'researcher' ? 2_000_000 : 1_000_000;
}

export function hireEmployees(state: GameState, biz: BusinessUnitState, count: number, role: StaffRole = 'factory'): void {
  if (biz.factoryStaff === undefined) biz.factoryStaff = biz.employees ?? 0;
  if (biz.storeStaff === undefined) biz.storeStaff = 0;
  if (biz.researchers === undefined) biz.researchers = 0;

  const roleLabel = role === 'factory' ? '공장직원' : role === 'store' ? '매장직원' : '연구원';
  const curVal = role === 'factory' ? biz.factoryStaff : role === 'store' ? biz.storeStaff : biz.researchers;

  if (count > 0) {
    const hireCost = getStaffHireCost(role) * count;
    if (state.corpCash < hireCost) {
      addLog(state, `⚠️ 법인 자금이 부족해 ${roleLabel} ${count}명을 채용할 수 없습니다. (필요: ${formatKRW(hireCost)})`, 'warn');
      return;
    }
    state.corpCash -= hireCost;
    if (role === 'factory') biz.factoryStaff += count;
    else if (role === 'store') biz.storeStaff += count;
    else biz.researchers += count;
    addLog(state, `👥 ${roleLabel} ${count}명을 신규 채용했습니다. (-${formatKRW(hireCost)})`, 'info');
  } else if (count < 0 && curVal > 0) {
    const fired = Math.min(curVal, Math.abs(count));
    if (role === 'factory') biz.factoryStaff -= fired;
    else if (role === 'store') biz.storeStaff -= fired;
    else biz.researchers -= fired;
    biz.employeeMorale = Math.max(0, biz.employeeMorale - 8);
    state.logs.unshift({
      month: state.month,
      text: `📉 ${roleLabel} ${fired}명을 구조조정했습니다. 사기가 하락했습니다.`,
      type: 'warn',
    });
  }
  biz.employees = (biz.factoryStaff ?? 0) + (biz.storeStaff ?? 0) + (biz.researchers ?? 0);
}


function getPrimaryBiz(state: GameState, fallback: BusinessUnitState): BusinessUnitState {
  return state.businesses.find((b) => !b.secondary) ?? fallback;
}

export interface CeoConditionEffects {
  prodMul: number;
  rdProbDelta: number;
  opexMul: number;
  demandMul: number;
  matCostMul: number;
  moraleDelta: number;
  burnoutCost: number;
  isBurnout: boolean;
  badges: { text: string; tone: 'good' | 'warn' | 'danger' }[];
}

/** 대표이사(루세트)의 기분·스트레스·평판에 따른 실제 경영 버프/디버프 계산 */
export function getCeoConditionEffects(state: GameState): CeoConditionEffects {
  const { mood, stress, reputation } = state.player;
  let prodMul = 1.0;
  let rdProbDelta = 0;
  let opexMul = 1.0;
  let demandMul = 1.0;
  let matCostMul = 1.0;
  let moraleDelta = 0;
  let burnoutCost = 0;
  const isBurnout = stress >= 90;
  const badges: { text: string; tone: 'good' | 'warn' | 'danger' }[] = [];

  // 1. 기분 (mood)
  if (mood >= 80) {
    prodMul *= 1.15;
    rdProbDelta += 0.12;
    badges.push({ text: '✨ 기분 최상: 생산 +15% · R&D +12%p', tone: 'good' });
  } else if (mood < 30) {
    prodMul *= 0.85;
    rdProbDelta -= 0.12;
    badges.push({ text: '😞 의욕 저하: 생산 -15% · R&D -12%p', tone: 'warn' });
  }

  // 2. 스트레스 (stress) — 90% 이상 번아웃!
  if (stress >= 90) {
    prodMul *= 0.75;
    rdProbDelta -= 0.2;
    moraleDelta -= 4;
    burnoutCost = 80_000_000;
    badges.push({ text: '🔥 번아웃! 생산 -25% · R&D -20%p · 월 8,000만 지출', tone: 'danger' });
  } else if (stress >= 70) {
    moraleDelta -= 3;
    badges.push({ text: '⚠️ 과로 경고: 사기 -3/월 · 대응 -8%', tone: 'warn' });
  } else if (stress <= 30) {
    opexMul *= 0.92;
    badges.push({ text: '🌿 쾌적 컨디션: 판관비 -8% · 대응 +5%', tone: 'good' });
  }

  // 3. 평판 (reputation)
  if (reputation >= 70) {
    demandMul *= 1.12;
    matCostMul *= 0.92;
    badges.push({ text: '🌟 명망 CEO: 수요 +12% · 원자재 -8%', tone: 'good' });
  } else if (reputation < 30) {
    demandMul *= 0.82;
    moraleDelta -= 4;
    badges.push({ text: '📉 불매 운동: 수요 -18% · 사기 -4/월', tone: 'danger' });
  }

  return { prodMul, rdProbDelta, opexMul, demandMul, matCostMul, moraleDelta, burnoutCost, isBurnout, badges };
}

/** 원자재 시세 (항구 변동가). 조력자 할인 및 고평판 우대 할인 반영 */
export function getMaterialPrice(state: GameState, industry: IndustryData): number {
  const base = state.materialPrices?.[industry.id] ?? industry.materialUnitCost;
  const hasBroker = state.hiredNpcs?.includes('npc_material_broker');
  const repMul = state.player.reputation >= 70 ? 0.92 : 1.0;
  const mul = (hasBroker ? 0.82 : 1.0) * repMul;
  return mul < 1 ? Math.round((base * mul) / 10) * 10 : base;
}

export function updateMaterialPrices(state: GameState, industries: IndustryData[], balance?: BalanceData): void {
  if (!state.materialPrices) state.materialPrices = {};
  const econMatMul = getEconomyMaterialMul(state, balance);
  for (const ind of industries) {
    const targetBase = ind.materialUnitCost * econMatMul;
    const cur = state.materialPrices[ind.id] ?? targetBase;
    // 평균(경기 반영 기본가)으로 되돌아오려는 힘 + 랜덤 변동(±6%)
    const pull = (targetBase - cur) * 0.15;
    const noise = cur * (Math.random() - 0.5) * 0.12;
    const next = cur + pull + noise;
    const lo = ind.materialUnitCost * 0.72;
    const hi = Math.min(ind.materialUnitCost * 1.45, ind.baseMarketPrice * 0.6); // 판매가의 60% 초과 금지
    state.materialPrices[ind.id] = Math.round(Math.max(lo, Math.min(hi, next)) / 10) * 10;
  }
}

/** 한 업종 사업부가 쓰는 평균 원가 (보유 재고의 평균 매입단가, 없으면 현재 시세) */
export function getUnitMaterialCost(state: GameState, biz: BusinessUnitState, industry: IndustryData): number {
  return biz.materialAvgCost && biz.materialAvgCost > 0 ? biz.materialAvgCost : getMaterialPrice(state, industry);
}

/** 최소 판매가: 원가 + 15% 마진. 이보다 싸게 팔면 적자 구조이므로 자동 보정한다. */
export function getPriceFloor(state: GameState, biz: BusinessUnitState, industry: IndustryData): number {
  return Math.ceil((getUnitMaterialCost(state, biz, industry) * 1.15) / 1000) * 1000;
}

export function buyMaterial(
  state: GameState,
  biz: BusinessUnitState,
  industry: IndustryData,
  qty: number
): { ok: boolean; msg: string } {
  const price = getMaterialPrice(state, industry);
  const total = price * qty;
  if (state.corpCash < total) {
    return { ok: false, msg: `자금이 부족합니다. (필요: ${formatKRW(total)})` };
  }
  state.corpCash -= total;
  const prevStock = biz.materialStock;
  const prevAvg = biz.materialAvgCost && biz.materialAvgCost > 0 ? biz.materialAvgCost : price;
  biz.materialAvgCost = Math.round((prevAvg * prevStock + price * qty) / Math.max(1, prevStock + qty));
  biz.materialStock = prevStock + qty;
  addLog(state, `⚓ 항구에서 ${industry.materialName} ${qty.toLocaleString()}개 매입 (개당 ${formatUnitKRW(price)})`, 'good');
  return { ok: true, msg: '매입 완료' };
}

/** 가격대(저가/중가/프리미엄)에 따른 현실적 제품 경쟁력 점수 */
export function calcProductScore(
  quality: number,
  brand: number,
  price: number,
  baseMarketPrice: number
): { score: number; tier: 'budget' | 'mid' | 'premium_ok' | 'premium_weak' } {
  const base = Math.max(1000, baseMarketPrice);
  const relPrice = Math.max(0.4, price / base);

  // 1. 저가 전략 (시장 기준가 대비 8% 이상 저렴): 가성비 중시 — 브랜드/품질이 낮아도 가격 메리트로 판매 가능
  if (relPrice < 0.92) {
    const score = (26 + quality * 0.45 + brand * 0.25) / Math.pow(relPrice, 1.7);
    return { score: Math.max(1, score), tier: 'budget' };
  }

  // 2. 프리미엄 전략 (시장 기준가 대비 8% 이상 비쌈): 브랜드(60%)와 품질(40%)이 뒷받침되어야 팔림
  if (relPrice > 1.08) {
    const prestige = brand * 0.6 + quality * 0.4;
    const reqPrestige = Math.min(92, 50 + (relPrice - 1.08) * 110);
    const baseScore = (10 + quality * 0.45 + brand * 0.65) / Math.pow(relPrice, 1.15);
    if (prestige < reqPrestige) {
      const penalty = Math.pow(Math.max(0.15, prestige / reqPrestige), 2.2);
      return { score: Math.max(1, baseScore * penalty), tier: 'premium_weak' };
    }
    const luxuryBonus = 1 + Math.min(0.35, (prestige - reqPrestige) * 0.01);
    return { score: Math.max(1, baseScore * luxuryBonus), tier: 'premium_ok' };
  }

  // 3. 중가(표준) 전략: 품질·브랜드·가격 균형 반영
  const score = (10 + quality * 0.55 + brand * 0.45) / Math.pow(relPrice, 1.5);
  return { score: Math.max(1, score), tier: 'mid' };
}

/** 경쟁사 대비 품질·브랜드 격차와 그에 따른 수요 배율 */
export function calcCompetitiveness(
  state: GameState,
  biz: BusinessUnitState,
  industry: IndustryData,
  balance?: BalanceData
): {
  shareRatio: number;
  qualityGap: number;
  brandGap: number;
  gapMul: number;
  priceTier: 'budget' | 'mid' | 'premium_ok' | 'premium_weak';
} {
  const comps = (state.competitors ?? []).filter((c) => c.industryId === industry.id);
  // 경쟁사 지분 20% 이상 보유 시 시너지 보너스(+8% / 자회사 시 +15% / 완전합병 시 +20%)
  const stakeSynergy = comps.reduce((mul, c) => {
    if (c.mergedByPlayer) return mul * 1.2;
    if (c.acquiredByPlayer) return mul * 1.15;
    if (c.bankrupt) return mul;
    return getCompetitorStakePct(state, c, balance) >= 20 ? mul * 1.08 : mul;
  }, 1.0);
  const myEval = calcProductScore(biz.quality, biz.brand, biz.sellingPrice, industry.baseMarketPrice);
  const relPrice = biz.sellingPrice / Math.max(1000, industry.baseMarketPrice);
  // VIP 충성고객 락인: 무조건 바닥 점유율 보장 삭제!
  // 적정 프리미엄 가격대(≤1.25배)에서는 경쟁력 +15% 보너스, 폭리(>1.40배) 시 배신감 페널티(-25%)
  const vipScoreMul = biz.vipLockIn
    ? relPrice <= 1.25
      ? 1.15
      : relPrice > 1.4
      ? 0.75
      : 1.0
    : 1.0;
  const myScore = myEval.score * stakeSynergy * vipScoreMul;
  const activeComps = comps.filter((c) => !c.acquiredByPlayer && !c.bankrupt && !c.mergedByPlayer);
  const compScoreSum = activeComps.reduce(
    (sum, c) => sum + calcProductScore(c.quality, c.brand, c.price, industry.baseMarketPrice).score,
    0
  );
  const shareRatio = myScore / Math.max(1, myScore + compScoreSum);

  const avgQ = activeComps.length > 0 ? activeComps.reduce((s, c) => s + c.quality, 0) / activeComps.length : biz.quality;
  const avgB = activeComps.length > 0 ? activeComps.reduce((s, c) => s + c.brand, 0) / activeComps.length : biz.brand;
  const qualityGap = Math.round(biz.quality - avgQ);
  const brandGap = Math.round(biz.brand - avgB);

  // 저가 전략은 브랜드/품질 페널티를 절반으로 완화, 프리미엄 과평가는 수요 추가 축소
  const gapWeight = myEval.tier === 'budget' ? 0.45 : myEval.tier === 'premium_weak' ? 1.25 : 0.85;
  const penalty = 1 + (0.008 * Math.min(0, qualityGap) + 0.007 * Math.min(0, brandGap)) * gapWeight;
  const bonus = 1 + 0.004 * Math.max(0, qualityGap) + 0.003 * Math.max(0, brandGap);
  const monopolyBoost = activeComps.length === 0 && comps.some((c) => c.mergedByPlayer) ? 1.25 : 1.0;
  const gapMul = Math.max(0.35, Math.min(1.5, penalty * bonus * monopolyBoost));
  return { shareRatio, qualityGap, brandGap, gapMul, priceTier: myEval.tier };
}

export function getSalaryEffect(salary: number): {
  moraleDelta: number;
  skillDelta: number;
  label: string;
  tone: 'good' | 'neutral' | 'danger';
} {
  if (salary >= 4_500_000) {
    return { moraleDelta: 3, skillDelta: 1, label: '사기 +3/월 · 숙련도 +1/월 (최상)', tone: 'good' };
  }
  if (salary >= 4_000_000) {
    return { moraleDelta: 2, skillDelta: 0.5, label: '사기 +2/월 · 숙련도 +0.5/월', tone: 'good' };
  }
  if (salary >= 3_500_000) {
    return { moraleDelta: 1, skillDelta: 0, label: '사기 +1/월', tone: 'good' };
  }
  if (salary >= 2_500_000) {
    return { moraleDelta: 0, skillDelta: 0, label: '사기 유지 (표준 급여)', tone: 'neutral' };
  }
  return { moraleDelta: -4, skillDelta: -0.5, label: '사기 -4/월 · 숙련도 -0.5/월 (박봉!)', tone: 'danger' };
}

export function calcStaffEfficiencyPct(biz: BusinessUnitState): number {
  const eff = (0.4 + 0.6 * (biz.employeeMorale / 100)) * (0.6 + 0.4 * (biz.employeeSkill / 100));
  return Math.round(eff * 100);
}

function calcProduction(state: GameState, biz: BusinessUnitState, industry: IndustryData): number {
  const efficiency = (0.4 + 0.6 * (biz.employeeMorale / 100)) * (0.6 + 0.4 * (biz.employeeSkill / 100));
  const hangoverMul = state.month <= (state.player.hangoverUntilMonth ?? -1) ? 0.9 : 1.0;
  const fStaff = biz.factoryStaff ?? biz.employees;
  const reqFactory = Math.max(1, biz.factories * 20);
  const staffFactor = Math.max(0.25, Math.min(1, fStaff / reqFactory));
  return Math.floor(biz.factories * industry.factoryBaseCapacity * efficiency * staffFactor * hangoverMul);
}

function calcStoreCap(state: GameState, biz: BusinessUnitState, industry: IndustryData, map?: string[][]): number {
  const activeLines = Math.max(1, state.businesses.filter((b) => b.factories > 0).length);
  const salesMul = calcGridLogisticsBonus(getPrimaryBiz(state, biz).grid, map).salesCapMul;
  const sStaff = biz.storeStaff ?? 0;
  const reqStore = Math.max(1, biz.stores * 10);
  const storeStaffMul = biz.stores > 0 ? Math.max(0.5, Math.min(1.2, 0.5 + 0.7 * (sStaff / reqStore))) : 1;
  return Math.floor((biz.stores * industry.storeBaseSalesCap * salesMul * storeStaffMul) / activeLines);
}

/** 품질이 높을수록 R&D 단발 연구비 누진 상승 (품질 50: 5억 / 70: 7억 / 90: 9억) */
export function calcDynamicRdCost(baseCost: number, quality: number): number {
  const extra = Math.max(0, quality - 40) * 0.025;
  return Math.round((baseCost * (1 + extra)) / 10_000_000) * 10_000_000;
}

/** 브랜드가 높을수록 브랜드 광고 캠페인 비용 누진 상승 (브랜드 20: 3억 / 50: 5.3억 / 80: 7.5억 / 100: 9억) */
export function calcDynamicBrandAdCost(baseCost: number, brand: number): number {
  const extra = Math.max(0, brand - 20) * 0.025;
  return Math.round((baseCost * (1 + extra)) / 10_000_000) * 10_000_000;
}

/** 고품질·고브랜드 유지비 (공장이 가동 중인 업종에만 적용, 품질 50 초과 · 브랜드 30 초과 구간 누진) */
export function calcQualityBrandMaint(biz: BusinessUnitState): number {
  if (biz.factories <= 0) return 0;
  const scale = Math.max(1, biz.factories * 0.45);
  const qCost = Math.max(0, biz.quality - 50) * 400_000;
  const bCost = Math.max(0, biz.brand - 30) * 350_000;
  return Math.round((qCost + bCost) * scale);
}

export function calcMonthlyRdGain(biz: BusinessUnitState): number {
  if (biz.rdLabs <= 0 || biz.rdBudgetMonthly <= 0) return 0;
  const qStrat = biz.qualityStrategy ?? 'rd';
  const qMul = qStrat === 'rd' ? 1.15 : qStrat === 'material' ? 1.08 : 1.0;
  const rStaff = biz.researchers ?? 0;
  const reqRd = Math.max(1, biz.rdLabs * 10);
  const rdStaffMul = Math.max(0.45, Math.min(1.4, 0.45 + (rStaff / reqRd) * 0.85));
  // 고품질 구간 수확 체감 (분기 노후화 -0.83/월은 이기며 천천히 100 달성 가능)
  const tierMul = biz.quality >= 85 ? 0.55 : biz.quality >= 70 ? 0.72 : biz.quality >= 55 ? 0.88 : 1.0;
  return Number(((biz.rdBudgetMonthly / 45_000_000) * (0.48 + biz.rdLabs * 0.22) * qMul * rdStaffMul * tierMul).toFixed(2));
}

export function calcMonthlyMktGain(biz: BusinessUnitState): number {
  if (biz.stores <= 0 || biz.marketingBudgetMonthly <= 0) return 0;
  const bStrat = biz.brandStrategy ?? 'ad';
  const bMul = bStrat === 'ad' ? 1.15 : bStrat === 'sponsor' ? 1.1 : 1.04;
  // 고브랜드 구간 수확 체감 (1억/월 기준 초반 ~1.7, 70+ ~1.1, 85+ ~0.95)
  const tierMul = biz.brand >= 85 ? 0.55 : biz.brand >= 70 ? 0.72 : biz.brand >= 55 ? 0.88 : 1.0;
  return Number(((biz.marketingBudgetMonthly / 48_000_000) * (0.52 + biz.stores * 0.18) * bMul * tierMul).toFixed(2));
}

export function estimateBusinessMonth(
  state: GameState,
  biz: BusinessUnitState,
  industry: IndustryData,
  opexMul = 1.0,
  balance?: BalanceData
): {
  estProd: number;
  estSales: number;
  estRevenue: number;
  estProfit: number;
  prodLimited: boolean;
  estSharePct: number;
  unitMargin: number;
  compAvgPrice: number;
  priceDiffPct: number;
  priceTier: 'budget' | 'mid' | 'premium_ok' | 'premium_weak';
  monthlyMktGain: number;
  monthlyRdGain: number;
} {
  const ceoEff = getCeoConditionEffects(state);
  const prodNpcMul = state.hiredNpcs?.includes('npc_production_master') ? 1.2 : 1.0;
  const maxProd = Math.round(calcProduction(state, biz, industry) * prodNpcMul * ceoEff.prodMul);
  const estProd = Math.min(maxProd, biz.materialStock);
  const comp = calcCompetitiveness(state, biz, industry, balance);
  const econDemandMul = getEconomyDemandMul(state, industry.id, balance);
  const estDemand = Math.floor(industry.baseMonthlyDemand * econDemandMul * comp.shareRatio * comp.gapMul * ceoEff.demandMul);
  const storeCap = calcStoreCap(state, biz, industry);
  const avail = estProd + biz.productStock;
  const estSales = Math.min(avail, estDemand, storeCap);
  const prodLimited = estDemand > avail && avail < storeCap;

  const unitCost = getUnitMaterialCost(state, biz, industry);
  const estRevenue = estSales * biz.sellingPrice;
  const estCogs = estSales * unitCost;
  const overheadOwner = state.businesses.find((b) => b.factories > 0) ?? state.businesses.find((b) => !b.secondary) ?? biz;
  const bearsShared = overheadOwner === biz;
  const maintCost = Math.round(
    (biz.factories * industry.factoryMonthlyMaint +
      (bearsShared ? biz.stores * industry.storeMonthlyMaint + biz.rdLabs * industry.rdMonthlyMaint : 0)) *
      opexMul *
      ceoEff.opexMul
  );
  const payroll = Math.round(
    (((biz.factoryStaff ?? biz.employees) + (biz.storeStaff ?? 0)) * biz.salaryPerEmployee +
      (biz.researchers ?? 0) * Math.round(biz.salaryPerEmployee * 1.5)) *
      opexMul *
      ceoEff.opexMul
  );
  const rdSpend = bearsShared && biz.rdLabs > 0 ? biz.rdBudgetMonthly : 0;
  const mktSpend = bearsShared && biz.stores > 0 ? biz.marketingBudgetMonthly : 0;
  const qcBrandMaint = calcQualityBrandMaint(biz);
  const vipMaint = biz.vipLockIn ? 80_000_000 : 0;
  const estProfit = estRevenue - estCogs - (maintCost + payroll + rdSpend + mktSpend + qcBrandMaint + vipMaint);

  const activeComps = (state.competitors ?? []).filter((c) => c.industryId === industry.id && !c.acquiredByPlayer);
  const compAvgPrice =
    activeComps.length > 0
      ? Math.round(activeComps.reduce((s, c) => s + c.price, 0) / activeComps.length)
      : industry.baseMarketPrice;
  const priceDiffPct = Math.round(((biz.sellingPrice - compAvgPrice) / Math.max(1, compAvgPrice)) * 100);
  const estSharePct = Number((comp.shareRatio * 100).toFixed(1));
  const unitMargin = biz.sellingPrice - unitCost;
  const monthlyMktGain = calcMonthlyMktGain(biz);
  const monthlyRdGain = calcMonthlyRdGain(biz);

  return {
    estProd,
    estSales,
    estRevenue,
    estProfit,
    prodLimited,
    estSharePct,
    unitMargin,
    compAvgPrice,
    priceDiffPct,
    priceTier: comp.priceTier,
    monthlyMktGain,
    monthlyRdGain,
  };
}

export function simulateBusinessMonth(
  state: GameState,
  biz: BusinessUnitState,
  industry: IndustryData,
  opexMul = 1.0,
  balance?: BalanceData,
  map?: string[][]
): { revenue: number; cogs: number; opex: number } {
  const isPrimary = !biz.secondary;

  // 1. 급여 수준에 따른 사기·숙련도 변동 (본 사업부만)
  if (isPrimary && biz.employees > 0) {
    const salEff = getSalaryEffect(biz.salaryPerEmployee);
    if (salEff.moraleDelta !== 0) {
      biz.employeeMorale = Math.max(5, Math.min(100, Number((biz.employeeMorale + salEff.moraleDelta).toFixed(1))));
    }
    if (salEff.skillDelta !== 0) {
      biz.employeeSkill = Math.max(20, Math.min(100, Number((biz.employeeSkill + salEff.skillDelta).toFixed(1))));
    }
  }

  const ceoEff = getCeoConditionEffects(state);
  if (ceoEff.moraleDelta !== 0) {
    biz.employeeMorale = Math.max(10, Math.min(100, biz.employeeMorale + ceoEff.moraleDelta));
  }

  // 2. R&D & 마케팅 & 전략 효과
  const rdGain = calcMonthlyRdGain(biz);
  if (rdGain > 0) {
    biz.quality = Math.min(100, Number((biz.quality + rdGain).toFixed(1)));
  } else {
    biz.quality = Math.max(20, Number((biz.quality - 0.6).toFixed(1)));
  }
  // 3개월마다 기술 노후화·경쟁 기준 상승으로 품질 자연 하락
  if (state.month > 0 && state.month % 3 === 0) {
    const decay = biz.quality >= 80 ? 2.5 : biz.quality >= 60 ? 1.8 : 1.0;
    biz.quality = Math.max(20, Number((biz.quality - decay).toFixed(1)));
    if (biz.factories > 0) {
      addLog(state, `📉 [${industry.name}] 분기 기술 노후화로 품질이 ${decay} 하락했습니다. (현재 ${biz.quality})`, 'info');
    }
  }
  const brandCap = biz.vipLockIn ? 120 : 100;
  const brandDecayMul = biz.vipLockIn ? 0.5 : 1.0;
  const mktGain = calcMonthlyMktGain(biz);
  if (mktGain > 0) {
    biz.brand = Math.min(brandCap, Number((biz.brand + mktGain).toFixed(1)));
  } else {
    biz.brand = Math.max(5, Number((biz.brand - 0.8 * brandDecayMul).toFixed(1)));
  }
  // 꾸준히 브랜드 광고 캠페인(또는 월 3,000만 이상 마케팅 예산)을 집행하지 않으면 인지도 하락 (VIP 락인 시 하락 50% 완화)
  const monthsSinceAd = state.month - (biz.lastBrandAdMonth ?? 0);
  if (monthsSinceAd >= 4 && state.month > 0 && (biz.marketingBudgetMonthly ?? 0) < 30_000_000) {
    const neglectDecay = (monthsSinceAd >= 8 ? 1.8 : 1.0) * brandDecayMul;
    biz.brand = Math.max(5, Number((biz.brand - neglectDecay).toFixed(1)));
    if (biz.factories > 0 && state.month % 4 === 0) {
      addLog(state, `📉 [${industry.name}] ${monthsSinceAd}개월째 브랜드 광고 미집행으로 브랜드 인지도가 하락했습니다. (현재 ${biz.brand})`, 'warn');
    }
  }
  if (state.month > 0 && state.month % 3 === 0) {
    const baseBrandDecay = (biz.brand >= 75 ? 1.8 : biz.brand >= 50 ? 1.2 : 0.6) * brandDecayMul;
    biz.brand = Math.max(5, Number((biz.brand - baseBrandDecay).toFixed(1)));
  }

  // 3. 제조: 항구에서 매입한 원자재 재고를 소모해서 생산한다 (재고 과잉 시 자동 감산으로 물류 폭발 방지)
  const prodNpcMul = state.hiredNpcs?.includes('npc_production_master') ? 1.2 : 1.0;
  let maxProd = Math.round(calcProduction(state, biz, industry) * prodNpcMul * ceoEff.prodMul);
  if (biz.autoThrottleProd !== false && biz.lastMonthSold > 0) {
    if (biz.productStock > biz.lastMonthSold * 4) {
      maxProd = 0; // 극심한 재고 과잉 시 생산 일시 중단
    } else if (biz.productStock > biz.lastMonthSold * 2.5) {
      maxProd = Math.round(maxProd * 0.25); // 과잉 재고 시 25% 감산
    }
  }
  const unitCost = getUnitMaterialCost(state, biz, industry);
  const produced = Math.min(maxProd, biz.materialStock);
  biz.materialStock -= produced;
  biz.materialShortage = maxProd > 0 && produced < maxProd;
  biz.productStock += produced;
  if (produced > 0) biz.lastProducedMonth = state.month;
  if (biz.materialShortage && state.month % 3 === 0) {
    addLog(state, `⚠️ [${industry.name}] ${industry.materialName} 재고가 부족해 생산이 줄었습니다. 항구(⚓)에서 매입하세요.`, 'warn');
  }

  // 3.5 적자 방지: 판매가는 원가 + 15% 마진 이상으로 자동 보정
  const floor = getPriceFloor(state, biz, industry);
  if (biz.factories > 0 && biz.sellingPrice < floor) {
    addLog(state, `🛡️ [${industry.name}] 판매가가 원가(${formatUnitKRW(unitCost)})+15% 마진보다 낮아 ${formatUnitKRW(floor)}로 자동 보정했습니다.`, 'warn');
    biz.sellingPrice = floor;
  }

  // 4. 유통/소매 판매 (가격·품질·브랜드의 경쟁사 대비 상대 경쟁력 + 경기 사이클 반영)
  const comp = calcCompetitiveness(state, biz, industry, balance);
  biz.qualityGap = comp.qualityGap;
  biz.brandGap = comp.brandGap;
  biz.demandGapPct = Math.round((comp.gapMul - 1) * 100);
  const econDemandMul = getEconomyDemandMul(state, industry.id, balance);
  const gridBonus = calcGridLogisticsBonus(getPrimaryBiz(state, biz).grid, map);
  const demand = Math.floor(
    industry.baseMonthlyDemand * econDemandMul * comp.shareRatio * comp.gapMul * gridBonus.cityDemandMul * ceoEff.demandMul
  );
  const storeCap = calcStoreCap(state, biz, industry, map);
  const sold = Math.min(biz.productStock, demand, storeCap);

  biz.productStock -= sold;
  const revenue = sold * biz.sellingPrice;
  const cogs = sold * unitCost;

  // 5. 판관비 (시설 유지비 + 인건비 + R&D + 마케팅 + 재고 보관비) + 재고 감가
  const storageCost = biz.productStock * 500;
  if (biz.productStock > 0) {
    biz.productStock = Math.floor(biz.productStock * 0.97); // 월 3% 감가/폐기
  }
  // 공용 시설(매장·연구소)·마케팅·R&D 예산은 실제 공장이 가동 중인 대표 사업부에서만 한 번 계산
  const overheadOwner = state.businesses.find((b) => b.factories > 0) ?? state.businesses.find((b) => !b.secondary) ?? biz;
  const bearsShared = overheadOwner === biz;
  const maintCost = Math.round(
    (biz.factories * industry.factoryMonthlyMaint +
      (bearsShared ? biz.stores * industry.storeMonthlyMaint + biz.rdLabs * industry.rdMonthlyMaint : 0)) *
      opexMul *
      ceoEff.opexMul
  );
  const payroll = Math.round(
    (((biz.factoryStaff ?? biz.employees) + (biz.storeStaff ?? 0)) * biz.salaryPerEmployee +
      (biz.researchers ?? 0) * Math.round(biz.salaryPerEmployee * 1.5)) *
      opexMul *
      ceoEff.opexMul
  );
  const rdSpend = bearsShared && biz.rdLabs > 0 ? biz.rdBudgetMonthly : 0;
  const mktSpend = bearsShared && biz.stores > 0 ? biz.marketingBudgetMonthly : 0;
  const qcBrandMaint = calcQualityBrandMaint(biz);
  const vipMaint = biz.vipLockIn ? 80_000_000 : 0;
  const opex = maintCost + payroll + rdSpend + mktSpend + storageCost + qcBrandMaint + vipMaint;

  // 현금 정산 (원자재는 항구에서 미리 결제했으므로 생산 시 현금이 나가지 않는다)
  state.corpCash += revenue - opex;

  biz.lastMonthProduced = produced;
  biz.lastMonthSold = sold;
  biz.lastMonthRevenue = revenue;
  biz.lastMonthCogs = cogs;
  biz.lastMonthOpex = opex;
  biz.marketShare = Math.min(100, Number(((sold / industry.baseMonthlyDemand) * 100).toFixed(1)));
  if (!Array.isArray(biz.revenueHistory)) biz.revenueHistory = [];
  biz.revenueHistory.push(revenue);
  if (biz.revenueHistory.length > 12) biz.revenueHistory.shift();

  return { revenue, cogs, opex };
}

/** 공장의 생산 품목(recipeId)에 따라 업종별 사업부를 만들고 공장 수를 배분한다. */
export function syncRecipeBusinesses(state: GameState, industries: IndustryData[]): void {
  const primary = state.businesses.find((b) => !b.secondary) ?? state.businesses[0];
  if (!primary || !primary.grid) return;

  const connectedFactories = primary.grid.filter((g) => g.type === 'factory' && g.connected);
  const levelByRecipe: Record<string, number> = {};
  for (const f of connectedFactories) {
    const r = f.recipeId ?? primary.industryId;
    levelByRecipe[r] = (levelByRecipe[r] ?? 0) + f.level;
  }

  for (const ind of industries) {
    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz && (levelByRecipe[ind.id] ?? 0) > 0) {
      biz = createBusinessUnit(ind);
      biz.secondary = true;
      biz.employees = 0;
      state.businesses.push(biz);
    }
    if (biz) {
      biz.factories = levelByRecipe[ind.id] ?? 0;
      if (biz !== primary) {
        biz.stores = primary.stores;
        biz.rdLabs = primary.rdLabs;
        biz.rdBudgetMonthly = primary.rdBudgetMonthly;
        biz.marketingBudgetMonthly = primary.marketingBudgetMonthly;
        biz.employeeMorale = primary.employeeMorale;
        biz.employeeSkill = primary.employeeSkill;
        biz.grid = undefined;
      }
    }
  }
}

/** 구매 담당 직원이 설정된 목표 재고량(-1이면 공장 생산량×1.2 자동 맞춤)에 맞춰 부족한 원자재를 매달 자동 매입한다. */
export function processAutoProcurement(state: GameState, industries: IndustryData[]): number {
  const proc = state.procurement;
  if (!proc || !proc.hired) return 0;

  const salary = proc.monthlySalary || 5_000_000;
  state.corpCash -= salary;

  for (const ind of industries) {
    const rawTarget = proc.targetStock?.[ind.id] ?? 0;
    if (rawTarget === 0) continue;

    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) {
      biz = createBusinessUnit(ind);
      biz.secondary = true;
      biz.employees = 0;
      state.businesses.push(biz);
    }

    const prodNpcMul = state.hiredNpcs?.includes('npc_production_master') ? 1.2 : 1.0;
    const autoTarget =
      biz.factories > 0 ? Math.max(2000, Math.ceil(calcProduction(state, biz, ind) * prodNpcMul * 1.2)) : 0;
    const target = rawTarget < 0 ? autoTarget : rawTarget;
    if (target <= 0) continue;

    if (biz.materialStock < target) {
      const needed = target - biz.materialStock;
      const unitPrice = getMaterialPrice(state, ind);
      const maxAffordable = unitPrice > 0 ? Math.floor(Math.max(0, state.corpCash) / unitPrice) : 0;
      const buyQty = Math.min(needed, maxAffordable);
      if (buyQty > 0) {
        buyMaterial(state, biz, ind, buyQty);
      } else if (needed > 0) {
        addLog(state, `⚠️ [구매 담당] 법인 자금이 부족해 ${ind.materialName} 자동 매입을 건너뛰었습니다.`, 'warn');
      }
    }
  }
  return salary;
}
