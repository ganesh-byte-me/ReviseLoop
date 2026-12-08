import { useEffect, useRef } from 'react';

const palettes = [
  [275, 318, 28],
  [197, 159, 51],
  [340, 17, 46],
  [225, 266, 187],
  [32, 54, 326],
];

const regularLaunches = [
  { start: .35, x: .38, y: .37, delay: 0, flight: 650, size: .91, palette: 0 },
  { start: .66, x: .64, y: .44, delay: 160, flight: 690, size: .82, palette: 1 },
  { start: .24, x: .17, y: .48, delay: 310, flight: 620, size: .72, palette: 2 },
  { start: .77, x: .83, y: .32, delay: 420, flight: 610, size: .76, palette: 3 },
];

const mastered = [
  { start: .48, x: .50, y: .28, delay: 0, flight: 660, size: 1.18, palette: 0 },
  { start: .25, x: .23, y: .43, delay: 120, flight: 720, size: 1, palette: 1 },
  { start: .78, x: .77, y: .40, delay: 220, flight: 740, size: 1.05, palette: 2 },
  { start: .35, x: .32, y: .24, delay: 510, flight: 730, size: .88, palette: 3 },
  { start: .68, x: .67, y: .28, delay: 560, flight: 700, size: .94, palette: 4 },
  { start: .23, x: .12, y: .29, delay: 410, flight: 680, size: .78, palette: 2 },
  { start: .76, x: .88, y: .24, delay: 490, flight: 720, size: .80, palette: 1 },
  { start: .43, x: .38, y: .55, delay: 590, flight: 610, size: .84, palette: 4 },
  { start: .58, x: .58, y: .48, delay: 705, flight: 620, size: .86, palette: 3 },
  { start: .82, x: .79, y: .57, delay: 790, flight: 615, size: .79, palette: 0 },
];

const regular = [
  ...regularLaunches,
  ...mastered.slice(4).map(rocket => ({ ...rocket, delay: Math.round(rocket.delay * .72), size: rocket.size * .83 })),
];

type Rocket = (typeof mastered)[number];
type Point = { x: number; y: number };

export const celebrationDuration = (big: boolean) => big ? 2980 : 2800;

function rocketAt(rocket: Rocket, progress: number, width: number, height: number): Point {
  const lift = 1 - (1 - progress) * (1 - progress * .48);
  return {
    x: width * (rocket.start + (rocket.x - rocket.start) * progress ** 2),
    y: height * (1 - (1 - rocket.y) * lift),
  };
}

function trail(ctx: CanvasRenderingContext2D, start: Point, end: Point, color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
}

function paintLaunch(ctx: CanvasRenderingContext2D, rocket: Rocket, time: number, width: number, height: number) {
  const head = rocketAt(rocket, time / rocket.flight, width, height);
  const hues = palettes[rocket.palette];
  for (let i = 14; i >= 0; i--) {
    const tailTime = time - i * 11;
    if (tailTime <= 0) continue;
    const tip = rocketAt(rocket, tailTime / rocket.flight, width, height);
    const tail = rocketAt(rocket, Math.max(0, tailTime - 13) / rocket.flight, width, height);
    const strength = 1 - i / 15;
    const hue = hues[i % hues.length];
    trail(ctx, tail, tip, `hsla(${hue}, 100%, 52%, ${strength * .22})`, 10 * strength + 2);
    trail(ctx, tail, tip, `hsla(${hue}, 94%, 55%, ${strength * .9})`, 3.2 * strength + 1);
    const drift = Math.sin(i * 9.7) * i * 1.7;
    trail(ctx, { x: tail.x + drift, y: tail.y + i }, { x: tip.x + drift * .8, y: tip.y + i },
      `hsla(${hue}, 98%, 54%, ${strength * .85})`, 1.8);
  }
  trail(ctx, rocketAt(rocket, Math.max(0, time - 14) / rocket.flight, width, height), head, '#fff8dc', 2);
}

function particleAt(origin: Point, vx: number, vy: number, age: number): Point {
  const distance = (1 - Math.exp(-age * 1.55)) / 1.55;
  return { x: origin.x + vx * distance, y: origin.y + vy * distance + 30 * age * age };
}

function paintBurst(ctx: CanvasRenderingContext2D, rocket: Rocket, age: number, width: number, height: number, count: number) {
  const center = { x: rocket.x * width, y: rocket.y * height };
  const scale = Math.min(1.36, Math.max(.64, Math.min(width, height) / 650)) * rocket.size;
  const hues = palettes[rocket.palette];

  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + rocket.palette;
    const speed = (145 + (i * 29 % 105) + (i % 4 === 0 ? 108 : 22)) * scale;
    const life = 1.18 + (i * 13 % 22) / 55;
    if (age >= life) continue;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const head = particleAt(center, vx, vy, age);
    const tail = particleAt(center, vx, vy, Math.max(0, age - (.14 + i % 6 * .028)));
    const fade = (1 - age / life) ** .8;
    const hue = hues[i % hues.length];
    const flicker = .81 + .19 * Math.sin(age * 24 + i * 8);
    trail(ctx, tail, head, `hsla(${hue}, 100%, 53%, ${fade * .22})`, 7 * scale);
    trail(ctx, tail, head, `hsla(${hue}, 96%, 47%, ${fade * .92})`, (i % 4 === 0 ? 2.8 : 1.7) * scale);
    const spark = particleAt(center, vx, vy, Math.max(0, age - .027));
    trail(ctx, spark, head, `hsla(${hue}, 100%, 78%, ${fade * flicker})`, 2.4 * scale);
    if (age > .14 && i % 2 === 0) {
      const ember = particleAt(center, vx, vy, age - .12);
      const offset = Math.sin(i * 11) * 9 * age;
      trail(ctx, { x: ember.x + offset, y: ember.y - offset }, { x: ember.x + offset + 1, y: ember.y - offset + 1 },
        `hsla(${hue}, 94%, 56%, ${fade * flicker * .8})`, 1.6 * scale);
    }
  }
}

export function Celebration({ big }: { big: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;

    const rockets = big ? mastered : regular;
    const duration = celebrationDuration(big);
    let width = 0;
    let height = 0;
    const sizeCanvas = () => {
      width = element.clientWidth;
      height = element.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineCap = 'round';
    };

    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);
    const start = performance.now();
    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      const elapsed = now - start;
      if (elapsed >= duration) return;
      const particleCount = width < 600 ? (big ? 42 : 36) : (big ? 58 : 48);
      for (const rocket of rockets) {
        const time = elapsed - rocket.delay;
        if (time < 0) continue;
        if (time < rocket.flight) paintLaunch(ctx, rocket, time, width, height);
        else paintBurst(ctx, rocket, (time - rocket.flight) / 1000, width, height, particleCount);
      }
      frame = requestAnimationFrame(draw);
    };
    let frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', sizeCanvas);
    };
  }, [big]);

  return <canvas ref={canvas} className="fireworks" aria-hidden="true" />;
}
