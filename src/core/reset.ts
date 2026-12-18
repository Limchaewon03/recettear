import { BalanceData, GameDataBundle } from '../types/data';
import { CycleRecord, GameState } from '../types/game';
import { calculateMaturityTarget, createInitialGameState, formatKRW } from './finance';

export function getBusinessValuation(state: GameState): number {
  return state.businesses.reduce((sum, b) => {
    const monthlyProfit = b.lastMonthRevenue - b.lastMonthCogs - b.lastMonthOpex;
    return sum + Math.max(0, monthlyProfit * 12 * 10); // 연환산 순이익 × 10배
  }, 0);
}

export function getTotalCorpAssets(state: GameState, balance?: BalanceData): number {
  const liquidityRatio = 1 - (balance?.ipoLiquidityDiscount ?? 0.30);
  const stockVal = state.holdings.reduce((sum, h) => {
    const st = state.stocks.find((s) => s.id === h.stockId);
    if (!st) return sum;
    const val = st.price * h.shares;
    // 자사주 지분은 유동성 할인 적용
    return sum + (h.stockId === state.ipo.stockId ? Math.round(val * liquidityRatio) : val);
  }, 0);
  return state.corpCash + stockVal + getBusinessValuation(state) - (state.marginLoan ?? 0) - (state.bankLoan ?? 0);
}

export function determineEndingKey(state: GameState, balance?: BalanceData): 'happy' | 'bad' {
  const totalAssets = getTotalCorpAssets(state, balance);
  return totalAssets >= state.currentDebt ? 'happy' : 'bad';
}

export function checkBankruptcy(state: GameState): boolean {
  if (state.phase !== 'playing') return false;
  const totalAssets = getTotalCorpAssets(state);
  const prolongedDeficit = state.corpCash < 0 && (state.negativeCashMonths ?? 0) >= 3;
  if ((totalAssets <= 0 && state.corpCash < 0) || prolongedDeficit) {
    state.phase = 'bankrupt';
    state.speed = 0;
    return true;
  }
  return false;
}

export function executeCycleReset(state: GameState, data: GameDataBundle, reason = '중도 파산 리셋'): GameState {
  const carriedDebt = Math.round(state.currentDebt * 1.0); // 이전 회차 누적 부채(원금+이자) 100% 그대로 이월

  const record: CycleRecord = {
    cycle: state.cycle,
    maxAssets: state.maxAssetsThisCycle,
    finalDebt: state.currentDebt,
    monthsSurvived: state.month,
    endingReason: reason,
  };

  const nextHistory = [...(state.cycleHistory ?? []), record];
  const nextState = createInitialGameState(data.balance, state.cycle + 1, carriedDebt, data.stocks, state.difficulty ?? 'normal', 1.0, data.competitors);
  nextState.month = state.month;
  if (state.economy) {
    nextState.economy = { ...state.economy };
  }
  const remainingYears = Math.max(0, (nextState.maxMonths - nextState.month) / 12);
  nextState.maturityTargetDebt = calculateMaturityTarget(nextState.currentDebt, nextState.annualInterestRate, remainingYears);
  nextState.cycleHistory = nextHistory;
  nextState.logs = [
    {
      month: nextState.month,
      text: `🔄 ${nextState.cycle}회차 시작: 진행 기간(${nextState.month}개월)과 부채(이월 ${formatKRW(carriedDebt)} 포함 총 ${formatKRW(nextState.currentDebt)})만 유지되고 나머지는 초기화되었습니다.`,
      type: 'warn',
    },
  ];
  return nextState;
}

export function giveUpToLaborShip(state: GameState): void {
  const record: CycleRecord = {
    cycle: state.cycle,
    maxAssets: state.maxAssetsThisCycle,
    finalDebt: state.currentDebt,
    monthsSurvived: state.month,
    endingReason: '상환 포기 (아틀리에호 승선)',
  };
  state.cycleHistory = [...(state.cycleHistory ?? []), record];
  state.phase = 'labor_ship';
  state.speed = 0;
}
