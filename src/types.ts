export type ExportMode = "background" | "transparent" | "chroma";
export type CenterMode = "mascot" | "empty" | "image";
export type PointerStyle = "classic" | "arrow" | "heart";
export type RecordMode = "landing" | "continuous";
export type KeyframeMode = "platform" | "pause" | "all";
export type WheelSkin = "sticker" | "candy" | "aqua" | "cream";

export type WheelItem = {
  id: string;
  label: string;
  color: string;
  locked: boolean;
};

export type WheelResult = {
  item: WheelItem;
  index: number;
};
