import { BalanceData, EconomyPhaseConfig } from '../types/data';
import { CreditRating, EconomyPhase, GameState } from '../types/game';
import { addLog, formatKRW } from './finance';
import { getTotalCorpAssets } from './reset';

const DEFAULT_ECONOMY_PHASES: Record<EconomyPhase, EconomyPhaseConfig> = {
  boom: {
    label: '호황기',
    icon: '📈',
    desc: '소비와 투자가 활발합니다. 패션·전자 수요와 주가가 상승합니다.',
    demandMul: { apparel: 1.25, electronics: 1.35, food: 1.05 },
    stockBias: 0.016,
    materialCostMul: 1.08,
    baseRate: 0.045,
    minMonths: 24,
    maxMonths: 48,
  },
  normal: {
    label: '안정기',
    icon: '⚖️',
    desc: '거시 경제가 균형을 유지하고 있습니다.',
    demandMul: { apparel: 1.0, electronics: 1.0, food: 1.0 },
    stockBias: 0.004,
    materialCostMul: 1.0,
    baseRate: 0.055,
    minMonths: 24,
    maxMonths: 48,
  },
  recession: {
    label: '불황기',
    icon: '📉',
    desc: '소비가 위축되고 증시가 약세입니다. 대신 필수재(식품) 수요는 견조하고 금리가 낮습니다.',
    demandMul: { apparel: 0.78, electronics: 0.70, food: 1.12 },
    stockBias: -0.014,
    materialCostMul: 0.90,
    baseRate: 0.035,
    minMonths: 18,
    maxMonths: 36,
  },
  stagflation: {
    label: '스태그플레이션',
    icon: '🔥',
    desc: '고물가·고금리·저성장이 겹쳤습니다. 원자재 가격과 대출 이자가 급등합니다!',
    demandMul: { apparel: 0.85, electronics: 0.80, food: 1.05 },
    stockBias: -0.010,
    materialCostMul: 1.25,
    baseRate: 0.085,
    minMonths: 12,
    maxMonths: 24,
  },
};

export function getEconomyConfig(phase: EconomyPhase, balance?: BalanceData): EconomyPhaseConfig {
  return balance?.economyPhases?.[phase] ?? DEFAULT_ECONOMY_PHASES[phase];
}

export function getDifficultyBaseRate(state: GameState, balance?: BalanceData): number {
  const diff = state.difficulty ?? 'normal';
  const presetRate = balance?.difficultyPresets?.[diff]?.baseInterestRate;
  if (typeof presetRate === 'number') return presetRate;
  return diff === 'original' ? 0.075 : 0.05;
}

export function getEffectiveBaseRate(state: GameState, balance?: BalanceData, phaseOverride?: EconomyPhase): number {
  const phase = phaseOverride ?? state.economy?.phase ?? 'normal';
  const cfg = getEconomyConfig(phase, balance);
  const diffBase = getDifficultyBaseRate(state, balance);
  const defaultDelta =
    phase === 'boom' ? -0.005 : phase === 'recession' ? -0.015 : phase === 'stagflation' ? 0.03 : 0;
  const delta = typeof cfg.rateDelta === 'number' ? cfg.rateDelta : defaultDelta;
  return Number(Math.max(0.01, diffBase + delta).toFixed(4));
}

export function getEconomyDemandMul(state: GameState, industryId: string, balance?: BalanceData): number {
  const phase = state.economy?.phase ?? 'normal';
  const cfg = getEconomyConfig(phase, balance);
  return cfg.demandMul[industryId] ?? 1.0;
}

export function getEconomyMaterialMul(state: GameState, balance?: BalanceData): number {
  const phase = state.economy?.phase ?? 'normal';
  return getEconomyConfig(phase, balance).materialCostMul;
}

export function getEconomyStockBias(state: GameState, balance?: BalanceData): number {
  const phase = state.economy?.phase ?? 'normal';
  return getEconomyConfig(phase, balance).stockBias;
}

export function advanceEconomyMonth(state: GameState, balance?: BalanceData): void {
  if (!state.economy) {
    state.economy = { phase: 'normal', monthsRemaining: 30, baseRate: getEffectiveBaseRate(state, balance, 'normal') };
    return;
  }
  state.economy.baseRate = getEffectiveBaseRate(state, balance, state.economy.phase);
  state.economy.monthsRemaining -= 1;
  if (state.economy.monthsRemaining > 0) return;

  const cur = state.economy.phase;
  const transitions: Record<EconomyPhase, { next: EconomyPhase; weight: number }[]> = {
    normal: [
      { next: 'boom', weight: 0.45 },
      { next: 'recession', weight: 0.35 },
      { next: 'stagflation', weight: 0.20 },
    ],
    boom: [
      { next: 'normal', weight: 0.50 },
      { next: 'stagflation', weight: 0.30 },
      { next: 'recession', weight: 0.20 },
    ],
    recession: [
      { next: 'normal', weight: 0.55 },
      { next: 'boom', weight: 0.35 },
      { next: 'stagflation', weight: 0.10 },
    ],
    stagflation: [
      { next: 'recession', weight: 0.45 },
      { next: 'normal', weight: 0.45 },
      { next: 'boom', weight: 0.10 },
    ],
  };

  let r = Math.random();
  let nextPhase: EconomyPhase = 'normal';
  for (const t of transitions[cur]) {
    r -= t.weight;
    if (r <= 0) {
      nextPhase = t.next;
      break;
    }
  }
  const cfg = getEconomyConfig(nextPhase, balance);
  const effBaseRate = getEffectiveBaseRate(state, balance, nextPhase);
  const span = cfg.minMonths + Math.floor(Math.random() * Math.max(1, cfg.maxMonths - cfg.minMonths + 1));
  state.economy = {
    phase: nextPhase,
    monthsRemaining: span,
    baseRate: effBaseRate,
  };
  addLog(
    state,
    `🌐 [거시 경기 전환] ${cfg.icon} ${cfg.label} 진입! (기준금리 ${(effBaseRate * 100).toFixed(1)}%) — ${cfg.desc}`,
    nextPhase === 'boom' ? 'good' : nextPhase === 'normal' ? 'info' : 'warn'
  );
}

// ===== 시중은행 대출 & 신용등급 =====

const CREDIT_TABLE: Record<CreditRating, { spread: number; limitRatio: number; minLimit: number; color: string }> = {
  AAA: { spread: 0.005, limitRatio: 0.80, minLimit: 3_000_000_000, color: '#16a34a' },
  AA: { spread: 0.015, limitRatio: 0.65, minLimit: 2_000_000_000, color: '#22c55e' },
  A: { spread: 0.025, limitRatio: 0.50, minLimit: 1_500_000_000, color: '#2563eb' },
  BBB: { spread: 0.040, limitRatio: 0.35, minLimit: 1_000_000_000, color: '#d97706' },
  BB: { spread: 0.065, limitRatio: 0.20, minLimit: 500_000_000, color: '#ea580c' },
  C: { spread: 0.100, limitRatio: 0, minLimit: 0, color: '#dc2626' },
};

export function calculateCreditRating(state: GameState): CreditRating {
  if ((state.negativeCashMonths ?? 0) >= 2 || state.corpCash < 0) return 'C';
  let score = 50;
  // 평판 (0~100 -> -20 ~ +20)
  score += Math.round((state.player.reputation - 50) * 0.4);
  // 최근 영업이익 흑자/적자
  const recent = state.history.slice(-3);
  if (recent.length > 0) {
    const avgOp = recent.reduce((s, h) => s + h.operatingProfit, 0) / recent.length;
    if (avgOp > 300_000_000) score += 20;
    else if (avgOp > 0) score += 10;
    else if (avgOp < -200_000_000) score -= 20;
    else score -= 8;
  }
  // 감시 게이지 및 횡령 이력
  if (state.surveillance >= 60) score -= 15;
  if (state.player.embezzlementCount > 0) score -= 10 * Math.min(3, state.player.embezzlementCount);
  // IPO 상장 기업 신뢰도 보너스
  if (state.ipo.isListed) score += 10;

  if (score >= 85) return 'AAA';
  if (score >= 70) return 'AA';
  if (score >= 55) return 'A';
  if (score >= 40) return 'BBB';
  if (score >= 25) return 'BB';
  return 'C';
}

export function getBankLoanTerms(state: GameState, balance?: BalanceData): {
  rating: CreditRating;
  color: string;
  annualRate: number;
  maxLimit: number;
  available: number;
  currentLoan: number;
} {
  const rating = calculateCreditRating(state);
  const row = CREDIT_TABLE[rating];
  const baseRate = getEffectiveBaseRate(state, balance);
  const annualRate = Number((baseRate + row.spread).toFixed(4));
  const grossAssets = Math.max(0, getTotalCorpAssets(state, balance) + (state.bankLoan ?? 0));
  const maxLimit = rating === 'C' ? 0 : Math.max(row.minLimit, Math.round(grossAssets * row.limitRatio));
  const currentLoan = state.bankLoan ?? 0;
  const available = Math.max(0, maxLimit - currentLoan);
  return { rating, color: row.color, annualRate, maxLimit, available, currentLoan };
}

export function borrowBankLoan(state: GameState, amount: number, balance?: BalanceData): { ok: boolean; msg: string } {
  const terms = getBankLoanTerms(state, balance);
  if (terms.rating === 'C') {
    return { ok: false, msg: '신용등급이 C등급이라 시중은행 대출이 거절되었습니다.' };
  }
  if (amount <= 0 || amount > terms.available) {
    return { ok: false, msg: `대출 한도를 초과했습니다. (추가 가능: ${formatKRW(terms.available)})` };
  }
  state.bankLoan = (state.bankLoan ?? 0) + amount;
  state.corpCash += amount;
  state.creditRating = terms.rating;
  const msg = `🏦 [시중은행 대출] ${formatKRW(amount)} 실행 (등급 ${terms.rating}, 연 ${(terms.annualRate * 100).toFixed(1)}%)`;
  addLog(state, msg, 'info');
  return { ok: true, msg };
}

export function repayBankLoan(state: GameState, amount: number): { ok: boolean; msg: string } {
  const current = state.bankLoan ?? 0;
  if (current <= 0) return { ok: false, msg: '상환할 시중은행 대출이 없습니다.' };
  const pay = Math.min(amount, current, Math.max(0, state.corpCash));
  if (pay <= 0) return { ok: false, msg: '상환할 법인 현금이 부족합니다.' };
  state.bankLoan = current - pay;
  state.corpCash -= pay;
  const msg = `💸 [시중은행 상환] ${formatKRW(pay)} 상환 완료 (잔액: ${formatKRW(state.bankLoan)})`;
  addLog(state, msg, 'good');
  return { ok: true, msg };
}

export function processBankLoanMonth(state: GameState, balance?: BalanceData): number {
  state.creditRating = calculateCreditRating(state);
  const loan = state.bankLoan ?? 0;
  if (loan <= 0) return 0;
  const terms = getBankLoanTerms(state, balance);
  const monthlyInterest = Math.round(loan * (terms.annualRate / 12));
  state.corpCash -= monthlyInterest;
  return monthlyInterest;
}
