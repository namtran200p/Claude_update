/* eslint-disable react-hooks/exhaustive-deps */
import { useEffect, useRef, type RefObject } from "react";
import { useUiStore } from "@/lib/ui-store";
type Position = { x: number; y: number };

declare global {
  interface Window {
    setStarTheme?: (isLight: boolean) => void;
  }
}

type PixelBlackHoleProps = {
  open: boolean;
  hovered: boolean;
  position: Position;
  staticMode: boolean;
  positionApiRef?: RefObject<{
    setIconPos: (x: number, y: number) => void;
  } | null>;
};

export function PixelBlackHole({
  open,
  hovered,
  position,
  staticMode,
  positionApiRef,
}: PixelBlackHoleProps) {
  const theme = useUiStore((state) => state.theme);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const stateRef = useRef({ open, hovered, position, staticMode });
  const wakeRef = useRef<() => void>(() => {});
  const setThemeRef = useRef<(isLight: boolean) => void>(() => {});
  stateRef.current = { open, hovered, position, staticMode };

  useEffect(() => {
    const canvas = canvasRef.current;
    const label = labelRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !label || !ctx) return;

    const MAX_ORBIT = 75;
    const S = MAX_ORBIT / 100;
    const BASE = 600;
    const IDLE_COUNT = 300;
    const IDLE_RATIO = IDLE_COUNT / BASE;
    const TOTAL = 2000;
    const LINE_W = 0.6;
    const DEG = Math.PI / 180;
    const NB = 48;
    const LOCAL_HALF = MAX_ORBIT * 1.05 + 8;
    const HOLE_EDGE = 38 * S;
    const HOLE_SCALE = 1.25;
    const ORBIT_K =
      (MAX_ORBIT - HOLE_EDGE * HOLE_SCALE) / (MAX_ORBIT - HOLE_EDGE);
    const FULL_HOLD = 40;
    const ECO_GAP_RING = 40;
    const ECO_ROT = 0.6;
    const ECO_GAP_IDLE = 28;
    const SETTLE_FRAMES = 30;
    const ICON_HALF = 32 * S;

    const ys = new Float64Array(TOTAL);
    const px = new Float64Array(TOTAL);
    const py = new Float64Array(TOTAL);
    const orb = new Float64Array(TOTAL);
    const hov = new Float64Array(TOTAL);
    const expU = new Float64Array(TOTAL);
    const expPos = new Float64Array(TOTAL);
    const spd = new Float64Array(TOTAL);
    const rot0 = new Float64Array(TOTAL);
    const cand = new Uint8Array(TOTAL);
    const sleep = new Uint8Array(TOTAL);
    const baseOff = new Int32Array(NB + 1);
    const extraOff = new Int32Array(NB + 1);
    const NAVY = [22, 50, 150];
    const styles = new Array<string>(NB);
    let lightMode = false;

    const buildStyles = (light: boolean) => {
      const c = light ? NAVY : [255, 255, 255];
      for (let b = 0; b < NB; b += 1) {
        const alpha = 0.15 + (0.85 * b) / (NB - 1);
        styles[b] =
          "rgba(" +
          c[0] +
          "," +
          c[1] +
          "," +
          c[2] +
          "," +
          alpha.toFixed(3) +
          ")";
      }
    };
    buildStyles(false);

    let width = 0;
    let height = 0;
    let dpr = 1;
    // Độ nét đang dùng cho canvas hiện tại (canvas toàn màn hình có thể bị hạ khi máy chạy chậm).
    let curDpr = 1;
    let fullCap = 2;
    let refresh = Number.POSITIVE_INFINITY;
    let emaDt = 16.7;
    let slowFrames = 0;
    let lastCapChange = 0;
    // Hẹn giờ ngủ giữa hai khung hình khi lỗ đen đứng yên (thay vì gọi lại mỗi nhịp màn hình).
    let timer = 0;
    let iconX = 0;
    let iconY = 0;
    let maxRadius = 1;
    let ready = false;
    const startTime = performance.now();
    let last = startTime;
    let wasOpen = false;
    let full = 0;
    let raf = 0;
    let isFull = false;
    let cOx = 0;
    let cOy = 0;
    let settled = 0;
    let paused = false;
    let phase = 0;
    let rotMul = 1;

    const placeCanvas = () => {
      cOx = Math.round(iconX - LOCAL_HALF);
      cOy = Math.round(iconY - LOCAL_HALF);
      canvas.style.left = `${cOx}px`;
      canvas.style.top = `${cOy}px`;
      ctx.setTransform(curDpr, 0, 0, curDpr, -cOx * curDpr, -cOy * curDpr);
    };

    const sizeCanvas = (fullScreen: boolean) => {
      const prevW = canvas.width;
      const prevH = canvas.height;
      const prevDpr = curDpr;
      const prevOx = cOx;
      const prevOy = cOy;
      isFull = fullScreen;
      curDpr = fullScreen ? Math.min(dpr, fullCap) : dpr;
      const canvasWidth = fullScreen ? width : LOCAL_HALF * 2;
      const canvasHeight = fullScreen ? height : LOCAL_HALF * 2;
      cOx = fullScreen ? 0 : Math.round(iconX - LOCAL_HALF);
      cOy = fullScreen ? 0 : Math.round(iconY - LOCAL_HALF);
      const nextW = Math.ceil(canvasWidth * curDpr);
      const nextH = Math.ceil(canvasHeight * curDpr);

      // Khi canvas thu nhỏ (đóng chat: toàn màn hình -> canvas nhỏ quanh biểu tượng, hoặc hạ độ nét),
      // chép phần hình đang thấy sang canvas mới. Đổi kích thước canvas sẽ xoá sạch hình,
      // nếu không chép thì vòng sao quanh biểu tượng tắt hẳn rồi mới sáng lại (bị nháy một cái).
      let keep: HTMLCanvasElement | null = null;
      if (prevW > 0 && prevH > 0 && prevDpr > 0 && nextW * nextH <= prevW * prevH) {
        const x0 = Math.max(prevOx, cOx);
        const y0 = Math.max(prevOy, cOy);
        const x1 = Math.min(prevOx + prevW / prevDpr, cOx + canvasWidth);
        const y1 = Math.min(prevOy + prevH / prevDpr, cOy + canvasHeight);
        if (x1 > x0 && y1 > y0) {
          keep = document.createElement("canvas");
          keep.width = nextW;
          keep.height = nextH;
          keep.getContext("2d")?.drawImage(
            canvas,
            (x0 - prevOx) * prevDpr,
            (y0 - prevOy) * prevDpr,
            (x1 - x0) * prevDpr,
            (y1 - y0) * prevDpr,
            (x0 - cOx) * curDpr,
            (y0 - cOy) * curDpr,
            (x1 - x0) * curDpr,
            (y1 - y0) * curDpr,
          );
        }
      }

      canvas.style.left = `${cOx}px`;
      canvas.style.top = `${cOy}px`;
      canvas.style.width = `${canvasWidth}px`;
      canvas.style.height = `${canvasHeight}px`;
      canvas.width = nextW;
      canvas.height = nextH;
      if (keep) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(keep, 0, 0);
      }
      ctx.setTransform(curDpr, 0, 0, curDpr, -cOx * curDpr, -cOy * curDpr);
    };

    // Khi mở toàn màn hình mà máy chạy chậm kéo dài, hạ dần độ nét (2 -> 1.5 -> 1).
    // Máy bình thường không bao giờ chạm tới đây nên hình ảnh giữ nguyên.
    const watchQuality = (rawDt: number, now: number) => {
      if (rawDt < 5 || rawDt > 100) return;
      if (rawDt < refresh) refresh = rawDt;
      emaDt += (rawDt - emaDt) * 0.1;
      slowFrames = emaDt > Math.max(26, refresh * 1.4) ? slowFrames + 1 : 0;
      if (slowFrames > 60 && now - lastCapChange > 1500) {
        slowFrames = 0;
        emaDt = 16.7;
        lastCapChange = now;
        if (fullCap > 1) {
          fullCap = fullCap > 1.5 ? 1.5 : 1;
          if (Math.min(dpr, fullCap) < curDpr) sizeCanvas(true);
        }
      }
    };

    const createStars = () => {
      const list: Array<{
        orbital: number;
        rot: number;
        u: number;
        speed: number;
        b: number;
      }> = [];

      for (let n = 0; n < TOTAL; n += 1) {
        const first = Math.random() * (MAX_ORBIT / 2) + 1;
        const second = Math.random() * MAX_ORBIT + MAX_ORBIT / 2;
        const orbital = (first + second) / 2;
        const rot = (Math.floor(Math.random() * 360) + 1) * DEG;
        const u = Math.pow(Math.random(), 1.8);
        const speed = (Math.floor(Math.random() * 2.5) + 1.5) * DEG;
        list.push({
          orbital,
          rot,
          u,
          speed,
          b: Math.round((1 - u) * (NB - 1)),
        });
      }

      const byBucket = (
        a: (typeof list)[number],
        b: (typeof list)[number],
      ) => a.b - b.b;
      const base = list.slice(0, BASE).sort(byBucket);
      const extra = list.slice(BASE).sort(byBucket);
      const all = base.concat(extra);

      for (let i = 0; i < TOTAL; i += 1) {
        const star = all[i];
        const oa =
          MAX_ORBIT - (MAX_ORBIT - star.orbital) * ORBIT_K;
        orb[i] = oa;
        ys[i] = oa;
        hov[i] =
          MAX_ORBIT / 2 +
          Math.max(0, star.orbital - MAX_ORBIT * 0.7);
        expU[i] = star.u;
        spd[i] = star.speed;
        rot0[i] = star.rot;
        px[i] = iconX - Math.sin(star.rot) * oa;
        py[i] = iconY + Math.cos(star.rot) * oa;
      }

      for (let i = 0; i < BASE; i += 1) {
        const visible =
          Math.floor((i + 1) * IDLE_RATIO) >
          Math.floor(i * IDLE_RATIO);
        cand[i] = visible ? 0 : 1;
        sleep[i] = cand[i];
      }

      let p = 0;
      for (let b = 0; b <= NB; b += 1) {
        while (p < BASE && base[p].b < b) p += 1;
        baseOff[b] = p;
      }
      p = 0;
      for (let b = 0; b <= NB; b += 1) {
        while (p < extra.length && extra[p].b < b) p += 1;
        extraOff[b] = BASE + p;
      }
    };

    const setIconPos = (x: number, y: number) => {
      const dx = x - iconX;
      const dy = y - iconY;
      iconX = x;
      iconY = y;
      label.style.left = `${x - ICON_HALF}px`;
      label.style.top = `${y - ICON_HALF}px`;
      if (!ready || (dx === 0 && dy === 0)) return;
      for (let i = 0; i < TOTAL; i += 1) {
        px[i] += dx;
        py[i] += dy;
      }
      if (!isFull) placeCanvas();
      wakeRef.current();
    };
    if (positionApiRef) {
      positionApiRef.current = { setIconPos };
    }

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      full = 0;
      const current = stateRef.current;
      setIconPos(
        current.position.x + ICON_HALF,
        current.position.y + ICON_HALF,
      );
      sizeCanvas(isFull);
      maxRadius = Math.max(width, height) * 1.2;
      if (!ready) {
        createStars();
        ready = true;
      }
      for (let i = 0; i < TOTAL; i += 1) {
        expPos[i] = -expU[i] * maxRadius;
      }
      wakeRef.current();
    };

    const frame = (now: number) => {
      raf = 0;
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      if (paused) return;

      const current = stateRef.current;
      const open = current.open && !current.staticMode;
      const mode =
        open ? 2 : current.staticMode || current.hovered ? 1 : 0;

      if (settled >= SETTLE_FRAMES) {
        const gap =
          current.staticMode
            ? ECO_GAP_RING
            : mode === 0
              ? ECO_GAP_IDLE
              : 0;
        if (gap && now - last < gap) {
          raf = requestAnimationFrame(frame);
          return;
        }
      }

      const dt = Math.min(now - last, 70);
      if (dt <= 0) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const rawDt = now - last;
      last = now;
      const f = dt / 16.667;

      if (current.staticMode) full = 0;
      const wantFull = open || full > 0;
      if (wantFull !== isFull) sizeCanvas(wantFull);
      if (open && isFull) watchQuality(rawDt, now);
      else slowFrames = 0;

      if (open && !wasOpen) {
        for (let i = 0; i < TOTAL; i += 1) {
          ys[i] = 0;
          px[i] = iconX;
          py[i] = iconY;
        }
      }
      wasOpen = open;

      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(0.75, f)).toFixed(3)})`;
      if (full > 0) {
        ctx.fillRect(0, 0, width, height);
        // Hết thời gian giữ toàn màn hình thì khung kế tiếp sẽ thu về canvas nhỏ (sizeCanvas chép
        // phần hình quanh biểu tượng sang), nên không xoá trắng canvas ở đây nữa.
        full -= 1;
      } else {
        ctx.fillRect(
          iconX - LOCAL_HALF,
          iconY - LOCAL_HALF,
          LOCAL_HALF * 2,
          LOCAL_HALF * 2,
        );
      }

      ctx.globalCompositeOperation = lightMode ? "source-over" : "lighter";
      ctx.lineWidth = LINE_W;
      const kIdle = 1 - Math.pow(0.92, f);
      const kOpen = 1 - Math.pow(0.95, f);
      const kCol = 1 - Math.pow(0.8, f);
      const push = 2.5 * S * f;
      const rotTarget =
        open
          ? 0.5
          : current.staticMode && settled >= SETTLE_FRAMES
            ? ECO_ROT
            : 1;
      rotMul += (rotTarget - rotMul) * (1 - Math.pow(0.97, f));
      phase += (dt / 50) * rotMul;
      const passes = open ? 2 : 1;
      let maxY = 0;
      let maxMove = 0;

      for (let b = 0; b < NB; b += 1) {
        ctx.strokeStyle = styles[b];
        ctx.beginPath();

        for (let pass = 0; pass < passes; pass += 1) {
          const from = pass ? extraOff[b] : baseOff[b];
          const to = pass ? extraOff[b + 1] : baseOff[b + 1];

          for (let i = from; i < to; i += 1) {
            if (cand[i] && sleep[i]) {
              if (mode === 0) continue;
              sleep[i] = 0;
              if (mode === 1) {
                const a0 = rot0[i] + phase * spd[i];
                ys[i] = orb[i];
                px[i] = iconX - Math.sin(a0) * orb[i];
                py[i] = iconY + Math.cos(a0) * orb[i];
              }
            }

            const y0 = ys[i];
            let y = y0;
            if (mode === 2) {
              y += (expPos[i] - y) * kOpen;
            } else if (mode === 1) {
              const hp = hov[i];
              if (y > hp) y += (hp - y) * kCol;
              if (y < hp - 4 * S) y += push;
            } else {
              y += (orb[i] - y) * kIdle;
            }
            ys[i] = y;
            const mv = y > y0 ? y - y0 : y0 - y;
            if (mv > maxMove) maxMove = mv;
            const ay = y < 0 ? -y : y;
            if (ay > maxY) maxY = ay;

            const a = rot0[i] + phase * spd[i];
            const x = iconX - Math.sin(a) * y;
            const yy = iconY + Math.cos(a) * y;
            const ox = px[i];
            const oy = py[i];
            const dx = x - ox;
            const dy = yy - oy;
            if (dx * dx + dy * dy >= 0.25) {
              ctx.moveTo(ox, oy);
              ctx.lineTo(x, yy);
            }
            px[i] = x;
            py[i] = yy;
            if (
              cand[i] &&
              mode === 0 &&
              Math.abs(y - orb[i]) < 1.5 * S
            ) {
              sleep[i] = 1;
            }
          }
        }
        ctx.stroke();
      }

      if (open || maxY > LOCAL_HALF - 4 * S) full = FULL_HOLD;
      if (full === 0 && maxMove < 0.02) settled += 1;
      else settled = 0;

      // Đứng yên: khung hình kế tiếp chỉ cần chạy sau ECO_GAP, nên ngủ bằng hẹn giờ
      // (trừ 8ms để vẫn rơi vào đúng nhịp màn hình như trước) thay vì gọi lại mỗi nhịp.
      const nextGap =
        settled >= SETTLE_FRAMES
          ? current.staticMode
            ? ECO_GAP_RING
            : mode === 0
              ? ECO_GAP_IDLE
              : 0
          : 0;
      if (nextGap > 12) {
        timer = window.setTimeout(() => {
          timer = 0;
          if (!paused && !raf) raf = requestAnimationFrame(frame);
        }, nextGap - 8);
      } else {
        raf = requestAnimationFrame(frame);
      }
    };

    const wake = () => {
      settled = 0;
      if (paused) return;
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
        raf = requestAnimationFrame(frame);
        return;
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    wakeRef.current = wake;

    const setStarTheme = (isLight: boolean) => {
      if (isLight === lightMode) return;
      lightMode = isLight;
      buildStyles(isLight);
      wake();
    };
    setThemeRef.current = setStarTheme;
    window.setStarTheme = setStarTheme;

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        paused = false;
        wake();
      } else {
        paused = true;
        cancelAnimationFrame(raf);
        raf = 0;
        if (timer) {
          window.clearTimeout(timer);
          timer = 0;
        }
      }
    };

    const handleResize = () => {
      resize();
    };

    resize();
    wake();
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);

    return () => {
      cancelAnimationFrame(raf);
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      setThemeRef.current = () => {};
      if (window.setStarTheme === setStarTheme) {
        delete window.setStarTheme;
      }
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, []);

  useEffect(() => {
    positionApiRef?.current?.setIconPos(
      position.x + 24,
      position.y + 24,
    );
  }, [position.x, position.y]);

  useEffect(() => {
    wakeRef.current();
  }, [open, staticMode]);

  useEffect(() => {
    setThemeRef.current(theme === "light");
  }, [theme]);

  useEffect(() => {
    if (!staticMode) wakeRef.current();
  }, [hovered]);

  const labelVisible = staticMode || (!open && hovered);
  const labelColor = open
    ? "#666"
    : staticMode
      ? hovered
        ? theme === "light"
          ? "#0f1f4d"
          : "#ddd"
        : "#666"
      : theme === "light"
        ? "#0f1f4d"
        : "#ddd";

  return (
    <>
      <canvas
        ref={canvasRef}
        data-star-mode={staticMode ? "static" : "orbit"}
        aria-hidden="true"
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          pointerEvents: "none",
          zIndex: 160,
        }}
      />
      <span
        ref={labelRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          left: position.x,
          top: position.y,
          width: 48,
          height: 48,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 4.706,
          pointerEvents: "none",
          userSelect: "none",
          whiteSpace: "nowrap",
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: 7.059,
          lineHeight: 1,
          color: labelColor,
          opacity: labelVisible ? 1 : 0,
          transition: "opacity 500ms, color 500ms",
          zIndex: 161,
        }}
      >
        <span
          style={{ width: 6.275, height: 1, background: "currentColor" }}
        />
        PIXEL
        <span
          style={{ width: 6.275, height: 1, background: "currentColor" }}
        />
      </span>
    </>
  );
}
