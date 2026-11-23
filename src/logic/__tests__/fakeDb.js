// Minimaler In-Memory-Ersatz für die Dexie-Tabellen (Node hat kein IndexedDB).
// Nur die Methoden, die die getesteten Logik-Funktionen benutzen.
function table(keyPath) {
  const rows = new Map()
  const clone = v => structuredClone(v)
  return {
    rows,
    async toArray() { return [...rows.values()].map(clone) },
    async get(key) { return rows.has(key) ? clone(rows.get(key)) : undefined },
    async put(obj) { rows.set(obj[keyPath], clone(obj)) },
    async bulkPut(list) { for (const o of list) rows.set(o[keyPath], clone(o)) },
    async update(key, patch) { if (rows.has(key)) rows.set(key, { ...rows.get(key), ...clone(patch) }) },
    async delete(key) { rows.delete(key) },
    async bulkDelete(keys) { for (const k of keys) rows.delete(k) },
    async count() { return rows.size },
    async bulkAdd(list) {
      for (const o of list) {
        if (rows.has(o[keyPath])) throw new Error(`ConstraintError ${o[keyPath]}`)
        rows.set(o[keyPath], clone(o))
      }
    },
    // ++id-Tabellen (workoutLogs): fortlaufende Schlüssel wie Dexie
    async add(obj) {
      const id = obj[keyPath] ?? Math.max(0, ...[...rows.keys()].filter(Number.isFinite)) + 1
      rows.set(id, { ...clone(obj), [keyPath]: id })
      return id
    },
    // Nur der Compound-Index [a+b] aus findActiveLog: where(..).equals([x,y]).filter(fn).first()
    where(index) {
      const fields = index.replace(/[[\]]/g, '').split('+')
      return {
        equals: vals => ({
          filter: fn => ({
            first: async () => [...rows.values()]
              .filter(r => fields.every((f, i) => r[f] === vals[i]) && fn(r))
              .map(clone)[0],
          }),
        }),
      }
    },
    async clear() { rows.clear() },
    filter(fn) { return { toArray: async () => [...rows.values()].filter(fn).map(clone) } },
  }
}

export function createFakeDb() {
  return {
    exercises: table('id'),
    workoutLogs: table('id'),
    appState: table('key'),
    rehabLogs: table('id'),
    async transaction(...args) { return args[args.length - 1]() },
  }
}

/** vi.mock-Factory: echte Exporte von database.js, aber db/getState/setState auf dem Fake. */
export async function mockDatabase(importOriginal) {
  const db = createFakeDb()
  return {
    ...(await importOriginal()),
    db,
    getState: async key => (await db.appState.get(key))?.value,
    setState: async (key, value) => db.appState.put({ key, value }),
  }
}

export function resetFakeDb(db) {
  db.exercises.rows.clear()
  db.workoutLogs.rows.clear()
  db.appState.rows.clear()
  db.rehabLogs.rows.clear()
}
