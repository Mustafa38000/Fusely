import { useEffect, useRef } from "react";

type Point = readonly [number, number];
type Channel = { points: Point[]; width: number };

const forks = [
  { at: 0.22, end: [-0.04, 0.13], twig: true },
  { at: 0.36, end: [0.07, 0.91], twig: false },
  { at: 0.56, end: [0.31, 0.08], twig: true },
  { at: 0.71, end: [0.38, 0.91], twig: true },
  { at: 0.84, end: [0.61, 0.14], twig: false },
  { at: 0.94, end: [0.76, 0.86], twig: false },
] as const;

function fracture(start: Point, end: Point, random: () => number, roughness: number, depth: number): Point[] {
  let points = [start, end];
  for (let level = 0; level < depth; level++) {
    const next = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const [endX, endY] = points[i];
      next.push([
        x + (endX - x) * (0.36 + random() * 0.28),
        Math.max(0.035, Math.min(0.965, (y + endY) / 2 + (random() * 2 - 1) * roughness)),
      ], points[i]);
    }
    points = next;
    roughness *= 0.54;
  }
  return points;
}

function makeBolt(seed: number): Channel[] {
  let state = seed * 0x9e3779b9 | 0;
  const random = () => {
    state = Math.imul(1664525, state) + 1013904223 | 0;
    return (state >>> 0) / 0x1_0000_0000;
  };
  const trunk = fracture([-0.025, 0.53], [1.025, 0.48], random, 0.25, 5);
  const channels: Channel[] = [{ points: trunk, width: 1.5 }];
  for (const fork of forks) {
    const joint = trunk[Math.round(fork.at * (trunk.length - 1))];
    const [x, y] = fork.end;
    const points = fracture([x + (random() - 0.5) * 0.08, y + (random() - 0.5) * 0.12], joint, random, 0.14, 4);
    channels.push({ points, width: 0.85 });
    if (fork.twig) {
      const split = points[9];
      const sign = y < 0.5 ? -1 : 1;
      const end: Point = [split[0] - 0.075 - random() * 0.055, Math.max(0.03, Math.min(0.97, split[1] + sign * (0.08 + random() * 0.13)))];
      channels.push({ points: fracture(end, split, random, 0.055, 3), width: 0.48 });
    }
  }
  return channels;
}

export function TransferLightning({ side, live, fraction }: { side: "left" | "right"; live: boolean; fraction: number | null }) {
  const track = useRef<HTMLCanvasElement>(null);
  const fill = useRef<HTMLCanvasElement>(null);
  const fractionRef = useRef(fraction);
  useEffect(() => { fractionRef.current = fraction; }, [fraction]);

  useEffect(() => {
    const trackCanvas = track.current;
    const fillCanvas = fill.current;
    const dim = trackCanvas?.getContext("2d");
    const lit = fillCanvas?.getContext("2d");
    if (!trackCanvas || !fillCanvas || !dim || !lit) return;

    const seed = side === "left" ? 521 : 817;
    const shapePeriod = side === "left" ? 520 : 610;
    const pulsePeriod = side === "left" ? 1470 : 1830;
    const phase = side === "left" ? 340 : 930;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    let frame = 0;
    let startTime: number | undefined;
    let lastPaint = -Infinity;
    let stage = 0;
    let bolt = makeBolt(seed);
    let following = makeBolt(seed + 1);

    function draw(elapsed: number) {
      if (!dim || !lit || !width || !height) return;
      const time = live ? elapsed + phase : 0;
      const cycle = Math.floor(time / shapePeriod);
      if (cycle !== stage) {
        bolt = cycle === stage + 1 ? following : makeBolt(seed + cycle);
        following = makeBolt(seed + cycle + 1);
        stage = cycle;
      }
      const t = time % shapePeriod / shapePeriod;
      const mix = t * t * (3 - 2 * t);
      const paths = bolt.map(({ points, width: weight }, channel) => {
        const path = new Path2D();
        points.forEach(([x, y], index) => {
          const [nextX, nextY] = following[channel].points[index];
          const px = (x + (nextX - x) * mix) * width;
          const py = (y + (nextY - y) * mix) * height;
          if (index === 0) path.moveTo(px, py);
          else path.lineTo(px, py);
        });
        return { path, weight };
      });
      const stroke = (context: CanvasRenderingContext2D, color: string | CanvasGradient, scale: number) => {
        context.strokeStyle = color;
        for (const { path, weight } of paths) {
          context.lineWidth = weight * scale;
          context.stroke(path);
        }
      };

      dim.clearRect(0, 0, width, height);
      stroke(dim, "rgba(128, 13, 11, 0.40)", 0.85);
      lit.clearRect(0, 0, width, height);
      stroke(lit, "rgba(244, 10, 8, 0.10)", 5.5);
      stroke(lit, "rgba(244, 10, 8, 0.24)", 2.5);
      stroke(lit, live ? "#bd1811" : "#e3281e", 1);
      if (!live) return;

      const extent = fractionRef.current ?? 1;
      const sweep = time % pulsePeriod / pulsePeriod;
      const tail = Math.max(0.045, extent * 0.22);
      const head = -0.045 + (extent + tail + 0.09) * sweep;
      const start = (head - tail) * width;
      const end = (head + 0.028) * width;
      const halo = lit.createLinearGradient(start, 0, end, 0);
      halo.addColorStop(0, "transparent");
      halo.addColorStop(0.50, "rgba(255, 32, 14, 0.10)");
      halo.addColorStop(0.83, "rgba(255, 35, 15, 0.45)");
      halo.addColorStop(1, "transparent");
      stroke(lit, halo, 6.5);

      const core = lit.createLinearGradient(start, 0, end, 0);
      core.addColorStop(0, "transparent");
      core.addColorStop(0.36, "rgba(255, 38, 28, 0.37)");
      core.addColorStop(0.63, "#ff3624");
      core.addColorStop(0.83, "#ff9389");
      core.addColorStop(0.91, "#ff503c");
      core.addColorStop(1, "transparent");
      stroke(lit, core, 1.25);
    }

    function resize() {
      if (!trackCanvas || !fillCanvas || !dim || !lit) return;
      const bounds = trackCanvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      for (const canvas of [trackCanvas, fillCanvas]) {
        canvas.width = Math.max(1, Math.round(width * pixelRatio));
        canvas.height = Math.max(1, Math.round(height * pixelRatio));
      }
      for (const context of [dim, lit]) {
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        context.lineCap = "round";
        context.lineJoin = "round";
      }
      draw(startTime === undefined ? 0 : performance.now() - startTime);
    }

    function animate(now: number) {
      startTime ??= now;
      if (now - lastPaint >= 20) {
        draw(now - startTime);
        lastPaint = now;
      }
      frame = requestAnimationFrame(animate);
    }

    const observer = new ResizeObserver(resize);
    observer.observe(trackCanvas);
    resize();
    if (live) frame = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [live, side]);

  return (
    <div className={`transfer-branch transfer-branch--${side}`} data-live={live}>
      <canvas className="transfer-branch__track" ref={track} />
      <div className="transfer-branch__fill">
        <canvas className="transfer-branch__bolt" ref={fill} />
      </div>
    </div>
  );
}