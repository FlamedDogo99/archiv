function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("ResourceDB", 1);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("resources")) {
        const resourceStore = db.createObjectStore("resources", { keyPath: ["key", "group"] });
        resourceStore.createIndex("by_group", "group");
      }
      if (!db.objectStoreNames.contains("metadata")) {
        const metadataStore = db.createObjectStore("metadata", { keyPath: ["key", "group"]});
        metadataStore.createIndex("by_group", "group");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function put(entry, group) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["resources", "metadata"], "readwrite");
    tx.objectStore("resources").put({
      group: group,
      key: entry.key,
      body: entry.body,
      postData: entry.postData,
      headers: entry.postData,
    });
    tx.objectStore("metadata").put({
      group: group,
      key: entry.key,
      url: entry.url,
      status: entry.status,
      contentType: entry.contentType,
      method: entry.method,
      time: entry.time
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function get(key, group) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["resources", "metadata"], "readonly");
    const resourceStore = tx.objectStore("resources");
    const metadataStore = tx.objectStore("metadata");
    const resourcesReq = resourceStore.get([key, group]);
    const metadataReq = metadataStore.get([key, group]);
    tx.oncomplete = () => {
      const resources = resourcesReq.result;
      const metadata = metadataReq.result;

      if (!resources || !metadata) {
        console.warn("Missing data for key, group: ", key, group);
        return resolve(null);
      }
      resolve({key, ...resources, ...metadata});
    }
    tx.onerror = () => reject(tx.error);
  });
}

export async function remove(key, group) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["resources", "metadata"], "readwrite");
    const resourceStore = tx.objectStore("resources");
    const metadataStore = tx.objectStore("metadata");

    resourceStore.delete([key, group]);
    metadataStore.delete([key, group]);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeGroup(group) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["resources", "metadata"], "readwrite");
    const resourcesStore = tx.objectStore("resources");
    const metadataStore = tx.objectStore("metadata");

    const resIndex = resourcesStore.index("by_group");
    const resCursorReq = resIndex.openCursor(IDBKeyRange.only(group));
    resCursorReq.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    }

    const metaIndex = metadataStore.index("by_group");
    const metaCursorReq = metaIndex.openCursor(IDBKeyRange.only(group));
    metaCursorReq.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function* getAllMetadata(group) {
  const db = await openDB();
  const tx = db.transaction("metadata", "readwrite");
  const store = tx.objectStore("metadata");
  const index = store.index("by_group");
  const request = index.openCursor(IDBKeyRange.only(group));

  while (true) {
    const cursor = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (!cursor) break;
    yield cursor.value;
    cursor.continue(); // advances same request; next loop awaits onsuccess again
  }
}

export async function* getAllGroups() {
  const db = await openDB();
  const tx = db.transaction("metadata", "readonly");
  const store = tx.objectStore("metadata");
  const index = store.index("by_group");
  let seen = new Set();
  const request = index.openCursor();
  while(true) {
    const cursor = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if(!cursor) break;
    const group = cursor.value.group;
    if (!seen.has(group)) {
      seen.add(group);
      yield group;
    }
    cursor.continue();
  }
}

export async function groupExists(group) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("metadata", "readonly");
    const store = tx.objectStore("metadata");
    const index = store.index("by_group");
    const request = index.openCursor(IDBKeyRange.only(group));

    request.onsuccess = (event) => {
      const cursor = event.target.result;
      resolve(!!cursor);
    };
    request.onerror = () => reject(request.error);
  });
}