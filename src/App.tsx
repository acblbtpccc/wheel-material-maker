import { useRef, useState } from "react";
import { SpinWheel, type SpinWheelHandle } from "./components/SpinWheel";
import {
  convertWebmToMp4,
  downloadBlob,
  recordCanvasAction,
} from "./lib/recorder";
import {
  extractPaletteFromImage,
  getDefaultPalette,
  remixPalette,
} from "./lib/palette";
import type {
  CenterMode,
  ExportMode,
  KeyframeMode,
  PointerStyle,
  RecordMode,
  WheelItem,
  WheelResult,
  WheelSkin,
} from "./types";

const DEFAULT_LABELS = [
  "洗碗一周",
  "请我奶茶",
  "给我跳舞",
  "打扫卫生",
  "再转一次",
  "陪我散步",
  "贴贴抱抱",
  "买小蛋糕",
];

function createInitialItems(): WheelItem[] {
  const colors = getDefaultPalette(DEFAULT_LABELS.length);

  return DEFAULT_LABELS.map((label, index) => ({
    id: crypto.randomUUID(),
    label,
    color: colors[index],
    locked: false,
  }));
}

export default function App() {
  const wheelRef = useRef<SpinWheelHandle | null>(null);
  const [items, setItems] = useState<WheelItem[]>(createInitialItems);
  const [itemCountDraft, setItemCountDraft] = useState(String(DEFAULT_LABELS.length));
  const [speed, setSpeed] = useState(5);
  const [durationSeconds, setDurationSeconds] = useState(5);
  const [holdSeconds, setHoldSeconds] = useState(1.2);
  const [fps, setFps] = useState(30);
  const [bitrateMbps, setBitrateMbps] = useState(40);
  const [recordMode, setRecordMode] = useState<RecordMode>("continuous");
  const [keyframeMode, setKeyframeMode] = useState<KeyframeMode>("all");
  const [exportMode, setExportMode] = useState<ExportMode>("transparent");
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [backgroundFileName, setBackgroundFileName] = useState<string | null>(null);
  const [centerMode, setCenterMode] = useState<CenterMode>("empty");
  const [centerImageUrl, setCenterImageUrl] = useState<string | null>(null);
  const [centerFileName, setCenterFileName] = useState<string | null>(null);
  const [chromaColor, setChromaColor] = useState("#00ff66");
  const [pointerStyle, setPointerStyle] = useState<PointerStyle>("classic");
  const [wheelSkin, setWheelSkin] = useState<WheelSkin>("sticker");
  const [result, setResult] = useState<WheelResult | null>(null);
  const [status, setStatus] = useState("准备好了，先转一下试试。");
  const [isBusy, setIsBusy] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [bulkImportText, setBulkImportText] = useState("");
  const bulkLabels = parseBulkLabels(bulkImportText);

  async function handleBackgroundUpload(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const nextUrl = URL.createObjectURL(file);

    setBackgroundUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }

      return nextUrl;
    });
    setBackgroundFileName(file.name);
    setStatus("正在根据背景图生成柔和配色...");

    try {
      const colors = await extractPaletteFromImage(nextUrl, items.length);

      applyPalette(colors);
      setStatus("背景已换好，转盘配色也跟着搭好了。");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "背景取色失败");
    }
  }

  function clearBackground(): void {
    setBackgroundUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }

      return null;
    });
    setBackgroundFileName(null);
    setStatus("已切回默认贴纸背景。");
  }

  function handleCenterUpload(event: React.ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const nextUrl = URL.createObjectURL(file);

    setCenterImageUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }

      return nextUrl;
    });
    setCenterFileName(file.name);
    setCenterMode("image");
    setStatus("中心图片已换好，导出时会一起录进去。");
  }

  function clearCenterImage(): void {
    setCenterImageUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }

      return null;
    });
    setCenterFileName(null);
    setCenterMode("empty");
    setStatus("中心已留空，可以后期再叠图片。");
  }

  async function regeneratePalette(): Promise<void> {
    setStatus("正在重新生成转盘配色...");

    if (backgroundUrl) {
      const colors = await extractPaletteFromImage(backgroundUrl, items.length);

      applyPalette(remixPalette(colors, items.length));
      setStatus("已用当前背景重新混搭色块，锁色的格子已保留。");
      return;
    }

    applyPalette(remixPalette(getDefaultPalette(items.length), items.length));
    setStatus("已重新生成一组贴纸配色，锁色的格子已保留。");
  }

  function applyPalette(colors: string[]): void {
    setItems((currentItems) =>
      currentItems.map((item, index) => ({
        ...item,
        color: item.locked ? item.color : colors[index % colors.length],
      })),
    );
  }

  function changeItemCount(count: number): void {
    const safeCount = Math.min(Math.max(count, 2), 18);

    setItemCountDraft(String(safeCount));
    setItems((currentItems) => {
      const colors = getDefaultPalette(safeCount);
      const nextItems = Array.from({ length: safeCount }, (_, index) => {
        const existing = currentItems[index];

        if (existing) {
          return existing;
        }

        return {
          id: crypto.randomUUID(),
          label: `选项 ${index + 1}`,
          color: colors[index],
          locked: false,
        };
      });

      return nextItems;
    });
  }

  function applyItemCountDraft(): void {
    const parsedCount = Number.parseInt(itemCountDraft, 10);

    if (!Number.isFinite(parsedCount)) {
      setItemCountDraft(String(items.length));
      return;
    }

    changeItemCount(parsedCount);
  }

  function updateItem(id: string, patch: Partial<WheelItem>): void {
    setItems((currentItems) =>
      currentItems.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addItem(): void {
    const nextCount = items.length + 1;
    const colors = getDefaultPalette(nextCount);

    setItems((currentItems) => [
      ...currentItems,
      {
        id: crypto.randomUUID(),
        label: `选项 ${nextCount}`,
        color: colors[nextCount - 1],
        locked: false,
      },
    ]);
    setItemCountDraft(String(nextCount));
  }

  function removeItem(id: string): void {
    setItems((currentItems) => {
      if (currentItems.length <= 2) {
        return currentItems;
      }

      const nextItems = currentItems.filter((item) => item.id !== id);

      setItemCountDraft(String(nextItems.length));

      return nextItems;
    });
  }

  function importBulkItems(mode: "replace" | "append"): void {
    if (bulkLabels.length === 0) {
      setStatus("还没有识别到可导入的选项。");
      return;
    }

    setItems((currentItems) => {
      const baseItems = mode === "append" ? currentItems : [];
      const availableCount = Math.max(0, 18 - baseItems.length);
      const acceptedLabels = bulkLabels.slice(0, availableCount);
      const colors = getDefaultPalette(baseItems.length + acceptedLabels.length);
      const importedItems = acceptedLabels.map((label, index) => ({
        id: crypto.randomUUID(),
        label,
        color: colors[baseItems.length + index],
        locked: false,
      }));

      const nextItems = [...baseItems, ...importedItems];

      setItemCountDraft(String(nextItems.length));

      return nextItems;
    });
    setIsBulkImportOpen(false);
    setStatus(
      `已${mode === "replace" ? "替换" : "追加"} ${Math.min(
        bulkLabels.length,
        mode === "append" ? 18 - items.length : 18,
      )} 个选项，最多保留 18 个色块。`,
    );
  }

  async function spinOnce(): Promise<void> {
    const wheel = wheelRef.current;

    if (!wheel || isBusy) {
      return;
    }

    setStatus("转盘转起来了...");
    const nextResult = await wheel.spin();

    setStatus(`停在了「${nextResult.item.label}」。`);
    setIsLooping(false);
  }

  function startLooping(): void {
    const wheel = wheelRef.current;

    if (!wheel || isBusy) {
      return;
    }

    wheel.startContinuous();
    setIsLooping(true);
    setStatus("转盘正在连续旋转，可以直接录素材。");
  }

  function stopLooping(): void {
    const wheel = wheelRef.current;

    if (!wheel) {
      return;
    }

    const nextResult = wheel.stopContinuous();

    setIsLooping(false);
    setStatus(`连续旋转已停止，当前指向「${nextResult.item.label}」。`);
  }

  async function recordWebm(): Promise<void> {
    const blob = await recordSpin();

    if (!blob) {
      return;
    }

    downloadBlob(blob, `${buildFilename()}.webm`);
    setStatus("WebM 素材已导出。");
  }

  async function recordMp4(): Promise<void> {
    const blob = await recordSpin();

    if (!blob) {
      return;
    }

    setIsBusy(true);
    setStatus("正在浏览器里加载 ffmpeg.wasm 并转成 MP4，第一次会慢一点...");

    try {
      const mp4Blob = await convertWebmToMp4(blob, {
        fps,
        keyframeMode,
      });

      downloadBlob(mp4Blob, `${buildFilename()}.mp4`);
      setStatus("MP4 素材已导出。");
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "MP4 转码失败，请确认当前浏览器支持 WebAssembly。",
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function recordSpin(): Promise<Blob | null> {
    const wheel = wheelRef.current;
    const canvas = wheel?.getCanvas();

    if (!wheel || !canvas || isBusy) {
      return null;
    }

    setIsBusy(true);
    setStatus(
      `正在录制${getExportModeLabel(exportMode)}${getRecordModeLabel(
        recordMode,
      )}素材...`,
    );

    try {
      return await recordCanvasAction(
        canvas,
        {
          fps,
          holdMs: holdSeconds * 1000,
          videoBitsPerSecond: bitrateMbps * 1_000_000,
        },
        async () => {
          if (recordMode === "continuous") {
            wheel.startContinuous();
            setIsLooping(true);
            await delay(durationSeconds * 1000);
            wheel.stopContinuous();
            setIsLooping(false);
            return;
          }

          await wheel.spin();
          setIsLooping(false);
        },
      );
    } finally {
      setIsBusy(false);
    }
  }

  function buildFilename(): string {
    const time = new Date().toISOString().replace(/[:.]/g, "-");

    return `rourou-wheel-${exportMode}-${recordMode}-${time}`;
  }

  return (
    <main className="app-shell">
      <section className="hero-card">
        <p className="eyebrow">React 19 / Canvas / ffmpeg.wasm MP4</p>
        <h1>肉肉大转盘素材机</h1>
        <p className="hero-copy">
          做一个可以直接丢进剪辑软件的转盘素材：能换背景、自动搭配色块、
          调速度，也能导出带背景、透明尝试或纯色抠像底版本。
        </p>
      </section>

      <section className="workspace">
        <div className="preview-card">
          <SpinWheel
            backgroundUrl={backgroundUrl}
            centerImageUrl={centerImageUrl}
            centerMode={centerMode}
            chromaColor={chromaColor}
            durationMs={durationSeconds * 1000}
            exportMode={exportMode}
            items={items}
            onResult={setResult}
            pointerStyle={pointerStyle}
            ref={wheelRef}
            renderFps={fps}
            speed={speed}
            wheelSkin={wheelSkin}
          />
          <div className="result-card">
            <span>当前结果</span>
            <strong>{result?.item.label ?? "还没转"}</strong>
          </div>
        </div>

        <aside className="control-panel">
          <div className="panel-section">
            <div className="panel-heading-row">
              <h2>转盘内容</h2>
              <button type="button" onClick={() => setIsBulkImportOpen(true)}>
                批量导入
              </button>
            </div>
            <label className="field">
              色块数量
              <input
                inputMode="numeric"
                max={18}
                min={2}
                type="number"
                value={itemCountDraft}
                onBlur={applyItemCountDraft}
                onChange={(event) => setItemCountDraft(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                }}
              />
            </label>
            <div className="item-list">
              {items.map((item, index) => (
                <div className="item-row" key={item.id}>
                  <span className="item-index">{index + 1}</span>
                  <input
                    className="item-label-input"
                    value={item.label}
                    onChange={(event) =>
                      updateItem(item.id, { label: event.target.value })
                    }
                  />
                  <input
                    aria-label={`${item.label} 的色块颜色`}
                    className="item-color-input"
                    type="color"
                    value={item.color}
                    onChange={(event) =>
                      updateItem(item.id, { color: event.target.value })
                    }
                  />
                  <button
                    aria-pressed={item.locked}
                    className={`lock-toggle ${
                      item.locked ? "lock-toggle--active" : ""
                    }`}
                    type="button"
                    onClick={() => updateItem(item.id, { locked: !item.locked })}
                  >
                    {item.locked ? "已锁色" : "锁色"}
                  </button>
                  <button
                    className="delete-item-button"
                    type="button"
                    onClick={() => removeItem(item.id)}
                  >
                    删
                  </button>
                </div>
              ))}
            </div>
            <button type="button" onClick={addItem}>
              加一个选项
            </button>
            <p className="hint hint--compact">
              锁色表示“自动重新配色时保留这个色块”，你仍然可以手动点颜色改它。
            </p>
          </div>

          <div className="panel-section">
            <h2>背景和配色</h2>
            <label className="upload-box">
              <span className="upload-title">上传背景图</span>
              <span className="upload-button">选择图片</span>
              <span className="upload-filename">
                {backgroundFileName ?? "还没有选择背景"}
              </span>
              <input
                accept="image/*"
                className="file-input"
                type="file"
                onChange={handleBackgroundUpload}
              />
            </label>
            <div className="button-row">
              <button type="button" onClick={regeneratePalette}>
                重新搭配色块
              </button>
              <button type="button" onClick={clearBackground}>
                清掉背景
              </button>
            </div>
          </div>

          <div className="panel-section">
            <h2>中心和指针</h2>
            <label className="field">
              转盘样式
              <select
                value={wheelSkin}
                onChange={(event) =>
                  setWheelSkin(event.target.value as WheelSkin)
                }
              >
                <option value="sticker">暖黄贴纸</option>
                <option value="candy">糖果粉彩</option>
                <option value="aqua">清爽蓝绿</option>
                <option value="cream">简洁奶油</option>
              </select>
            </label>
            <label className="field">
              中心内容
              <select
                value={centerMode}
                onChange={(event) =>
                  setCenterMode(event.target.value as CenterMode)
                }
              >
                <option value="mascot">默认贴纸熊</option>
                <option value="empty">留空，后期叠图</option>
                <option value="image">使用上传图片</option>
              </select>
            </label>
            <label className="upload-box">
              <span className="upload-title">上传中心图片</span>
              <span className="upload-button">选择图片</span>
              <span className="upload-filename">
                {centerFileName ?? "可以上传 logo、角色或留空"}
              </span>
              <input
                accept="image/*"
                className="file-input"
                type="file"
                onChange={handleCenterUpload}
              />
            </label>
            <label className="field field--spaced">
              指针样式
              <select
                value={pointerStyle}
                onChange={(event) =>
                  setPointerStyle(event.target.value as PointerStyle)
                }
              >
                <option value="classic">经典三角</option>
                <option value="arrow">箭头</option>
                <option value="heart">爱心</option>
              </select>
            </label>
          </div>

          <div className="panel-section">
            <h2>转动参数</h2>
            <label className="field">
              转速：{speed}（连续约 {getContinuousRotationsPerSecond(speed)} 圈/秒）
              <input
                max={10}
                min={1}
                type="range"
                value={speed}
                onChange={(event) => setSpeed(Number(event.target.value))}
              />
            </label>
            <label className="field">
              转动时长：{durationSeconds.toFixed(1)} 秒
              <input
                max={12}
                min={2}
                step={0.5}
                type="range"
                value={durationSeconds}
                onChange={(event) =>
                  setDurationSeconds(Number(event.target.value))
                }
              />
            </label>
            <label className="field">
              结果停留：{holdSeconds.toFixed(1)} 秒
              <input
                max={4}
                min={0.5}
                step={0.1}
                type="range"
                value={holdSeconds}
                onChange={(event) => setHoldSeconds(Number(event.target.value))}
              />
            </label>
            <div className="button-row">
              <button disabled={isBusy || isLooping} type="button" onClick={startLooping}>
                开始连续转
              </button>
              <button disabled={!isLooping} type="button" onClick={stopLooping}>
                停止连续转
              </button>
            </div>
          </div>

          <div className="panel-section">
            <h2>导出素材</h2>
            <label className="field">
              导出模式
              <select
                value={exportMode}
                onChange={(event) => setExportMode(event.target.value as ExportMode)}
              >
                <option value="background">带背景</option>
                <option value="transparent">无背景 / 透明尝试</option>
                <option value="chroma">纯色抠像底</option>
              </select>
            </label>
            <label className="field">
              录制方式
              <select
                value={recordMode}
                onChange={(event) =>
                  setRecordMode(event.target.value as RecordMode)
                }
              >
                <option value="landing">抽奖式，转到结果停下</option>
                <option value="continuous">连续旋转，按时长录一段</option>
              </select>
            </label>
            {exportMode === "chroma" ? (
              <label className="field">
                抠像底色
                <input
                  type="color"
                  value={chromaColor}
                  onChange={(event) => setChromaColor(event.target.value)}
                />
              </label>
            ) : null}
            <label className="field">
              录制/预览 FPS
              <input
                max={60}
                min={24}
                step={6}
                type="number"
                value={fps}
                onChange={(event) => setFps(Number(event.target.value))}
              />
            </label>
            <label className="field">
              MP4 关键帧
              <select
                value={keyframeMode}
                onChange={(event) =>
                  setKeyframeMode(event.target.value as KeyframeMode)
                }
              >
                <option value="platform">平台标准：每 1 秒</option>
                <option value="pause">暂停友好：每 0.5 秒</option>
                <option value="all">剪辑友好：每一帧</option>
              </select>
            </label>
            <label className="field">
              WebM 清晰度：{bitrateMbps} Mbps
              <input
                max={40}
                min={6}
                step={2}
                type="range"
                value={bitrateMbps}
                onChange={(event) => setBitrateMbps(Number(event.target.value))}
              />
            </label>
            <div className="button-row button-row--strong">
              <button disabled={isBusy} type="button" onClick={spinOnce}>
                只转一次
              </button>
              <button disabled={isBusy} type="button" onClick={recordWebm}>
                导出 WebM
              </button>
              <button disabled={isBusy} type="button" onClick={recordMp4}>
                导出 MP4
              </button>
            </div>
            <p className="hint">
              想让用户暂停时更容易停到清楚画面，建议用连续旋转 + 较慢转速 +
              暂停友好关键帧。如果页面预览卡，先把 FPS 降到 24 或 30；
              每帧关键帧更适合进剪辑软件，但文件会更大。透明 WebM 在部分播放器里会显示黑底；
              MP4 不保留透明通道，透明素材更稳的做法是用纯色抠像底。
            </p>
          </div>

          <p className="status-line">{status}</p>
        </aside>
      </section>

      {isBulkImportOpen ? (
        <div className="modal-backdrop" role="presentation">
          <section
            aria-labelledby="bulk-import-title"
            className="bulk-modal"
            role="dialog"
          >
            <div className="panel-heading-row">
              <h2 id="bulk-import-title">批量导入选项</h2>
              <button type="button" onClick={() => setIsBulkImportOpen(false)}>
                关闭
              </button>
            </div>
            <p className="hint">
              复制文本到下面，每行一个选项；空行、编号和项目符号会自动忽略。
            </p>
            <textarea
              autoFocus
              className="bulk-textarea"
              placeholder={"洗碗一周\n请我奶茶\n再转一次"}
              value={bulkImportText}
              onChange={(event) => setBulkImportText(event.target.value)}
            />
            <div className="bulk-preview">
              已识别 {bulkLabels.length} 个选项
              {bulkLabels.length > 0 ? `：${bulkLabels.slice(0, 5).join("、")}` : ""}
              {bulkLabels.length > 5 ? "..." : ""}
            </div>
            <div className="modal-actions">
              <button
                disabled={bulkLabels.length === 0}
                type="button"
                onClick={() => importBulkItems("replace")}
              >
                替换当前选项
              </button>
              <button
                disabled={bulkLabels.length === 0 || items.length >= 18}
                type="button"
                onClick={() => importBulkItems("append")}
              >
                追加到末尾
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function parseBulkLabels(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^[-*•]+\s*/, "")
        .replace(/^\d+[.、)\-\s]+/, "")
        .trim(),
    )
    .filter((line, index, lines) => line.length > 0 && lines.indexOf(line) === index)
    .slice(0, 18);
}

function getExportModeLabel(mode: ExportMode): string {
  if (mode === "transparent") {
    return "无背景";
  }

  if (mode === "chroma") {
    return "纯色底";
  }

  return "带背景";
}

function getRecordModeLabel(mode: RecordMode): string {
  return mode === "continuous" ? "连续旋转" : "抽奖停靠";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function getContinuousRotationsPerSecond(speed: number): string {
  return (0.08 + speed * 0.13).toFixed(2);
}
