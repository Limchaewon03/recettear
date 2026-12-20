import { BalanceData, CompetitorSeedData } from '../types/data';
import { CompetitorState, GameState } from '../types/game';
import { addLog, formatKRW } from '../core/finance';
import { calcProductScore } from './operations';

export const BIG_CORP_MA_COST = 50_000_000_000; // 500억 원
export const DEFAULT_COMPETITOR_SHARES = 150_000;

export function getCompetitorTotalShares(comp: CompetitorState, balance?: BalanceData): number {
  if (comp.totalShares && comp.totalShares > 0) return comp.totalShares;
  if (comp.tier === 'large') return 500_000;
  if (comp.isStartup) return 300_000;
  return balance?.competitorTotalShares ?? DEFAULT_COMPETITOR_SHARES;
}

export function getCompetitorStakePct(state: GameState, comp: CompetitorState, balance?: BalanceData): number {
  const totalShares = getCompetitorTotalShares(comp, balance);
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
  comp.lastAction = '자회사 편입 완료 (매월 순이익 40% 배당 · 가격/품질 통제)';
  const cashBonus = Math.max(0, Math.round(comp.cash * 0.15));
  comp.cash = Math.max(0, comp.cash - cashBonus);
  state.corpCash += cashBonus;
  const biz = state.businesses.find((b) => b.industryId === comp.industryId);
  if (biz) {
    const bCap = biz.vipLockIn ? 120 : 100;
    biz.brand = Math.min(bCap, Number((biz.brand + 10).toFixed(1)));
  }
  state.player.reputation = Math.min(100, state.player.reputation + 6);
  state.player.stress = Math.max(0, state.player.stress - 10);
  state.player.mood = Math.min(100, state.player.mood + 8);
  const msg = `👑 [경영권 장악!] ${comp.name}을(를) 자회사로 편입했습니다! (현금 배당 +${formatKRW(cashBonus)}, 브랜드 +10, 스트레스 -10)`;
  addLog(state, msg, 'good');
  return { ok: true, msg };
}

/** 1단계 (지분 25%+): 주요 주주 경영 간섭 (R&D·마케팅 삭감 + 특별배당 + 주가 하락 유도) */
export function pressureCompetitor(
  state: GameState,
  compId: string,
  balance?: BalanceData
): { ok: boolean; msg: string } {
  const comp = (state.competitors ?? []).find((c) => c.id === compId);
  if (!comp) return { ok: false, msg: '경쟁사를 찾을 수 없습니다.' };
  if (comp.mergedByPlayer || comp.bankrupt) return { ok: false, msg: '이미 시장에서 퇴출된 기업입니다.' };
  const stake = getCompetitorStakePct(state, comp, balance);
  if (stake < 25) return { ok: false, msg: `경영 간섭은 지분 25% 이상부터 가능합니다. (현재 ${stake}%)` };
  if (comp.lastPressureMonth !== undefined && state.month - comp.lastPressureMonth < 3) {
    return { ok: false, msg: `경영 간섭 쿨다운 중입니다. (${3 - (state.month - comp.lastPressureMonth)}개월 남음)` };
  }

  comp.lastPressureMonth = state.month;
  comp.pressureCount = (comp.pressureCount ?? 0) + 1;
  comp.quality = Math.max(20, Number((comp.quality - 5).toFixed(1)));
  comp.brand = Math.max(10, Number((comp.brand - 5).toFixed(1)));
  const specialDiv = Math.max(0, Math.round(comp.cash * 0.08));
  comp.cash = Math.max(0, comp.cash - specialDiv);
  state.corpCash += specialDiv;
  comp.lastAction = '✂️ 주요 주주 압박으로 R&D·마케팅 삭감 및 특별배당 지급';

  const st = state.stocks.find((s) => s.id === comp.stockId);
  if (st) {
    st.price = Math.max(2000, Math.round(st.price * 0.88));
  }
  state.surveillance = Math.min(100, state.surveillance + 4);

  const msg = `✂️ [경영 간섭 성공!] ${comp.name} 품질·브랜드 -5, 특별배당 +${formatKRW(specialDiv)}, 주가 -12% 하락 (추가 매집 기회!)`;
  addLog(state, msg, 'warn');
  return { ok: true, msg };
}

/** 2단계 (지분 51%+): 약탈적 구조조정으로 파산 유도 (현금 70% 회수 + 주가 폭락 + 시장 점유율 0%) */
export function bankruptCompetitor(
  state: GameState,
  compId: string,
  balance?: BalanceData
): { ok: boolean; msg: string } {
  const comp = (state.competitors ?? []).find((c) => c.id === compId);
  if (!comp) return { ok: false, msg: '경쟁사를 찾을 수 없습니다.' };
  if (comp.mergedByPlayer) return { ok: false, msg: '이미 완전 합병된 기업입니다.' };
  if (comp.isStartup) {
    return {
      ok: false,
      msg: `🛡️ 신생 스타트업 '${comp.name}'은(는) 벤처캐피탈(VC)의 자금 지원으로 파산 유도가 통하지 않습니다! 지분 85%를 매집해 완전 흡수합병하세요.`,
    };
  }
  if (comp.bankrupt) return { ok: false, msg: '이미 파산 상태입니다. 완전 흡수합병을 진행하세요!' };
  if (state.month < 24) {
    return { ok: false, msg: `⏳ 창업 2년차(24개월) 이후부터 적대적 파산 유도가 가능합니다. (현재 ${state.month}개월차)` };
  }
  const reqPressures = comp.tier === 'large' ? 2 : 1;
  const curPressures = comp.pressureCount ?? 0;
  if (curPressures < reqPressures) {
    return {
      ok: false,
      msg: `✂️ 먼저 '경영 간섭'으로 ${comp.name}을(를) 약화시켜야 파산 유도할 수 있습니다! (${curPressures}/${reqPressures}회 완료)`,
    };
  }
  const stake = getCompetitorStakePct(state, comp, balance);
  if (stake < 51) return { ok: false, msg: `파산 유도는 지분 51% 이상이 필요합니다. (현재 ${stake}%)` };

  const raidCash = Math.max(0, Math.round(comp.cash * 0.25));
  comp.cash = Math.max(0, comp.cash - raidCash);
  state.corpCash += raidCash;
  comp.bankrupt = true;
  comp.marketShare = 0;
  comp.quality = Math.max(10, Math.round(comp.quality * 0.6));
  comp.brand = Math.max(5, Math.round(comp.brand * 0.5));
  comp.lastAction = '🔥 약탈적 구조조정으로 파산! (완전 흡수합병 가능)';

  const st = state.stocks.find((s) => s.id === comp.stockId);
  if (st) {
    st.price = Math.max(1500, Math.round(st.price * 0.45));
  }
  state.surveillance = Math.min(100, state.surveillance + 12);
  state.player.reputation = Math.max(0, state.player.reputation - 4);

  const msg = `🔥 [파산 유도 완료!] ${comp.name} 자산 매각으로 ${formatKRW(raidCash)}을 회수하고 파산시켰습니다! (감시 +12 · 이제 완전 흡수합병 가능)`;
  addLog(state, msg, 'warn');
  return { ok: true, msg };
}

/** 3단계 (지분 75%+ 또는 파산 상태): 완전 흡수합병 (시장 완전 퇴출 · 점유율 독점 흡수 · 상장폐지) */
export function mergeCompetitor(
  state: GameState,
  compId: string,
  balance?: BalanceData
): { ok: boolean; msg: string } {
  const comp = (state.competitors ?? []).find((c) => c.id === compId);
  if (!comp) return { ok: false, msg: '경쟁사를 찾을 수 없습니다.' };
  if (comp.mergedByPlayer) return { ok: false, msg: '이미 완전 흡수합병된 기업입니다.' };
  const stake = getCompetitorStakePct(state, comp, balance);
  if (stake < 85 && !comp.bankrupt) {
    return { ok: false, msg: `완전 흡수합병은 지분 85% 이상이거나 파산 상태여야 합니다. (현재 ${stake}%)` };
  }

  const totalCompShares = getCompetitorTotalShares(comp, balance);
  const myCompShares = state.holdings.find((h) => h.stockId === comp.stockId)?.shares ?? 0;
  const outsideShares = Math.max(0, totalCompShares - myCompShares);
  const compStock = state.stocks.find((s) => s.id === comp.stockId);
  const compPrice = Math.max(1500, compStock?.price ?? 50000);

  let absorbedCash = Math.max(0, comp.cash);
  let dilutionNote = '';

  if (comp.bankrupt && stake < 85) {
    // 파산 기업 청산 인수: 채권단 정산 후 잔여 현금 50% 흡수
    absorbedCash = Math.round(absorbedCash * 0.5);
    dilutionNote = ' (파산 청산 인수)';
  } else if (outsideShares === 0) {
    // 100% 지분 완전 보유: 신주 발행(지분 희석) 없이 보유 현금 100% 흡수!
    dilutionNote = ' (100% 보유 · 지분 희석 0% · 현금 100% 흡수)';
  } else if (state.ipo.isListed) {
    // IPO 상장 상태: 주식교환형 흡수합병 공식 적용
    // 합병비율 = 경쟁사 주가 ÷ 우리 회사 주가
    // 합병 후 최종 지분율(%) = (내 기존 주식 수 ÷ 합병 후 전체 발행주식 총수) × 100
    const myStock = state.stocks.find((s) => s.id === state.ipo.stockId);
    const myPrice = Math.max(1000, myStock?.price ?? 10000);
    const mergerRatio = compPrice / myPrice;
    const newSharesIssued = Math.round(outsideShares * mergerRatio);
    const prevTotal = state.ipo.totalShares ?? balance?.ipoTotalShares ?? 1_000_000;
    const prevFriendlyPct = state.ipo.friendlySharePct;
    const prevFriendlyShares = Math.round(prevTotal * (prevFriendlyPct / 100));
    const prevHostileShares = Math.round(prevTotal * (state.ipo.hostileSharePct / 100));
    const nextTotal = Math.max(1, prevTotal + newSharesIssued);
    const nextFriendlyPct = Number(((prevFriendlyShares / nextTotal) * 100).toFixed(1));
    const nextHostilePct = Math.min(
      Number((100 - nextFriendlyPct).toFixed(1)),
      Number((((prevHostileShares + newSharesIssued) / nextTotal) * 100).toFixed(1))
    );
    state.ipo.totalShares = nextTotal;
    state.ipo.friendlySharePct = nextFriendlyPct;
    state.ipo.hostileSharePct = nextHostilePct;
    dilutionNote = ` · 합병비율 1:${mergerRatio.toFixed(2)}, 신주 ${newSharesIssued.toLocaleString()}주 발행 (우호지분 ${prevFriendlyPct}% → ${nextFriendlyPct}%)`;
  } else {
    // 비상장(IPO 전) 상태에서 85~99% 합병: 외부 소수주주 현금 교부(스퀴즈아웃) 정산 후 잔여 현금 흡수
    const squeezeOutCost = Math.round(outsideShares * compPrice);
    absorbedCash = Math.max(0, absorbedCash - squeezeOutCost);
    dilutionNote = ` · 소수주주(${(100 - stake).toFixed(1)}%) 현금정산 ${formatKRW(squeezeOutCost)} 차감 후 순현금 흡수`;
  }

  comp.cash = 0;
  state.corpCash += absorbedCash;
  comp.mergedByPlayer = true;
  comp.acquiredByPlayer = true;
  comp.bankrupt = false;
  comp.marketShare = 0;
  comp.lastAction = '🏆 루세트 그룹에 완전 흡수합병 완료 (시장 퇴출)';

  const biz = state.businesses.find((b) => b.industryId === comp.industryId);
  if (biz) {
    const bCap = biz.vipLockIn ? 120 : 100;
    biz.quality = Math.min(100, Number((biz.quality + 8).toFixed(1)));
    biz.brand = Math.min(bCap, Number((biz.brand + 8).toFixed(1)));
  }

  // 보유 주식 상장폐지 정산
  state.holdings = state.holdings.filter((h) => h.stockId !== comp.stockId);
  state.player.reputation = Math.min(100, state.player.reputation + 8);
  state.player.stress = Math.max(0, state.player.stress - 18);
  state.player.mood = Math.min(100, state.player.mood + 12);

  const msg = `🏆 [완전 흡수합병!] ${comp.name} 시장 퇴출 · 품질+8 · 브랜드+8 · 현금 +${formatKRW(absorbedCash)}${dilutionNote}`;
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

    if (comp.mergedByPlayer) {
      comp.marketShare = 0;
      comp.lastAction = '🏆 루세트 그룹에 완전 흡수합병 완료 (시장 퇴출)';
      continue;
    }
    if (comp.bankrupt) {
      comp.marketShare = 0;
      comp.lastAction = '🔥 파산 상태 (완전 흡수합병 대기)';
      continue;
    }
    if (comp.acquiredByPlayer) {
      comp.lastAction = '👑 자회사 운영 중 (매월 순이익 40% 배당 · 가격/품질 통제)';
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
        // 단번에 100% 복사 대신 월 최대 +2~3 점진 추격
        const maxStep = compAggroMul >= 1.4 ? 3 : 2;
        if (comp.quality < playerBiz.quality) {
          comp.quality = Math.min(100, Math.min(playerBiz.quality, Number((comp.quality + maxStep).toFixed(1))));
        }
        comp.lastAction = '플레이어 제품의 가격과 품질을 점진적으로 벤치마킹했습니다.';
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

    // 신생 도전자 기업 전용 보정: 고속 품질/브랜드 성장(+2.0 / +2.2, 상한 94) + 벤처캐피탈(VC) 긴급 수혈로 파산 면역
    if (comp.isStartup) {
      if (comp.quality < 94) comp.quality = Math.min(94, Number((comp.quality + 2.0).toFixed(1)));
      if (comp.brand < 94) comp.brand = Math.min(94, Number((comp.brand + 2.2).toFixed(1)));
      if (comp.cash < 2_000_000_000) {
        comp.cash += 6_000_000_000;
        comp.bankrupt = false;
        comp.lastAction = '💼 벤처캐피탈(VC) 긴급 투자 60억 원 유치! (파산 방어)';
        addLog(state, `💼 [VC 긴급 투자!] 신생 스타트업 '${comp.name}'이(가) 60억 원을 수혈받아 파산 위기를 넘겼습니다!`, 'warn');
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

    const compScores = comps.map((c) =>
      c.mergedByPlayer || c.bankrupt ? 0 : calcProductScore(c.quality, c.brand, c.price, baseP).score
    );
    const pScore = pBiz && pBiz.stores > 0 ? calcProductScore(pBiz.quality, pBiz.brand, pBiz.sellingPrice, baseP).score : 0;
    const totalScore = compScores.reduce((a, b) => a + b, 0) + pScore;

    comps.forEach((c, idx) => {
      if (c.mergedByPlayer || c.bankrupt) {
        c.marketShare = 0;
        return;
      }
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

  // 경쟁사 퇴출 감지: 한 업종에서 경쟁사 1곳이라도 합병·파산·자회사화되어 활성 경쟁사가 2곳 미만이면
  // 12개월 유예 후 빈자리를 채우러 신생 스타트업(업종당 최대 2곳) 순차 출범!
  if (!state.monopolyMonths) state.monopolyMonths = {};
  for (const indId of ['electronics', 'food', 'apparel']) {
    const indComps = state.competitors.filter((c) => c.industryId === indId);
    const activeComps = indComps.filter((c) => !c.mergedByPlayer && !c.bankrupt && !c.acquiredByPlayer);
    const hasDefeatedSome = indComps.some((c) => c.mergedByPlayer || c.bankrupt || c.acquiredByPlayer);
    const hasRemainingStartup = STARTUP_COMPETITOR_POOL.some(
      (tpl) => tpl.industryId === indId && !indComps.some((c) => c.id === tpl.id)
    );
    if (activeComps.length < 2 && hasDefeatedSome && hasRemainingStartup) {
      state.monopolyMonths[indId] = (state.monopolyMonths[indId] ?? 0) + 1;
      if (state.monopolyMonths[indId] >= 12 && Math.random() < 0.20) {
        const spawned = spawnStartupForIndustry(state, indId);
        if (spawned) {
          state.monopolyMonths[indId] = 0;
        }
      }
    } else {
      state.monopolyMonths[indId] = 0;
    }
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

interface StartupTemplate {
  id: string;
  name: string;
  industryId: 'electronics' | 'food' | 'apparel';
  sector: string;
  personality: '공격적' | '보수적' | '모방형';
  stockId: string;
  logo: string;
  baseStockPrice: number;
  volatility: number;
  tagline: string;
}

/** 독점 시 업종별 최대 2개사씩 순차 출범하는 신생 도전자 기업 풀 */
export const STARTUP_COMPETITOR_POOL: StartupTemplate[] = [
  {
    id: 'comp_startup_1',
    name: '이기 아이언',
    industryId: 'electronics',
    sector: '전자기기',
    personality: '공격적',
    stockId: 'STK_NEW_1',
    logo: '/images/characters/기철아이언_경쟁사1.png',
    baseStockPrice: 48000,
    volatility: 0.14,
    tagline: '초저가 가성비로 전자기기 독점을 깨뜨리러 온 신생 도전자',
  },
  {
    id: 'comp_startup_3',
    name: '퀀텀 랩스',
    industryId: 'electronics',
    sector: '전자기기',
    personality: '보수적',
    stockId: 'STK_NEW_3',
    logo: '/images/characters/퀀텀 랩스_경쟁사3.png',
    baseStockPrice: 62000,
    volatility: 0.15,
    tagline: '차세대 초고품질 R&D 기술로 무장한 AI 로봇 연구소',
  },
  {
    id: 'comp_startup_2',
    name: '뽀롱뽀롱식품',
    industryId: 'food',
    sector: '프리미엄 식품',
    personality: '모방형',
    stockId: 'STK_NEW_2',
    logo: '/images/characters/뽀롱뽀롱식품_경쟁사2.png',
    baseStockPrice: 36000,
    volatility: 0.11,
    tagline: '온 가족 입맛을 사로잡는 신흥 밀키트 강자',
  },
  {
    id: 'comp_startup_4',
    name: '명탐정키친',
    industryId: 'food',
    sector: '프리미엄 식품',
    personality: '보수적',
    stockId: 'STK_NEW_4',
    logo: '/images/characters/명탐정키친_경쟁사4.png',
    baseStockPrice: 44000,
    volatility: 0.12,
    tagline: '완벽한 레시피 추리로 미식 시장을 뒤흔드는 신생 브랜드',
  },
  {
    id: 'comp_startup_5',
    name: '린쟈오의푸',
    industryId: 'apparel',
    sector: '패션·의류',
    personality: '모방형',
    stockId: 'STK_NEW_5',
    logo: '/images/characters/린쟈오의푸_경쟁사5.png',
    baseStockPrice: 42000,
    volatility: 0.13,
    tagline: '화려한 동양풍 하이엔드 디자인으로 떠오른 신예 패션하우스',
  },
  {
    id: 'comp_startup_6',
    name: '알몸의미학',
    industryId: 'apparel',
    sector: '패션·의류',
    personality: '공격적',
    stockId: 'STK_NEW_6',
    logo: '/images/characters/알몸의미학_경쟁사6.png',
    baseStockPrice: 32000,
    volatility: 0.16,
    tagline: '파격적인 미니멀리즘과 초저가로 시장을 뒤집는 괴짜 브랜드',
  },
];

export function spawnStartupForIndustry(state: GameState, industryId: string): CompetitorState | null {
  if (!Array.isArray(state.competitors)) state.competitors = [];
  const existingIds = new Set(state.competitors.map((c) => c.id));
  const tpl = STARTUP_COMPETITOR_POOL.find((t) => t.industryId === industryId && !existingIds.has(t.id));
  if (!tpl) return null;

  const basePriceMap: Record<string, number> = { apparel: 65000, electronics: 280000, food: 32000 };
  const pBiz = state.businesses.find((b) => b.industryId === industryId);
  const refPrice = pBiz?.sellingPrice ?? basePriceMap[industryId] ?? 65000;
  const startPrice = Math.max(5000, Math.round((refPrice * (tpl.personality === '공격적' ? 0.82 : 0.88)) / 1000) * 1000);
  const startQual = Math.min(96, Math.max(72, Math.round((pBiz?.quality ?? 74) - (tpl.personality === '보수적' ? 0 : 3))));
  const startBrand = 55;

  const newComp: CompetitorState = {
    id: tpl.id,
    name: tpl.name,
    industryId: tpl.industryId,
    personality: tpl.personality,
    price: startPrice,
    quality: startQual,
    brand: startBrand,
    cash: 30_000_000_000,
    marketShare: 24,
    stockId: tpl.stockId,
    logo: tpl.logo,
    bankruptImage: `/images/bankrupt/${tpl.id}_bankrupt.jpg`,
    tier: 'large',
    totalShares: 600_000,
    isStartup: true,
    lastAction: `🆕 ${tpl.tagline}`,
  };
  state.competitors.push(newComp);

  // 주식 시장 신규 IPO 자동 상장 (동일 프로필 로고 연동)
  if (!state.stocks.some((s) => s.id === tpl.stockId)) {
    const p = tpl.baseStockPrice;
    state.stocks.push({
      id: tpl.stockId,
      name: tpl.name,
      sector: tpl.sector,
      price: p,
      prevPrice: p,
      volatility: tpl.volatility,
      antHype: 55,
      logo: tpl.logo,
      candles: [
        {
          month: state.month,
          open: p,
          high: Math.round(p * 1.04),
          low: Math.round(p * 0.96),
          close: p,
        },
      ],
    });
  }

  state.lastStartupSpawned = {
    id: newComp.id,
    name: newComp.name,
    industryId: newComp.industryId,
    sector: tpl.sector,
    logo: tpl.logo,
    month: state.month,
  };
  addLog(
    state,
    `🚀 [신규 기업!] ${tpl.sector} 독점 시장을 노리고 신생 스타트업 '${tpl.name}'이(가) 출범했습니다! (주식 시장 신규 상장)`,
    'danger'
  );
  return newComp;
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
