import { supabase } from "./lib/supabase"
import { useEffect, useMemo, useRef, useState } from "react"

function normaliseWhatsAppNumber(phone) {
if (!phone) return null 
let cleaned = String(phone).replace(/\D/g, "") 
if (cleaned.startsWith("0")) cleaned = "44" + cleaned.slice(1) 
if (!cleaned) return null 
return cleaned 
}

const DEFAULT_ARTISTS = [
  "Ed Sumner",
  "Lee Herring & Olly Howe",
  "Lhouette",
  "Piper Bridwell",
  "Jonathan Stewardson",
  "Jack Tanner",
  "Joanne Tinker",
  "Angela Morris-Winmill",
  "Mark Beattie",
  "Catman",
  "Nick Veasey",
  "Lee Herring",
  "And Wot",
  "Bob & Eve",
  "Olly Howe",
  "Eelco Maan",
  "Gareth Tristan Evans",
  "Hush",
  "Jean-Luc Almond",
  "Kev Munday",
  "Lucy Du Sautoy",
  "Maxim",
  "Alberto Sanchez",
  "Mike Bernard",
  "Neil Coleman",
  "Paul Bennett",
  "Richard Orlinski",
  "Stik",
  "Sophie Derrick",
  "Victoria Horkan",
  "Sarah Fosse",
  "Lilia Mazurkevich",
  "Agnetha Sjogren",
]

const DEFAULT_CATEGORIES = [
  "Urban",
  "Abstract",
  "Landscape",
  "Portrait",
  "Contemporary",
  "Pop",
]

const STATUS_OPTIONS = ["Hot", "Warm", "Cold", "Client", "VIP"]
const PREFERRED_CONTACT_OPTIONS = ["WhatsApp", "Phone", "Email", "Text", "Other"]
const LAST_CONTACT_METHOD_OPTIONS = ["WhatsApp", "Phone", "Email", "Text", "Meeting", "Other"]

function todayString() {
  return new Date().toISOString().split("T")[0]
}

function subtractDays(dateString, days) {
  const base = dateString ? new Date(dateString) : new Date()
  base.setDate(base.getDate() - days)
  return base.toISOString().split("T")[0]
}

function addDays(dateString, days) {
  const base = dateString ? new Date(dateString) : new Date()
  base.setDate(base.getDate() + days)
  return base.toISOString().split("T")[0]
}

function normalisePhone(phone) {
  if (!phone) return ""
  let cleaned = String(phone).replace(/[^\d+]/g, "")
  if (cleaned.startsWith("0")) cleaned = "44" + cleaned.slice(1)
  if (cleaned.startsWith("+")) cleaned = cleaned.slice(1)
  return cleaned
}

function buildFullName(firstName, lastName, fallback = "") {
  const combined = [firstName, lastName].filter(Boolean).join(" ").trim()
  return combined || fallback || ""
}

function blankContact() {
  return {
    id: "",
    firstName: "",
    lastName: "",
    fullName: "",
    organisation: "",
    telephone: "",
    additionalTels: "",
    email: "",
    additionalEmails: "",
    address1: "",
    townCity: "",
    county: "",
    postcode: "",
    country: "",
    importanceRating: 3,
    status: "Warm",
    preferredContact: "WhatsApp",
    categories: [],
    artistsOfInterest: [],
    emailOptOut: false,
    mailingsUnsubscribedDate: "",
    doNotContact: false,
    generalInformation: "",
    notes: "",
    lastContactedAt: "",
    lastContactMethod: "",
    nextFollowUp: "",
    lastContactDate: "",
  }
}

function parseCsvLine(line) {
  const result = []
  let current = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    const next = line[i + 1]

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === "," && !inQuotes) {
      result.push(current)
      current = ""
    } else {
      current += char
    }
  }

  result.push(current)
  return result.map((v) => v.trim())
}

function parseListValue(value) {
  if (!value) return []
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean)
  }
  return String(value)
    .split(/[|,]/)
    .map((v) => v.trim())
    .filter(Boolean)
}

function parseBooleanValue(value) {
  const v = String(value || "").trim().toLowerCase()
  return ["true", "yes", "1", "y"].includes(v)
}

function parseCsv(text) {
  const lines = text.replace(/\r/g, "").split("\n").filter(Boolean)
  if (!lines.length) return []

  const headers = parseCsvLine(lines[0]).map((h) => h.trim())

  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line)
    const row = {}

    headers.forEach((header, index) => {
      row[header] = values[index] || ""
    })

    const firstName = row.first_name || row.firstName || ""
    const lastName = row.last_name || row.lastName || ""
    const fullName =
      row.full_name ||
      row.fullName ||
      row.name ||
      buildFullName(firstName, lastName)

    return {
      id: "",
      firstName,
      lastName,
      fullName,
      organisation: row.organisation || "",
      telephone: row.telephone || row.mobile || row.phone || "",
      additionalTels: row.additional_tels || row.additionalTels || "",
      email: row.email || "",
      additionalEmails: row.additional_emails || row.additionalEmails || "",
      address1: row.address_1 || row.address1 || row.address || "",
      townCity: row.town_city || row.townCity || "",
      county: row.county || "",
      postcode: row.postcode || "",
      country: row.country || "",
      importanceRating: Number(row.importance_rating || row.importanceRating || 3) || 3,
      status: row.status || "Warm",
      preferredContact:
        row.preferred_contact || row.preferredContact || "WhatsApp",
      categories: parseListValue(row.categories),
      artistsOfInterest: parseListValue(
        row.artists_of_interest ||
          row.artistsOfInterest ||
          row.artists ||
          row.artistInterests ||
          row["artist interests"] ||
          row["Artists of interest"] ||
          row["Artists"] ||
          ""
      ),
      emailOptOut: parseBooleanValue(row.email_opt_out || row.emailOptOut),
      mailingsUnsubscribedDate:
        row.mailings_unsubscribed_date || row.mailingsUnsubscribedDate || "",
      doNotContact: parseBooleanValue(row.do_not_contact || row.doNotContact),
      generalInformation:
        row.general_information || row.generalInformation || "",
      notes: row.notes || "",
      lastContactedAt:
        row.last_contacted_at ||
        row.lastContactedAt ||
        row.last_contact_date ||
        row.lastContactDate ||
        "",
      lastContactMethod:
        row.last_contact_method || row.lastContactMethod || "",
      nextFollowUp: row.next_follow_up || row.nextFollowUp || "",
      lastContactDate:
        row.last_contact_date || row.lastContactDate || "",
    }
  })
}

function exportCsv(contacts) {
  const headers = [
    "first_name",
    "last_name",
    "full_name",
    "organisation",
    "telephone",
    "additional_tels",
    "email",
    "additional_emails",
    "address_1",
    "town_city",
    "county",
    "postcode",
    "country",
    "importance_rating",
    "status",
    "preferred_contact",
    "categories",
    "artists_of_interest",
    "email_opt_out",
    "mailings_unsubscribed_date",
    "do_not_contact",
    "general_information",
    "notes",
    "last_contacted_at",
    "last_contact_method",
    "next_follow_up",
    "last_contact_date",
  ]

  const rows = contacts.map((contact) =>
    [
      contact.firstName,
      contact.lastName,
      contact.fullName,
      contact.organisation,
      contact.telephone,
      contact.additionalTels,
      contact.email,
      contact.additionalEmails,
      contact.address1,
      contact.townCity,
      contact.county,
      contact.postcode,
      contact.country,
      contact.importanceRating,
      contact.status,
      contact.preferredContact,
      (contact.categories || []).join(" | "),
      (contact.artistsOfInterest || []).join(" | "),
      contact.emailOptOut ? "true" : "false",
      contact.mailingsUnsubscribedDate,
      contact.doNotContact ? "true" : "false",
      contact.generalInformation,
      contact.notes,
      contact.lastContactedAt,
      contact.lastContactMethod,
      contact.nextFollowUp,
      contact.lastContactDate,
    ]
      .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
      .join(",")
  )

  return [headers.join(","), ...rows].join("\n")
}

function mapRowToContact(row) {
  return {
    id: row.id,
    firstName: row.first_name || "",
    lastName: row.last_name || "",
    fullName: row.full_name || buildFullName(row.first_name, row.last_name),
    organisation: row.organisation || "",
    telephone:
      row.mobile ||
      row.telephone ||
      row.phone ||
      row.Mobile ||
      row.Telephone ||
      row.Phone ||
      "",
    additionalTels: row.additional_tels || "",
    email: row.email || "",
    additionalEmails: row.additional_emails || "",
    address1: row.address_1 || "",
    townCity: row.town_city || "",
    county: row.county || "",
    postcode: row.postcode || "",
    country: row.country || "",
    importanceRating: row.importance_rating || 3,
    status: row.status || "Warm",
    preferredContact: row.preferred_contact || "WhatsApp",
    categories: Array.isArray(row.categories)
      ? row.categories
      : parseListValue(row.categories || ""),
    artistsOfInterest: Array.isArray(row.artists_of_interest)
      ? row.artists_of_interest
      : parseListValue(row.artists_of_interest || row.artists || ""),
    emailOptOut: !!row.email_opt_out,
    mailingsUnsubscribedDate: row.mailings_unsubscribed_date || "",
    doNotContact: !!row.do_not_contact,
    generalInformation: row.general_information || "",
    notes: row.notes || "",
    lastContactedAt: row.last_contacted_at || "",
    lastContactMethod: row.last_contact_method || "",
    nextFollowUp: row.next_follow_up || "",
    lastContactDate: row.last_contact_date || "",
  }
}
function mapContactToPayload(contact) {
  const fullName = buildFullName(
    contact.firstName,
    contact.lastName,
    contact.fullName
  )

  return {
    first_name: contact.firstName || "",
    last_name: contact.lastName || "",
    full_name: fullName,
    organisation: contact.organisation || "",
    telephone: contact.telephone || "",
    additional_tels: contact.additionalTels || "",
    email: contact.email || "",
    additional_emails: contact.additionalEmails || "",
    address_1: contact.address1 || "",
    town_city: contact.townCity || "",
    county: contact.county || "",
    postcode: contact.postcode || "",
    country: contact.country || "",
    importance_rating: Number(contact.importanceRating || 3),
    status: contact.status || "Warm",
    preferred_contact: contact.preferredContact || "WhatsApp",
    categories: contact.categories || [],
    artists_of_interest: contact.artistsOfInterest || [],
    artists: contact.artistsOfInterest || [],
    email_opt_out: !!contact.emailOptOut,
    mailings_unsubscribed_date: contact.mailingsUnsubscribedDate || null,
    do_not_contact: !!contact.doNotContact,
    general_information: contact.generalInformation || "",
    notes: contact.notes || "",
    last_contacted_at: contact.lastContactedAt || null,
    last_contact_method: contact.lastContactMethod || "",
    next_follow_up: contact.nextFollowUp || null,
    last_contact_date: contact.lastContactDate || contact.lastContactedAt || null,
    updated_at: new Date().toISOString(),
  }
}

async function fetchContactsFromSupabase() {
  const chunkSize = 1000
  let from = 0
  let allRows = []

  while (true) {
    const { data, error } = await supabase
      .from("contacts")
      .select("*")
      .order("updated_at", { ascending: false })
      .range(from, from + chunkSize - 1)

    if (error) {
      console.error("Error fetching contacts:", error)
      return []
    }

    allRows = [...allRows, ...(data || [])]

    if (!data || data.length < chunkSize) break
    from += chunkSize
  }

  return allRows.map(mapRowToContact)
}

async function insertContactToSupabase(contact) {
  const payload = mapContactToPayload(contact)

  const { data, error } = await supabase
    .from("contacts")
    .insert([payload])
    .select()
    .single()

  if (error) {
    console.error("Error adding contact:", error)
    return null
  }

  return mapRowToContact(data)
}

async function insertManyContactsToSupabase(contacts) {
  const chunkSize = 250

  for (let i = 0; i < contacts.length; i += chunkSize) {
    const chunk = contacts.slice(i, i + chunkSize).map(mapContactToPayload)

    const { error } = await supabase.from("contacts").insert(chunk)

    if (error) {
      console.error("Error importing contacts:", error)
      return false
    }
  }

  return true
}

async function updateContactInSupabase(id, updates) {
  const payload = mapContactToPayload(updates)

  const { error } = await supabase.from("contacts").update(payload).eq("id", id)

  if (error) {
    console.error("Error updating contact:", error)
  }
}

async function deleteContactFromSupabase(id) {
  const { error } = await supabase.from("contacts").delete().eq("id", id)

  if (error) {
    console.error("Error deleting contact:", error)
  }
}

function contactDisplayName(contact) {
  return buildFullName(contact.firstName, contact.lastName, contact.fullName) || "Unnamed contact"
}

function noContactBucket(contact, days) {
  if (!contact.lastContactedAt) return true
  return contact.lastContactedAt <= subtractDays(todayString(), days)
}

function LoginScreen() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  async function handleLogin(e) {
    e.preventDefault()
    setLoading(true)
    setError("")

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setError(error.message || "Login failed")
    }

    setLoading(false)
  }

  return (
    <div style={styles.loginPage}>
      <div style={styles.loginCard}>
        <div style={styles.loginTitle}>Arkley Collector CRM</div>
        <div style={styles.loginSubtitle}>Sign in to continue</div>

        <form onSubmit={handleLogin} style={styles.loginForm}>
          <input
            style={styles.loginInput}
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <input
            style={styles.loginInput}
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <button style={styles.loginButton} type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </button>

          {error ? <div style={styles.loginError}>{error}</div> : null}
        </form>
      </div>
    </div>
  )
}
function App() {
  const fileInputRef = useRef(null)

  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)

  const [contacts, setContacts] = useState([])
  const [selectedId, setSelectedId] = useState(null)

  const [search, setSearch] = useState("")
  const [artistFilter, setArtistFilter] = useState("All Artists")
  const [categoryFilter, setCategoryFilter] = useState("All Categories")
  const [statusFilter, setStatusFilter] = useState("All Statuses")
  const [importanceFilter, setImportanceFilter] = useState("All Ratings")
  const [showDueOnly, setShowDueOnly] = useState(false)
  const [showEmailOptOutOnly, setShowEmailOptOutOnly] = useState(false)
  const [showDoNotContactOnly, setShowDoNotContactOnly] = useState(false)
  const [contactGapFilter, setContactGapFilter] = useState("All Contact Windows")

  const [artistPickerOpen, setArtistPickerOpen] = useState(false)
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false)

  const [newContact, setNewContact] = useState(blankContact())
const [isMobile, setIsMobile] = useState(window.innerWidth < 900)

useEffect(() => {
  function handleResize() {
    setIsMobile(window.innerWidth < 900)
  }

  window.addEventListener("resize", handleResize)
  return () => window.removeEventListener("resize", handleResize)
}, [])

useEffect(() => {
  let mounted = true

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session)
        setAuthLoading(false)
      }
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setAuthLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])  
  useEffect(() => {
    if (!session) return

    async function loadContacts() {
      const rows = await fetchContactsFromSupabase()
      setContacts(rows)
      setSelectedId(rows[0]?.id ?? null)
    }

    loadContacts()
  }, [session])
  const selectedContact =
    contacts.find((contact) => contact.id === selectedId) || null

  const dueToday = todayString()

  const allArtists = useMemo(() => {
    const merged = new Set(DEFAULT_ARTISTS)
    contacts.forEach((contact) => {
      ;(contact.artistsOfInterest || []).forEach((artist) => merged.add(artist))
    })
    return Array.from(merged).sort((a, b) => a.localeCompare(b))
  }, [contacts])

  const allCategories = useMemo(() => {
    const merged = new Set(DEFAULT_CATEGORIES)
    contacts.forEach((contact) => {
      ;(contact.categories || []).forEach((category) => merged.add(category))
    })
    return Array.from(merged).sort((a, b) => a.localeCompare(b))
  }, [contacts])

  const filteredContacts = useMemo(() => {
    return contacts.filter((contact) => {
      const text = [
        contactDisplayName(contact),
        contact.organisation,
        contact.telephone,
        contact.email,
        contact.additionalEmails,
        contact.address1,
        contact.townCity,
        contact.county,
        contact.postcode,
        contact.country,
        contact.generalInformation,
        contact.notes,
        ...(contact.categories || []),
        ...(contact.artistsOfInterest || []),
      ]
        .join(" ")
        .toLowerCase()

      const matchesSearch = text.includes(search.toLowerCase())
      const matchesArtist =
        artistFilter === "All Artists" ||
        (contact.artistsOfInterest || []).includes(artistFilter)
      const matchesCategory =
        categoryFilter === "All Categories" ||
        (contact.categories || []).includes(categoryFilter)
      const matchesStatus =
        statusFilter === "All Statuses" || contact.status === statusFilter
      const matchesImportance =
        importanceFilter === "All Ratings" ||
        String(contact.importanceRating || "") === importanceFilter
      const matchesDue =
        !showDueOnly ||
        (contact.nextFollowUp && contact.nextFollowUp <= dueToday)
      const matchesEmailOptOut =
        !showEmailOptOutOnly || contact.emailOptOut
      const matchesDoNotContact =
        !showDoNotContactOnly || contact.doNotContact

      let matchesContactGap = true
      if (contactGapFilter === "3 Months") matchesContactGap = noContactBucket(contact, 90)
      if (contactGapFilter === "6 Months") matchesContactGap = noContactBucket(contact, 180)
      if (contactGapFilter === "9 Months") matchesContactGap = noContactBucket(contact, 270)
      if (contactGapFilter === "12 Months") matchesContactGap = noContactBucket(contact, 365)
      if (contactGapFilter === "Never Contacted") matchesContactGap = !contact.lastContactedAt

      return (
        matchesSearch &&
        matchesArtist &&
        matchesCategory &&
        matchesStatus &&
        matchesImportance &&
        matchesDue &&
        matchesEmailOptOut &&
        matchesDoNotContact &&
        matchesContactGap
      )
    })
  }, [
    contacts,
    search,
    artistFilter,
    categoryFilter,
    statusFilter,
    importanceFilter,
    showDueOnly,
    showEmailOptOutOnly,
    showDoNotContactOnly,
    contactGapFilter,
    dueToday,
  ])

  const dueTasks = useMemo(() => {
    return contacts
      .filter((contact) => contact.nextFollowUp && contact.nextFollowUp <= dueToday)
      .sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp))
  }, [contacts, dueToday])

  const artistBuckets = useMemo(() => {
    const bucket = {}
    contacts.forEach((contact) => {
      ;(contact.artistsOfInterest || []).forEach((artist) => {
        if (!bucket[artist]) bucket[artist] = []
        bucket[artist].push(contact)
      })
    })
    return Object.entries(bucket).sort((a, b) => a[0].localeCompare(b[0]))
  }, [contacts])

  function updateSelected(field, value) {
    setContacts((prev) => {
      const updated = prev.map((contact) => {
        if (contact.id !== selectedId) return contact

        const next = { ...contact, [field]: value }
        if (field === "firstName" || field === "lastName" || field === "fullName") {
          next.fullName = buildFullName(next.firstName, next.lastName, next.fullName)
        }
        if (field === "telephone") {
          next.telephone = normalisePhone(value)
        }
        if (field === "lastContactedAt" && !next.lastContactDate) {
          next.lastContactDate = value
        }
        return next
      })

      const selected = updated.find((contact) => contact.id === selectedId)
      if (selected) {
        updateContactInSupabase(selectedId, selected)
      }

      return updated
    })
  }

  function toggleArrayValueForSelected(field, value) {
    if (!selectedContact) return
    const current = selectedContact[field] || []
    const exists = current.includes(value)

    updateSelected(
      field,
      exists ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  function markContacted(method = "") {
    if (!selectedContact) return
    updateSelected("lastContactedAt", todayString())
    updateSelected("lastContactDate", todayString())
    if (method) {
      updateSelected("lastContactMethod", method)
    }
  }

  function setQuickFollowUp(days) {
    if (!selectedContact) return
    updateSelected("nextFollowUp", addDays(todayString(), days))
  }

  async function addContact() {
    const prepared = {
      ...newContact,
      telephone: normalisePhone(newContact.telephone),
      fullName: buildFullName(newContact.firstName, newContact.lastName, newContact.fullName),
    }

    if (!prepared.fullName.trim() && !prepared.email.trim() && !prepared.telephone.trim()) return

    const created = await insertContactToSupabase(prepared)
    if (!created) return

    setContacts((prev) => [created, ...prev])
    setSelectedId(created.id)
    setNewContact(blankContact())
  }

  async function deleteSelectedContact() {
    if (!selectedContact) return

    const confirmed = window.confirm(
      `Delete ${contactDisplayName(selectedContact)}? This cannot be undone.`
    )
    if (!confirmed) return

    await deleteContactFromSupabase(selectedId)

    const currentIndex = contacts.findIndex((contact) => contact.id === selectedId)
    const updatedContacts = contacts.filter((contact) => contact.id !== selectedId)

    setContacts(updatedContacts)

    if (updatedContacts.length === 0) {
      setSelectedId(null)
      return
    }

    const nextContact =
      updatedContacts[currentIndex] || updatedContacts[currentIndex - 1] || updatedContacts[0]

    setSelectedId(nextContact.id)
  }

  function triggerImport() {
    fileInputRef.current?.click()
  }

  function handleCsvImport(event) {
    const file = event.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = async (e) => {
      const text = e.target?.result
      if (typeof text !== "string") return

      const imported = parseCsv(text)
      if (!imported.length) return

      const ok = await insertManyContactsToSupabase(imported)
      if (!ok) return

      const refreshed = await fetchContactsFromSupabase()
      setContacts(refreshed)
      setSelectedId(refreshed[0]?.id ?? null)

      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
    }

    reader.readAsText(file)
  }

  function downloadTemplate() {
    const template = [
      "first_name,last_name,full_name,organisation,telephone,additional_tels,email,additional_emails,address_1,town_city,county,postcode,country,importance_rating,status,preferred_contact,categories,artists_of_interest,email_opt_out,mailings_unsubscribed_date,do_not_contact,general_information,notes,last_contacted_at,last_contact_method,next_follow_up,last_contact_date",
      'Jane,Smith,Jane Smith,Arkley Client,+447700900333,,jane@example.com,,1 Example Street,Manchester,Greater Manchester,M1 1AA,UK,4,Warm,Email,"Urban | Abstract","Ed Sumner | Lhouette",false,,false,"Met at fair","Interested in prints",2026-03-01,Email,2026-03-20,2026-03-01',
    ].join("\n")

    const blob = new Blob([template], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "arkley-crm-template.csv"
    a.click()
    URL.revokeObjectURL(url)
  }

  function exportData() {
    const csv = exportCsv(contacts)
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "arkley-crm-export.csv"
    a.click()
    URL.revokeObjectURL(url)
  }

  const whatsappHref = normaliseWhatsAppNumber(selectedContact?.telephone)
    ? `https://wa.me/${normaliseWhatsAppNumber(selectedContact.telephone)}`
    : "#"

  const smsHref = selectedContact?.telephone ? `sms:${selectedContact.telephone}` : "#"
const mailHref = selectedContact?.email ? `mailto:${selectedContact.email}` : "#"

if (authLoading) {
  return <div style={styles.loadingScreen}>Loading...</div>
}

if (!session) {
  return <LoginScreen />
}

return (
    <div style={styles.page}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        style={{ display: "none" }}
        onChange={handleCsvImport}
      />

      <div style={styles.topbar}>
        <div>
          <div style={styles.title}>Arkley Collector CRM</div>
          <div style={styles.subtitle}>
            Track collectors, priorities, direct contact, artist interests and follow-ups.
          </div>
        </div>

        <div style={styles.topbarActions}>
  <div style={{ fontSize: 13, color: "#64748b", marginRight: 8 }}>
    {session?.user?.email}
  </div>

  <button style={styles.secondaryButton} onClick={triggerImport}>
    Import CSV
  </button>

  <button style={styles.secondaryButton} onClick={downloadTemplate}>
    CSV Template
  </button>

  <button style={styles.secondaryButton} onClick={exportData}>
    Export Data
  </button>

  <button
    style={styles.secondaryButton}
    onClick={() => supabase.auth.signOut()}
  >
    Sign out
  </button>
</div>
</div>

      <div style={styles.statsGrid}>
        <StatCard label="Collectors" value={contacts.length} />
        <StatCard label="Follow-ups due" value={dueTasks.length} />
        <StatCard label="Artists tracked" value={artistBuckets.length} />
        <StatCard
          label="Not contacted 6+ months"
          value={contacts.filter((contact) => noContactBucket(contact, 180)).length}
        />
      </div>

      <div style={isMobile ? styles.mainGridMobile : styles.mainGrid}>
        <div style={styles.panel}>
          <div style={styles.panelTitle}>Collectors</div>

          <input
            style={styles.input}
            placeholder="Search names, org, notes, artists, categories..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div style={styles.filterRow}>
            <select
              style={styles.inputNoMargin}
              value={artistFilter}
              onChange={(e) => setArtistFilter(e.target.value)}
            >
              <option>All Artists</option>
              {allArtists.map((artist) => (
                <option key={artist}>{artist}</option>
              ))}
            </select>

            <select
              style={styles.inputNoMargin}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option>All Categories</option>
              {allCategories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </div>

          <div style={styles.filterRow}>
            <select
              style={styles.inputNoMargin}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option>All Statuses</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>

            <select
              style={styles.inputNoMargin}
              value={importanceFilter}
              onChange={(e) => setImportanceFilter(e.target.value)}
            >
              <option>All Ratings</option>
              <option>1</option>
              <option>2</option>
              <option>3</option>
              <option>4</option>
              <option>5</option>
            </select>
          </div>

          <select
            style={styles.input}
            value={contactGapFilter}
            onChange={(e) => setContactGapFilter(e.target.value)}
          >
            <option>All Contact Windows</option>
            <option>Never Contacted</option>
            <option>3 Months</option>
            <option>6 Months</option>
            <option>9 Months</option>
            <option>12 Months</option>
          </select>

          <label style={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={showDueOnly}
              onChange={(e) => setShowDueOnly(e.target.checked)}
            />
            <span>Show due follow-ups only</span>
          </label>

          <label style={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={showEmailOptOutOnly}
              onChange={(e) => setShowEmailOptOutOnly(e.target.checked)}
            />
            <span>Email opt-outs only</span>
          </label>

          <label style={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={showDoNotContactOnly}
              onChange={(e) => setShowDoNotContactOnly(e.target.checked)}
            />
            <span>Do not contact only</span>
          </label>

          <div style={styles.contactList}>
            {filteredContacts.length === 0 && (
              <div style={styles.emptyState}>No collectors match those filters.</div>
            )}

            {filteredContacts.map((contact) => {
              const isActive = contact.id === selectedId
              const displayName = contactDisplayName(contact)

              return (
                <button
                  key={contact.id}
                  onClick={() => setSelectedId(contact.id)}
                  style={{
                    ...styles.contactCard,
                    ...(isActive ? styles.contactCardActive : {}),
                  }}
                >
                  <div style={styles.contactCardTop}>
                    <div style={styles.contactName}>{displayName}</div>
                    <span style={statusPill(contact.status)}>{contact.status}</span>
                  </div>

                  <div style={styles.contactMeta}>
                    {contact.organisation || contact.email || contact.telephone || "No contact info"}
                  </div>

                  <div style={styles.badgeRow}>
                    <span style={styles.ratingBadge}>Priority {contact.importanceRating || 3}</span>
                    {contact.doNotContact && <span style={styles.alertBadge}>Do not contact</span>}
                    {contact.emailOptOut && <span style={styles.alertBadgeMuted}>Email opt-out</span>}
                  </div>

                  <div style={styles.tagWrap}>
                    {(contact.artistsOfInterest || []).slice(0, 2).map((artist) => (
                      <span key={artist} style={styles.tagSmall}>
                        {artist}
                      </span>
                    ))}
                    {(contact.artistsOfInterest || []).length > 2 && (
                      <span style={styles.tagSmall}>
                        +{contact.artistsOfInterest.length - 2}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div style={styles.panel}>
          {!selectedContact ? (
            <div style={styles.emptyState}>Select a collector.</div>
          ) : (
            <>
              <div style={styles.detailHeader}>
                <div>
                  <div style={styles.detailName}>{contactDisplayName(selectedContact)}</div>
                  <div style={styles.detailSub}>
                    {selectedContact.preferredContact} preferred
                    {selectedContact.organisation ? ` · ${selectedContact.organisation}` : ""}
                  </div>
                </div>

                <div style={styles.actionWrap}>
                  {selectedContact.telephone && (
                    <a href={whatsappHref} target="_blank" rel="noreferrer" style={styles.linkReset}>
                      <button style={styles.primaryButton}>WhatsApp</button>
                    </a>
                  )}
                  {selectedContact.telephone && (
                    <a href={smsHref} style={styles.linkReset}>
                      <button style={styles.secondaryButton}>Text</button>
                    </a>
                  )}
                  {selectedContact.email && (
                    <a href={mailHref} style={styles.linkReset}>
                      <button style={styles.secondaryButton}>Email</button>
                    </a>
                  )}
                  <button style={styles.dangerButton} onClick={deleteSelectedContact}>
                    Delete collector
                  </button>
                </div>
              </div>

              {(selectedContact.doNotContact || selectedContact.emailOptOut) && (
                <div style={styles.warningBar}>
                  {selectedContact.doNotContact
                    ? "This contact is marked DO NOT CONTACT."
                    : "This contact has opted out of email marketing."}
                </div>
              )}

              <div style={styles.quickActions}>
                <button style={styles.secondaryButton} onClick={() => markContacted("WhatsApp")}>
                  Mark WhatsApp today
                </button>
                <button style={styles.secondaryButton} onClick={() => markContacted("Phone")}>
                  Mark phone call today
                </button>
                <button style={styles.secondaryButton} onClick={() => markContacted("Email")}>
                  Mark email today
                </button>
                <button style={styles.secondaryButton} onClick={() => setQuickFollowUp(7)}>
                  Follow up in 1 week
                </button>
                <button style={styles.secondaryButton} onClick={() => setQuickFollowUp(30)}>
                  Follow up in 1 month
                </button>
                <button style={styles.secondaryButton} onClick={() => setQuickFollowUp(90)}>
                  Follow up in 3 months
                </button>
              </div>

              <div style={styles.formGridThree}>
                <Field label="First name">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.firstName}
                    onChange={(e) => updateSelected("firstName", e.target.value)}
                  />
                </Field>

                <Field label="Last name">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.lastName}
                    onChange={(e) => updateSelected("lastName", e.target.value)}
                  />
                </Field>

                <Field label="Organisation">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.organisation}
                    onChange={(e) => updateSelected("organisation", e.target.value)}
                  />
                </Field>

                <Field label="Telephone">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.telephone}
                    onChange={(e) => updateSelected("telephone", e.target.value)}
                  />
                </Field>

                <Field label="Additional tels">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.additionalTels}
                    onChange={(e) => updateSelected("additionalTels", e.target.value)}
                  />
                </Field>

                <Field label="Email">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.email}
                    onChange={(e) => updateSelected("email", e.target.value)}
                  />
                </Field>

                <Field label="Additional emails">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.additionalEmails}
                    onChange={(e) => updateSelected("additionalEmails", e.target.value)}
                  />
                </Field>

                <Field label="Address 1">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.address1}
                    onChange={(e) => updateSelected("address1", e.target.value)}
                  />
                </Field>

                <Field label="Town / City">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.townCity}
                    onChange={(e) => updateSelected("townCity", e.target.value)}
                  />
                </Field>

                <Field label="County">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.county}
                    onChange={(e) => updateSelected("county", e.target.value)}
                  />
                </Field>

                <Field label="Postcode">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.postcode}
                    onChange={(e) => updateSelected("postcode", e.target.value)}
                  />
                </Field>

                <Field label="Country">
                  <input
                    style={styles.inputNoMargin}
                    value={selectedContact.country}
                    onChange={(e) => updateSelected("country", e.target.value)}
                  />
                </Field>

                <Field label="Importance rating">
                  <select
                    style={styles.inputNoMargin}
                    value={selectedContact.importanceRating}
                    onChange={(e) => updateSelected("importanceRating", Number(e.target.value))}
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={4}>4</option>
                    <option value={5}>5</option>
                  </select>
                </Field>

                <Field label="Status">
                  <select
                    style={styles.inputNoMargin}
                    value={selectedContact.status}
                    onChange={(e) => updateSelected("status", e.target.value)}
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </Field>

                <Field label="Preferred contact">
                  <select
                    style={styles.inputNoMargin}
                    value={selectedContact.preferredContact}
                    onChange={(e) => updateSelected("preferredContact", e.target.value)}
                  >
                    {PREFERRED_CONTACT_OPTIONS.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </Field>

                <Field label="Next follow-up">
                  <input
                    type="date"
                    style={styles.inputNoMargin}
                    value={selectedContact.nextFollowUp}
                    onChange={(e) => updateSelected("nextFollowUp", e.target.value)}
                  />
                </Field>

                <Field label="Last contacted">
                  <input
                    type="date"
                    style={styles.inputNoMargin}
                    value={selectedContact.lastContactedAt}
                    onChange={(e) => updateSelected("lastContactedAt", e.target.value)}
                  />
                </Field>

                <Field label="Last contact method">
                  <select
                    style={styles.inputNoMargin}
                    value={selectedContact.lastContactMethod}
                    onChange={(e) => updateSelected("lastContactMethod", e.target.value)}
                  >
                    <option value="">Select method</option>
                    {LAST_CONTACT_METHOD_OPTIONS.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </Field>

                <Field label="Mailings unsubscribed date">
                  <input
                    type="date"
                    style={styles.inputNoMargin}
                    value={selectedContact.mailingsUnsubscribedDate}
                    onChange={(e) =>
                      updateSelected("mailingsUnsubscribedDate", e.target.value)
                    }
                  />
                </Field>
              </div>

              <div style={styles.toggleRow}>
                <label style={styles.checkboxRowInline}>
                  <input
                    type="checkbox"
                    checked={selectedContact.emailOptOut}
                    onChange={(e) => updateSelected("emailOptOut", e.target.checked)}
                  />
                  <span>Email opt out</span>
                </label>

                <label style={styles.checkboxRowInline}>
                  <input
                    type="checkbox"
                    checked={selectedContact.doNotContact}
                    onChange={(e) => updateSelected("doNotContact", e.target.checked)}
                  />
                  <span>Do not contact</span>
                </label>
              </div>

              <Field label="Categories">
                <button
                  style={styles.secondaryButton}
                  onClick={() => setCategoryPickerOpen((prev) => !prev)}
                >
                  {categoryPickerOpen ? "Hide category list" : "Choose categories"}
                </button>

                {categoryPickerOpen && (
                  <div style={styles.pickerBox}>
                    {allCategories.map((category) => {
                      const checked = selectedContact.categories.includes(category)
                      return (
                        <label key={category} style={styles.artistCheckbox}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleArrayValueForSelected("categories", category)}
                          />
                          <span>{category}</span>
                        </label>
                      )
                    })}
                  </div>
                )}

                <div style={styles.tagWrapLarge}>
                  {(selectedContact.categories || []).length === 0 && (
                    <div style={styles.emptyStateInline}>No categories set.</div>
                  )}
                  {(selectedContact.categories || []).map((category) => (
                    <span key={category} style={styles.tagLarge}>
                      {category}
                      <button
                        onClick={() => toggleArrayValueForSelected("categories", category)}
                        style={styles.removeTag}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </Field>

              <Field label="Artists of interest">
                <button
                  style={styles.secondaryButton}
                  onClick={() => setArtistPickerOpen((prev) => !prev)}
                >
                  {artistPickerOpen ? "Hide artist list" : "Choose artists"}
                </button>

                {artistPickerOpen && (
                  <div style={styles.pickerBox}>
                    {allArtists.map((artist) => {
                      const checked = (selectedContact.artistsOfInterest || []).includes(artist)
                      return (
                        <label key={artist} style={styles.artistCheckbox}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleArrayValueForSelected("artistsOfInterest", artist)
                            }
                          />
                          <span>{artist}</span>
                        </label>
                      )
                    })}
                  </div>
                )}

                <div style={styles.tagWrapLarge}>
                  {(selectedContact.artistsOfInterest || []).length === 0 && (
                    <div style={styles.emptyStateInline}>No artists tagged yet.</div>
                  )}
                  {(selectedContact.artistsOfInterest || []).map((artist) => (
                    <span key={artist} style={styles.tagLarge}>
                      {artist}
                      <button
                        onClick={() =>
                          toggleArrayValueForSelected("artistsOfInterest", artist)
                        }
                        style={styles.removeTag}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </Field>

              <Field label="General information">
                <textarea
                  style={{ ...styles.inputNoMargin, minHeight: 100, resize: "vertical" }}
                  value={selectedContact.generalInformation}
                  onChange={(e) =>
                    updateSelected("generalInformation", e.target.value)
                  }
                />
              </Field>

              <Field label="Notes">
                <textarea
                  style={{ ...styles.inputNoMargin, minHeight: 140, resize: "vertical" }}
                  value={selectedContact.notes}
                  onChange={(e) => updateSelected("notes", e.target.value)}
                />
              </Field>
            </>
          )}
        </div>

        <div style={styles.rightColumn}>
          <div style={styles.panel}>
            <div style={styles.panelTitle}>Add collector</div>

            <div style={styles.formGridTwo}>
              <input
                style={styles.inputNoMargin}
                placeholder="First name"
                value={newContact.firstName}
                onChange={(e) =>
                  setNewContact({ ...newContact, firstName: e.target.value })
                }
              />
              <input
                style={styles.inputNoMargin}
                placeholder="Last name"
                value={newContact.lastName}
                onChange={(e) =>
                  setNewContact({ ...newContact, lastName: e.target.value })
                }
              />
            </div>

            <input
              style={styles.input}
              placeholder="Organisation"
              value={newContact.organisation}
              onChange={(e) =>
                setNewContact({ ...newContact, organisation: e.target.value })
              }
            />
            <input
              style={styles.input}
              placeholder="Telephone"
              value={newContact.telephone}
              onChange={(e) =>
                setNewContact({ ...newContact, telephone: e.target.value })
              }
            />
            <input
              style={styles.input}
              placeholder="Email"
              value={newContact.email}
              onChange={(e) =>
                setNewContact({ ...newContact, email: e.target.value })
              }
            />
            <input
              style={styles.input}
              placeholder="Address 1"
              value={newContact.address1}
              onChange={(e) =>
                setNewContact({ ...newContact, address1: e.target.value })
              }
            />

            <div style={styles.formGridTwo}>
              <select
                style={styles.inputNoMargin}
                value={newContact.status}
                onChange={(e) =>
                  setNewContact({ ...newContact, status: e.target.value })
                }
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>

              <select
                style={styles.inputNoMargin}
                value={newContact.importanceRating}
                onChange={(e) =>
                  setNewContact({
                    ...newContact,
                    importanceRating: Number(e.target.value),
                  })
                }
              >
                <option value={1}>Priority 1</option>
                <option value={2}>Priority 2</option>
                <option value={3}>Priority 3</option>
                <option value={4}>Priority 4</option>
                <option value={5}>Priority 5</option>
              </select>
            </div>

            <select
              style={styles.input}
              value={newContact.preferredContact}
              onChange={(e) =>
                setNewContact({ ...newContact, preferredContact: e.target.value })
              }
            >
              {PREFERRED_CONTACT_OPTIONS.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>

            <input
              type="date"
              style={styles.input}
              value={newContact.nextFollowUp}
              onChange={(e) =>
                setNewContact({ ...newContact, nextFollowUp: e.target.value })
              }
            />

            <textarea
              style={{ ...styles.input, minHeight: 100, resize: "vertical" }}
              placeholder="General information"
              value={newContact.generalInformation}
              onChange={(e) =>
                setNewContact({ ...newContact, generalInformation: e.target.value })
              }
            />

            <textarea
              style={{ ...styles.input, minHeight: 100, resize: "vertical" }}
              placeholder="Notes"
              value={newContact.notes}
              onChange={(e) =>
                setNewContact({ ...newContact, notes: e.target.value })
              }
            />

            <button style={styles.primaryButtonFull} onClick={addContact}>
              Save collector
            </button>
          </div>

          <div style={styles.panel}>
            <div style={styles.panelTitle}>Daily tasks</div>
            {dueTasks.length === 0 ? (
              <div style={styles.emptyState}>No follow-ups due right now.</div>
            ) : (
              <div style={styles.taskList}>
                {dueTasks.map((task) => (
                  <button
                    key={task.id}
                    style={styles.taskItem}
                    onClick={() => setSelectedId(task.id)}
                  >
                    <div style={styles.taskName}>{contactDisplayName(task)}</div>
                    <div style={styles.taskMeta}>
                      {task.nextFollowUp} · {task.preferredContact}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={styles.panel}>
            <div style={styles.panelTitle}>Artist interest lists</div>
            <div style={styles.artistList}>
              {artistBuckets.length === 0 && (
                <div style={styles.emptyState}>No artist tags yet.</div>
              )}
              {artistBuckets.map(([artist, people]) => (
                <button
                  key={artist}
                  style={styles.artistBucket}
                  onClick={() => setArtistFilter(artist)}
                >
                  <div style={styles.artistBucketName}>{artist}</div>
                  <div style={styles.artistBucketCount}>{people.length} interested</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={styles.label}>{label}</div>
      {children}
    </div>
  )
}

function StatCard({ label, value }) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statValue}>{value}</div>
      <div style={styles.statLabel}>{label}</div>
    </div>
  )
}

function statusPill(status) {
  const map = {
    Hot: { background: "#ffe3e3", color: "#b42318" },
    Warm: { background: "#fff1cc", color: "#b26b00" },
    Cold: { background: "#e8f1ff", color: "#1d4ed8" },
    Client: { background: "#e8fff3", color: "#027a48" },
    VIP: { background: "#f3e8ff", color: "#7c3aed" },
  }

  return {
    ...styles.pill,
    ...(map[status] || map.Warm),
  }
}

const styles = {
  loadingScreen: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#f5f7fb",
    color: "#15263a",
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  loginPage: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#f5f7fb",
    padding: 24,
  },
  loginCard: {
    width: "100%",
    maxWidth: 420,
    background: "#fff",
    border: "1px solid #e6ebf2",
    borderRadius: 20,
    padding: 24,
    boxShadow: "0 8px 30px rgba(15, 23, 42, 0.04)",
  },
  loginTitle: {
    fontSize: 30,
    fontWeight: 800,
    marginBottom: 6,
  },
  loginSubtitle: {
    color: "#64748b",
    fontSize: 14,
    marginBottom: 18,
  },
  loginForm: {
    display: "grid",
    gap: 12,
  },
  loginInput: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #d9e1ec",
    borderRadius: 12,
    padding: "11px 12px",
    fontSize: 14,
    background: "#fff",
    outline: "none",
  },
  loginButton: {
    border: "none",
    background: "#111827",
    color: "#fff",
    borderRadius: 12,
    padding: "12px 14px",
    fontWeight: 700,
    cursor: "pointer",
    fontSize: 14,
  },
  loginError: {
    color: "#b42318",
    fontSize: 14,
  },
  page: {
    background: "#f5f7fb",
    minHeight: "100vh",
    padding: 24,
    color: "#15263a",
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  topbar: {
    display: "flex",
    justifyContent: "space-between",
    gap: 16,
    alignItems: "flex-start",
    marginBottom: 20,
  },
  title: {
    fontSize: 34,
    fontWeight: 800,
    letterSpacing: "-0.03em",
    marginBottom: 6,
  },
  subtitle: {
    color: "#64748b",
    fontSize: 15,
  },
  topbarActions: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: 16,
    marginBottom: 20,
  },
  statCard: {
    background: "#fff",
    border: "1px solid #e6ebf2",
    borderRadius: 18,
    padding: 20,
    boxShadow: "0 8px 30px rgba(15, 23, 42, 0.04)",
  },
  statValue: {
    fontSize: 28,
    fontWeight: 800,
    marginBottom: 4,
  },
  statLabel: {
    color: "#64748b",
    fontSize: 14,
  },
  mainGrid: {
  display: "grid",
  gridTemplateColumns: "340px 1fr 360px",
  gap: 20,
  alignItems: "start",
},
mainGridMobile: {
  display: "grid",
  gridTemplateColumns: "1fr",
  gap: 16,
},
  rightColumn: {
    display: "grid",
    gap: 20,
  },
  panel: {
    background: "#fff",
    border: "1px solid #e6ebf2",
    borderRadius: 20,
    padding: 18,
    boxShadow: "0 8px 30px rgba(15, 23, 42, 0.04)",
  },
  panelTitle: {
    fontSize: 20,
    fontWeight: 750,
    marginBottom: 14,
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #d9e1ec",
    borderRadius: 12,
    padding: "11px 12px",
    fontSize: 14,
    background: "#fff",
    outline: "none",
    marginBottom: 10,
  },
  inputNoMargin: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #d9e1ec",
    borderRadius: 12,
    padding: "11px 12px",
    fontSize: 14,
    background: "#fff",
    outline: "none",
  },
  filterRow: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 10,
    marginBottom: 10,
  },
  checkboxRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    color: "#475569",
    fontSize: 14,
    marginBottom: 10,
  },
  checkboxRowInline: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    color: "#475569",
    fontSize: 14,
  },
  toggleRow: {
    display: "flex",
    gap: 18,
    flexWrap: "wrap",
    marginBottom: 18,
  },
  contactList: {
    display: "grid",
    gap: 10,
    maxHeight: "70vh",
    overflow: "auto",
    paddingRight: 2,
  },
  contactCard: {
    textAlign: "left",
    background: "#fff",
    border: "1px solid #e6ebf2",
    borderRadius: 16,
    padding: 14,
    cursor: "pointer",
  },
  contactCardActive: {
    border: "1px solid #1d4ed8",
    boxShadow: "0 0 0 3px rgba(29,78,216,0.10)",
  },
  contactCardTop: {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    alignItems: "center",
    marginBottom: 6,
  },
  contactName: {
    fontWeight: 750,
    fontSize: 16,
  },
  contactMeta: {
    color: "#64748b",
    fontSize: 13,
    marginBottom: 8,
  },
  badgeRow: {
    display: "flex",
    gap: 6,
    flexWrap: "wrap",
    marginBottom: 8,
  },
  ratingBadge: {
    fontSize: 12,
    padding: "5px 8px",
    borderRadius: 999,
    background: "#eef4ff",
    color: "#1e3a8a",
    border: "1px solid #cfe0ff",
  },
  alertBadge: {
    fontSize: 12,
    padding: "5px 8px",
    borderRadius: 999,
    background: "#fff1f2",
    color: "#b42318",
    border: "1px solid #fecaca",
  },
  alertBadgeMuted: {
    fontSize: 12,
    padding: "5px 8px",
    borderRadius: 999,
    background: "#f8fafc",
    color: "#475569",
    border: "1px solid #e2e8f0",
  },
  pill: {
    borderRadius: 999,
    padding: "5px 10px",
    fontSize: 12,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  detailHeader: {
    display: "flex",
    justifyContent: "space-between",
    gap: 14,
    alignItems: "flex-start",
    marginBottom: 18,
  },
  detailName: {
    fontSize: 30,
    fontWeight: 800,
    lineHeight: 1.1,
  },
  detailSub: {
    color: "#64748b",
    marginTop: 4,
    fontSize: 14,
  },
  warningBar: {
    marginBottom: 16,
    padding: "12px 14px",
    borderRadius: 14,
    background: "#fff7ed",
    border: "1px solid #fed7aa",
    color: "#9a3412",
    fontWeight: 700,
    fontSize: 14,
  },
  actionWrap: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  quickActions: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    marginBottom: 18,
  },
  formGridThree: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: 14,
  },
  formGridTwo: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 10,
    marginBottom: 10,
  },
  label: {
    marginBottom: 8,
    fontSize: 13,
    fontWeight: 700,
    color: "#475569",
  },
  pickerBox: {
    border: "1px solid #d9e1ec",
    borderRadius: 14,
    padding: 12,
    maxHeight: 240,
    overflow: "auto",
    marginTop: 10,
    marginBottom: 12,
    background: "#fafcff",
    display: "grid",
    gap: 8,
  },
  artistCheckbox: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    fontSize: 14,
    color: "#334155",
  },
  tagWrap: {
    display: "flex",
    gap: 6,
    flexWrap: "wrap",
  },
  tagWrapLarge: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  tagSmall: {
    fontSize: 12,
    padding: "5px 8px",
    borderRadius: 999,
    background: "#f1f5f9",
    color: "#334155",
    border: "1px solid #e2e8f0",
  },
  tagLarge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    padding: "8px 12px",
    borderRadius: 999,
    background: "#eef4ff",
    color: "#1e3a8a",
    border: "1px solid #cfe0ff",
  },
  removeTag: {
    border: "none",
    background: "transparent",
    fontSize: 16,
    lineHeight: 1,
    cursor: "pointer",
    color: "#1e3a8a",
    padding: 0,
  },
  primaryButton: {
    border: "none",
    background: "#111827",
    color: "#fff",
    borderRadius: 12,
    padding: "11px 14px",
    fontWeight: 700,
    cursor: "pointer",
    fontSize: 14,
  },
  primaryButtonFull: {
    width: "100%",
    border: "none",
    background: "#111827",
    color: "#fff",
    borderRadius: 12,
    padding: "12px 14px",
    fontWeight: 700,
    cursor: "pointer",
    fontSize: 14,
  },
  secondaryButton: {
    border: "1px solid #d9e1ec",
    background: "#fff",
    color: "#111827",
    borderRadius: 12,
    padding: "11px 14px",
    fontWeight: 650,
    cursor: "pointer",
    fontSize: 14,
  },
  dangerButton: {
    border: "1px solid #fecaca",
    background: "#fff1f2",
    color: "#b42318",
    borderRadius: 12,
    padding: "11px 14px",
    fontWeight: 700,
    cursor: "pointer",
    fontSize: 14,
  },
  taskList: {
    display: "grid",
    gap: 10,
  },
  taskItem: {
    border: "1px solid #e6ebf2",
    borderRadius: 14,
    padding: 12,
    background: "#fafcff",
    textAlign: "left",
    cursor: "pointer",
  },
  taskName: {
    fontWeight: 700,
    marginBottom: 4,
  },
  taskMeta: {
    color: "#64748b",
    fontSize: 13,
  },
  artistList: {
    display: "grid",
    gap: 10,
  },
  artistBucket: {
    textAlign: "left",
    border: "1px solid #e6ebf2",
    borderRadius: 14,
    padding: 12,
    background: "#fff",
    cursor: "pointer",
  },
  artistBucketName: {
    fontWeight: 700,
    marginBottom: 4,
  },
  artistBucketCount: {
    color: "#64748b",
    fontSize: 13,
  },
  emptyState: {
    color: "#64748b",
    fontSize: 14,
    padding: "8px 0",
  },
  emptyStateInline: {
    color: "#64748b",
    fontSize: 14,
  },
  linkReset: {
    textDecoration: "none",
  },
}
export default App