import {blankLedger} from './replenishment.mjs';

let connection;
const database = () => {
  if (!connection) connection = new Promise((resolve,reject) => {
    const request = indexedDB.open('genai-inventory-workspace',1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {connection = undefined; throw error;});
  return connection;
};

export async function readPlanning(key) {
  const db = await database();
  return new Promise((resolve,reject) => {
    const request = db.transaction('workspace','readonly').objectStore('workspace').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function writePlanning(key, transform) {
  const db = await database();
  return new Promise((resolve,reject) => {
    const transaction = db.transaction('workspace','readwrite');
    const table = transaction.objectStore('workspace');
    const request = table.get(key);
    let result, failure;
    request.onsuccess = () => {
      try {
        result = transform(request.result);
        table.put(result,key);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Could not save changes.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save changes.'));
  });
}

export async function applyPlanning(key, change) {
  const ledger = await writePlanning(key, saved => {
    const next = saved ?? blankLedger();
    change(next);
    return next;
  });
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('inventory-planning-changes');
    channel.postMessage(key);
    channel.close();
  }
  return ledger;
}

export async function planningKey(items, sample) {
  const identity = JSON.stringify([sample, [...items].sort((a,b) => a.sku.localeCompare(b.sku))]);
  if (!globalThis.crypto?.subtle) return 'inventory:' + identity;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return 'inventory:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
}
