import { useEffect, useRef } from "react";

type Point = [number, number];
type Strike = { streams: Point[][]; branches: Point[][] };
type Forms = { left: Strike[]; right: Strike[] };
type Group = { x: number; length: number; tip: number };

const RESTRIKE = 0.04;

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function displaced(random: () => number, from: Point, to: Point, depth: number, roughness: number): Point[] {
  let points: Point[] = [from, to];
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  let amount = span * roughness;
  for (let level = 0; level < depth; level++) {
    const next: Point[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1];
      const end = points[i];
      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const length = Math.hypot(dx, dy) || 1;
      let offset = (random() * 2 - 1) * amount;
      if (random() < 0.2) offset *= 1.6;
      next.push(
        [(start[0] + end[0]) / 2 - (dy / length) * offset, (start[1] + end[1]) / 2 + (dx / length) * offset],
        end,
      );
    }
    points = next;
    amount *= 0.52;
  }
  return points;
}

const at = (points: Point[], u: number) => points[Math.min(points.length - 1, Math.max(0, Math.round(u * (points.length - 1))))];

function buildStrike(seed: number, length: number): Strike {
  const random = seededRandom(seed);
  const half = length / 2;
  const main = displaced(random, [0, -half], [0, half], 5, 0.3);
  const bend = (random() - 0.5) * 0.06 * length;
  const kink = length * (0.018 + random() * 0.026);
  const phase = random() * 6.283;
  for (let i = 1; i < main.length - 1; i++) {
    const u = i / (main.length - 1);
    main[i][0] += (bend + kink * Math.sin(u * Math.PI * 4 + phase)) * Math.sin(Math.PI * u);
  }

  const streams: Point[][] = [main];
  const twins = random() < 0.3 ? 2 : 1;
  for (let k = 0; k < twins; k++) {
    const from = at(main, 0.03 + random() * 0.24);
    const to = at(main, 0.76 + random() * 0.24);
    streams.push(displaced(random, from, to, 4, 0.34));
  }

  const branches: Point[][] = [];
  const count = 2 + Math.floor(random() * 2);
  for (let k = 0; k < count; k++) {
    const from = at(main, 0.14 + random() * 0.68);
    const side = random() < 0.5 ? -1 : 1;
    const branchLength = length * (0.045 + random() * 0.075);
    const to: Point = [from[0] + side * branchLength * (0.7 + 0.3 * random()), from[1] + branchLength * (0.2 + 0.5 * random())];
    const fork = displaced(random, from, to, 3, 0.34);
    branches.push(fork);
    if (random() < 0.6) {
      const mid = at(fork, 0.3 + random() * 0.35);
      const sub = branchLength * (0.35 + random() * 0.25);
      branches.push(displaced(random, mid, [mid[0] - side * sub * 0.8, mid[1] + sub * 0.5], 2, 0.36));
    }
  }
  return { streams, branches };
}

export function TransferSpark({ live, progress = null, speed = null, completed = false }: { live: boolean; progress?: number | null; speed?: number | null; completed?: boolean }) {
  const host = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef(live);
  const progressRef = useRef<number | null>(progress);
  const speedRef = useRef<number | null>(speed);
  const completedRef = useRef(completed);
  useEffect(() => { liveRef.current = live; }, [live]);
  useEffect(() => { progressRef.current = progress; }, [progress]);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { completedRef.current = completed; }, [completed]);

  useEffect(() => {
    const canvas = host.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const bloom = document.createElement("canvas");
    const bctx = bloom.getContext("2d");
    if (!bctx) return;
    const BLOOM_SCALE = 4;

    let width = 0;
    let height = 0;
    let ratio = 1;
    let gap = 0;
    let markHalf = 0;
    let frame = 0;
    let startTime: number | undefined;
    let lastBorn = -Infinity;
    let nextGap = 0.08;
    let sequence = 1;
    let strikes: { born: number; life: number; forms: Forms; phase: number }[] = [];
    let stillForms: Forms | null = null;
    let reach = progressRef.current == null ? 0.35 : Math.min(1, Math.max(0, progressRef.current));
    let speedFactor = 0.5;
    let burstStart: number | null = null;
    let burstTriggered = false;

    function burstActive(time: number): boolean {
      if (burstStart == null) return false;
      return time - burstStart < 1.0;
    }

    function groups(time: number): Group[] {
      const cx = width / 2;
      const inner = Math.max(10, Math.min(gap, cx - 6));
      const full = cx - inner;

      const target = progressRef.current;
      const desired = target == null
        ? (liveRef.current ? 0.22 + 0.08 * Math.sin(time * 1.7) : 0.35)
        : Math.min(1, Math.max(0, target));
      reach += (desired - reach) * 0.16;
      if (reach < 0.005) reach = 0.005;
      if (completedRef.current || (target != null && target >= 0.999)) {
        reach += (1 - reach) * 0.3;
      }

      const speedTarget = speedRef.current ?? 0;
      const desiredSpeedFactor = speedTarget <= 0
        ? (liveRef.current ? 0.45 : 0.35)
        : Math.min(2.2, Math.max(0.4, speedTarget / 800000));
      speedFactor += (desiredSpeedFactor - speedFactor) * 0.12;

      // Keep a short spark at the edges at 0%, so the art is never empty at the
      // start of a download. The floor drops out as the real length grows.
      const minimum = Math.max(6, height * 0.16);
      const leftLength = full * reach;
      const rightLength = full * reach;
      const leftDrawn = Math.max(leftLength, minimum);
      const rightDrawn = Math.max(rightLength, minimum);
      return [
        { x: leftDrawn / 2, length: leftDrawn, tip: Math.max(leftLength, leftDrawn) },
        { x: width - rightDrawn / 2, length: rightDrawn, tip: Math.min(width - rightLength, width - rightDrawn) },
      ].filter((group) => group.length > 0.5);
    }

    function buildForms(seedBase: number, count: number, spans: Group[]): Forms {
      const forms: Forms = { left: [], right: [] };
      for (let i = 0; i < count; i++) {
        if (spans[0]) forms.left.push(buildStrike(seedBase + i * 97, spans[0].length));
        if (spans[1]) forms.right.push(buildStrike(seedBase + i * 97 + 37, spans[1].length));
      }
      return forms;
    }

    function paint(time: number) {
      if (!ctx || !bctx || !width || !height) return;
      const p = progressRef.current;
      if ((p != null && p >= 0.999) || completedRef.current) {
        if (!burstTriggered) {
          burstTriggered = true;
          burstStart = time;
          if (!frame) frame = requestAnimationFrame(animate);
        }
      } else if (p != null && p < 0.9) {
        burstTriggered = false;
        burstStart = null;
      }

      const running = liveRef.current || burstActive(time);
      const spans = groups(time);
      const cy = height / 2;
      const cx = width / 2;
      const sides = spans.length;

      if (!running && !burstActive(time)) {
        if (!stillForms) stillForms = buildForms(4242, 1, spans);
        strikes = [{ born: 0, life: 1e9, forms: stillForms, phase: 2.3 }];
        lastBorn = -Infinity;
      } else if (!strikes.length || time - lastBorn > nextGap) {
        const random = seededRandom(sequence * 7919 + 13);
        const seedBase = sequence++ * 1013;
        const life = 0.2 + random() * 0.14;
        // One form for each restrike through the life of the strike, so a bolt
        // stays visible the whole time instead of only for the first frame.
        const count = Math.min(8, 1 + Math.ceil(life / RESTRIKE));
        strikes.push({ born: time, life, forms: buildForms(seedBase, count, spans), phase: random() * 10 });
        // Two bolts at a time on each side, so a new one is always there to take
        // over from the old one. More than that adds up into a white blob.
        while (strikes.length > 2) strikes.shift();
        nextGap = (0.07 + random() * 0.05) / Math.max(0.5, speedFactor);
        lastBorn = time;
      }

      const active: { group: Group; set: Strike; alpha: number }[] = [];
      let energy = 0;
      for (let i = strikes.length - 1; i >= 0; i--) {
        const strike = strikes[i];
        const age = time - strike.born;
        if (running && age > strike.life) { strikes.splice(i, 1); continue; }
        const formCount = Math.min(strike.forms.left.length, strike.forms.right.length);
        const index = Math.max(0, Math.min(formCount - 1, Math.floor(age / RESTRIKE)));
        const fade = running
          ? Math.max(0, Math.min(1, age / 0.02)) * Math.max(0, Math.min(1, (strike.life - age) / 0.12))
          : 0.5;
        let alpha = fade * (0.82 + 0.18 * Math.sin(time * 37 + strike.phase));
        if (running) {
          alpha *= (0.7 + 0.22 * speedFactor) * (0.7 + 0.3 * reach) * (0.45 + 0.55 * Math.min(1, reach * 6));
          if (burstActive(time)) {
            const bp = (time - (burstStart ?? time)) / 1.0;
            alpha *= 1 + 1.4 * (1 - bp);
          }
        }
        if (alpha <= 0.002) continue;
        const level = Math.max(0, Math.min(1, alpha));
        if (spans[0] && strike.forms.left[index]) {
          active.push({ group: spans[0], set: strike.forms.left[index], alpha: level });
          energy += alpha;
        }
        if (spans[1] && strike.forms.right[index]) {
          active.push({ group: spans[1], set: strike.forms.right[index], alpha: level });
          energy += alpha;
        }
      }

      const e = Math.min(1, energy / Math.max(1, sides * 0.5));
      let glow = running ? e * (0.84 + 0.16 * Math.sin(time * 9)) : 0.42;
      glow *= (0.7 + 0.5 * speedFactor) * (0.6 + 0.4 * reach);
      if (burstActive(time)) {
        const bp = (time - (burstStart ?? time)) / 1.0;
        glow *= 1 + 1.2 * (1 - bp);
      }

      // The canvas holds `width * ratio` device pixels: clear all of them, or the
      // glow of the last frame stays behind on high-DPI (150 %/200 %) screens.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

      // Faint track from the spark head to the logo edge. It runs all the way to
      // the logo, and it stops where the spark has already filled, so a filled
      // part never shows a second line under it.
      const trackAlpha = running ? 0.1 + 0.05 * Math.sin(time * 1.1) : 0.06;
      const logoEdge = Math.max(2, markHalf - 2);
      const leftEdge = Math.max(4, cx - logoEdge);
      const rightEdge = Math.min(width - 4, cx + logoEdge);
      const leftTip = spans[0]?.tip ?? 0;
      const rightTip = spans[1]?.tip ?? width;
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      const trackStroke = (from: number, to: number) => {
        const span = to - from;
        if (Math.abs(span) <= 1) return;
        const fade = Math.min(1, Math.max(0.02, (height * 0.24) / Math.abs(span)));
        const halo = ctx.createLinearGradient(from, 0, to, 0);
        const core = ctx.createLinearGradient(from, 0, to, 0);
        halo.addColorStop(0, "rgba(209, 1, 1, 0)");
        halo.addColorStop(fade, `rgba(209, 1, 1, ${trackAlpha * 0.4})`);
        halo.addColorStop(1, `rgba(209, 1, 1, ${trackAlpha * 0.4})`);
        core.addColorStop(0, "rgba(255, 200, 190, 0)");
        core.addColorStop(fade, `rgba(255, 200, 190, ${trackAlpha})`);
        core.addColorStop(1, `rgba(255, 200, 190, ${trackAlpha})`);
        ctx.strokeStyle = halo;
        ctx.lineWidth = Math.max(6, height * 0.12);
        ctx.beginPath();
        ctx.moveTo(from, cy);
        ctx.lineTo(to, cy);
        ctx.stroke();
        ctx.strokeStyle = core;
        ctx.lineWidth = Math.max(1.2, height * 0.02);
        ctx.beginPath();
        ctx.moveTo(from, cy);
        ctx.lineTo(to, cy);
        ctx.stroke();
      };
      if (reach < 0.995) {
        trackStroke(Math.min(leftTip, leftEdge), leftEdge);
        trackStroke(Math.max(rightTip, rightEdge), rightEdge);
      }

      ctx.globalCompositeOperation = "lighter";
      for (const group of spans) {
        const radius = Math.max(group.length * 0.45, height * 0.32);
        const cloud = ctx.createRadialGradient(group.x, cy, 0, group.x, cy, radius);
        cloud.addColorStop(0, `rgba(220, 30, 20, ${0.16 * glow})`);
        cloud.addColorStop(0.2, `rgba(180, 10, 8, ${0.09 * glow})`);
        cloud.addColorStop(0.46, `rgba(120, 5, 4, ${0.045 * glow})`);
        cloud.addColorStop(0.74, `rgba(60, 2, 2, ${0.018 * glow})`);
        cloud.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = cloud;
        ctx.fillRect(0, 0, width, height);
      }

      // completion burst flash at center
      if (burstActive(time)) {
        const bp = (time - (burstStart ?? time)) / 1.0;
        const radius = (Math.max(width, height) * 0.6) * (0.2 + 0.8 * bp);
        const a = (1 - bp) * (1 - bp);
        const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        flash.addColorStop(0, `rgba(255, 220, 200, ${0.7 * a})`);
        flash.addColorStop(0.25, `rgba(255, 80, 60, ${0.45 * a})`);
        flash.addColorStop(0.55, `rgba(209, 1, 1, ${0.2 * a})`);
        flash.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = flash;
        ctx.fillRect(0, 0, width, height);
      }

      const turn = (target: CanvasRenderingContext2D, base: number, group: Group) => {
        target.setTransform(base, 0, 0, base, 0, 0);
        target.translate(group.x, cy);
        target.rotate(Math.PI / 2);
        target.lineCap = "round";
        target.lineJoin = "round";
      };
      const stroke = (target: CanvasRenderingContext2D, points: Point[], lineWidth: number, color: string, alpha: number) => {
        target.beginPath();
        points.forEach(([x, y], index) => (index === 0 ? target.moveTo(x, y) : target.lineTo(x, y)));
        target.strokeStyle = color;
        target.globalAlpha = alpha;
        target.lineWidth = lineWidth;
        target.stroke();
      };

      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, bloom.width, bloom.height);
      bctx.scale(1 / BLOOM_SCALE, 1 / BLOOM_SCALE);
      bctx.globalCompositeOperation = "lighter";
      for (const { group, set, alpha } of active) {
        const length = group.length;
        turn(bctx, 1 / BLOOM_SCALE, group);
        for (const points of set.streams) {
          stroke(bctx, points, length * 0.16, "#b00000", 0.18 * alpha);
          stroke(bctx, points, length * 0.09, "#d10101", 0.26 * alpha);
          stroke(bctx, points, length * 0.045, "#ff3a2a", 0.36 * alpha);
          stroke(bctx, points, length * 0.022, "#ff6a5a", 0.5 * alpha);
        }
        for (const points of set.branches) {
          stroke(bctx, points, length * 0.06, "#ff3a2a", 0.3 * alpha);
          stroke(bctx, points, length * 0.028, "#ff7a6a", 0.4 * alpha);
        }
      }
      bctx.globalAlpha = 1;

      ctx.globalCompositeOperation = "lighter";
      for (const alpha of [0.3, 0.25, 0.2]) {
        ctx.globalAlpha = alpha;
        ctx.drawImage(bloom, 0, 0, width, height);
      }
      ctx.globalAlpha = 1;

      ctx.globalCompositeOperation = "lighter";
      for (const { group, set, alpha } of active) {
        const length = group.length;
        turn(ctx, ratio, group);
        for (const points of set.branches) {
          stroke(ctx, points, Math.max(1, length * 0.006), "rgba(255, 96, 62, 1)", 0.8 * alpha);
          stroke(ctx, points, Math.max(0.6, length * 0.003), "rgba(255, 214, 200, 1)", 0.6 * alpha);
        }
        for (const points of set.streams) {
          stroke(ctx, points, Math.max(2, length * 0.014), "rgba(209, 1, 1, 1)", 0.92 * alpha);
          stroke(ctx, points, Math.max(1.1, length * 0.006), "rgba(255, 236, 226, 1)", 0.95 * alpha);
        }
      }

      for (const { group, alpha } of active) {
        const length = group.length;
        const ex = group.tip;
        let strength = glow * Math.max(0, Math.min(1, alpha * 1.2));
        if (burstActive(time)) {
          const bp = (time - (burstStart ?? time)) / 1.0;
          strength *= 1 + 0.8 * (1 - bp);
        }
        const node = ctx.createRadialGradient(ex, cy, 0, ex, cy, length * 0.08);
        node.addColorStop(0, `rgba(255, 248, 244, ${0.95 * strength})`);
        node.addColorStop(0.18, `rgba(255, 104, 68, ${0.55 * strength})`);
        node.addColorStop(0.45, `rgba(209, 1, 1, ${0.16 * strength})`);
        node.addColorStop(0.75, `rgba(160, 0, 0, ${0.05 * strength})`);
        node.addColorStop(1, "rgba(160, 0, 0, 0)");
        ctx.fillStyle = node;
        ctx.beginPath();
        ctx.arc(ex, cy, length * 0.08, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }

    function resize() {
      if (!canvas || !ctx) return;
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      bloom.width = Math.max(1, Math.ceil(width / BLOOM_SCALE));
      bloom.height = Math.max(1, Math.ceil(height / BLOOM_SCALE));
      const mark = canvas.parentElement?.querySelector<HTMLElement>(".transfer-art__mark");
      const markWidth = mark?.getBoundingClientRect().width ?? 0;
      markHalf = (markWidth || height * 0.7) / 2;
      gap = markHalf + 20;
      stillForms = null;
      strikes = [];
      lastBorn = -Infinity;
      paint(0);
    }

    function animate(now: number) {
      startTime ??= now;
      const time = (now - startTime) / 1000;
      paint(time);
      const burst = burstActive(time);
      if (liveRef.current || burst) frame = requestAnimationFrame(animate);
      else frame = 0;
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    if (live || completed) frame = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [live]);

  return <canvas className="transfer-arc" ref={host} aria-hidden="true" />;
}