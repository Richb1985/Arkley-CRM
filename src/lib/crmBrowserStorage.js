const CRM_DEMO_DB_NAME = "arkley-crm-demo"
const CRM_DEMO_DB_VERSION = 1
const CRM_DEMO_STORE_NAME = "records"
const CRM_DEMO_STATE_KEY = "state"
const CRM_DEMO_DB_OPEN_TIMEOUT_MS = 4000
const CRM_DEMO_READ_TIMEOUT_MS = 4000

function createTimeoutError(action) {
  return new Error(
    `${action} took too long. Close any other Arkley CRM tabs in this browser and try again.`
  )
}

function getIndexedDb() {
  if (typeof window === "undefined") return null
  return window.indexedDB || null
}

function openDemoDatabase() {
  const indexedDb = getIndexedDb()
  if (!indexedDb) {
    return Promise.reject(new Error("IndexedDB is not available in this browser."))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDb.open(CRM_DEMO_DB_NAME, CRM_DEMO_DB_VERSION)
    let settled = false
    const timeoutId = window.setTimeout(() => {
      if (settled) return
      settled = true
      reject(createTimeoutError("Opening the Arkley CRM browser database"))
    }, CRM_DEMO_DB_OPEN_TIMEOUT_MS)

    function finishWithError(error) {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      reject(error)
    }

    request.onerror = () => {
      finishWithError(request.error || new Error("The browser could not open the Arkley CRM demo database."))
    }

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(CRM_DEMO_STORE_NAME)) {
        database.createObjectStore(CRM_DEMO_STORE_NAME, { keyPath: "key" })
      }
    }

    request.onblocked = () => {
      finishWithError(
        new Error(
          "The Arkley CRM browser database is blocked by another open CRM tab. Close the other CRM tabs in this browser and try again."
        )
      )
    }

    request.onsuccess = () => {
      if (settled) {
        request.result.close()
        return
      }

      settled = true
      window.clearTimeout(timeoutId)
      request.result.onversionchange = () => {
        request.result.close()
      }
      resolve(request.result)
    }
  })
}

export async function loadDemoCrmState() {
  const database = await openDemoDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(CRM_DEMO_STORE_NAME, "readonly")
    const store = transaction.objectStore(CRM_DEMO_STORE_NAME)
    const request = store.get(CRM_DEMO_STATE_KEY)
    let settled = false
    const timeoutId = window.setTimeout(() => {
      if (settled) return
      settled = true
      transaction.abort()
      reject(createTimeoutError("Reading the Arkley CRM browser data"))
      database.close()
    }, CRM_DEMO_READ_TIMEOUT_MS)

    function finishWithError(error) {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      reject(error)
      database.close()
    }

    request.onerror = () => {
      finishWithError(request.error || transaction.error || new Error("The CRM demo state could not be read."))
    }

    request.onsuccess = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      resolve(request.result?.value || null)
    }

    transaction.oncomplete = () => {
      database.close()
    }

    transaction.onabort = () => {
      if (!settled) {
        finishWithError(transaction.error || new Error("The CRM demo read transaction was aborted."))
      }
    }
  })
}

export async function saveDemoCrmState(state) {
  const database = await openDemoDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(CRM_DEMO_STORE_NAME, "readwrite")
    const store = transaction.objectStore(CRM_DEMO_STORE_NAME)

    store.put({
      key: CRM_DEMO_STATE_KEY,
      updatedAt: new Date().toISOString(),
      value: state,
    })

    transaction.oncomplete = () => {
      database.close()
      resolve(true)
    }

    transaction.onerror = () => {
      reject(transaction.error || new Error("The CRM demo state could not be saved."))
      database.close()
    }

    transaction.onabort = () => {
      reject(transaction.error || new Error("The CRM demo save transaction was aborted."))
      database.close()
    }
  })
}
