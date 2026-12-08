/* IndexedDB belongs to the extension origin and is opened only by its worker. */
(function (root) {
  'use strict';

  const DB_NAME = 'better-crowdmark-local';
  const DB_VERSION = 3;
  const DAY = 86400000;
  let connection;

  function upgrade(db, transaction, oldVersion) {
    if (oldVersion < 1) {
      const records = db.createObjectStore('records', { keyPath: ['student', 'kind', 'id'] });
      records.createIndex('student', 'student');
      records.createIndex('updatedAt', 'updatedAt');
      db.createObjectStore('control');
    }
    if (oldVersion < 2) {
      transaction.objectStore('records').createIndex('feedback', 'feedbackKeys', { multiEntry: true });
    }
    if (oldVersion > 0 && oldVersion < 3) {
      const request = transaction.objectStore('records').openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const previous = cursor.value;
        const migrated = CBFCacheModel.migrateGrades(previous);
        if (migrated !== previous) cursor.update(migrated);
        cursor.continue();
      };
    }
  }

  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, DB_VERSION);
      let blocked = false;
      request.onupgradeneeded = event => upgrade(request.result, request.transaction, event.oldVersion);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Close other BetterCrowdmark views and retry.'));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function transaction(mode, run) {
    const db = await open();
    const tx = db.transaction(['records', 'control'], mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('Local cache transaction cancelled.'));
    });
    // Attach the rejection handler before individual request promises settle.
    done.catch(() => {});
    try {
      const result = await run(tx.objectStore('records'), tx.objectStore('control'));
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Already finished. */ }
      await done.catch(() => {});
      throw error;
    }
  }

  async function prune(store, now, limit) {
    const index = store.index('updatedAt');
    const expired = await requestResult(index.getAllKeys(root.IDBKeyRange.upperBound(now - CBFCacheModel.MAX_AGE, true)));
    for (const key of expired) store.delete(key);
    const count = await requestResult(store.count());
    if (count > limit) {
      const oldest = await requestResult(index.getAllKeys(null, count - limit));
      for (const key of oldest) store.delete(key);
    }
  }

  async function save(entries, observedAt, now) {
    const write = () => transaction('readwrite', async (store, control) => {
      const clearedAt = await requestResult(control.get('clearedAt')) || 0;
      if (observedAt <= clearedAt || !entries.length) return false;
      const watermarks = new Map(await requestResult(control.get('observations')) || []);
      const stamps = new Map(await requestResult(control.get('syncTimes')) || []);
      await prune(store, now, CBFCacheModel.MAX_RECORDS);
      let updated = 0, checked = 0;
      for (const entry of entries) {
        const key = [entry.student, entry.kind, entry.id];
        const observationKey = JSON.stringify(key);
        const previous = await requestResult(store.get(key));
        // Keep the observation fence even when the data row does not need rewriting.
        if (Math.max(previous?.observedAt || 0, watermarks.get(observationKey) || 0) > entry.capturedAt) continue;
        checked++;
        watermarks.delete(observationKey);
        watermarks.set(observationKey, entry.capturedAt);
        const next = CBFCacheModel.merge(previous, entry, now);
        const changed = !previous || recordContent(previous) !== recordContent(next);
        if (changed || now - previous.updatedAt >= DAY) {
          const { capturedAt, ...data } = next;
          store.put({ ...data, observedAt: entry.capturedAt });
        }
        if (changed) updated++;
      }
      if (!checked) return false;
      const student = entries[0].student;
      stamps.delete(student);
      stamps.set(student, now);
      control.put([...watermarks].slice(-CBFCacheModel.MAX_RECORDS * 2), 'observations');
      control.put([...stamps].slice(-CBFCacheModel.MAX_RECORDS), 'syncTimes');
      await prune(store, now, CBFCacheModel.MAX_RECORDS);
      return { updated, checked, lastSync: now };
    });
    try { return await write(); }
    catch (error) {
      if (error?.name !== 'QuotaExceededError') throw error;
      await transaction('readwrite', store => prune(store, now, Math.floor(CBFCacheModel.MAX_RECORDS / 2)));
      return write();
    }
  }

  function recordContent({ updatedAt, observedAt, capturedAt, ...data }) {
    return JSON.stringify(data);
  }

  function status(student, feedbackKeys, now, assessmentId, overview = false, courseId = null) {
    return transaction('readonly', async (store, control) => {
      const inCourse = row => !courseId || (row.kind === 'course' ? row.id === courseId : row.courseId === courseId);
      const all = (await requestResult(store.index('student').getAll(student))).filter(inCourse);
      const observed = courseId ? 0 : new Map(await requestResult(control.get('syncTimes')) || []).get(student) || 0;
      const stamp = all.reduce((latest, row) => Math.max(latest, row.updatedAt), observed);
      const assessment = all.find(row => row.kind === 'assessment' && row.id === assessmentId
        && row.updatedAt >= now - CBFCacheModel.MAX_AGE);
      const rows = feedbackKeys.length
        ? await Promise.all(feedbackKeys.map(key => requestResult(store.index('feedback').getAll(student + ':' + key))))
        : [all];
      const matchingIds = rows.slice(1).map(matches => new Set(matches.map(row => row.id)));
      const fresh = rows[0].filter(row => inCourse(row) && row.updatedAt >= now - CBFCacheModel.MAX_AGE
        && matchingIds.every(ids => ids.has(row.id)));
      return {
        ...(overview ? { overview: all.filter(row => row.updatedAt >= now - CBFCacheModel.MAX_AGE)
          .map(({ id, kind, courseId, metadata }) => ({ id, kind, courseId, ...metadata })) } : {}),
        lastSync: all.length && stamp >= now - CBFCacheModel.MAX_AGE ? stamp : null,
        count: fresh.length,
        ...(assessment?.annotations ? { annotations: assessment.annotations } : {}),
        history: (assessment?.history || []).map(question => ({ name: question.name,
          grades: question.grades.filter(grade => grade.at >= now - CBFCacheModel.MAX_AGE)
        })).filter(question => question.grades.length),
        matches: feedbackKeys.length ? fresh.filter(row => row.kind === 'assessment')
          .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20)
          .map(row => ({ id: row.id, name: row.metadata.name || row.id })) : []
      };
    });
  }

  function clear(now) {
    return transaction('readwrite', (store, control) => {
      store.clear();
      control.clear();
      control.put(now, 'clearedAt');
    });
  }

  root.CBFCacheDB = { save, status, clear, upgrade };
})(globalThis);
