/** Same-origin tabs can listen for habitat mutations (status, notes, photo). */
export const HABITATS_SYNC_CHANNEL = 'habitatscan:habitats-v1';

export function notifyHabitatsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent('habitats-changed'));
  } catch {
    /* ignore */
  }
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const bc = new BroadcastChannel(HABITATS_SYNC_CHANNEL);
    bc.postMessage({ type: 'refresh' });
    bc.close();
  } catch {
    /* ignore */
  }
}
