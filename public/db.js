const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

function openDB() {
  return new Promise(function (resolve, reject) {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = function () {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
      }
    };

    request.onsuccess = function () {
      resolve(request.result);
    };
    request.onerror = function () {
      reject(request.error);
    };
  });
}

function runStore(storeName, mode, action) {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = action(store);

      let result;
      if (req) {
        req.onsuccess = function () {
          result = req.result;
        };
      }

      tx.oncomplete = function () {
        resolve(result);
      };
      tx.onerror = function () {
        reject(tx.error || (req ? req.error : new Error('tx error')));
      };
    });
  });
}

export function getAllTasks() {
  return runStore('tasks', 'readonly', function (store) {
    return store.getAll();
  });
}

export function putTask(task) {
  return runStore('tasks', 'readwrite', function (store) {
    return store.put(task);
  });
}

export function deleteTaskLocal(id) {
  return runStore('tasks', 'readwrite', function (store) {
    return store.delete(id);
  });
}

export function replaceAllSyncedTasks(serverTasks) {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      const tx = db.transaction('tasks', 'readwrite');
      const store = tx.objectStore('tasks');

      store.getAll().then(function (localTasks) {
        const pendingIds = {};
        for (let i = 0; i < localTasks.length; i++) {
          if (localTasks[i].syncStatus === 'pending') {
            pendingIds[localTasks[i].id] = true;
          }
        }

        store.clear();

        for (let i = 0; i < serverTasks.length; i++) {
          const t = serverTasks[i];
          store.put({
            id: t.id,
            title: t.title,
            priority: t.priority,
            done: !!t.done,
            updatedAt: t.updatedAt,
            syncStatus: 'synced'
          });
        }

        const pendingList = localTasks.filter(function (t) {
          return pendingIds[t.id];
        });
        for (let i = 0; i < pendingList.length; i++) {
          store.put(pendingList[i]);
        }
      });

      tx.oncomplete = function () {
        resolve();
      };
      tx.onerror = function () {
        reject(tx.error);
      };
    });
  });
}

export function enqueueOp(op) {
  return runStore('outbox', 'readwrite', function (store) {
    return store.add(op);
  });
}

export function getOutbox() {
  return runStore('outbox', 'readonly', function (store) {
    return store.getAll();
  });
}

export function removeOp(opId) {
  return runStore('outbox', 'readwrite', function (store) {
    return store.delete(opId);
  });
}

export function updateOp(op) {
  return runStore('outbox', 'readwrite', function (store) {
    return store.put(op);
  });
}