import { GameState } from '../types/game';

const SAVE_KEY = 'capitalism_ho_save_v1';
const HINTS_KEY = 'capitalism_ho_seen_hints_v1';

function getSaveKey(uid?: string | null): string {
  return uid ? `capitalism_ho_save_uid_${uid}` : SAVE_KEY;
}

export function loadSeenHints(): string[] {
  try {
    const raw = localStorage.getItem(HINTS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function markHintSeen(hintId: string): void {
  const list = loadSeenHints();
  if (!list.includes(hintId)) {
    list.push(hintId);
    localStorage.setItem(HINTS_KEY, JSON.stringify(list));
  }
}

export function resetSeenHints(): void {
  localStorage.removeItem(HINTS_KEY);
}

export function saveGame(state: GameState, uid?: string | null): void {
  try {
    localStorage.setItem(getSaveKey(uid), JSON.stringify(state));
  } catch (e) {
    console.error('저장 실패:', e);
  }
}

export function normalizeLoadedState(parsed: GameState): GameState {
  if (!Array.isArray(parsed.businesses)) parsed.businesses = [];
  if (!Array.isArray(parsed.stocks)) parsed.stocks = [];
  if (!Array.isArray(parsed.holdings)) parsed.holdings = [];
  if (typeof parsed.marginLoan !== 'number') parsed.marginLoan = 0;
  if (typeof parsed.bankLoan !== 'number') parsed.bankLoan = 0;
  if (!parsed.creditRating) parsed.creditRating = 'A';
  if (!parsed.economy) parsed.economy = { phase: 'normal', monthsRemaining: 30, baseRate: parsed.difficulty === 'original' ? 0.075 : 0.05 };
  if (!parsed.ipo) {
    parsed.ipo = { isListed: false, friendlySharePct: 100, hostileSharePct: 0, stockId: 'PLAYER_CORP' };
  }
  if (!Array.isArray(parsed.hiredNpcs)) parsed.hiredNpcs = [];
  if (typeof parsed.surveillance !== 'number') parsed.surveillance = 10;
  if (typeof parsed.bigCorpThreat !== 'number') parsed.bigCorpThreat = 5;
  if (typeof parsed.acquiredBigCorp !== 'boolean') parsed.acquiredBigCorp = false;
  if (!parsed.difficulty) parsed.difficulty = 'normal';
  if (typeof parsed.carryRatio !== 'number') parsed.carryRatio = 1.0;
  if (!parsed.exploitCooldowns) parsed.exploitCooldowns = {};
  if (typeof parsed.lastAntagonistMonth !== 'number') parsed.lastAntagonistMonth = -99;
  if (typeof parsed.lastNpcMonth !== 'number') parsed.lastNpcMonth = -99;
  if (!parsed.antagonistCooldowns) parsed.antagonistCooldowns = {};
  if (!Array.isArray(parsed.eventQueue)) parsed.eventQueue = [];
  if (!Array.isArray(parsed.watchlist)) parsed.watchlist = ['STK01', 'STK03', 'STK11'];
  if (!Array.isArray(parsed.cycleHistory)) parsed.cycleHistory = [];
  if (typeof parsed.maxAssetsThisCycle !== 'number') parsed.maxAssetsThisCycle = parsed.corpCash ?? 0;
  if (!parsed.procurement) parsed.procurement = { hired: false, monthlySalary: 5000000, targetStock: {} };
  if (!Array.isArray(parsed.companyReports)) parsed.companyReports = [];
  for (const b of parsed.businesses) {
    if (b.factoryStaff === undefined) b.factoryStaff = b.employees ?? 0;
    if (b.storeStaff === undefined) b.storeStaff = 0;
    if (b.researchers === undefined) b.researchers = 0;
  }
  if (Array.isArray(parsed.competitors)) {
    const compPatch: Record<string, { name?: string; logo: string }> = {
      comp_yuri: { logo: '/images/characters/루세트_유리전자.png' },
      comp_igi: { name: '마리오우', logo: '/images/characters/마리오_경쟁사' },
      comp_krabs: { logo: '/images/characters/집게사장_경쟁사' },
      comp_fresh: { logo: '/images/characters/루세트_푸드.png' },
    };
    for (const c of parsed.competitors) {
      const p = compPatch[c.id];
      if (p) {
        if (p.name) c.name = p.name;
        c.logo = p.logo;
      }
    }
  }
  if (parsed.activeEvent === undefined) parsed.activeEvent = null;
  return parsed;
}

export function loadGame(uid?: string | null): GameState | null {
  try {
    const raw = localStorage.getItem(getSaveKey(uid));
    if (!raw) return null;
    return normalizeLoadedState(JSON.parse(raw) as GameState);
  } catch (e) {
    console.error('불러오기 실패:', e);
    return null;
  }
}

export function clearSave(uid?: string | null): void {
  localStorage.removeItem(getSaveKey(uid));
}
