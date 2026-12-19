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

/** 원자재 시세 (항구 변동가). 판매 기준가의 60%를 넘지 않도록 상한을 둬서 항상 마진이 남게 한다. */
export function getMaterialPrice(state: GameState, industry: IndustryData): number {
  return state.materialPrices?.[industry.id] ?? industry.materialUnitCost;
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
  // 경쟁사 지분 20% 이상 보유 시 시너지 보너스(+8% / 자회사 시 +15%)
  const stakeSynergy = comps.reduce((mul, c) => {
    if (c.acquiredByPlayer) return mul * 1.15;
    return getCompetitorStakePct(state, c, balance) >= 20 ? mul * 1.08 : mul;
  }, 1.0);
  const myEval = calcProductScore(biz.quality, biz.brand, biz.sellingPrice, industry.baseMarketPrice);
  const myScore = myEval.score * stakeSynergy;
  const activeComps = comps.filter((c) => !c.acquiredByPlayer);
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
  const gapMul = Math.max(0.35, Math.min(1.3, penalty * bonus));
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

function calcStoreCap(state: GameState, biz: BusinessUnitState, industry: IndustryData): number {
  const activeLines = Math.max(1, state.businesses.filter((b) => b.factories > 0).length);
  const salesMul = calcGridLogisticsBonus(getPrimaryBiz(state, biz).grid).salesCapMul;
  const sStaff = biz.storeStaff ?? 0;
  const reqStore = Math.max(1, biz.stores * 10);
  const storeStaffMul = biz.stores > 0 ? Math.max(0.5, Math.min(1.2, 0.5 + 0.7 * (sStaff / reqStore))) : 1;
  return Math.floor((biz.stores * industry.storeBaseSalesCap * salesMul * storeStaffMul) / activeLines);
}

export function calcMonthlyRdGain(biz: BusinessUnitState): number {
  if (biz.rdLabs <= 0 || biz.rdBudgetMonthly <= 0) return 0;
  const qStrat = biz.qualityStrategy ?? 'rd';
  const qMul = qStrat === 'rd' ? 1.2 : qStrat === 'material' ? 1.1 : 1.0;
  const rStaff = biz.researchers ?? 0;
  const reqRd = Math.max(1, biz.rdLabs * 10);
  const rdStaffMul = Math.max(0.45, Math.min(1.5, 0.45 + (rStaff / reqRd) * 0.95));
  return Number(((biz.rdBudgetMonthly / 22_000_000) * (0.5 + biz.rdLabs * 0.35) * qMul * rdStaffMul).toFixed(2));
}

export function calcMonthlyMktGain(biz: BusinessUnitState): number {
  if (biz.stores <= 0 || biz.marketingBudgetMonthly <= 0) return 0;
  const bStrat = biz.brandStrategy ?? 'ad';
  const bMul = bStrat === 'ad' ? 1.2 : bStrat === 'sponsor' ? 1.15 : 1.05;
  return Number(((biz.marketingBudgetMonthly / 25_000_000) * (0.6 + biz.stores * 0.25) * bMul).toFixed(2));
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
  const maxProd = calcProduction(state, biz, industry);
  const estProd = Math.min(maxProd, biz.materialStock);
  const comp = calcCompetitiveness(state, biz, industry, balance);
  const econDemandMul = getEconomyDemandMul(state, industry.id, balance);
  const estDemand = Math.floor(industry.baseMonthlyDemand * econDemandMul * comp.shareRatio * comp.gapMul);
  const storeCap = calcStoreCap(state, biz, industry);
  const avail = estProd + biz.productStock;
  const estSales = Math.min(avail, estDemand, storeCap);
  const prodLimited = estDemand > avail && avail < storeCap;

  const unitCost = getUnitMaterialCost(state, biz, industry);
  const estRevenue = estSales * biz.sellingPrice;
  const estCogs = estSales * unitCost;
  const isPrimary = !biz.secondary;
  const maintCost = Math.round(
    (biz.factories * industry.factoryMonthlyMaint +
      (isPrimary ? biz.stores * industry.storeMonthlyMaint + biz.rdLabs * industry.rdMonthlyMaint : 0)) *
      opexMul
  );
  const payroll = Math.round(
    (((biz.factoryStaff ?? biz.employees) + (biz.storeStaff ?? 0)) * biz.salaryPerEmployee +
      (biz.researchers ?? 0) * Math.round(biz.salaryPerEmployee * 1.5)) *
      opexMul
  );
  const rdSpend = isPrimary && biz.rdLabs > 0 ? biz.rdBudgetMonthly : 0;
  const mktSpend = isPrimary && biz.stores > 0 ? biz.marketingBudgetMonthly : 0;
  const estProfit = estRevenue - estCogs - (maintCost + payroll + rdSpend + mktSpend);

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
  balance?: BalanceData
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
  const mktGain = calcMonthlyMktGain(biz);
  if (mktGain > 0) {
    biz.brand = Math.min(100, Number((biz.brand + mktGain).toFixed(1)));
  } else {
    biz.brand = Math.max(5, Number((biz.brand - 0.8).toFixed(1)));
  }
  // 꾸준히 브랜드 광고 캠페인을 집행하지 않으면 인지도 하락 (4개월 이상 미집행 시 월간 하락 가중 + 분기 자연 감소)
  const monthsSinceAd = state.month - (biz.lastBrandAdMonth ?? 0);
  if (monthsSinceAd >= 4 && state.month > 0) {
    const neglectDecay = monthsSinceAd >= 8 ? 1.8 : 1.0;
    biz.brand = Math.max(5, Number((biz.brand - neglectDecay).toFixed(1)));
    if (biz.factories > 0 && state.month % 4 === 0) {
      addLog(state, `📉 [${industry.name}] ${monthsSinceAd}개월째 브랜드 광고 미집행으로 브랜드 인지도가 하락했습니다. (현재 ${biz.brand})`, 'warn');
    }
  }
  if (state.month > 0 && state.month % 3 === 0) {
    const baseBrandDecay = biz.brand >= 75 ? 1.8 : biz.brand >= 50 ? 1.2 : 0.6;
    biz.brand = Math.max(5, Number((biz.brand - baseBrandDecay).toFixed(1)));
  }

  // 3. 제조: 항구에서 매입한 원자재 재고를 소모해서 생산한다 (재고가 없으면 생산 불가)
  const maxProd = calcProduction(state, biz, industry);
  const unitCost = getUnitMaterialCost(state, biz, industry);
  const produced = Math.min(maxProd, biz.materialStock);
  biz.materialStock -= produced;
  biz.materialShortage = maxProd > 0 && produced < maxProd;
  biz.productStock += produced;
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
  const demand = Math.floor(industry.baseMonthlyDemand * econDemandMul * comp.shareRatio * comp.gapMul);
  const storeCap = calcStoreCap(state, biz, industry);
  const sold = Math.min(biz.productStock, demand, storeCap);

  biz.productStock -= sold;
  const revenue = sold * biz.sellingPrice;
  const cogs = sold * unitCost;

  // 5. 판관비 (시설 유지비 + 인건비 + R&D + 마케팅 + 재고 보관비) + 재고 감가
  const storageCost = biz.productStock * 500;
  if (biz.productStock > 0) {
    biz.productStock = Math.floor(biz.productStock * 0.97); // 월 3% 감가/폐기
  }
  // 공용 시설(매장·연구소)·인건비·마케팅은 본 사업부에서만 한 번 계산
  const maintCost = Math.round(
    (biz.factories * industry.factoryMonthlyMaint +
      (isPrimary ? biz.stores * industry.storeMonthlyMaint + biz.rdLabs * industry.rdMonthlyMaint : 0)) *
      opexMul
  );
  const payroll = Math.round(
    (((biz.factoryStaff ?? biz.employees) + (biz.storeStaff ?? 0)) * biz.salaryPerEmployee +
      (biz.researchers ?? 0) * Math.round(biz.salaryPerEmployee * 1.5)) *
      opexMul
  );
  const rdSpend = isPrimary && biz.rdLabs > 0 ? biz.rdBudgetMonthly : 0;
  const mktSpend = isPrimary && biz.stores > 0 ? biz.marketingBudgetMonthly : 0;
  const opex = maintCost + payroll + rdSpend + mktSpend + storageCost;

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

/** 구매 담당 직원이 설정된 목표 재고량에 맞춰 부족한 원자재를 매달 자동 매입한다. */
export function processAutoProcurement(state: GameState, industries: IndustryData[]): number {
  const proc = state.procurement;
  if (!proc || !proc.hired) return 0;

  const salary = proc.monthlySalary || 5_000_000;
  state.corpCash -= salary;

  for (const ind of industries) {
    const target = proc.targetStock?.[ind.id] ?? 0;
    if (target <= 0) continue;

    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) {
      biz = createBusinessUnit(ind);
      biz.secondary = true;
      biz.employees = 0;
      state.businesses.push(biz);
    }

    if (biz.materialStock < target) {
      const needed = target - biz.materialStock;
      const unitPrice = getMaterialPrice(state, ind);
      const maxAffordable = unitPrice > 0 ? Math.floor(Math.max(0, state.corpCash) / unitPrice) : 0;
      const buyQty = Math.min(needed, maxAffordable);
      if (buyQty > 0) {
        buyMaterial(state, biz, ind, buyQty);
      }
    }
  }
  return salary;
}
