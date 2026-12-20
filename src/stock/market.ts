import { BalanceData, StockSeedData } from '../types/data';
import { GameState, StockCandle, StockState } from '../types/game';
import { getEconomyStockBias } from '../core/bank';

export function createInitialStocks(seeds: StockSeedData[]): StockState[] {
  return seeds.map((s) => {
    const candles: StockCandle[] = [];
    let p = s.basePrice;
    for (let m = -11; m <= 0; m++) {
      const open = p;
      const pct = (Math.random() - 0.49) * s.volatility;
      const close = Math.max(1000, Math.round(open * (1 + pct)));
      const high = Math.round(Math.max(open, close) * (1 + Math.random() * 0.03));
      const low = Math.max(500, Math.round(Math.min(open, close) * (1 - Math.random() * 0.03)));
      candles.push({ month: m, open, high, low, close });
      p = close;
    }
    return {
      id: s.id,
      name: s.name,
      sector: s.sector,
      price: p,
      prevPrice: candles[candles.length - 2]?.close ?? p,
      volatility: s.volatility,
      antHype: Math.floor(Math.random() * 35),
      logo: s.logo,
      candles,
    };
  });
}

export function simulateStockMarketMonth(state: GameState, volMul = 1.0, balance?: BalanceData): void {
  // 금리/거시 경기 사이클 환경 반영
  const econBias = getEconomyStockBias(state, balance);
  const macroBias = econBias + (Math.random() - 0.50) * 0.02;

  for (const stock of state.stocks) {
    stock.prevPrice = stock.price;
    let pct = macroBias + (Math.random() - 0.49) * stock.volatility * volMul;

    // 자사주인 경우 사업부 실적(PER 12배 + 현금) 기반 적정 주가로 평균 회귀 + 평판·적대 지분 반영
    if (state.ipo.isListed && stock.id === state.ipo.stockId) {
      const bizProfit = state.businesses.reduce(
        (acc, b) => acc + (b.lastMonthRevenue - b.lastMonthCogs - b.lastMonthOpex),
        0
      );
      const totalShares = state.ipo.totalShares ?? balance?.ipoTotalShares ?? 1_000_000;
      const perVal = Math.max(0, bizProfit * 12) * (balance?.ipoIndustryPER ?? 12);
      const fairValuation = Math.max(balance?.ipoMinValuation ?? 5_000_000_000, perVal + Math.max(0, state.corpCash * 0.5));
      const fairPrice = Math.max(1000, Math.round(fairValuation / totalShares));
      const pull = Math.max(-0.08, Math.min(0.08, ((fairPrice - stock.price) / Math.max(1000, stock.price)) * 0.25));
      const repBonus = (state.player.reputation - 50) * 0.0003;
      const hostilePenalty = state.ipo.hostileSharePct > 30 ? -0.015 : 0;
      pct = pct * 0.5 + pull + repBonus + hostilePenalty;
    }

    // 경쟁사·자회사 연동 종목: 품질·브랜드·점유율·현금 기반 적정 주가 회귀 + 이익률 변화 직접 반영
    const linkedComp = (state.competitors ?? []).find((c) => c.stockId === stock.id);
    if (linkedComp) {
      if (linkedComp.mergedByPlayer || linkedComp.bankrupt) {
        // 파산/완전 합병 기업은 청산가(1,500~2,500원) 수준으로 수렴
        const targetLiq = 1500;
        const liqPull = Math.max(-0.22, Math.min(0.02, ((targetLiq - stock.price) / Math.max(1000, stock.price)) * 0.4));
        pct = liqPull;
      } else {
        const shareDelta = linkedComp.marketShare - (linkedComp.prevMarketShare ?? linkedComp.marketShare);
        const shareEffect = Math.max(-0.12, Math.min(0.12, shareDelta * 0.025));

        let profitEffect = 0;
        const hist = linkedComp.profitHistory ?? [];
        if (hist.length >= 2) {
          const curP = hist[hist.length - 1];
          const prevP = hist[hist.length - 2];
          const ratio = (curP - prevP) / Math.max(1_000_000, Math.abs(prevP));
          profitEffect = Math.max(-0.12, Math.min(0.12, ratio * 0.25));
        }

        // 품질·브랜드·점유율·보유현금에 비례하는 적정 주가로 부드럽게 회귀 (과대/과소평가 자동 보정)
        const fairPrice = Math.max(
          8000,
          Math.round(
            (linkedComp.quality * 0.55 + linkedComp.brand * 0.45) * 600 +
              linkedComp.marketShare * 750 +
              (Math.max(0, linkedComp.cash) / 1_000_000_000) * 350
          )
        );
        const fairPull = Math.max(-0.10, Math.min(0.10, ((fairPrice - stock.price) / Math.max(1000, stock.price)) * 0.16));

        // 이익률 자체가 낮거나 적자면 추가 하방 압력
        const marginRate =
          (linkedComp.annualRevenue ?? 0) > 0
            ? (linkedComp.annualProfit ?? 0) / Math.max(1, linkedComp.annualRevenue ?? 1)
            : 0.12;
        const marginBias = marginRate < 0.08 ? -0.02 : marginRate > 0.18 ? 0.01 : 0;

        pct = pct * 0.65 + shareEffect + profitEffect + fairPull + marginBias;

        if (linkedComp.acquiredByPlayer && (shareDelta <= -1.5 || profitEffect <= -0.04)) {
          state.logs.unshift({
            month: state.month,
            text: `📉 [자회사 주가 하락 압력] ${linkedComp.name}의 점유율(${linkedComp.marketShare}%)·이익 감소로 주가가 약세를 보입니다.`,
            type: 'warn',
          });
        }
      }
    }

    // 개미 군중 AI: 상승 시 관심도 증가, 과열 시 반락 위험
    if (pct > 0.04) {
      stock.antHype = Math.min(100, stock.antHype + 22);
      if (stock.antHype >= 80) {
        pct += 0.05; // 개미 추격 매수
        if (Math.random() < 0.25) {
          state.logs.unshift({
            month: state.month,
            text: `🐜 [개미 군중] "${stock.name}"에 개미들이 "Shut up and take my money!"를 외치며 몰려듭니다!`,
            type: 'info',
          });
        }
      }
    } else {
      stock.antHype = Math.max(0, stock.antHype - 12);
    }

    // 과열 버블 붕괴
    if (stock.antHype >= 95 && Math.random() < 0.35) {
      pct = -stock.volatility * 1.4;
      stock.antHype = 20;
    }

    pct = Math.max(-0.25, Math.min(0.25, pct));
    const open = stock.price;
    const close = Math.max(1000, Math.min(50_000_000, Math.round(open * (1 + pct))));
    const high = Math.round(Math.max(open, close) * (1 + Math.random() * 0.03));
    const low = Math.max(500, Math.round(Math.min(open, close) * (1 - Math.random() * 0.03)));

    stock.price = close;
    stock.candles.push({ month: state.month, open, high, low, close });
    if (stock.candles.length > 40) stock.candles.shift();
  }

  // 상장 후 적대적 지분 변동 및 경영권 위협/공세
  if (state.ipo.isListed) {
    if (Math.random() < 0.25) {
      const inc = state.player.reputation < 40 ? 1.0 : 0.6;
      state.ipo.hostileSharePct = Math.min(55, Number((state.ipo.hostileSharePct + inc).toFixed(1)));
      state.ipo.friendlySharePct = Math.max(10, Math.min(state.ipo.friendlySharePct, Number((100 - state.ipo.hostileSharePct).toFixed(1))));
    }
    if (state.ipo.hostileSharePct >= 50) {
      const settlement = 1_500_000_000;
      state.corpCash -= settlement;
      state.ipo.hostileSharePct = 35;
      state.player.reputation = Math.max(0, state.player.reputation - 10);
      state.player.stress = Math.min(100, state.player.stress + 15);
      state.logs.unshift({
        month: state.month,
        text: `🚨 [적대적 M&A 공세!] 적대 지분이 50%를 돌파해 긴급 경영권 방어 합의금 15억 원을 지출했습니다! (평판 -10, 스트레스 +15)`,
        type: 'danger',
      });
    } else if (state.ipo.hostileSharePct >= 40 && state.month % 3 === 0) {
      state.logs.unshift({
        month: state.month,
        text: `⚠️ [경영권 위협 경고] 적대적 지분이 ${state.ipo.hostileSharePct}%에 도달했습니다! 50% 도달 전 주식 탭에서 방어 매입하세요.`,
        type: 'warn',
      });
    }
  }
}
