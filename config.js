// bean/back — tunable settings.
// Every value here can also be changed live: press D to open the tuning panel.
// Panel changes are saved in this browser (localStorage); "reset" goes back to these defaults.

export const DEFAULTS = {
  // expressions (MediaPipe blendshape scores, 0–1)
  smile: 0.15,        // smile above this pours beans (rate grows with the smile)
  startSmile: 0.35,   // in idle, hold a smile this big for 0.5 s to start a round
  surpriseJaw: 0.45,  // mouth open this wide...
  surpriseHold: 0.35, // ...for this many seconds pops one big bean
  kiss: 0.8,          // pout (mouthPucker), with the mouth closed
  wink: 0.15,         // one eye at least this much more closed than the other
  angry: 0.25,        // brows down
  blankSec: 5,        // no expression this long = blank (grid melts)

  // voice
  talkMin: 0.012,     // mic level (RMS) that always counts as talking
  talkFloorX: 3,      // ...or this many times the room's noise floor

  // look and flow
  cell: 12,           // pixel size of the mirror, in canvas px
  faceDark: 0.62,     // face pixels darker than this share of the face's average brightness turn black (eyes, brows, mouth)
  clothesDark: 0.45,  // same for clothes
  maxFaces: 4,
  leaveSec: 5,        // nobody in view this long ends the round
  summarySec: 10,     // summary screen stays locked this long
  maxBeans: 300,
};

const KEY = 'beanback.cfg.v2';

export function loadConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { saved = {}; }
  return { ...DEFAULTS, ...saved };
}

export function saveConfig(cfg) {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* private mode: keep in memory only */ }
}

export function resetConfig() {
  try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  return { ...DEFAULTS };
}

// sliders shown in the tuning panel: [key, label, min, max, step]
export const PANEL = [
  ['smile', 'smile', 0.05, 0.6, 0.01],
  ['startSmile', 'start smile', 0.1, 0.8, 0.01],
  ['surpriseJaw', 'surprise (jaw)', 0.2, 0.9, 0.01],
  ['kiss', 'kiss (pout)', 0.3, 1, 0.01],
  ['wink', 'wink (eye diff)', 0.05, 0.5, 0.01],
  ['angry', 'angry (brow)', 0.05, 0.6, 0.01],
  ['blankSec', 'blank after s', 2, 15, 1],
  ['talkMin', 'talk min level', 0.002, 0.08, 0.001],
  ['talkFloorX', 'talk × noise', 1.5, 8, 0.1],
  ['cell', 'pixel size', 6, 30, 1],
  ['faceDark', 'face dark (lower = less black)', 0.3, 0.95, 0.01],
  ['clothesDark', 'clothes dark', 0.2, 0.9, 0.01],
  ['leaveSec', 'end after away s', 2, 15, 1],
  ['summarySec', 'summary s', 4, 20, 1],
];
