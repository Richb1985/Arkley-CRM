import test from "node:test"
import assert from "node:assert/strict"
import {
  applyContactImport,
  buildContactImportPreview,
  parseCsvText,
  reverseContactImport,
  suggestContactMappings,
} from "../domain/crm/importContacts.js"
import { createCrmSeedState } from "../domain/crm/sampleData.js"

const HEADER_ROW = [
  "Importance rating",
  "First name",
  "Last name",
  "Telephone",
  "Email",
  "Address 1",
  "Town/City",
  "County",
  "Postcode",
  "Country",
  "Artists of interest",
  "On email list",
  "User has requested not to be emailed",
  "Mailings unsubscribed date",
  "Do not contact",
  "General information",
  "Creation date",
  "Created by",
  "Last saved",
  "Last saved by",
].join(",")

test("parseCsvText keeps quoted commas inside a single field", () => {
  const csv = `${HEADER_ROW}\n"A","Nina","Miles","","nina@example.com","","","","","","Lhouette, Invader","TRUE","FALSE","","FALSE","Likes framed works, especially editions","2026-06-01","Admin","2026-06-02","Admin"`
  const parsed = parseCsvText(csv)

  assert.equal(parsed.headers[10], "Artists of interest")
  assert.equal(parsed.rows[0].values["Artists of interest"], "Lhouette, Invader")
  assert.equal(parsed.rows[0].values["General information"], "Likes framed works, especially editions")
})

test("suggestContactMappings recognises Arkley contact export headings", () => {
  const mappings = suggestContactMappings([
    "Importance rating",
    "First name",
    "Last name",
    "Telephone",
    "Email",
    "General information",
  ])

  assert.equal(mappings["Importance rating"], "importance_rating")
  assert.equal(mappings.Email, "email")
  assert.equal(mappings["General information"], "general_information")
})

test("suggestContactMappings recognises alternate snake-case headings", () => {
  const mappings = suggestContactMappings([
    "first_name",
    "last_name",
    "phone",
    "address_1",
    "town_city",
    "notes",
    "created_at",
    "updated_at",
  ])

  assert.equal(mappings.first_name, "first_name")
  assert.equal(mappings.last_name, "last_name")
  assert.equal(mappings.phone, "telephone")
  assert.equal(mappings.address_1, "address_line_1")
  assert.equal(mappings.town_city, "city")
  assert.equal(mappings.notes, "general_information")
  assert.equal(mappings.created_at, "created_at")
  assert.equal(mappings.updated_at, "updated_at")
})

test("buildContactImportPreview separates create, update, review, and rejected rows", () => {
  const state = createCrmSeedState()
  const csv = [
    HEADER_ROW,
    `"A","Nina","Miles","07123 456789","nina@example.com","1 Market Street","London","","N1 1AA","United Kingdom","Lhouette","TRUE","FALSE","","FALSE","New prospect from fair","2026-06-01","Admin","2026-06-02","Admin"`,
    `"A","Harriet","Cole","","harriet@example.com","","","","","","Invader","TRUE","FALSE","","FALSE","Existing buyer update","2026-06-03","Admin","2026-06-04","Admin"`,
    `"B","Harriet","Cole","","","14 Westbourne Grove","London","","W2 5RH","United Kingdom","","FALSE","FALSE","","FALSE","Possible duplicate by name and postcode","2026-06-05","Admin","2026-06-06","Admin"`,
    `"C","Bad","Email","","not-an-email","","","","","","","","","","FALSE","Should warn only","2026-06-05","Admin","2026-06-06","Admin"`,
    `"C","","","","","","","","","","","","","","FALSE","Should reject","2026-06-05","Admin","2026-06-06","Admin"`,
  ].join("\n")

  const preview = buildContactImportPreview({
    text: csv,
    fileName: "contacts.csv",
    mappings: suggestContactMappings(parseCsvText(csv).headers),
    state,
    currentUserId: "user-admin",
  })

  assert.equal(preview.summary.totalRows, 5)
  assert.equal(preview.summary.create, 2)
  assert.equal(preview.summary.update, 1)
  assert.equal(preview.summary.reviewRequired, 1)
  assert.equal(preview.summary.rejected, 1)
  assert.equal(preview.rowResults[1].match.matchType, "exact_email")
  assert.equal(preview.rowResults[2].outcome, "review_required")
  assert.equal(preview.rowResults[3].warnings[0], "Invalid email address kept out of contact methods.")
  assert.equal(preview.rowResults[4].errors[0], "No usable contact identity found.")
})

test("applyContactImport creates contact records and safe reversal removes created rows", () => {
  const state = createCrmSeedState()
  const csv = [
    HEADER_ROW,
    `"A","Nina","Miles","07123 456789","nina@example.com","1 Market Street","London","","N1 1AA","United Kingdom","Lhouette","FALSE","TRUE","2026-06-10","TRUE","Asked for catalogue","2026-06-01","Admin","2026-06-02","Admin"`,
  ].join("\n")

  const preview = buildContactImportPreview({
    text: csv,
    fileName: "contacts.csv",
    mappings: suggestContactMappings(parseCsvText(csv).headers),
    state,
    currentUserId: "user-admin",
  })

  const imported = applyContactImport(state, preview)
  const batch = imported.importBatches.at(-1)
  const createdClient = imported.clients.find((client) => client.displayName === "Nina Miles")
  const doNotContact = imported.contactRestrictions.find(
    (restriction) => restriction.clientId === createdClient.id && restriction.type === "do_not_contact"
  )
  const unsubscribe = imported.contactRestrictions.find(
    (restriction) =>
      restriction.clientId === createdClient.id && restriction.type === "mailchimp_unsubscribed"
  )

  assert.ok(createdClient)
  assert.ok(doNotContact)
  assert.ok(unsubscribe)
  assert.equal(batch.canReverseSafely, true)

  const reversed = reverseContactImport(imported, batch.id)

  assert.ok(!reversed.clients.some((client) => client.id === createdClient.id))
  assert.equal(
    reversed.importBatches.find((item) => item.id === batch.id).status,
    "reversed"
  )
})

test("applyContactImport upgrades email fallback display names when a later update includes real names", () => {
  const state = createCrmSeedState()
  const firstCsv = [
    "first_name,last_name,email,phone,notes,Importance rating",
    `"Brady","Rafuse","brady.rafuse@gmail.com","07776240699","This is Richards client do not contact.","5"`,
  ].join("\n")
  const secondCsv = [
    HEADER_ROW,
    `"5","Brady","Rafuse","07776 240699","brady.rafuse@gmail.com","Emmetts Mill","Chobham","","GU24 8HE","","Lhouette, Urban","TRUE","FALSE","","FALSE","This is Richards client do not contact.","2021-03-03","Admin","2024-11-08","Richard Barry"`,
  ].join("\n")

  const firstPreview = buildContactImportPreview({
    text: firstCsv,
    fileName: "contacts-sheet11.csv",
    mappings: suggestContactMappings(parseCsvText(firstCsv).headers),
    state,
    currentUserId: "user-admin",
  })

  const firstImported = applyContactImport(state, firstPreview)
  const firstClient = firstImported.clients.find((client) =>
    client.rawSourceData?.importedContactRow?.email === "brady.rafuse@gmail.com"
  )

  assert.equal(firstClient.displayName, "Brady Rafuse")

  const secondPreview = buildContactImportPreview({
    text: secondCsv,
    fileName: "Contacts-Contacts.csv",
    mappings: suggestContactMappings(parseCsvText(secondCsv).headers),
    state: firstImported,
    currentUserId: "user-admin",
  })

  const secondImported = applyContactImport(firstImported, secondPreview)
  const updatedClient = secondImported.clients.find((client) => client.id === firstClient.id)

  assert.equal(updatedClient.displayName, "Brady Rafuse")
  assert.equal(updatedClient.firstName, "Brady")
  assert.equal(updatedClient.lastName, "Rafuse")
})

test("applyContactImport keeps invalid metadata rows instead of rejecting the whole contact", () => {
  const state = createCrmSeedState()
  const csv = [
    HEADER_ROW,
    `"4","Patrick","Diamond","7788541280","patrickgdiamond@hotmail.com","","","","","","Jonathan Stewardson, Sarah Fosse","Yes","","","","Lovely man came into the gallery.","32/32/2025","","",""`,
  ].join("\n")

  const preview = buildContactImportPreview({
    text: csv,
    fileName: "contacts.csv",
    mappings: suggestContactMappings(parseCsvText(csv).headers),
    state,
    currentUserId: "user-admin",
  })

  assert.equal(preview.summary.create, 1)
  assert.equal(preview.summary.rejected, 0)
  assert.ok(preview.rowResults[0].warnings.includes("Invalid creation date replaced on import."))

  const imported = applyContactImport(state, preview)
  const createdClient = imported.clients.find((client) => client.displayName === "Patrick Diamond")

  assert.ok(createdClient)
  assert.notEqual(createdClient.createdAt, "32/32/2025")
})
