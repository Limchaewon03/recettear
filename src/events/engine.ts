import { AntagonistResponse, GameDataBundle, MarketEventData, NPCData } from '../types/data';
import { GameState } from '../types/game';
import { formatKRW } from '../core/finance';

export function rollMonthlyEvent(state: GameState, data: GameDataBundle, isTutorialActive = false): void {
  if (isTutorialActive || state.speed === 0) return;
  const b = data.balance;
  if (
    typeof state.tutorialEndedMonth === 'number' &&
    state.month - state.tutorialEndedMonth < (b.tutorialGraceMonths ?? 6)
  ) {
    return;
  }

  const preset = b.difficultyPresets?.[state.difficulty ?? 'normal'];
  const freqMul = preset?.eventFreqMul ?? 1.0;

  // 1. 방해꾼 체크 (초반 유예기간 이후, 글로벌 쿨다운, 개별 쿨다운)
  const globalCd = Math.max(3, Math.round((b.antagonistGlobalCooldown ?? 9) / Math.max(1, freqMul * 0.75)));
  const globalAntReady = state.month - (state.lastAntagonistMonth ?? -99) >= globalCd;
  if (state.month >= (b.earlyGraceMonths ?? 18) && globalAntReady) {
    const scaleBonus = Math.min(0.15, (state.cycle - 1) * 0.03 + state.businesses.length * 0.02);
    const prob = Math.min(0.65, ((b.antagonistProbAfterCooldown ?? 0.11) + scaleBonus) * freqMul);
    if (Math.random() < prob) {
      const hasFactory = state.businesses.some((bz) => bz.factories > 0);
      const candidates = data.antagonists.filter((a) => {
        if (state.month < a.trigger.minMonth) return false;
        if (state.cycle < a.trigger.minCycle) return false;
        if (state.month < (state.antagonistCooldowns?.[a.id] ?? 0)) return false;
        // 이지(공장 폭파) 및 프랑(원단 매점매석)은 실제 가동 중인 공장이 있을 때만 등장
        if (a.id === 'ant_leezy' && !hasFactory) return false;
        if (a.id === 'ant_fran' && !hasFactory) return false;
        return true;
      });
      if (candidates.length > 0) {
        // 상황 반응형 가중치 선택 및 등장 이유 기록
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        state.lastAntagonistMonth = state.month;
        state.antagonistCooldowns[picked.id] = state.month + (b.antagonistIndividualCooldown ?? 18);
        const maxShare = Math.max(0, ...state.businesses.map((bz) => bz.marketShare));
        const reason =
          picked.id === 'ant_fran' && maxShare >= 10
            ? `시장 점유율이 ${maxShare}%를 넘어 아리아드네가 견제를 시작했습니다!`
            : picked.id === 'ant_leezy' && state.businesses.some((bz) => bz.factories > 0)
            ? `공장이 가동되기 시작하자 이지가 방해 공작을 시작했습니다!`
            : picked.id === 'ant_hassan' && state.holdings.length > 0
            ? `주식 투자를 시작하자 핫산이 접근했습니다!`
            : `사업 규모가 커지면서 ${picked.name}이(가) 노리기 시작했습니다!`;
        state.logs.unshift({ month: state.month, text: `⚠️ [방해꾼 예고] ${reason}`, type: 'warn' });
        state.eventQueue.push({ kind: 'antagonist', refId: picked.id });
      }
    }
  }

  // 2. 조력자 NPC 해금 체크 (글로벌 쿨다운 18개월, 확률 10%)
  const globalNpcReady = state.month - (state.lastNpcMonth ?? -99) >= (b.npcGlobalCooldown ?? 18);
  if (globalNpcReady) {
    const npcCandidates = data.npcs.filter(
      (n) => !state.hiredNpcs.includes(n.id) && state.month >= n.unlockTrigger.minMonth
    );
    const npcProb = (b.npcProbAfterCooldown ?? 0.10) / Math.max(1, freqMul * 0.7);
    if (npcCandidates.length > 0 && Math.random() < npcProb) {
      const picked = npcCandidates[Math.floor(Math.random() * npcCandidates.length)];
      state.lastNpcMonth = state.month;
      state.eventQueue.push({ kind: 'npc', refId: picked.id });
    }
  }

  // 3. 시장/뉴스 이벤트 체크 (경미한 뉴스는 로그에만 기록)
  for (const evt of data.events) {
    if (state.month >= evt.trigger.minMonth && Math.random() < evt.trigger.baseProb) {
      if (evt.autoPause === false) {
        resolveMarketEvent(state, evt);
      } else {
        state.eventQueue.push({ kind: 'market', refId: evt.id });
      }
      break;
    }
  }

  // 4. 큐에서 1건만 꺼내어 표시 (동시 팝업 방지)
  if (!state.activeEvent && state.eventQueue.length > 0) {
    state.activeEvent = state.eventQueue.shift() ?? null;
    if (state.activeEvent) state.speed = 0;
  }
}

export function getNpcAntagonistBonus(state: GameState, data: GameDataBundle): number {
  return state.hiredNpcs.reduce((sum, id) => {
    const npc = data.npcs.find((n) => n.id === id);
    return sum + (npc?.buffs.antagonistBonus ?? 0);
  }, 0);
}

function applyEffectMap(state: GameState, eff: Record<string, number>, data?: GameDataBundle): void {
  const preset = data?.balance.difficultyPresets?.[state.difficulty ?? 'normal'];
  const dmgMul = preset?.damageMul ?? 1.0;
  const strMul = preset?.stressMul ?? 1.0;
  if (eff.corpCash) {
    state.corpCash += eff.corpCash < 0 ? Math.round(eff.corpCash * dmgMul) : eff.corpCash;
  }
  if (eff.reputation) state.player.reputation = Math.max(0, Math.min(100, state.player.reputation + eff.reputation));
  if (eff.stress) {
    const delta = eff.stress > 0 ? Math.round(eff.stress * strMul) : eff.stress;
    state.player.stress = Math.max(0, Math.min(100, state.player.stress + delta));
  }
  if (eff.mood) state.player.mood = Math.max(0, Math.min(100, state.player.mood + eff.mood));
}

export interface AntagonistResolveResult {
  success: boolean;
  probPct: number;
  text: string;
  changes: { label: string; good: boolean }[];
}

export function resolveAntagonistChoice(
  state: GameState,
  data: GameDataBundle,
  resp: AntagonistResponse
): AntagonistResolveResult {
  const prevCash = state.corpCash;
  const prevRep = state.player.reputation;
  const prevStress = state.player.stress;
  const prevMood = state.player.mood;

  if (resp.cost > 0) {
    state.corpCash -= resp.cost;
  }

  const npcBonus = getNpcAntagonistBonus(state, data);
  const highStressPen = data.balance.stressHighPenalty ?? -0.08;
  const stressMod = state.player.stress >= 80 ? highStressPen : state.player.stress <= 30 ? 0.05 : 0;
  const repMod = state.player.reputation >= 70 ? 0.05 : 0;
  const prob = Math.min(
    0.95,
    Math.max(0.05, resp.baseSuccessProb + resp.repWeight * state.player.reputation + npcBonus + stressMod + repMod)
  );
  const probPct = Math.round(prob * 100);
  const success = Math.random() < prob;

  if (success) {
    applyEffectMap(state, resp.successEffect, data);
    state.logs.unshift({ month: state.month, text: `✅ ${resp.successText}`, type: 'good' });
  } else {
    applyEffectMap(state, resp.failEffect, data);
    state.logs.unshift({ month: state.month, text: `💥 ${resp.failText}`, type: 'danger' });
  }
  state.activeEvent = null;

  const changes: { label: string; good: boolean }[] = [];
  const dCash = state.corpCash - prevCash;
  const dRep = state.player.reputation - prevRep;
  const dStress = state.player.stress - prevStress;
  const dMood = state.player.mood - prevMood;
  if (dCash !== 0) changes.push({ label: `💰 자금 ${dCash > 0 ? '+' : '-'}${formatKRW(Math.abs(dCash))}`, good: dCash > 0 });
  if (dRep !== 0) changes.push({ label: `⭐ 평판 ${dRep > 0 ? '+' : ''}${dRep}`, good: dRep > 0 });
  if (dStress !== 0) changes.push({ label: `😰 스트레스 ${dStress > 0 ? '+' : ''}${dStress}`, good: dStress < 0 });
  if (dMood !== 0) changes.push({ label: `😊 기분 ${dMood > 0 ? '+' : ''}${dMood}`, good: dMood > 0 });

  return {
    success,
    probPct,
    text: success ? resp.successText : resp.failText,
    changes,
  };
}

export function resolveNpcChoice(state: GameState, npc: NPCData, hire: boolean): void {
  if (hire) {
    if (state.corpCash < npc.hireCost) {
      state.logs.unshift({ month: state.month, text: `❌ 자금이 부족해 ${npc.name}을(를) 영입하지 못했습니다.`, type: 'warn' });
    } else {
      state.corpCash -= npc.hireCost;
      state.hiredNpcs.push(npc.id);
      for (const b of state.businesses) {
        b.employeeMorale = Math.min(100, b.employeeMorale + npc.buffs.moraleBonus);
      }
      state.logs.unshift({ month: state.month, text: `🤝 조력자 [${npc.name}]을(를) 영입했습니다!`, type: 'good' });
    }
  } else {
    state.logs.unshift({ month: state.month, text: `${npc.name}의 제안을 거절했습니다.`, type: 'info' });
  }
  state.activeEvent = null;
}

export function resolveMarketEvent(state: GameState, evt: MarketEventData): void {
  for (const s of state.stocks) {
    if (evt.effect.sectorBoost === 'ALL' || s.sector === evt.effect.sectorBoost) {
      s.price = Math.max(1000, Math.round(s.price * (1 + evt.effect.stockPct)));
    }
  }
  if (evt.effect.mood) state.player.mood = Math.max(0, Math.min(100, state.player.mood + evt.effect.mood));
  if (evt.effect.stress) state.player.stress = Math.max(0, Math.min(100, state.player.stress + evt.effect.stress));
  state.logs.unshift({ month: state.month, text: `📰 [${evt.title}] ${evt.text}`, type: evt.effect.stockPct >= 0 ? 'good' : 'danger' });
  state.activeEvent = null;
}
