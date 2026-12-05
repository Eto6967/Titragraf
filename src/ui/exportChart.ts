// A diagram képként mentése: a képernyőn látott diagram egy külön, a képernyőn kívüli uPlot-példányon újra kirajzolódik
// a megadott méretben és beállításokkal (szín, szöveg, jelmagyarázat, tengelytartomány ...), majd cím és jelmagyarázat kerül mellé.

import uPlot from 'uplot';
import type { ChartSpec } from './chart.ts';
import { DEFAULT_EQ_PREFIX, eqText, paintOverlays } from './chart.ts';
import { short } from './dom.ts';

export type Background = 'white' | 'transparent' | 'dark';
export type LegendPos = 'none' | 'tr' | 'tl' | 'br' | 'bl' | 'below';

export interface ExportOptions {
  width: number; // a kép szélessége, képpont
  height: number;
  fontSize: number; // a tengelyfeliratok és címkék betűmérete, px
  lineWidth: number; // a görbék vonalvastagsága, px
  background: Background;
  title: string;
  showTitle: boolean;
  xLabel: string;
  yLabel: string;
  legend: LegendPos;
  grid: boolean;
  fill: boolean; // halvány kitöltés a görbe alatt (egyetlen görbénél)
  points: boolean;
  dashes: boolean; // a görbék eltérő vonalstílusa (fekete-fehér nyomtatáshoz)
  eqLines: boolean;
  eqLabels: boolean;
  eqDots: boolean;
  fitLines: boolean;
  eqPrefix: string;
  eqDecimals: number;
  xMin: number | null; // null = automatikus
  xMax: number | null;
  yMin: number | null;
  yMax: number | null;
  series: { label: string; color: string }[]; // a spec.series sorrendjében
}

export const MIN_SIDE = 300;
export const MAX_SIDE = 6000;

const DASHES: number[][] = [[], [10, 5], [2, 4], [10, 4, 2, 4], [4, 4]];

function palette(bg: Background) {
  return bg === 'dark'
    ? { paper: '#19212a', ink: '#dce6ee', soft: '#93a6b6', grid: '#2c3945', line: '#4b5d6c' }
    : { paper: '#ffffff', ink: '#1d2a36', soft: '#54677a', grid: '#e3e8ed', line: '#b3bfca' };
}

/** „#2563a8” → „rgba(37,99,168,0.2)”. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function defaultExportOptions(spec: ChartSpec, title: string): ExportOptions {
  return {
    width: 1200,
    height: 750,
    fontSize: 14,
    lineWidth: 2.5,
    background: 'white',
    title,
    showTitle: title !== '',
    xLabel: spec.xLabel,
    yLabel: spec.yLabel,
    legend: spec.series.length > 1 ? 'tr' : 'none',
    grid: true,
    fill: spec.fill,
    points: spec.showPoints,
    dashes: false,
    eqLines: true,
    eqLabels: true,
    eqDots: true,
    fitLines: true,
    eqPrefix: DEFAULT_EQ_PREFIX,
    eqDecimals: 3,
    xMin: null,
    xMax: null,
    yMin: null,
    yMax: null,
    series: spec.series.map((s) => ({ label: s.label, color: s.color })),
  };
}

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** Jelmagyarázat-elemek sorokba tördelése a megadott szélességben. */
function legendRows(c: CanvasRenderingContext2D, labels: string[], maxW: number, swatch: number, gap: number): number[][] {
  const rows: number[][] = [[]];
  let w = 0;
  labels.forEach((l, i) => {
    const iw = swatch + 8 + c.measureText(l).width;
    const row = rows[rows.length - 1];
    if (row.length > 0 && w + gap + iw > maxW) {
      rows.push([i]);
      w = iw;
    } else {
      row.push(i);
      w += (row.length > 1 ? gap : 0) + iw;
    }
  });
  return rows;
}

export async function renderChartCanvas(spec: ChartSpec, o: ExportOptions): Promise<HTMLCanvasElement> {
  const W = Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, o.width)));
  const H = Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, o.height)));
  const pal = palette(o.background);
  const font = getComputedStyle(document.body).fontFamily;
  const fs = o.fontSize;
  const labels = o.series.map((s, i) => s.label || spec.series[i]?.label || '');

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const c = out.getContext('2d');
  if (!c) throw new Error('A vászon nem hozható létre.');

  // elrendezés: fent a cím, lent (ha kell) a jelmagyarázat, középen a diagram
  const titleFs = Math.round(fs * 1.4);
  const titleH = o.showTitle && o.title.trim() ? Math.round(titleFs * 1.5 + 12) : 0;
  c.font = `${fs}px ${font}`;
  const rows = o.legend === 'below' ? legendRows(c, labels, W - 40, 22, 22) : [];
  const rowH = Math.round(fs * 1.6);
  const belowH = rows.length > 0 ? rows.length * rowH + 14 : 0;
  const plotW = W;
  const plotH = Math.max(120, H - titleH - belowH);

  // a diagram vászna egy, a képernyőn kívüli elemen
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${plotW}px;height:${plotH}px;pointer-events:none`;
  document.body.append(host);
  let u: uPlot | null = null;
  try {
    const axis = (label: string, size: number): uPlot.Axis => ({
      label: label || undefined,
      labelSize: label ? Math.round(fs * 1.6) : 0,
      labelFont: `600 ${fs + 0.5}px ${font}`,
      font: `${fs}px ${font}`,
      stroke: pal.soft,
      size,
      gap: 6,
      grid: { show: o.grid, stroke: pal.grid, width: 1 },
      border: { show: true, stroke: pal.line, width: 1 },
      ticks: { show: true, stroke: pal.line, width: 1, size: 5 },
      values: (_u: uPlot, vals: number[]) => vals.map((v) => (v == null ? '' : short(v))),
    });

    const range = (min: number | null, max: number | null, pad: boolean): uPlot.Scale.Range | undefined => {
      if (min === null && max === null) return undefined; // automatikus
      return (_u: uPlot, dmin: number, dmax: number): uPlot.Range.MinMax => {
        const auto: [number, number] = pad ? (uPlot.rangeNum(dmin, dmax, 0.1, true) as [number, number]) : [dmin, dmax];
        const lo = min ?? auto[0];
        const hi = max ?? auto[1];
        return hi > lo ? [lo, hi] : [lo, lo + 1];
      };
    };

    const opts: uPlot.Options = {
      width: plotW,
      height: plotH,
      padding: [Math.round(fs), Math.round(fs * 1.4), 0, 0],
      scales: { x: { time: false, range: range(o.xMin, o.xMax, false) }, y: { range: range(o.yMin, o.yMax, true) } },
      axes: [axis(o.xLabel, Math.round(fs * 2.2 + (o.xLabel ? fs * 1.6 : 0))), axis(o.yLabel, Math.round(fs * 4.2 + (o.yLabel ? fs * 1.6 : 0)))],
      legend: { show: false },
      cursor: { show: false },
      select: { show: false, left: 0, top: 0, width: 0, height: 0 },
      series: [
        {},
        ...spec.series.map(
          (s, i): uPlot.Series => {
            const color = o.series[i]?.color ?? s.color;
            return {
              label: labels[i],
              stroke: color,
              width: o.lineWidth,
              dash: o.dashes ? DASHES[i % DASHES.length].map((d) => d * Math.max(1, o.lineWidth / 2.5)) : undefined,
              spanGaps: true,
              fill:
                o.fill && spec.series.length === 1
                  ? (pu: uPlot) => {
                      const { top, height } = pu.bbox;
                      if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return rgba(color, 0.1);
                      const g = pu.ctx.createLinearGradient(0, top, 0, top + height);
                      g.addColorStop(0, rgba(color, 0.22));
                      g.addColorStop(1, rgba(color, 0.02));
                      return g;
                    }
                  : undefined,
              points: { show: o.points, size: 5 + o.lineWidth * 1.2, width: 2, fill: pal.paper, stroke: color },
            };
          },
        ),
      ],
      hooks: {
        draw: [
          (pu: uPlot) =>
            paintOverlays(pu, spec, {
              font,
              fontSize: fs,
              paper: pal.paper,
              scale: o.lineWidth / 2.5,
              lines: o.eqLines,
              labels: o.eqLabels,
              dots: o.eqDots,
              fit: o.fitLines,
              label: (l) => eqText(o.eqPrefix, l, spec.xUnit, o.eqDecimals),
            }),
        ],
      },
    };
    const data = uPlot.join(spec.series.map((s) => [s.x, s.y] as unknown as uPlot.AlignedData));
    u = new uPlot(opts, data, host);
    await frame(); // az uPlot a rajzolást késleltetve végzi
    await frame();

    // háttér, cím, diagram
    if (o.background !== 'transparent') {
      c.fillStyle = pal.paper;
      c.fillRect(0, 0, W, H);
    }
    if (titleH > 0) {
      c.fillStyle = pal.ink;
      c.font = `700 ${titleFs}px ${font}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(o.title.trim(), W / 2, titleH / 2 + 2, W - 24);
    }
    c.drawImage(u.ctx.canvas, 0, titleH, plotW, plotH);

    // jelmagyarázat
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = `${fs}px ${font}`;
    const sw = 22;
    if (o.legend === 'below') {
      rows.forEach((row, ri) => {
        const widths = row.map((i) => sw + 8 + c.measureText(labels[i]).width);
        const total = widths.reduce((a, b) => a + b, 0) + 22 * (row.length - 1);
        let x = (W - total) / 2;
        const y = titleH + plotH + 8 + ri * rowH + rowH / 2;
        row.forEach((i, k) => {
          c.fillStyle = o.series[i]?.color ?? spec.series[i].color;
          c.fillRect(x, y - 1.5, sw, 3);
          c.fillStyle = pal.ink;
          c.fillText(labels[i], x + sw + 8, y);
          x += widths[k] + 22;
        });
      });
    } else if (o.legend !== 'none' && spec.series.length > 0) {
      const lineH = Math.round(fs * 1.55);
      const widest = Math.max(...labels.map((l) => c.measureText(l).width));
      const boxW = widest + sw + 30;
      const boxH = spec.series.length * lineH + 12;
      const { left, top, width, height } = u.bbox;
      const k = plotW / (u.ctx.canvas.width || plotW); // a vászon képpontjából CSS képpont
      const pl = left * k;
      const pt = top * k + titleH;
      const pw = width * k;
      const ph = height * k;
      const bx = o.legend.endsWith('r') ? pl + pw - boxW - 10 : pl + 10;
      const by = o.legend.startsWith('t') ? pt + 10 : pt + ph - boxH - 10;
      c.globalAlpha = 0.92;
      c.fillStyle = pal.paper;
      c.fillRect(bx, by, boxW, boxH);
      c.globalAlpha = 1;
      c.strokeStyle = pal.line;
      c.lineWidth = 1;
      c.strokeRect(bx + 0.5, by + 0.5, boxW, boxH);
      spec.series.forEach((s, i) => {
        const y = by + 6 + i * lineH + lineH / 2;
        c.fillStyle = o.series[i]?.color ?? s.color;
        c.fillRect(bx + 10, y - 1.5, sw, 3);
        c.fillStyle = pal.ink;
        c.fillText(labels[i], bx + 10 + sw + 8, y);
      });
    }
  } finally {
    u?.destroy();
    host.remove();
  }
  return out;
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
