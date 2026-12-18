import { BalanceData, CompetitorSeedData } from '../types/data';
import { CompetitorState, GameState } from '../types/game';
import { addLog, formatKRW } from '../core/finance';
import { calcProductScore } from './operations';

export const BIG_CORP_MA_COST = 50_000_000_000; // 500억 원
export const DEFAULT_COMPETITOR_SHARES = 100_000;

export function getCompetitorStakePct(state: GameState, comp: CompetitorState, balance?: BalanceData): number {
  const totalShares = balance?.competitorTotalShares ?? DEFAULT_COMPETITOR_SHARES;
  const holding = state.holdings.find((h) => h.stockId === comp.stockId);
  if (!holding || totalShares <= 0) return 0;
  return Math.min(100, Number(((holding.shares / totalShares) * 100).toFixed(1)));
}

export function acquireCompetitor(
  state: GameState,
  compId: string,
  balance?: BalanceData
): { ok: boolean; msg: string } {
  const comp = (state.competitors ?? []).find((c) => c.id === compId);
  if (!comp) return { ok: false, msg: '경쟁사를 찾을 수 없습니다.' };
  if (comp.acquiredByPlayer) return { ok: false, msg: '이미 자회사로 인수한 기업입니다.' };
  const stake = getCompetitorStakePct(state, comp, balance);
  if (stake < 51) {
    return { ok: false, msg: `경영권 확보를 위해 지분 51% 이상이 필요합니다. (현재 ${stake}%)` };
  }
  comp.acquiredByPlayer = true;
  comp.lastAction = '자회사 편입 완료 (매월 순이익 40% 배당)';
  const cashBonus = Math.max(0, Math.round(comp.cash * 0.5));
  comp.cash = Math.max(0, comp.cash - cashBonus);
  state.corpCash += cashBonus;
  const biz = state.businesses.find((b) => b.industryId === comp.industryId);
  if (biz) {
    biz.brand = Math.min(100, Number((biz.brand + 10).toFixed(1)));
  }
  state.player.reputation = Math.min(100, state.player.reputation + 6);
  const msg = `👑 [적대적 M&A 성공!] ${comp.name}을(를) 자회사로 편입했습니다! (현금 배당 +${formatKRW(cashBonus)}, 브랜드 +10, 매월 이익 40% 배당)`;
  addLog(state, msg, 'good');
  return { ok: true, msg };
}

export function createInitialCompetitors(seeds: CompetitorSeedData[]): CompetitorState[] {
  return seeds.map((s) => ({
    ...s,
    marketShare: 25,
    lastAction: '시장 모니터링 중',
  }));
}

export function simulateCompetitorsMonth(state: GameState, compAggroMul = 1.0, _balance?: BalanceData): void {
  if (!Array.isArray(state.competitors) || state.competitors.length === 0) return;

  for (const comp of state.competitors) {
    comp.prevPrice = comp.price;
    comp.prevQuality = comp.quality;
    comp.prevBrand = comp.brand;
    comp.prevMarketShare = comp.marketShare;

    if (comp.acquiredByPlayer) {
      comp.lastAction = '자회사 운영 중 (매월 순이익 40% 배당)';
      continue;
    }

    const playerBiz = state.businesses.find((b) => b.industryId === comp.industryId);
    const roll = Math.random();
    const stepBoost = compAggroMul >= 1.4 ? 2 : 1;

    if (comp.personality === '공격적') {
      if (roll < 0.25 * compAggroMul) {
        comp.price = Math.max(5000, Math.round(comp.price * (compAggroMul >= 1.4 ? 0.94 : 0.96)));
        comp.lastAction = '점유율 확대를 위해 가격을 공격적으로 인하했습니다.';
      } else if (roll < 0.45 * compAggroMul) {
        comp.brand = Math.min(100, comp.brand + stepBoost);
        comp.lastAction = '대규모 마케팅 캠페인을 집행했습니다.';
      } else {
        comp.lastAction = '공격적 영업 유지 중';
      }
    } else if (comp.personality === '모방형' && playerBiz) {
      if (roll < 0.35 * compAggroMul) {
        comp.price = Math.round((comp.price + playerBiz.sellingPrice) / 2);
        comp.quality = Math.min(100, Math.max(comp.quality, Math.round(playerBiz.quality * (compAggroMul >= 1.4 ? 1.0 : 0.95))));
        comp.lastAction = '플레이어 제품의 가격과 품질을 벤치마킹했습니다.';
      } else {
        comp.lastAction = '트렌드 추종 중';
      }
    } else {
      if (roll < 0.25 * compAggroMul) {
        comp.quality = Math.min(100, comp.quality + stepBoost);
        comp.lastAction = 'R&D 투자를 통해 제품 품질을 개선했습니다.';
      } else {
        comp.lastAction = '안정적 내실 경영 중';
      }
    }
  }

  // 업종별 상대 경쟁력 기반 점유율 재분배 (가격대·품질·브랜드 동일 공식 적용)
  const basePriceMap: Record<string, number> = { apparel: 65000, electronics: 280000, food: 32000 };
  const industries = Array.from(new Set(state.competitors.map((c) => c.industryId)));
  for (const indId of industries) {
    const comps = state.competitors.filter((c) => c.industryId === indId);
    const pBiz = state.businesses.find((b) => b.industryId === indId);
    const baseP = basePriceMap[indId] ?? 65000;

    const compScores = comps.map((c) => calcProductScore(c.quality, c.brand, c.price, baseP).score);
    const pScore = pBiz && pBiz.stores > 0 ? calcProductScore(pBiz.quality, pBiz.brand, pBiz.sellingPrice, baseP).score : 0;
    const totalScore = compScores.reduce((a, b) => a + b, 0) + pScore;

    comps.forEach((c, idx) => {
      c.marketShare = Number(((compScores[idx] / Math.max(1, totalScore)) * 100).toFixed(1));
      const ind = state.businesses.find((b) => b.industryId === indId);
      const baseDemand = ind ? 16000 : 12000;
      const monthlyRev = Math.round(baseDemand * (c.marketShare / 100) * c.price * 0.4);
      const monthlyProfit = Math.round(monthlyRev * (0.12 + (c.quality - 40) * 0.002));
      if (c.acquiredByPlayer) {
        const subDividend = Math.max(0, Math.round(monthlyProfit * 0.4));
        state.corpCash += subDividend;
        c.cash += monthlyProfit - subDividend;
      } else {
        c.cash += monthlyProfit;
      }
      c.annualRevenue = monthlyRev * 12;
      c.annualProfit = monthlyProfit * 12;
      if (!Array.isArray(c.profitHistory)) c.profitHistory = [];
      c.profitHistory.push(monthlyProfit);
      if (c.profitHistory.length > 24) c.profitHistory.shift();

      const shareDiff = Math.abs(c.marketShare - (c.prevMarketShare ?? c.marketShare));
      if (shareDiff >= 3) {
        state.logs.unshift({
          month: state.month,
          text: `📊 [시장 급변] ${c.name}의 점유율이 ${c.marketShare}%로 크게 변동했습니다.`,
          type: 'info',
        });
      }
    });
  }

  // 분기(3개월)마다 시장 요약 리포트 1줄
  if (state.month > 0 && state.month % 3 === 0) {
    const top = [...state.competitors].sort((a, b) => b.marketShare - a.marketShare)[0];
    if (top) {
      state.logs.unshift({
        month: state.month,
        text: `📑 [분기 시장 리포트] 현재 점유율 선두: ${top.name} (${top.marketShare}%) · 최근 행동: ${top.lastAction}`,
        type: 'info',
      });
    }
  }
}

export function simulateBigCorpMonth(state: GameState, compAggroMul = 1.0): void {
  if (state.acquiredBigCorp) return;

  const totalRev = state.businesses.reduce((s, b) => s + b.lastMonthRevenue, 0);
  if (totalRev > 100_000_000) {
    state.bigCorpThreat = Math.min(100, Number((state.bigCorpThreat + (1.5 + state.cycle * 0.3) * compAggroMul).toFixed(1)));
  }

  // 위협도 70 이상일 때 확률적 가격 덤핑 방해
  if (state.bigCorpThreat >= 70 && Math.random() < 0.15 * compAggroMul) {
    const loss = Math.round(totalRev * (compAggroMul >= 1.4 ? 0.3 : 0.2));
    if (loss > 0) {
      state.corpCash -= loss;
      state.logs.unshift({
        month: state.month,
        text: `🏢 [대기업 덤핑 공세] 경쟁 대기업의 저가 공세로 ${formatKRW(loss)}의 손실이 발생했습니다!`,
        type: 'danger',
      });
    }
  }
}

export function acquireBigCorp(state: GameState): { ok: boolean; msg: string } {
  if (state.acquiredBigCorp) return { ok: false, msg: '이미 경쟁 대기업을 인수했습니다.' };
  if (state.corpCash < BIG_CORP_MA_COST) {
    return { ok: false, msg: `인수 자금이 부족합니다. (필요: ${formatKRW(BIG_CORP_MA_COST)})` };
  }

  state.corpCash -= BIG_CORP_MA_COST;
  state.acquiredBigCorp = true;
  state.bigCorpThreat = 0;
  for (const b of state.businesses) {
    b.brand = Math.min(100, b.brand + 25);
  }
  const msg = `👑 [M&A 대성공!] 압도적 현금력으로 경쟁 대기업을 인수합병했습니다! (위협도 0%, 브랜드 +25)`;
  state.logs.unshift({ month: state.month, text: msg, type: 'good' });
  return { ok: true, msg };
}
