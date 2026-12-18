import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef } from "react";
import { useUiStore } from "@/lib/ui-store";

const SVG_NS = "http://www.w3.org/2000/svg";
const DRAGON_PARTS = 39;
const IDLE_MS = 1000;
const SIZE_OPTIONS = [
  { label: "½", value: 0.5 },
  { label: "⅓", value: 1 / 3 },
  { label: "x1", value: 1 },
] as const;
const ALL_TRICKS = [
  "wander",
  "circle",
  "zigzag",
  "grow",
  "shrink",
  "spin",
  "glide",
] as const;

type Trick = (typeof ALL_TRICKS)[number];
type PetPart = {
  use: SVGUseElement;
  x: number;
  y: number;
  tx: number;
  ty: number;
  ta: number;
  ts: number;
};

function playBox(width: number, height: number) {
  return {
    minX: -width * 0.675,
    maxX: width + width * 0.675,
    minY: -height * 0.3,
    maxY: height + height * 0.9,
  };
}

function rand(min: number, max: number) {
  return min + Math.random() * Math.max(0.0001, max - min);
}

function createDragonController() {
  const parts: PetPart[] = [];
  const point = { x: 0, y: 0 };
  const head = { x: 0, y: 0 };
  const headTarget = { x: 0, y: 0 };
  const partMul = Array.from({ length: DRAGON_PARTS }, () => 1);
  const circle = { cx: 0, cy: 0, r: 80, angle: 0, speed: 0.03 };
  const zig = { vx: 3, vy: 1, t: 0, amp: 24 };
  const spin = { cx: 0, cy: 0, r: 40, angle: 0, speed: 0.08 };
  const glide = { cx: 0, cy: 0, ax: 120, ay: 50, t: 0, speed: 0.02 };
  const gate = {
    x: 0,
    y: 0,
    dx: 1,
    dy: 0,
    from: 1,
    to: 1,
    armed: false,
  };

  let host: SVGSVGElement | null = null;
  let isHome = false;
  let pixelOpen = false;
  let width = 1;
  let height = 1;
  let rect = {
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
  };
  let rectDirty = true;
  let raf = 0;
  let mouseFollow = false;
  let rad = 0;
  let frm = Math.random();
  let trick: Trick = "wander";
  let trickUntil = 0;
  let growPhase: "goto" | "pass" = "goto";
  let lastMove = 0;
  let wasFollowing = false;
  let inView = true;
  let frameNo = 0;
  let perfLevel = 0;
  let lastFrame = 0;
  let mountedAt = 0;
  let ema = 16.7;
  let refresh = Number.POSITIVE_INFINITY;
  let winMin = Number.POSITIVE_INFINITY;
  let winCount = 0;
  let slowFrames = 0;
  let levelSince = 0;
  let probation = 8000;
  let trial = false;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  for (let i = 0; i < DRAGON_PARTS; i++) {
    const use = document.createElementNS(SVG_NS, "use");
    const symbol =
      i === 0 ? "Cabeza" : i === 7 || i === 13 ? "Aletas" : "Espina";
    use.setAttribute("href", `/dragon.svg#${symbol}`);
    parts.push({
      use,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      ta: 0,
      ts: 1,
    });
  }

  const resizeObserver = new ResizeObserver((entries) => {
    if (!host) return;
    const box = entries[entries.length - 1].contentRect;
    width = Math.max(1, box.width);
    height = Math.max(1, box.height);
    host.setAttribute("viewBox", `0 0 ${width} ${height}`);
    rectDirty = true;
  });

  const viewObserver = new IntersectionObserver(
    (entries) => {
      inView = entries[entries.length - 1].isIntersecting;
      if (inView) {
        rectDirty = true;
        start();
      }
    },
    { rootMargin: "80px" },
  );

  function measure() {
    if (!host) return;
    rect = host.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    host.setAttribute("viewBox", `0 0 ${width} ${height}`);
    rectDirty = false;
  }

  function pickTrick() {
    const box = playBox(width, height);
    const choices: readonly Trick[] = reduceMotion.matches
      ? ["wander"]
      : ALL_TRICKS;
    trick = choices[Math.floor(Math.random() * choices.length)];
    trickUntil = performance.now() + 2600 + Math.random() * 3400;
    const state = useUiStore.getState();
    const maxMul = isHome ? 2.2 : state.dragonSize >= 1 ? 1.35 : 1.7;
    const minMul = isHome ? 0.5 : 0.7;

    if (trick === "circle") {
      circle.cx = rand(box.minX, box.maxX);
      circle.cy = rand(box.minY, box.maxY);
      circle.r = Math.min(width, height) * (0.22 + Math.random() * 0.38);
      circle.angle = Math.random() * Math.PI * 2;
      circle.speed =
        (Math.random() < 0.5 ? -1 : 1) * (0.018 + Math.random() * 0.028);
    } else if (trick === "spin") {
      spin.cx = point.x;
      spin.cy = point.y;
      spin.r = Math.min(width, height) * (0.05 + Math.random() * 0.08);
      spin.angle = Math.random() * Math.PI * 2;
      spin.speed =
        (Math.random() < 0.5 ? -1 : 1) * (0.06 + Math.random() * 0.05);
    } else if (trick === "glide") {
      glide.cx = rand(width * 0.15, width * 0.85);
      glide.cy = rand(height * 0.15, height * 0.85);
      glide.ax = width * (0.42 + Math.random() * 0.33);
      glide.ay = height * (0.18 + Math.random() * 0.24);
      glide.t = Math.random() * Math.PI * 2;
      glide.speed =
        (Math.random() < 0.5 ? -1 : 1) * (0.014 + Math.random() * 0.018);
    } else if (trick === "zigzag") {
      zig.vx = (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 3.4);
      zig.vy = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 2);
      zig.amp = 16 + Math.random() * 32;
      zig.t = 0;
    } else if (trick === "wander") {
      headTarget.x = rand(box.minX, box.maxX);
      headTarget.y = rand(box.minY, box.maxY);
    } else {
      growPhase = "goto";
      gate.armed = false;
      gate.from = Math.max(minMul, Math.min(maxMul, partMul[0] || 1));
      gate.to =
        trick === "grow"
          ? Math.min(maxMul, gate.from + 0.4 + Math.random() * 0.5)
          : Math.max(minMul, gate.from - (0.35 + Math.random() * 0.4));
      headTarget.x = rand(width * -0.1, width * 1.1);
      headTarget.y = rand(height * -0.05, height * 1.1);
    }
  }

  function applyGate() {
    if (!gate.armed) return;
    for (let i = 0; i < DRAGON_PARTS; i++) {
      const px = i === 0 ? head.x : parts[i].x;
      const py = i === 0 ? head.y : parts[i].y;
      const past = (px - gate.x) * gate.dx + (py - gate.y) * gate.dy;
      const t = Math.max(0, Math.min(1, (past + 14) / 40));
      const desired = gate.from + (gate.to - gate.from) * t;
      partMul[i] += (desired - partMul[i]) * 0.14;
    }
  }

  function updateTricks() {
    const box = playBox(width, height);
    const now = performance.now();
    const needsPass = trick === "grow" || trick === "shrink";

    if (!trickUntil) {
      pickTrick();
    } else if (
      now > trickUntil &&
      (!needsPass || growPhase === "pass" || now > trickUntil + 2500)
    ) {
      pickTrick();
    }

    if (trick === "circle") {
      circle.angle += circle.speed;
      point.x = circle.cx + Math.cos(circle.angle) * circle.r;
      point.y = circle.cy + Math.sin(circle.angle) * circle.r;
    } else if (trick === "spin") {
      spin.angle += spin.speed;
      point.x = spin.cx + Math.cos(spin.angle) * spin.r;
      point.y = spin.cy + Math.sin(spin.angle) * spin.r;
    } else if (trick === "glide") {
      glide.t += glide.speed;
      point.x = glide.cx + Math.sin(glide.t) * glide.ax;
      point.y = glide.cy + Math.sin(glide.t) * Math.cos(glide.t) * glide.ay;
    } else if (trick === "zigzag") {
      zig.t += 0.18;
      point.x += zig.vx;
      point.y += zig.vy + Math.sin(zig.t) * zig.amp * 0.16;
      if (point.x < box.minX || point.x > box.maxX) zig.vx *= -1;
      if (point.y < box.minY || point.y > box.maxY) zig.vy *= -1;
    } else if (trick === "wander") {
      const ease = reduceMotion.matches ? 0.015 : 0.03;
      point.x += (headTarget.x - point.x) * ease;
      point.y += (headTarget.y - point.y) * ease;
      if (Math.hypot(headTarget.x - point.x, headTarget.y - point.y) < 22) {
        headTarget.x = rand(box.minX, box.maxX);
        headTarget.y = rand(box.minY, box.maxY);
      }
    } else {
      point.x += (headTarget.x - point.x) * 0.05;
      point.y += (headTarget.y - point.y) * 0.05;
      if (
        growPhase === "goto" &&
        Math.hypot(headTarget.x - head.x, headTarget.y - head.y) < 16
      ) {
        growPhase = "pass";
        gate.armed = true;
        gate.x = head.x;
        gate.y = head.y;
        const heading = Math.atan2(point.y - head.y, point.x - head.x);
        gate.dx = Math.cos(heading);
        gate.dy = Math.sin(heading);
        const dist = Math.min(width, height) * (0.16 + Math.random() * 0.22);
        headTarget.x = gate.x + gate.dx * dist;
        headTarget.y = gate.y + gate.dy * dist;
        trickUntil = now + 1800 + Math.random() * 1000;
      }
    }
    applyGate();
  }

  function renderParts() {
    for (let i = 0; i < DRAGON_PARTS; i++) {
      const part = parts[i];
      part.use.setAttribute(
        "transform",
        `translate(${part.tx},${part.ty}) rotate(${(180 / Math.PI) * part.ta}) scale(${part.ts})`,
      );
    }
  }

  function watchPerformance(now: number) {
    const dt = now - lastFrame;
    lastFrame = now;
    if (dt < 3 || dt > 250 || now - mountedAt < 1000) return;

    winMin = Math.min(winMin, dt);
    if (++winCount >= 120) {
      refresh = Math.min(refresh, winMin);
      winMin = Number.POSITIVE_INFINITY;
      winCount = 0;
    }
    ema += (dt - ema) * 0.1;

    if (perfLevel === 0) {
      slowFrames = ema > Math.max(24, refresh * 1.4) ? slowFrames + 1 : 0;
      if (slowFrames > 45) {
        perfLevel = 1;
        levelSince = now;
        slowFrames = 0;
        if (trial) probation = Math.min(probation * 2, 120000);
        trial = false;
      } else if (trial && now - levelSince > 4000) {
        trial = false;
        probation = 8000;
      }
    } else if (now - levelSince > probation) {
      perfLevel = 0;
      levelSince = now;
      trial = true;
      slowFrames = 0;
      ema = Number.isFinite(refresh) ? refresh : 16.7;
    }
  }

  function tick(now: number) {
    raf = 0;
    if (document.hidden || (isHome && !inView)) return;
    raf = window.requestAnimationFrame(tick);
    watchPerformance(now);

    const state = useUiStore.getState();
    const scaleFactor = isHome ? 0.2 : state.dragonSize;
    const box = playBox(width, height);
    const following =
      mouseFollow &&
      !state.dragonFacingUp &&
      !pixelOpen &&
      performance.now() - lastMove < IDLE_MS;

    if (following) {
      applyGate();
      rad = rad > 1 ? rad * 0.85 : 0;
    } else {
      if (wasFollowing) trickUntil = 0;
      updateTricks();
      const radm = Math.min(width, height) / 2 - 20;
      if (rad < radm) rad++;
    }
    wasFollowing = following;

    const ax = (Math.cos(3 * frm) * rad * width) / height;
    const ay = (Math.sin(4 * frm) * rad * height) / width;
    head.x += (ax + point.x - head.x) / 10;
    head.y += (ay + point.y - head.y) / 10;

    for (let i = 0; i < DRAGON_PARTS; i++) {
      const part = parts[i];
      const previous = i === 0 ? head : parts[i - 1];
      const angle = Math.atan2(part.y - previous.y, part.x - previous.x);
      const reach = ((99 - i) * scaleFactor) / 5;
      part.x += (previous.x - part.x + Math.cos(angle) * reach) / 4;
      part.y += (previous.y - part.y + Math.sin(angle) * reach) / 4;
      const partScale = ((162 - 4 * i) / 50) * scaleFactor * partMul[i];
      part.tx = (previous.x + part.x) / 2;
      part.ty = (previous.y + part.y) / 2;
      part.ta = angle;
      part.ts = partScale;
    }

    point.x = Math.min(box.maxX, Math.max(box.minX, point.x));
    point.y = Math.min(box.maxY, Math.max(box.minY, point.y));
    frm += 0.003;

    frameNo++;
    if (perfLevel === 0 || (frameNo & 1) === 0) renderParts();
  }

  function start() {
    if (!raf && host && !document.hidden && !(isHome && !inView)) {
      lastFrame = 0;
      raf = window.requestAnimationFrame(tick);
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!host) return;
    const state = useUiStore.getState();
    if (state.dragonFacingUp || pixelOpen) {
      mouseFollow = false;
      return;
    }
    if (rectDirty) {
      rect = host.getBoundingClientRect();
      rectDirty = false;
    }

    if (isHome) {
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        mouseFollow = false;
        return;
      }
    } else {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          '[data-pet-home], [data-dragon-block], [class*="bg-card"], aside, header, [role="dialog"]',
        )
      ) {
        mouseFollow = false;
        return;
      }
    }

    point.x = event.clientX - rect.left;
    point.y = event.clientY - rect.top;
    mouseFollow = true;
    lastMove = performance.now();
  }

  function onPointerEnd(event: PointerEvent) {
    if (event.pointerType === "touch") mouseFollow = false;
  }

  function markDirty() {
    rectDirty = true;
  }

  function onVisibilityChange() {
    start();
  }

  function onReduceMotionChange() {
    trickUntil = 0;
  }

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerEnd, { passive: true });
  window.addEventListener("pointercancel", onPointerEnd, { passive: true });
  window.addEventListener("scroll", markDirty, {
    passive: true,
    capture: true,
  });
  window.addEventListener("resize", markDirty, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);
  reduceMotion.addEventListener("change", onReduceMotionChange);

  function mount(svg: SVGSVGElement, home: boolean) {
    resizeObserver.disconnect();
    viewObserver.disconnect();
    host = svg;
    isHome = home;

    const fragment = document.createDocumentFragment();
    for (let i = DRAGON_PARTS - 1; i >= 0; i--) {
      fragment.appendChild(parts[i].use);
    }
    svg.appendChild(fragment);

    measure();
    point.x = head.x = headTarget.x = width / 2;
    point.y = head.y = headTarget.y = height / 2;
    for (const part of parts) {
      part.x = 0;
      part.y = 0;
    }
    partMul.fill(1);
    rad = 0;
    frm = Math.random();
    mouseFollow = false;
    trickUntil = 0;
    lastMove = 0;
    wasFollowing = false;
    growPhase = "goto";
    gate.armed = false;
    resizeObserver.observe(svg);
    inView = true;
    if (home) viewObserver.observe(svg);
    mountedAt = performance.now();
    lastFrame = 0;
    slowFrames = 0;
    start();
  }

  function unmount(svg: SVGSVGElement) {
    if (host !== svg) return;
    window.cancelAnimationFrame(raf);
    raf = 0;
    resizeObserver.disconnect();
    viewObserver.disconnect();
    host = null;
    svg.replaceChildren();
  }

  function setPixelOpen(open: boolean) {
    pixelOpen = open;
    if (open) mouseFollow = false;
  }

  return { mount, unmount, setPixelOpen };
}

let dragonController: ReturnType<typeof createDragonController> | null = null;

function getDragonController() {
  if (!dragonController) dragonController = createDragonController();
  return dragonController;
}

function DragonScene({ home, active }: { home: boolean; active: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !active) return;
    const controller = getDragonController();
    controller.mount(svg, home);
    return () => controller.unmount(svg);
  }, [active, home]);

  return (
    <svg
      ref={svgRef}
      className={
        home
          ? "pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
          : "pointer-events-none fixed inset-0 z-0 h-full w-full overflow-hidden"
      }
      aria-hidden="true"
      focusable="false"
      style={{ display: active ? "block" : "none" }}
    />
  );
}

export function InteractiveDragon({
  pixelOpen = false,
}: {
  pixelOpen?: boolean;
}) {
  const atHome = useUiStore((state) => state.dragonAtHome);

  useEffect(() => {
    getDragonController().setPixelOpen(pixelOpen);
  }, [pixelOpen]);

  return <DragonScene home={false} active={!atHome} />;
}

export function PetHome({
  expanded,
  onExpandedChange,
}: {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const atHome = useUiStore((state) => state.dragonAtHome);
  const setAtHome = useUiStore((state) => state.setDragonAtHome);
  const size = useUiStore((state) => state.dragonSize);
  const setSize = useUiStore((state) => state.setDragonSize);
  const cycleSize = () => {
    const currentIndex = SIZE_OPTIONS.findIndex(
      (option) => option.value === size,
    );
    setSize(SIZE_OPTIONS[(currentIndex + 1) % SIZE_OPTIONS.length].value);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <DragonScene home active={atHome} />
      <div className="pointer-events-auto absolute right-3 top-3 z-20">
        {atHome ? (
          <button
            type="button"
            onClick={() => {
              setAtHome(false);
              onExpandedChange(false);
            }}
            className="rounded-md border border-border bg-card/90 px-3 py-1 text-xs font-semibold hover:bg-muted"
          >
            Thả ra
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAtHome(true)}
            className="rounded-md border border-border bg-card/90 px-3 py-1 text-xs font-semibold hover:bg-muted"
          >
            Quay về
          </button>
        )}
      </div>
      <div className="pointer-events-auto absolute bottom-2 right-2 z-20 flex gap-1">
        {atHome && (
          <button
            type="button"
            aria-label={`Kích thước rồng ${SIZE_OPTIONS.find((option) => option.value === size)?.label}; đổi kích thước`}
            onClick={cycleSize}
            className="grid h-8 min-w-8 place-items-center rounded-full border border-border bg-card/90 px-2 text-xs font-semibold hover:bg-muted"
          >
            {SIZE_OPTIONS.find((option) => option.value === size)?.label}
          </button>
        )}
        <button
          type="button"
          aria-label={
            expanded ? "Thu gọn khu vực rồng" : "Mở rộng khu vực rồng"
          }
          aria-expanded={expanded}
          onClick={() => onExpandedChange(!expanded)}
          className="grid h-8 w-8 place-items-center rounded-full border border-border bg-card/90 hover:bg-muted"
        >
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
