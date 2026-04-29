import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type {
  CenterMode,
  ExportMode,
  PointerStyle,
  WheelItem,
  WheelResult,
  WheelSkin,
} from "../types";

export type SpinWheelHandle = {
  spin: () => Promise<WheelResult>;
  startContinuous: () => void;
  stopContinuous: () => WheelResult;
  isLooping: () => boolean;
  getCanvas: () => HTMLCanvasElement | null;
  redraw: () => void;
};

type SpinWheelProps = {
  items: WheelItem[];
  speed: number;
  durationMs: number;
  renderFps: number;
  exportMode: ExportMode;
  backgroundUrl: string | null;
  centerMode: CenterMode;
  centerImageUrl: string | null;
  chromaColor: string;
  pointerStyle: PointerStyle;
  wheelSkin: WheelSkin;
  onResult: (result: WheelResult) => void;
};

const STAGE_WIDTH = 1080;
const STAGE_HEIGHT = 1350;
const POINTER_ANGLE = -Math.PI / 2;

type WheelSkinConfig = {
  plateSolid: string;
  plateSoft: string;
  sliceStroke: string;
  sliceStrokeWidth: number;
  outerRing: string;
  innerRing: string;
  labelFill: string;
  labelStroke: string;
  labelFont: string;
};

export const SpinWheel = forwardRef<SpinWheelHandle, SpinWheelProps>(
  (
    {
      items,
      speed,
      durationMs,
      renderFps,
      exportMode,
      backgroundUrl,
      centerMode,
      centerImageUrl,
      chromaColor,
      pointerStyle,
      wheelSkin,
      onResult,
    },
    ref,
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rotationRef = useRef(0);
    const animationRef = useRef<number | null>(null);
    const backgroundImageRef = useRef<HTMLImageElement | null>(null);
    const centerImageRef = useRef<HTMLImageElement | null>(null);
    const latestPropsRef = useRef({
      items,
      speed,
      renderFps,
      exportMode,
      centerMode,
      chromaColor,
      pointerStyle,
      wheelSkin,
    });
    const [isSpinning, setIsSpinning] = useState(false);
    const [isLooping, setIsLooping] = useState(false);
    const loopingRef = useRef(false);
    const lastLoopTimeRef = useRef<number | null>(null);

    latestPropsRef.current = {
      items,
      speed,
      renderFps,
      exportMode,
      centerMode,
      chromaColor,
      pointerStyle,
      wheelSkin,
    };

    useImperativeHandle(ref, () => ({
      spin,
      startContinuous,
      stopContinuous,
      isLooping: () => loopingRef.current,
      getCanvas: () => canvasRef.current,
      redraw: drawFrame,
    }));

    useEffect(() => {
      let cancelled = false;

      if (!backgroundUrl) {
        backgroundImageRef.current = null;
        drawFrame();
        return;
      }

      const image = new Image();

      image.onload = () => {
        if (!cancelled) {
          backgroundImageRef.current = image;
          drawFrame();
        }
      };
      image.onerror = () => {
        if (!cancelled) {
          backgroundImageRef.current = null;
          drawFrame();
        }
      };
      image.src = backgroundUrl;

      return () => {
        cancelled = true;
      };
    }, [backgroundUrl]);

    useEffect(() => {
      let cancelled = false;

      if (!centerImageUrl) {
        centerImageRef.current = null;
        drawFrame();
        return;
      }

      const image = new Image();

      image.onload = () => {
        if (!cancelled) {
          centerImageRef.current = image;
          drawFrame();
        }
      };
      image.onerror = () => {
        if (!cancelled) {
          centerImageRef.current = null;
          drawFrame();
        }
      };
      image.src = centerImageUrl;

      return () => {
        cancelled = true;
      };
    }, [centerImageUrl]);

    useEffect(() => {
      drawFrame();
    }, [items, exportMode, centerMode, chromaColor, pointerStyle, wheelSkin]);

    useEffect(() => {
      return () => {
        if (animationRef.current) {
          cancelAnimationFrame(animationRef.current);
        }

        loopingRef.current = false;
      };
    }, []);

    async function spin(): Promise<WheelResult> {
      if (loopingRef.current) {
        stopContinuous();
      }

      if (isSpinning || items.length === 0) {
        const result = getCurrentResult();

        onResult(result);
        return result;
      }

      setIsSpinning(true);

      return new Promise((resolve) => {
        const start = performance.now();
        const startRotation = rotationRef.current;
        const extraTurns =
          4 + latestPropsRef.current.speed * 0.75 + Math.random() * 1.5;
        const targetRotation = getCenterBiasedTargetRotation(
          startRotation,
          latestPropsRef.current.items.length,
          extraTurns,
        );

        const tick = (time: number) => {
          const progress = Math.min((time - start) / durationMs, 1);
          const eased = easeOutCubic(progress);

          rotationRef.current =
            startRotation + (targetRotation - startRotation) * eased;
          drawFrame();

          if (progress < 1) {
            animationRef.current = requestAnimationFrame(tick);
            return;
          }

          const result = getCurrentResult();

          setIsSpinning(false);
          onResult(result);
          resolve(result);
        };

        animationRef.current = requestAnimationFrame(tick);
      });
    }

    function startContinuous(): void {
      if (items.length === 0 || isSpinning || loopingRef.current) {
        return;
      }

      loopingRef.current = true;
      lastLoopTimeRef.current = null;
      setIsLooping(true);

      const tick = (time: number) => {
        if (!loopingRef.current) {
          return;
        }

        const frameInterval = 1000 / latestPropsRef.current.renderFps;
        const lastTime = lastLoopTimeRef.current ?? time;

        if (lastLoopTimeRef.current && time - lastTime < frameInterval) {
          animationRef.current = requestAnimationFrame(tick);
          return;
        }

        const deltaSeconds = (time - lastTime) / 1000;
        const rotationsPerSecond = getContinuousRotationsPerSecond(
          latestPropsRef.current.speed,
        );
        const boundaryMultiplier = getBoundarySpeedMultiplier(
          rotationRef.current,
          latestPropsRef.current.items.length,
        );
        const radiansPerSecond =
          rotationsPerSecond * Math.PI * 2 * boundaryMultiplier;

        lastLoopTimeRef.current = time;
        rotationRef.current += radiansPerSecond * deltaSeconds;
        drawFrame();
        animationRef.current = requestAnimationFrame(tick);
      };

      animationRef.current = requestAnimationFrame(tick);
    }

    function stopContinuous(): WheelResult {
      loopingRef.current = false;
      lastLoopTimeRef.current = null;

      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }

      setIsLooping(false);

      const result = getCurrentResult();

      onResult(result);
      drawFrame();

      return result;
    }

    function getCurrentResult(): WheelResult {
      const currentItems = latestPropsRef.current.items;
      const sliceAngle = (Math.PI * 2) / currentItems.length;
      const localAngle = getPointerLocalAngle(rotationRef.current);
      const index = Math.min(
        currentItems.length - 1,
        Math.floor(localAngle / sliceAngle),
      );

      return { item: currentItems[index], index };
    }

    function drawFrame(): void {
      const canvas = canvasRef.current;

      if (!canvas) {
        return;
      }

      const context = canvas.getContext("2d");

      if (!context) {
        return;
      }

      ensureCanvasSize(canvas);
      context.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      drawStage(context);
      drawWheel(context);
      drawPointer(context, latestPropsRef.current.pointerStyle);
    }

    function drawStage(context: CanvasRenderingContext2D): void {
      const { exportMode: mode, chromaColor: keyColor } = latestPropsRef.current;

      if (mode === "transparent") {
        return;
      }

      if (mode === "chroma") {
        context.fillStyle = keyColor;
        context.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        return;
      }

      const image = backgroundImageRef.current;

      if (image) {
        drawCoverImage(context, image);
      } else {
        drawPaperBackground(context);
      }

      drawBackgroundDoodles(context);
    }

    function drawWheel(context: CanvasRenderingContext2D): void {
      const currentItems = latestPropsRef.current.items;
      const isTransparentExport =
        latestPropsRef.current.exportMode === "transparent";
      const skin = getWheelSkin(latestPropsRef.current.wheelSkin);
      const centerX = STAGE_WIDTH / 2;
      const centerY = STAGE_HEIGHT * 0.49;
      const radius = STAGE_WIDTH * 0.36;
      const sliceAngle = (Math.PI * 2) / currentItems.length;

      context.save();
      if (!isTransparentExport) {
        context.shadowColor = "rgba(129, 91, 28, 0.24)";
        context.shadowBlur = 32;
        context.shadowOffsetY = 18;
      }
      context.beginPath();
      context.arc(centerX, centerY, radius + 16, 0, Math.PI * 2);
      context.fillStyle = isTransparentExport
        ? skin.plateSolid
        : skin.plateSoft;
      context.fill();
      context.restore();

      currentItems.forEach((item, index) => {
        const startAngle = rotationRef.current - Math.PI / 2 + index * sliceAngle;
        const endAngle = startAngle + sliceAngle;

        context.beginPath();
        context.moveTo(centerX, centerY);
        context.arc(centerX, centerY, radius, startAngle, endAngle);
        context.closePath();
        context.fillStyle = item.color;
        context.fill();
        context.strokeStyle = skin.sliceStroke;
        context.lineWidth = skin.sliceStrokeWidth;
        context.stroke();

        drawSliceLabel(
          context,
          item.label,
          centerX,
          centerY,
          radius,
          startAngle + sliceAngle / 2,
          skin,
        );
      });

      drawWheelRings(
        context,
        centerX,
        centerY,
        radius,
        isTransparentExport,
        skin,
      );
      drawCenterContent(
        context,
        centerX,
        centerY,
        latestPropsRef.current.centerMode,
        centerImageRef.current,
      );
    }

    return (
      <div className={`wheel-stage wheel-stage--${exportMode}`}>
        <canvas
          aria-label="可录制的大转盘画布"
          className="wheel-canvas"
          ref={canvasRef}
        />
        {isSpinning || isLooping ? (
          <span className="recording-pill">
            {isLooping ? "连续转" : "转动中"}
          </span>
        ) : null}
      </div>
    );
  },
);

function drawSliceLabel(
  context: CanvasRenderingContext2D,
  label: string,
  centerX: number,
  centerY: number,
  radius: number,
  angle: number,
  skin: WheelSkinConfig,
): void {
  const lines = chunkLabel(label);

  context.save();
  context.translate(centerX, centerY);
  context.rotate(angle);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = skin.labelFont;
  context.fillStyle = skin.labelFill;
  context.strokeStyle = skin.labelStroke;
  context.lineWidth = 8;

  lines.forEach((line, index) => {
    const y = -12 + (index - (lines.length - 1) / 2) * 38;

    context.strokeText(line, radius * 0.62, y);
    context.fillText(line, radius * 0.62, y);
  });

  context.restore();
}

function ensureCanvasSize(canvas: HTMLCanvasElement): void {
  if (canvas.width !== STAGE_WIDTH) {
    canvas.width = STAGE_WIDTH;
  }

  if (canvas.height !== STAGE_HEIGHT) {
    canvas.height = STAGE_HEIGHT;
  }
}

function drawWheelRings(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radius: number,
  cleanEdges: boolean,
  skin: WheelSkinConfig,
): void {
  context.save();
  context.strokeStyle = skin.outerRing;
  context.lineWidth = 13;
  context.beginPath();
  context.arc(centerX, centerY, radius + 4, 0, Math.PI * 2);
  context.stroke();
  context.strokeStyle = cleanEdges ? skin.innerRing : skin.innerRing;
  context.lineWidth = 8;
  context.beginPath();
  context.arc(centerX, centerY, radius - 34, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function drawCenterContent(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  centerMode: CenterMode,
  centerImage: HTMLImageElement | null,
): void {
  if (centerMode === "empty") {
    return;
  }

  if (centerMode === "image") {
    if (centerImage) {
      drawUploadedCenterImage(context, centerX, centerY, centerImage);
    }

    return;
  }

  drawMascot(context, centerX, centerY);
}

function drawUploadedCenterImage(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  image: HTMLImageElement,
): void {
  const radius = 132;
  const diameter = radius * 2;
  const scale = Math.max(diameter / image.width, diameter / image.height);
  const width = image.width * scale;
  const height = image.height * scale;

  context.save();
  context.shadowColor = "rgba(129, 91, 28, 0.22)";
  context.shadowBlur = 24;
  context.shadowOffsetY = 12;
  context.beginPath();
  context.arc(centerX, centerY, radius + 18, 0, Math.PI * 2);
  context.fillStyle = "rgba(255, 250, 220, 0.96)";
  context.fill();
  context.strokeStyle = "#efbd47";
  context.lineWidth = 10;
  context.stroke();
  context.clip();
  context.drawImage(
    image,
    centerX - width / 2,
    centerY - height / 2,
    width,
    height,
  );
  context.restore();
}

function drawMascot(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
): void {
  context.save();
  context.translate(centerX, centerY + 16);
  context.fillStyle = "#b97031";
  context.strokeStyle = "#7f4f24";
  context.lineWidth = 7;
  context.lineCap = "round";
  context.lineJoin = "round";

  drawBlob(context, -76, -88, 58, 62);
  drawBlob(context, 76, -88, 58, 62);
  drawBlob(context, 0, -40, 112, 96);

  context.fillStyle = "#fff8e6";
  drawBlob(context, 0, -24, 52, 42);

  context.fillStyle = "#222";
  context.beginPath();
  context.arc(-30, -58, 8, 0, Math.PI * 2);
  context.arc(30, -58, 8, 0, Math.PI * 2);
  context.fill();

  context.beginPath();
  context.arc(0, -38, 11, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = "#f0b927";
  context.lineWidth = 10;
  context.beginPath();
  context.moveTo(-42, -116);
  context.lineTo(-20, -168);
  context.lineTo(0, -124);
  context.lineTo(24, -170);
  context.lineTo(46, -116);
  context.stroke();

  context.fillStyle = "#ffd84e";
  [-20, 24, 46].forEach((x, index) => {
    context.beginPath();
    context.arc(x, index === 1 ? -170 : -116, 14, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  });

  context.strokeStyle = "#e2b829";
  context.lineWidth = 13;
  context.beginPath();
  context.moveTo(-76, 44);
  context.lineTo(72, -8);
  context.moveTo(-74, -6);
  context.lineTo(74, 42);
  context.stroke();
  context.restore();
}

function drawPointer(
  context: CanvasRenderingContext2D,
  pointerStyle: PointerStyle,
): void {
  const x = STAGE_WIDTH / 2;
  const y = STAGE_HEIGHT * 0.11;

  context.save();
  context.fillStyle = "#fff8dc";
  context.strokeStyle = "#f1b83d";
  context.lineWidth = 12;
  context.lineJoin = "round";

  if (pointerStyle === "arrow") {
    context.beginPath();
    context.moveTo(x, y + 112);
    context.lineTo(x - 58, y + 28);
    context.lineTo(x - 18, y + 28);
    context.lineTo(x - 18, y - 18);
    context.lineTo(x + 18, y - 18);
    context.lineTo(x + 18, y + 28);
    context.lineTo(x + 58, y + 28);
    context.closePath();
    context.fill();
    context.stroke();
  } else if (pointerStyle === "heart") {
    drawHeartPointer(context, x, y + 42);
  } else {
    context.beginPath();
    context.moveTo(x - 46, y);
    context.lineTo(x + 46, y);
    context.lineTo(x, y + 96);
    context.closePath();
    context.fill();
    context.stroke();
  }

  context.restore();
}

function getWheelSkin(wheelSkin: WheelSkin): WheelSkinConfig {
  if (wheelSkin === "candy") {
    return {
      plateSolid: "#fff0f6",
      plateSoft: "rgba(255, 240, 246, 0.95)",
      sliceStroke: "rgba(213, 122, 154, 0.38)",
      sliceStrokeWidth: 6,
      outerRing: "#f38caf",
      innerRing: "#fff2aa",
      labelFill: "rgba(143, 66, 96, 0.86)",
      labelStroke: "rgba(255, 247, 252, 0.84)",
      labelFont: "800 34px system-ui, sans-serif",
    };
  }

  if (wheelSkin === "aqua") {
    return {
      plateSolid: "#efffff",
      plateSoft: "rgba(239, 255, 255, 0.95)",
      sliceStroke: "rgba(55, 145, 156, 0.34)",
      sliceStrokeWidth: 5,
      outerRing: "#46bfd0",
      innerRing: "#d9fff4",
      labelFill: "rgba(31, 101, 112, 0.86)",
      labelStroke: "rgba(241, 255, 253, 0.82)",
      labelFont: "800 34px system-ui, sans-serif",
    };
  }

  if (wheelSkin === "cream") {
    return {
      plateSolid: "#fff8df",
      plateSoft: "rgba(255, 248, 223, 0.96)",
      sliceStroke: "rgba(139, 111, 61, 0.28)",
      sliceStrokeWidth: 4,
      outerRing: "#c7a35a",
      innerRing: "#fff4cf",
      labelFill: "rgba(89, 70, 36, 0.86)",
      labelStroke: "rgba(255, 251, 232, 0.72)",
      labelFont: "750 34px system-ui, sans-serif",
    };
  }

  return {
    plateSolid: "#fffbeb",
    plateSoft: "rgba(255, 251, 232, 0.94)",
    sliceStroke: "rgba(162, 116, 37, 0.42)",
    sliceStrokeWidth: 5,
    outerRing: "#f1b83d",
    innerRing: "#fff6c8",
    labelFill: "rgba(122, 88, 22, 0.82)",
    labelStroke: "rgba(255, 251, 232, 0.72)",
    labelFont: "700 34px system-ui, sans-serif",
  };
}

function getContinuousRotationsPerSecond(speed: number): number {
  return 0.08 + speed * 0.13;
}

function drawHeartPointer(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  context.beginPath();
  context.moveTo(x, y + 70);
  context.bezierCurveTo(x - 92, y + 10, x - 62, y - 68, x, y - 24);
  context.bezierCurveTo(x + 62, y - 68, x + 92, y + 10, x, y + 70);
  context.closePath();
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(x - 16, y + 38);
  context.lineTo(x, y + 100);
  context.lineTo(x + 16, y + 38);
  context.stroke();
}

function drawPaperBackground(context: CanvasRenderingContext2D): void {
  const gradient = context.createLinearGradient(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  gradient.addColorStop(0, "#fff8df");
  gradient.addColorStop(0.48, "#ffe6a7");
  gradient.addColorStop(1, "#fff4cf");
  context.fillStyle = gradient;
  context.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
}

function drawBackgroundDoodles(context: CanvasRenderingContext2D): void {
  context.save();
  context.strokeStyle = "rgba(239, 177, 47, 0.42)";
  context.lineWidth = 8;

  [
    [118, 210, 30],
    [930, 250, 42],
    [140, 1120, 36],
    [944, 1088, 30],
  ].forEach(([x, y, size]) => drawStar(context, x, y, size));

  context.restore();
}

function drawCoverImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
): void {
  const scale = Math.max(STAGE_WIDTH / image.width, STAGE_HEIGHT / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const x = (STAGE_WIDTH - width) / 2;
  const y = (STAGE_HEIGHT - height) / 2;

  context.drawImage(image, x, y, width, height);
  context.fillStyle = "rgba(255, 247, 219, 0.28)";
  context.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
}

function drawBlob(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.beginPath();
  context.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
  context.fill();
  context.stroke();
}

function drawStar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  context.beginPath();

  for (let point = 0; point < 10; point += 1) {
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const length = point % 2 === 0 ? radius : radius * 0.45;
    const px = x + Math.cos(angle) * length;
    const py = y + Math.sin(angle) * length;

    if (point === 0) {
      context.moveTo(px, py);
    } else {
      context.lineTo(px, py);
    }
  }

  context.closePath();
  context.stroke();
}

function chunkLabel(label: string): string[] {
  const cleanLabel = label.trim() || "待定";

  if (cleanLabel.length <= 4) {
    return [cleanLabel];
  }

  return cleanLabel.match(/.{1,4}/g)?.slice(0, 3) ?? [cleanLabel];
}

function normalizeAngle(angle: number): number {
  const fullCircle = Math.PI * 2;

  return ((angle % fullCircle) + fullCircle) % fullCircle;
}

function getPointerLocalAngle(rotation: number): number {
  return normalizeAngle(POINTER_ANGLE - (rotation - Math.PI / 2));
}

function getCenterBiasedTargetRotation(
  startRotation: number,
  itemCount: number,
  extraTurns: number,
): number {
  const sliceAngle = (Math.PI * 2) / itemCount;
  const targetIndex = Math.floor(Math.random() * itemCount);
  const centerAngle = targetIndex * sliceAngle + sliceAngle / 2;
  const centerSafeJitter = (Math.random() - 0.5) * sliceAngle * 0.38;
  const desiredLocalAngle = centerAngle + centerSafeJitter;
  const targetRotationMod = normalizeAngle(-desiredLocalAngle);
  const startRotationMod = normalizeAngle(startRotation);
  const deltaToTarget = normalizeAngle(targetRotationMod - startRotationMod);

  return startRotation + extraTurns * Math.PI * 2 + deltaToTarget;
}

function getBoundarySpeedMultiplier(rotation: number, itemCount: number): number {
  const sliceAngle = (Math.PI * 2) / itemCount;
  const localAngle = getPointerLocalAngle(rotation);
  const positionInSlice = (localAngle % sliceAngle) / sliceAngle;
  const boundaryFactor = Math.abs(positionInSlice - 0.5) * 2;
  const easedBoundaryFactor = boundaryFactor * boundaryFactor;

  return 0.62 + easedBoundaryFactor * 0.95;
}

function easeOutCubic(value: number): number {
  return 1 - (1 - value) ** 3;
}
