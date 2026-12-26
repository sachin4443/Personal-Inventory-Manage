/* AI Smart Listing: the unsaved new listing (details AND photos) kept on this device, so it can be resumed after the
   page is closed, the app is killed or the network drops. One draft per signed-in shop; removed once the product is saved. */
const DB = 'sh-listing-drafts'; const STORE = 'drafts';
function open() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no storage')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode); const st = tx.objectStore(STORE);
    const req = fn(st);
    tx.oncomplete = () => { db.close(); res(req && req.result); }; tx.onerror = () => { db.close(); rej(tx.error); };
  });
}
/** draft: { form, step, photos: [{ key, display, original, thumb, role, meta }] } */
export async function saveDraft(slot, draft) {
  try { await run('readwrite', (st) => st.put({ ...draft, at: Date.now() }, slot)); return true; } catch (e) { return false; }
}
export async function loadDraft(slot) { try { return (await run('readonly', (st) => st.get(slot))) || null; } catch (e) { return null; } }
export async function clearDraft(slot) { try { await run('readwrite', (st) => st.delete(slot)); } catch (e) { /* nothing kept */ } }
