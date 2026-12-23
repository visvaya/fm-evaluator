import { persistUIState, scheduleTableRender } from './lib/uiBridge';
import { markHeadersDirty, store } from './store/tableStore';

export function setSort(col: string) {
  const current = store.currentSort;
  store.currentSort =
    current.col === col
      ? { col, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : { col, dir: 'desc' };
  store.currentPage = 1;
  markHeadersDirty();
  persistUIState();
  scheduleTableRender();
}

export function toggleHidden(id: string) {
  if (store.hiddenColumns.includes(id)) {
    store.hiddenColumns = store.hiddenColumns.filter((x: string) => x !== id);
  } else {
    store.hiddenColumns.push(id);
  }
  markHeadersDirty();
  store.currentPage = 1;
  persistUIState();
  scheduleTableRender();
}

export function togglePinned(id: string) {
  if (store.pinnedColumns.includes(id)) {
    store.pinnedColumns = store.pinnedColumns.filter((x: string) => x !== id);
  } else {
    store.pinnedColumns.push(id);
  }
  markHeadersDirty();
  store.currentPage = 1;
  persistUIState();
  scheduleTableRender();
}
