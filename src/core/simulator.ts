import { GameDataBundle } from '../types/data';
import { advanceOneMonth, createInitialGameState } from './finance';
import { checkBankruptcy, getTotalCorpAssets } from './reset';
import { buildFacility, buyMaterial, createBusinessUnit, hireEmployees } from '../business/operations';
import { buyStock, launchPlayerIPO } from '../stock/trading';

export interface BotSimResult {
  botName: string;
  runs: number;
  winRatePct: number;
  avgFinalAssets: number;
  bankruptCount: number;
  avgBankruptMonth: number;
}

function runSingleBot(data: GameDataBundle, mode: 'biz' | 'stock' | 'both'): { win: boolean; assets: number; bankruptMonth: number | null } {
  const s = createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
  s.phase = 'playing';

  if (mode === 'biz' || mode === 'both') {
    const ind = data.industries[0];
    const biz = createBusinessUnit(ind);
    s.businesses.push(biz);
    buildFacility(s, biz, ind, 'factory');
    buildFacility(s, biz, ind, 'store');
    hireEmployees(s, biz, 20);
  }

  for (let m = 1; m <= 600; m++) {
    // 봇 행동
    if ((mode === 'biz' || mode === 'both') && m % 24 === 0 && s.corpCash > 3_000_000_000) {
      const ind = data.industries[0];
      const biz = s.businesses[0];
      if (biz && biz.factories < 12) {
        buildFacility(s, biz, ind, 'factory');
        buildFacility(s, biz, ind, 'store');
        hireEmployees(s, biz, 20);
      }
    }
    if ((mode === 'stock' || mode === 'both') && m % 6 === 0 && s.corpCash > 1_000_000_000) {
      const pick = s.stocks[Math.floor(Math.random() * s.stocks.length)];
      if (pick) buyStock(s, pick.id, 1000, data.balance);
    }
    if (mode === 'both' && m === 36 && !s.ipo.isListed && s.businesses.length > 0) {
      launchPlayerIPO(s, data.balance);
    }

    // 사업 봇: 원자재가 떨어지면 항구에서 매월 보충 (생산량만큼)
    if (mode === 'biz' || mode === 'both') {
      const ind = data.industries[0];
      const biz = s.businesses[0];
      if (biz && biz.materialStock < biz.factories * ind.factoryBaseCapacity) {
        buyMaterial(s, biz, ind, biz.factories * ind.factoryBaseCapacity);
      }
    }

    advanceOneMonth(s, data.balance, data.industries);
    if (checkBankruptcy(s)) {
      return { win: false, assets: 0, bankruptMonth: m };
    }
  }

  const finalAssets = getTotalCorpAssets(s);
  return { win: finalAssets >= s.currentDebt, assets: finalAssets, bankruptMonth: null };
}

export function runBalanceSimulation(data: GameDataBundle, runs = 20): BotSimResult[] {
  const configs: { mode: 'biz' | 'stock' | 'both'; name: string }[] = [
    { mode: 'biz', name: '봇 A (사업만)' },
    { mode: 'stock', name: '봇 B (주식만)' },
    { mode: 'both', name: '봇 C (사업+주식 병행)' },
  ];

  return configs.map((cfg) => {
    let wins = 0;
    let totalAssets = 0;
    let bankrupts = 0;
    let bankruptMonthSum = 0;

    for (let i = 0; i < runs; i++) {
      const res = runSingleBot(data, cfg.mode);
      if (res.win) wins++;
      totalAssets += res.assets;
      if (res.bankruptMonth !== null) {
        bankrupts++;
        bankruptMonthSum += res.bankruptMonth;
      }
    }

    return {
      botName: cfg.name,
      runs,
      winRatePct: Math.round((wins / runs) * 100),
      avgFinalAssets: Math.round(totalAssets / runs),
      bankruptCount: bankrupts,
      avgBankruptMonth: bankrupts > 0 ? Math.round(bankruptMonthSum / bankrupts) : 0,
    };
  });
}
