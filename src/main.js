import './styles/main.css';
import { ALBUMS } from './data/albums.js';
import { CDStage } from './three/CDStage.js';
import { EditorialUI } from './ui/EditorialUI.js';

const canvas = document.getElementById('stage-canvas');

let stage = null;

const ui = new EditorialUI(ALBUMS, {
  onStep: (delta) => stage?.stepBy(delta),
  onJumpTo: (idx) => stage?.jumpToAlbum(idx),
  onToggleInspect: () => stage?.setInspectMode(!stage.inspectMode),
  onExitInspect: () => stage?.setInspectMode(false),
  onFlipDisc: () => stage?.flipInspectDisc(),
});

const INITIAL_INDEX = 1; // Open on Daft Punk — Random Access Memories for dramatic studio contrast

stage = new CDStage(
  canvas,
  ALBUMS,
  {
    isModalOpen: () => ui.isIndexOpen(),
    onActiveChange: (idx) => {
      ui.showAlbum(idx, false);
    },
    onInspectChange: (active, album) => {
      ui.setInspectState(active, album);
    },
  },
  INITIAL_INDEX
);

// Mount initial hero album typography
ui.showAlbum(INITIAL_INDEX, true);
