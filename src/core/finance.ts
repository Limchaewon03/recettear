import { BalanceData, CompetitorSeedData, IndustryData, StockSeedData } from '../types/data';
import { DifficultyId, GameState, MonthlyFinancialRecord } from '../types/game';
import { getCeoConditionEffects, processAutoProcurement, simulateBusinessMonth, syncRecipeBusinesses, updateMaterialPrices } from '../business/operations';
import { createInitialCompetitors, simulateBigCorpMonth, simulateCompetitorsMonth } from '../business/competitors';
import { createInitialStocks, simulateStockMarketMonth } from '../stock/market';
import { processMarginAndDividends } from '../stock/trading';
import { advanceEconomyMonth, processBankLoanMonth } from './bank';
import { getTotalCorpAssets } from './reset';

export function addLog(
  state: GameState,
  text: string,
  type: 'info' | 'warn' | 'danger' | 'good' = 'info'
): void {
  const existing = state.logs.find((l) => l.month === state.month && l.text === text);
  if (existing) {
    existing.count = (existing.count ?? 1) + 1;
    return;
  }
  state.logs.unshift({ month: state.month, text, type, count: 1 });
}

export function calculateMaturityTarget(principal: number, annualRate: number, years = 50): number {
  return Math.round(principal * Math.pow(1 + annualRate, years));
}

export function createInitialGameState(
  balance: BalanceData,
  cycle = 1,
  carriedDebt = 0,
  stockSeeds: StockSeedData[] = [],
  difficulty: DifficultyId = 'normal',
  carryRatio = 1.0,
  competitorSeeds: CompetitorSeedData[] = []
): GameState {
  const preset = balance.difficultyPresets?.[difficulty];
  const startCash = preset?.startCash ?? balance.initialLoan;
  const principal = balance.initialLoan + carriedDebt;
  return {
    phase: 'opening',
    openingStep: 0,
    month: 0,
    maxMonths: balance.maxMonths,
    speed: 0,
    cycle,
    difficulty,
    carryRatio,
    maxAssetsThisCycle: startCash,
    cycleHistory: [],
    loanPrincipal: principal,
    annualInterestRate: balance.annualInterestRate,
    currentDebt: principal,
    maturityTargetDebt: calculateMaturityTarget(principal, balance.annualInterestRate, Math.round(balance.maxMonths / 12)),
    corpCash: startCash,
    personalCash: balance.initialPersonalCash,
    player: {
      mood: 45,
      stress: 60,
      reputation: 50,
      embezzlementCount: 0,
    },
    businesses: [],
    competitors: createInitialCompetitors(competitorSeeds),
    stocks: createInitialStocks(stockSeeds),
    holdings: [],
    marginLoan: 0,
    bankLoan: 0,
    creditRating: 'A',
    economy: { phase: 'normal', monthsRemaining: 30, baseRate: preset?.baseInterestRate ?? (difficulty === 'original' ? 0.075 : 0.05) },
    ipo: {
      isListed: false,
      friendlySharePct: 100,
      hostileSharePct: 0,
      stockId: 'PLAYER_CORP',
    },
    hiredNpcs: [],
    surveillance: 10,
    bigCorpThreat: 5,
    acquiredBigCorp: false,
    exploitCooldowns: {},
    marketSurveyMonth: {},
    materialPrices: {},
    procurement: { hired: false, monthlySalary: 5000000, targetStock: {} },
    lastAntagonistMonth: -99,
    lastNpcMonth: -99,
    antagonistCooldowns: {},
    eventQueue: [],
    watchlist: ['STK01', 'STK03', 'STK11'],
    activeEvent: null,
    history: [],
    logs: [
      {
        month: 0,
        text: '요정캐피탈과 《인생역전! 청년사업가》 계약을 앞두고 있습니다.',
        type: 'info',
      },
    ],
  };
}

export function advanceOneMonth(
  state: GameState,
  balance: BalanceData,
  industries: IndustryData[] = [],
  map?: string[][]
): void {
  if (state.month >= state.maxMonths) {
    state.speed = 0;
    state.phase = 'ended';
    return;
  }

  state.month += 1;
  const monthlyRate = Math.pow(1 + state.annualInterestRate, 1 / 12) - 1;
  const prevDebt = state.currentDebt;
  const interestAccrued = Math.round(prevDebt * monthlyRate);
  state.currentDebt = prevDebt + interestAccrued;

  let revenue = 0;
  let cogs = 0;
  let bizOpex = 0;

  advanceEconomyMonth(state, balance);
  updateMaterialPrices(state, industries, balance);
  syncRecipeBusinesses(state, industries);
  const procurementSalary = processAutoProcurement(state, industries);

  const diffPreset = balance.difficultyPresets?.[state.difficulty ?? 'normal'];
  const opexMul = diffPreset?.opexMul ?? 1.0;
  const compAggroMul = diffPreset?.compAggroMul ?? 1.0;

  for (const biz of state.businesses) {
    const ind = industries.find((i) => i.id === biz.industryId);
    if (!ind) continue;
    const res = simulateBusinessMonth(state, biz, ind, opexMul, balance, map);
    revenue += res.revenue;
    cogs += res.cogs;
    bizOpex += res.opex;
  }

  const bankInterest = processBankLoanMonth(state, balance);
  const ceoEff = getCeoConditionEffects(state);
  const burnoutCost = ceoEff.burnoutCost;
  if (burnoutCost > 0) {
    state.corpCash -= burnoutCost;
    addLog(state, `🔥 [번아웃 경고!] 스트레스 90% 이상으로 긴급 수습·병원비 ${formatKRW(burnoutCost)}이 지출되었습니다! (술 마시기로 스트레스 해소 필요)`, 'danger');
  }
  const operatingExpense = balance.monthlyCorpMaintenance + procurementSalary + bizOpex + bankInterest + burnoutCost;
  const operatingProfit = revenue - cogs - operatingExpense;
  state.corpCash -= balance.monthlyCorpMaintenance;

  // 경영 규모·적자 여부에 따른 스트레스 압박 + 플레이 성과에 따른 자연 해소
  const totalFactories = state.businesses.reduce((s, b) => s + b.factories, 0);
  const diffStressMul = diffPreset?.stressMul ?? 1.0;
  const rawWorkload = (operatingProfit < 0 ? 3 : 0) + (totalFactories >= 4 ? 2 : totalFactories >= 2 ? 1 : 0);
  const workloadStress = Math.round(rawWorkload * diffStressMul);
  const recov = balance.stressNaturalRecoveryPerMonth ?? 3;
  const profitRelief = operatingProfit > 0 ? 2 : 0; // 흑자 경영 성취감
  const moodRelief = state.player.mood >= 70 ? 2 : 0; // 높은 기분 유지
  const boomRelief = state.economy?.phase === 'boom' ? 1 : 0; // 호황기 심리적 여유
  const avgMorale =
    state.businesses.length > 0
      ? state.businesses.reduce((s, b) => s + b.employeeMorale, 0) / state.businesses.length
      : 65;
  const moraleRelief = avgMorale >= 75 ? 2 : 0; // 직원 사기가 높으면 경영 안정감
  const repRelief = state.player.reputation >= 70 ? 1 : 0; // 고평판 신뢰도
  const npcRelief = Math.min(3, (state.hiredNpcs ?? []).length); // 조력자(임원진) 영입으로 업무 분담
  const wealthRelief = state.personalCash >= 10_000_000 ? 1 : 0; // 개인 자금 여유
  const totalRelief = recov + profitRelief + moodRelief + boomRelief + moraleRelief + repRelief + npcRelief + wealthRelief;
  state.player.stress = Math.max(0, Math.min(100, state.player.stress + workloadStress - totalRelief));
  const targetMood = Math.max(15, Math.min(95, Math.round(50 + (state.player.reputation - 50) * 0.35 - (state.player.stress - 50) * 0.45 + (operatingProfit > 0 ? 10 : -8))));
  if (state.player.mood < targetMood) state.player.mood = Math.min(targetMood, state.player.mood + 3);
  else if (state.player.mood > targetMood) state.player.mood = Math.max(targetMood, state.player.mood - 2);

  // 경쟁사·자회사 월간 실적 먼저 계산 후 주식 시장에 반영
  simulateBigCorpMonth(state, compAggroMul);
  simulateCompetitorsMonth(state, compAggroMul, balance);

  // 주식 시장 월간 시뮬레이션 & 분기 배당 / 마진콜
  if (state.stocks.length > 0) {
    const volMul = diffPreset?.stockVolMul ?? 1.0;
    simulateStockMarketMonth(state, volMul, balance);
    processMarginAndDividends(state);
  }
  state.surveillance = Math.max(0, (state.surveillance ?? 0) - 1);

  const livingCost = balance.monthlyLivingCost;
  if (state.personalCash >= livingCost) {
    state.personalCash -= livingCost;
  } else {
    state.personalCash = 0;
    state.player.stress = Math.min(100, state.player.stress + 1);
    state.player.mood = Math.max(0, state.player.mood - 1);
  }

  // 아타호 퇴사 조건: 직원 사기가 30% 미만으로 떨어지면 실망하고 이탈
  if (state.hiredNpcs.includes('npc_ataho')) {
    const primaryBiz = state.businesses.find((b) => !b.secondary) ?? state.businesses[0];
    if (primaryBiz && primaryBiz.employees > 0 && primaryBiz.employeeMorale < 30) {
      state.hiredNpcs = state.hiredNpcs.filter((id) => id !== 'npc_ataho');
      addLog(state, '😢 [조력자 이탈] 직원 사기가 30% 미만으로 떨어지자 아타호가 실망하며 회사를 떠났습니다!', 'danger');
    }
  }

  // 연속 현금 마이너스(부도 위기) 추적
  if (state.corpCash < 0) {
    state.negativeCashMonths = (state.negativeCashMonths ?? 0) + 1;
    addLog(
      state,
      `🚨 [현금 고갈 경고 ${state.negativeCashMonths}/3개월] 법인 현금이 마이너스(${formatKRW(state.corpCash)})입니다! 3개월 내 회복하지 못하면 부도 파산합니다.`,
      'danger'
    );
  } else {
    state.negativeCashMonths = 0;
  }

  const netIncome = operatingProfit - interestAccrued;
  const year = Math.floor((state.month - 1) / 12) + 1;
  const monthOfYear = ((state.month - 1) % 12) + 1;

  const record: MonthlyFinancialRecord = {
    month: state.month,
    year,
    monthOfYear,
    revenue,
    cogs,
    operatingExpense,
    operatingProfit,
    interestAccrued,
    netIncome,
    corpCash: state.corpCash,
    personalCash: state.personalCash,
    totalDebt: state.currentDebt,
    totalAssets: Math.max(0, getTotalCorpAssets(state, balance)),
  };

  state.history.push(record);
  state.maxAssetsThisCycle = Math.max(state.maxAssetsThisCycle ?? 0, getTotalCorpAssets(state, balance));

  if (monthOfYear === 12) {
    addLog(state, `${year}년차 결산: 현재 상환해야 할 빚은 ${formatKRW(state.currentDebt)}입니다.`, 'warn');
  }

  // 5년/10년/20년 마일스톤 체크 (총자산 기준)
  const milestones: Record<number, { target: number; reward: number; label: string }> = {
    60: { target: 20_000_000_000, reward: 1_000_000_000, label: '5년차' },
    120: { target: 40_000_000_000, reward: 2_500_000_000, label: '10년차' },
    240: { target: 120_000_000_000, reward: 5_000_000_000, label: '20년차' },
  };
  const ms = milestones[state.month];
  if (ms) {
    const curAssets = Math.max(0, getTotalCorpAssets(state, balance));
    if (curAssets >= ms.target) {
      state.corpCash += ms.reward;
      state.player.reputation = Math.min(100, state.player.reputation + 8);
      state.player.stress = Math.max(0, state.player.stress - 15);
      state.player.mood = Math.min(100, state.player.mood + 10);
      addLog(state, `🏆 [${ms.label} 마일스톤 달성!] 총자산(${formatKRW(curAssets)})이 목표(${formatKRW(ms.target)})를 돌파해 보너스 +${formatKRW(ms.reward)}! (스트레스 -15, 기분 +10)`, 'good');
    } else {
      addLog(state, `⚠️ [${ms.label} 마일스톤 미달] 총자산(${formatKRW(curAssets)})이 목표(${formatKRW(ms.target)})에 미치지 못했습니다.`, 'warn');
    }
  }
}

export function embezzleCorpFunds(
  state: GameState,
  amount: number,
  balance: BalanceData
): { success: boolean; caught: boolean; message: string } {
  if (amount <= 0 || state.corpCash < amount) {
    return { success: false, caught: false, message: '법인 자금이 부족합니다.' };
  }

  state.corpCash -= amount;
  state.personalCash += amount;

  const catchProb = Math.min(
    0.95,
    Math.max(0.05, balance.embezzlementBaseCatchProb - 0.002 * state.player.reputation)
  );
  const caught = Math.random() < catchProb;

  if (caught) {
    const fine = Math.round(amount * 0.5);
    state.corpCash -= fine;
    state.player.embezzlementCount += 1;
    state.player.reputation = Math.max(0, state.player.reputation - 15);
    state.player.stress = Math.min(100, state.player.stress + 20);
    const msg = `🚨 [횡령 적발!] 법인 자금 ${formatKRW(amount)} 유용이 적발되어 벌금 ${formatKRW(fine)} 및 평판 -15 페널티!`;
    state.logs.unshift({ month: state.month, text: msg, type: 'danger' });
    return { success: true, caught: true, message: msg };
  } else {
    state.player.mood = Math.min(100, state.player.mood + 5);
    const msg = `💸 법인 자금 ${formatKRW(amount)}을(를) 몰래 개인 계좌로 빼돌렸습니다. (아직 들키지 않음)`;
    state.logs.unshift({ month: state.month, text: msg, type: 'warn' });
    return { success: true, caught: false, message: msg };
  }
}

export function formatKRW(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Math.round(amount));
  if (abs >= 1_000_000_000_000) {
    const jo = Math.floor(abs / 1_000_000_000_000);
    const eok = Math.floor((abs % 1_000_000_000_000) / 100_000_000);
    return `${sign}${jo.toLocaleString()}조 ${eok > 0 ? eok.toLocaleString() + '억 ' : ''}원`;
  }
  if (abs >= 100_000_000) {
    const eok = Math.floor(abs / 100_000_000);
    const man = Math.floor((abs % 100_000_000) / 10_000);
    return `${sign}${eok.toLocaleString()}억 ${man > 0 ? man.toLocaleString() + '만 ' : ''}원`;
  }
  if (abs >= 10_000) {
    const man = Math.floor(abs / 10_000);
    return `${sign}${man.toLocaleString()}만 원`;
  }
  return `${sign}${abs.toLocaleString()}원`;
}

export function formatUnitKRW(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Math.round(amount));
  if (abs >= 100_000_000) return formatKRW(amount);
  return `${sign}${abs.toLocaleString()}원`;
}
