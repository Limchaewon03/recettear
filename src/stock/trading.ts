import { BalanceData } from '../types/data';
import { GameState } from '../types/game';
import { formatKRW } from '../core/finance';
import { getCompetitorTotalShares } from '../business/competitors';

export function buyStock(
  state: GameState,
  stockId: string,
  shares: number,
  balance: BalanceData
): { ok: boolean; msg: string } {
  if (shares <= 0) return { ok: false, msg: '수량은 1주 이상이어야 합니다.' };
  const stock = state.stocks.find((s) => s.id === stockId);
  if (!stock) return { ok: false, msg: '종목을 찾을 수 없습니다.' };

  const existing = state.holdings.find((h) => h.stockId === stockId);
  const linkedComp = (state.competitors ?? []).find((c) => c.stockId === stockId);
  const maxShares =
    stockId === state.ipo.stockId
      ? balance.ipoTotalShares ?? 1_000_000
      : linkedComp
      ? getCompetitorTotalShares(linkedComp, balance)
      : 2_000_000;
  const curShares = existing?.shares ?? 0;
  if (curShares + shares > maxShares) {
    return {
      ok: false,
      msg: `발행주식수 한도 초과! (최대 ${maxShares.toLocaleString()}주, 추가 가능 ${(Math.max(0, maxShares - curShares)).toLocaleString()}주)`,
    };
  }

  const gross = stock.price * shares;
  const commMul = state.hiredNpcs?.includes('npc_stock_broker') ? 0.5 : 1.0;
  const fee = Math.round(gross * balance.stockCommissionRate * commMul);
  const totalCost = gross + fee;

  if (state.corpCash < totalCost) {
    return { ok: false, msg: `법인 자금이 부족합니다. (필요: ${formatKRW(totalCost)})` };
  }

  state.corpCash -= totalCost;
  if (existing) {
    const newShares = existing.shares + shares;
    existing.avgPrice = Math.round((existing.avgPrice * existing.shares + gross) / newShares);
    existing.shares = newShares;
  } else {
    state.holdings.push({ stockId, shares, avgPrice: stock.price });
  }

  const msg = `📈 [${stock.name}] ${shares.toLocaleString()}주 매수 (${formatKRW(totalCost)}, 수수료 포함)`;
  state.logs.unshift({ month: state.month, text: msg, type: 'info' });
  return { ok: true, msg };
}

export function sellStock(
  state: GameState,
  stockId: string,
  shares: number,
  balance: BalanceData
): { ok: boolean; msg: string } {
  if (shares <= 0) return { ok: false, msg: '수량은 1주 이상이어야 합니다.' };
  const stock = state.stocks.find((s) => s.id === stockId);
  const holding = state.holdings.find((h) => h.stockId === stockId);
  if (!stock || !holding || holding.shares < shares) {
    return { ok: false, msg: '보유 수량이 부족합니다.' };
  }

  const gross = stock.price * shares;
  const commMul = state.hiredNpcs?.includes('npc_stock_broker') ? 0.5 : 1.0;
  const fee = Math.round(gross * (balance.stockCommissionRate * commMul + balance.stockTaxRate));
  const netProceeds = gross - fee;

  const profitRate = holding.avgPrice > 0 ? (stock.price - holding.avgPrice) / holding.avgPrice : 0;
  state.corpCash += netProceeds;
  holding.shares -= shares;
  if (holding.shares === 0) {
    state.holdings = state.holdings.filter((h) => h.stockId !== stockId);
  }
  // 대량 매도(1,000주 이상) 시 시장충격으로 주가 -2%
  if (shares >= 1000) {
    stock.price = Math.max(1000, Math.round(stock.price * 0.98));
  }
  // 수익 익절 시 자연 스트레스 해소 & 기분 상승
  let reliefNote = '';
  if (profitRate >= 0.15 && gross >= 100_000_000) {
    const sDrop = profitRate >= 0.4 ? 10 : 5;
    state.player.stress = Math.max(0, state.player.stress - sDrop);
    state.player.mood = Math.min(100, state.player.mood + 4);
    reliefNote = ` · 익절 성취감(스트레스 -${sDrop})`;
  }

  const msg = `💰 [${stock.name}] ${shares.toLocaleString()}주 매도 (+${formatKRW(netProceeds)}, 세금/수수료 차감${reliefNote})`;
  state.logs.unshift({ month: state.month, text: msg, type: 'good' });
  return { ok: true, msg };
}

export interface IPOValuation {
  baseValuation: number;
  totalShares: number;
  discountRate: number;
  offerPrice: number;
  proceeds: number;
  dilutionPct: number;
}

export function calculateIPOValuation(state: GameState, balance: BalanceData): IPOValuation {
  const netWorth = state.corpCash - state.currentDebt;
  const lastProfit = state.businesses.reduce(
    (acc, b) => acc + (b.lastMonthRevenue - b.lastMonthCogs - b.lastMonthOpex),
    0
  );
  const annualEarnings = Math.max(0, lastProfit) * 12;
  const perVal = annualEarnings * (balance.ipoIndustryPER ?? 12);
  const baseValuation = Math.max(balance.ipoMinValuation ?? 5_000_000_000, netWorth, perVal);
  const totalShares = balance.ipoTotalShares ?? 1_000_000;
  const discountRate = balance.ipoDiscountRate ?? 0.15;
  const offerPrice = Math.max(1000, Math.round((baseValuation / totalShares) * (1 - discountRate)));
  const dilutionPct = balance.ipoDilutionPct ?? 25;
  const proceeds = Math.round(offerPrice * totalShares * (dilutionPct / 100));
  return { baseValuation, totalShares, discountRate, offerPrice, proceeds, dilutionPct };
}

export function launchPlayerIPO(state: GameState, balance: BalanceData): { ok: boolean; msg: string } {
  if (state.ipo.isListed) return { ok: false, msg: '이미 상장되어 있습니다.' };
  if (state.businesses.length === 0) {
    return { ok: false, msg: '최소 1개 이상의 사업부를 보유해야 상장할 수 있습니다.' };
  }

  const val = calculateIPOValuation(state, balance);
  state.corpCash += val.proceeds;
  state.ipo.isListed = true;
  state.ipo.friendlySharePct = 100 - val.dilutionPct;
  state.ipo.hostileSharePct = Math.round(val.dilutionPct * 0.6);

  state.stocks.unshift({
    id: state.ipo.stockId,
    name: '루세트 홀딩스 (자사주)',
    sector: '자사주',
    price: val.offerPrice,
    prevPrice: val.offerPrice,
    volatility: 0.10,
    antHype: 60,
    logo: '/images/stocks/자사주로고.png',
    candles: [{ month: state.month, open: val.offerPrice, high: Math.round(val.offerPrice * 1.03), low: Math.round(val.offerPrice * 0.97), close: val.offerPrice }],
  });

  state.player.stress = Math.max(0, state.player.stress - 15);
  state.player.mood = Math.min(100, state.player.mood + 12);
  const msg = `🔔 [IPO 상장 성공!] 공모가 ${val.offerPrice.toLocaleString()}원, 공모자금 ${formatKRW(val.proceeds)} 유입! (스트레스 -15, 기분 +12)`;
  state.logs.unshift({ month: state.month, text: msg, type: 'good' });
  return { ok: true, msg };
}

export function defendHostileTakeover(state: GameState): { ok: boolean; msg: string } {
  if (!state.ipo.isListed) return { ok: false, msg: '상장된 상태가 아닙니다.' };
  if (state.ipo.hostileSharePct <= 0) return { ok: false, msg: '방어할 적대적 지분이 없습니다.' };
  const cost = 500_000_000;
  if (state.corpCash < cost) {
    return { ok: false, msg: `법인 자금이 부족합니다. (필요: ${formatKRW(cost)})` };
  }
  state.corpCash -= cost;
  state.ipo.hostileSharePct = Math.max(0, Number((state.ipo.hostileSharePct - 8).toFixed(1)));
  state.ipo.friendlySharePct = Math.min(100 - state.ipo.hostileSharePct, Number((state.ipo.friendlySharePct + 5).toFixed(1)));
  state.player.reputation = Math.min(100, state.player.reputation + 2);
  const msg = `🛡️ [경영권 방어 매입] 자사주 매입(-5억 원)으로 적대 지분을 ${state.ipo.hostileSharePct}%로 낮췄습니다!`;
  state.logs.unshift({ month: state.month, text: msg, type: 'good' });
  return { ok: true, msg };
}

export function getStockPortfolioValue(state: GameState): number {
  return state.holdings.reduce((sum, h) => {
    const st = state.stocks.find((s) => s.id === h.stockId);
    return sum + (st ? st.price * h.shares : 0);
  }, 0);
}

export function borrowMarginLoan(state: GameState, amount: number): { ok: boolean; msg: string } {
  const portfolioVal = getStockPortfolioValue(state);
  const maxLoan = Math.floor(portfolioVal * 0.5);
  if (amount <= 0 || state.marginLoan + amount > maxLoan) {
    return { ok: false, msg: `담보대출 한도 초과! (최대 가능: ${formatKRW(Math.max(0, maxLoan - state.marginLoan))})` };
  }
  state.marginLoan += amount;
  state.corpCash += amount;
  const msg = `🏦 [주식 담보대출] ${formatKRW(amount)} 대출 실행 (총 담보대출: ${formatKRW(state.marginLoan)})`;
  state.logs.unshift({ month: state.month, text: msg, type: 'warn' });
  return { ok: true, msg };
}

export function repayMarginLoan(state: GameState, amount: number): void {
  const pay = Math.min(amount, state.marginLoan, Math.max(0, state.corpCash));
  if (pay <= 0) return;
  state.marginLoan -= pay;
  state.corpCash -= pay;
  state.logs.unshift({ month: state.month, text: `💸 [담보대출 상환] ${formatKRW(pay)} 상환 완료`, type: 'good' });
}

export function processMarginAndDividends(state: GameState): void {
  const portfolioVal = getStockPortfolioValue(state);

  // 1. 분기 배당 (3개월마다)
  if (state.month > 0 && state.month % 3 === 0 && portfolioVal > 0) {
    const dividend = Math.round(portfolioVal * 0.00625); // 연 2.5% 수준 분기 배당
    if (dividend > 0) {
      state.corpCash += dividend;
      state.logs.unshift({ month: state.month, text: `💵 [분기 배당금] 보유 주식 배당 ${formatKRW(dividend)} 입금!`, type: 'good' });
    }
  }

  // 2. 담보대출 이자 및 마진콜
  if (state.marginLoan > 0) {
    const interest = Math.round(state.marginLoan * 0.004);
    state.corpCash -= interest;
    if (state.marginLoan > portfolioVal * 0.7) {
      // 마진콜 강제 청산
      state.corpCash += portfolioVal;
      state.corpCash -= state.marginLoan;
      state.holdings = [];
      const wiped = state.marginLoan;
      state.marginLoan = 0;
      state.player.stress = Math.min(100, state.player.stress + 20);
      state.logs.unshift({
        month: state.month,
        text: `🚨 [마진콜 발동!] 담보 비율 미달로 보유 주식이 강제 청산되고 대출 ${formatKRW(wiped)}이 회수되었습니다!`,
        type: 'danger',
      });
    }
  }
}
