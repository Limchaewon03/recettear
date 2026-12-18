import { BuildingDefData } from '../types/data';
import { GridBuilding } from '../types/game';
import { canPlaceBuildingAt, getEffectiveTileType } from './grid';

const TILE_W = 86;
const TILE_H = 43;

interface CachedSprite {
  img: HTMLImageElement;
  bbox: { x: number; y: number; w: number; h: number };
}

const spriteCache = new Map<string, CachedSprite>();

function computeOpaqueBBox(img: HTMLImageElement): { x: number; y: number; w: number; h: number } {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  if (!octx) return { x: 0, y: 0, w, h };

  octx.drawImage(img, 0, 0);
  const data = octx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const alpha = data[(py * w + px) * 4 + 3];
      if (alpha > 16) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  if (maxX < minX || maxY < minY) return { x: 0, y: 0, w, h };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function getSprite(src: string, onLoad: () => void): CachedSprite | null {
  if (!src) return null;
  let entry = spriteCache.get(src);
  if (!entry) {
    const img = new Image();
    const record: CachedSprite = { img, bbox: { x: 0, y: 0, w: 1, h: 1 } };
    img.onload = () => {
      record.bbox = computeOpaqueBBox(img);
      onLoad();
    };
    img.onerror = () => console.warn('건물 이미지 로드 실패:', src);
    img.src = encodeURI(src);
    spriteCache.set(src, record);
    entry = record;
  }
  return entry.img.complete && entry.img.naturalWidth > 0 ? entry : null;
}

export function tileToScreen(x: number, y: number, originX: number, originY: number): { sx: number; sy: number } {
  return {
    sx: originX + (x - y) * (TILE_W / 2),
    sy: originY + (x + y) * (TILE_H / 2),
  };
}

export function screenToTile(
  mx: number,
  my: number,
  originX: number,
  originY: number,
  cols = 12,
  rows = 8
): { gx: number; gy: number } | null {
  const dx = mx - originX;
  const dy = my - originY;
  const gx = Math.floor((dx / (TILE_W / 2) + dy / (TILE_H / 2)) / 2);
  const gy = Math.floor((dy / (TILE_H / 2) - dx / (TILE_W / 2)) / 2);
  if (gx >= 0 && gx < cols && gy >= 0 && gy < rows) {
    return { gx, gy };
  }
  return null;
}

function drawFittedSprite(
  ctx: CanvasRenderingContext2D,
  sprite: CachedSprite,
  tileCenterX: number,
  tileBottomY: number,
  level = 1,
  offsetX = 0,
  offsetY = 0
): void {
  const { img, bbox } = sprite;
  const targetW = TILE_W * (0.9 + (level - 1) * 0.03);
  const ratio = targetW / bbox.w;
  const targetH = bbox.h * ratio;
  const drawX = tileCenterX - targetW / 2 + offsetX;
  const drawY = tileBottomY - targetH + offsetY;
  ctx.drawImage(img, bbox.x, bbox.y, bbox.w, bbox.h, drawX, drawY, targetW, targetH);
}

export function renderIsoGridCanvas(
  canvas: HTMLCanvasElement,
  grid: GridBuilding[],
  defs: BuildingDefData[],
  selectedBuildingId: string | null,
  hoverTile: { gx: number; gy: number } | null,
  selectedPlaceType: BuildingDefData['type'] | 'select',
  canAfford: boolean,
  showFootprint: boolean,
  onAsyncImageLoad: () => void,
  map?: string[][],
  clearedForests?: string[],
  purchasedLand?: string[]
): { originX: number; originY: number } {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 960;
  const cssH = canvas.clientHeight || 560;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return { originX: cssW / 2, originY: 70 };

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const isDark = document.body.classList.contains('dark-theme');
  ctx.fillStyle = isDark ? '#141923' : '#EAF4F4';
  ctx.fillRect(0, 0, cssW, cssH);

  const rows = map?.length || 8;
  const cols = map?.[0]?.length || 12;
  const originX = cssW * 0.40;
  const originY = 36;

  // 1. 타일 바닥 그리기 (land / sea / forest / port)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const { sx, sy } = tileToScreen(x, y, originX, originY);
      const placed = grid.find((g) => g.x === x && g.y === y);
      const terrain = getEffectiveTileType(map, clearedForests, x, y);
      const isRoad = !placed && terrain === 'land' && (x === 5 || y === 3);
      const isOwned = isRoad || Boolean(purchasedLand?.includes(`${x},${y}`));
      const isHover = hoverTile?.gx === x && hoverTile?.gy === y;
      const isSel = placed && placed.id === selectedBuildingId;
      const placeCheck =
        selectedPlaceType === 'select'
          ? { ok: terrain === 'forest' || (terrain === 'land' && !isOwned) }
          : canPlaceBuildingAt(map, clearedForests, selectedPlaceType, x, y, purchasedLand);

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2);
      ctx.lineTo(sx, sy + TILE_H);
      ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2);
      ctx.closePath();

      if (placed) {
        ctx.fillStyle = placed.connected ? (isDark ? '#1E3A5F' : '#DBEAFE') : (isDark ? '#4C1D24' : '#FEE2E2');
      } else if (terrain === 'sea') {
        ctx.fillStyle = isDark ? '#0C4A6E' : '#7DD3FC';
      } else if (terrain === 'port') {
        ctx.fillStyle = isDark ? '#1E40AF' : '#93C5FD';
      } else if (terrain === 'forest') {
        ctx.fillStyle = isDark ? '#14532D' : '#86EFAC';
      } else if (isOwned) {
        ctx.fillStyle = isDark ? '#334155' : '#CBD5E1'; // 매입 완료된 회색 건설 가능 부지
      } else {
        ctx.fillStyle = isDark ? '#163322' : '#DCFCE7';
      }
      ctx.fill();

      ctx.lineWidth = isSel ? 2.5 : isHover ? 2 : 1;
      ctx.strokeStyle = isSel
        ? '#3182F6'
        : isHover
        ? canAfford && !placed && placeCheck.ok
          ? '#00B493'
          : '#F04452'
        : isDark
        ? '#2D3748'
        : '#94A3B8';
      ctx.stroke();

      if (terrain === 'sea') {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('〰️', sx, sy + TILE_H / 2 + 4);
      } else if (terrain === 'port') {
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚓', sx, sy + TILE_H / 2 + 6);
      } else if (terrain === 'forest') {
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🌲', sx, sy + TILE_H / 2 + 6);
      } else if (!placed && !isRoad && (x + y) % 5 === 0) {
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🌳', sx, sy + TILE_H / 2 + 5);
      }
    }
  }

  // 1.5 항구 → 공장 → 창고 → 매장 점선 연결선
  const drawFlowLink = (fromType: string, toType: string, color: string) => {
    const froms = grid.filter((g) => g.type === fromType && g.connected);
    const tos = grid.filter((g) => g.type === toType && g.connected);
    if (froms.length === 0 || tos.length === 0) return;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for (const f of froms) {
      for (const t of tos) {
        const p1 = tileToScreen(f.x, f.y, originX, originY);
        const p2 = tileToScreen(t.x, t.y, originX, originY);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy + TILE_H / 2);
        ctx.lineTo(p2.sx, p2.sy + TILE_H / 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  };
  drawFlowLink('material_hub', 'factory', '#FF9500');
  drawFlowLink('factory', 'warehouse', '#3182F6');
  drawFlowLink('factory', 'store', '#00B493');
  drawFlowLink('warehouse', 'store', '#00B493');

  // 2. 건물 깊이 정렬: (x+y) 오름차순, 같으면 y 오름차순
  const sorted = [...grid].sort((a, b) => a.x + a.y - (b.x + b.y) || a.y - b.y);
  for (const b of sorted) {
    const def = defs.find((d) => d.type === b.type);
    if (!def) continue;
    const { sx, sy } = tileToScreen(b.x, b.y, originX, originY);
    const tileBottomY = sy + TILE_H * 0.85;
    const sprite = getSprite(def.asset, onAsyncImageLoad);

    if (sprite) {
      drawFittedSprite(ctx, sprite, sx, tileBottomY, b.level, def.offsetX ?? 0, def.offsetY ?? 0);
    } else {
      ctx.fillStyle = '#3182F6';
      ctx.fillRect(sx - 24, tileBottomY - 36, 48, 36);
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(def.icon, sx, tileBottomY - 10);
    }

    if (showFootprint) {
      const boxH = 52;
      ctx.strokeStyle = 'rgba(49, 130, 246, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - boxH);
      ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2 - boxH);
      ctx.lineTo(sx, sy + TILE_H - boxH);
      ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2 - boxH);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#3182F6';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`dy: ${def.offsetY ?? 0}px`, sx, sy - boxH - 4);
    }

    ctx.fillStyle = b.connected ? '#3182F6' : '#F04452';
    ctx.fillRect(sx - 18, tileBottomY, 36, 15);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Lv.${b.level}${b.connected ? '' : '⚠'}`, sx, tileBottomY + 11);
  }

  // 2.5 항구(⚓) 왕복 화물선 애니메이션 (10초 정박 → 4초 출항하며 사라짐 → 15초 부재 → 4초 입항)
  const nowSec = performance.now() / 1000;
  const noAnim = typeof document !== 'undefined' && document.body.classList.contains('no-anim');
  const drawCargoShip = (x: number, y: number, facingRight: boolean, bob: number, alpha: number, moving: boolean) => {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y + bob);
    if (!facingRight) ctx.scale(-1, 1);

    // 이동 중일 때만 물결 자국 (wake) 표시
    if (moving) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-24, 6);
      ctx.lineTo(-38, 10);
      ctx.moveTo(-22, 9);
      ctx.lineTo(-34, 13);
      ctx.stroke();
    }

    // 선체 (hull)
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(18, 0);
    ctx.lineTo(25, -6);
    ctx.lineTo(-18, -6);
    ctx.closePath();
    ctx.fill();

    // 선체 하단 빨간 띠
    ctx.fillStyle = '#F04452';
    ctx.beginPath();
    ctx.moveTo(-21, 0);
    ctx.lineTo(17, 0);
    ctx.lineTo(19, -2.5);
    ctx.lineTo(-19, -2.5);
    ctx.closePath();
    ctx.fill();

    // 컨테이너 3개
    ctx.fillStyle = '#3182F6';
    ctx.fillRect(-13, -13, 9, 7);
    ctx.fillStyle = '#FF9500';
    ctx.fillRect(-3, -13, 9, 7);
    ctx.fillStyle = '#00B493';
    ctx.fillRect(7, -12, 7, 6);

    // 조타실 (bridge)
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(-16, -18, 7, 12);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(-14, -16, 4, 3);

    ctx.restore();
  };

  const CYCLE_SEC = 33; // 10s 정박 + 4s 출항 + 15s 부재 + 4s 입항
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (getEffectiveTileType(map, clearedForests, x, y) !== 'port') continue;
      const { sx, sy } = tileToScreen(x, y, originX, originY);
      const isTopPort = y < rows / 2;
      const t = noAnim ? 2 : (nowSec + (isTopPort ? 0 : 16.5)) % CYCLE_SEC;

      let dist = 0;
      let alpha = 1;
      let departing = false;
      let moving = false;

      if (t < 10) {
        // 0..10초: 항구 정박
        dist = 0;
        alpha = 1;
        departing = false;
        moving = false;
      } else if (t < 14) {
        // 10..14초: 항구 밖으로 나가며 서서히 사라짐
        const u = (t - 10) / 4;
        dist = 0.5 - 0.5 * Math.cos(u * Math.PI);
        alpha = Math.max(0, 1 - Math.max(0, (u - 0.35) / 0.65));
        departing = true;
        moving = true;
      } else if (t < 29) {
        // 14..29초 (15초간): 사라진 상태
        continue;
      } else {
        // 29..33초: 다시 나타나며 항구로 입항
        const u = (t - 29) / 4;
        dist = 1 - (0.5 - 0.5 * Math.cos(u * Math.PI));
        alpha = Math.min(1, u / 0.65);
        departing = false;
        moving = true;
      }

      const dx = isTopPort ? 140 : -145;
      const dy = isTopPort ? -70 : 72;
      const shipX = sx + (isTopPort ? 22 : -22) + dx * dist;
      const shipY = sy + TILE_H / 2 + (isTopPort ? -10 : 12) + dy * dist;
      const facingRight = isTopPort ? departing : !departing;
      const bob = noAnim ? 0 : Math.sin(nowSec * 2.2 + (isTopPort ? 0 : 2)) * (moving ? 1.8 : 0.8);
      drawCargoShip(shipX, shipY, facingRight, bob, alpha, moving);
    }
  }

  // 3. 호버 시 설치 미리보기 (고스트)
  if (hoverTile && selectedPlaceType !== 'select' && !grid.some((g) => g.x === hoverTile.gx && g.y === hoverTile.gy)) {
    const gDef = defs.find((d) => d.type === selectedPlaceType);
    const placeCheck = canPlaceBuildingAt(map, clearedForests, selectedPlaceType, hoverTile.gx, hoverTile.gy, purchasedLand);
    if (gDef && placeCheck.ok) {
      const { sx, sy } = tileToScreen(hoverTile.gx, hoverTile.gy, originX, originY);
      const sprite = getSprite(gDef.asset, onAsyncImageLoad);
      if (sprite) {
        ctx.globalAlpha = 0.55;
        drawFittedSprite(ctx, sprite, sx, sy + TILE_H * 0.85, 1, gDef.offsetX ?? 0, gDef.offsetY ?? 0);
        ctx.globalAlpha = 1;
      }
    }
  }

  ctx.restore();
  return { originX, originY };
}
