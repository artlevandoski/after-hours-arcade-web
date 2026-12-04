// Shared look-and-feel values. Change colors and fonts here, not throughout the code.

export const COLORS = {
  background: 0x11101c,
  panelFill: 0x1c152b,
  panelBorder: 0x53376a,
  yellow: 0xffd96a,
  pink: 0xff3f9a,
  white: 0xffffff,
  highlight: 0xe31a83, // reachable squares
  destination: 0xffdd6a,
};

/** Player 1-4 colors, sampled from the board art */
export const PLAYER_COLORS = [0x55e7ff, 0xff67bb, 0x92ed9a, 0xffaa66];
export const PLAYER_CSS = ["#55e7ff", "#ff67bb", "#92ed9a", "#ffaa66"];

export const FONT = 'system-ui, "Segoe UI", Roboto, sans-serif';

/** Board grid geometry inside the board-grid artwork (pixels, unscaled) */
export const BOARD = {
  width: 1210,
  height: 850,
  originX: 5,
  originY: 5,
  cell: 120,
};
