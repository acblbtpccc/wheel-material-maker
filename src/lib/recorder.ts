import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";

export type RecordingOptions = {
  fps: number;
  holdMs: number;
  videoBitsPerSecond: number;
};

let ffmpegPromise: Promise<FFmpeg> | null = null;

export async function recordCanvasAction(
  canvas: HTMLCanvasElement,
  options: RecordingOptions,
  action: () => Promise<void>,
): Promise<Blob> {
  const stream = canvas.captureStream(options.fps);
  const mimeType = getSupportedMimeType();
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond: options.videoBitsPerSecond,
  };

  if (mimeType) {
    recorderOptions.mimeType = mimeType;
  }

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: BlobPart[] = [];
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };
    recorder.onerror = () => reject(new Error("浏览器录制失败"));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    };
  });

  recorder.start(100);
  await action();
  await delay(options.holdMs);
  recorder.stop();
  stream.getTracks().forEach((track) => track.stop());

  return finished;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export type Mp4ConvertOptions = {
  fps: number;
  keyframeMode: string;
};

export async function convertWebmToMp4(
  blob: Blob,
  options: Mp4ConvertOptions,
): Promise<Blob> {
  const ffmpeg = await getFfmpeg();
  const inputName = `input-${Date.now()}.webm`;
  const outputName = `output-${Date.now()}.mp4`;
  const gop = getKeyframeGop(options.keyframeMode, options.fps);

  await ffmpeg.writeFile(inputName, await fetchFile(blob));
  await ffmpeg.exec([
    "-i",
    inputName,
    "-r",
    String(options.fps),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-g",
    String(gop),
    "-keyint_min",
    String(gop),
    "-sc_threshold",
    "0",
    "-movflags",
    "+faststart",
    "-pix_fmt",
    "yuv420p",
    outputName,
  ]);

  const data = await ffmpeg.readFile(outputName);
  const mp4Data =
    typeof data === "string" ? new TextEncoder().encode(data) : copyBytes(data);

  await ffmpeg.deleteFile(inputName);
  await ffmpeg.deleteFile(outputName);

  return new Blob([mp4Data.buffer], { type: "video/mp4" });
}

function getSupportedMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];

  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? "";
}

function copyBytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const copied = new Uint8Array(data.byteLength);

  copied.set(data);

  return copied;
}

async function getFfmpeg(): Promise<FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = loadFfmpeg();
  }

  return ffmpegPromise;
}

async function loadFfmpeg(): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();

  await ffmpeg.load({
    coreURL,
    wasmURL,
  });

  return ffmpeg;
}

function getKeyframeGop(mode: string, fps: number): number {
  const normalizedFps = Math.min(Math.max(Math.round(fps), 24), 60);

  if (mode === "all") {
    return 1;
  }

  if (mode === "platform") {
    return normalizedFps;
  }

  return Math.max(1, Math.round(normalizedFps / 2));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
