import test from "node:test"
import assert from "node:assert/strict"
import {
  applySalesImport,
  buildSalesImportPreview,
  reverseSalesImport,
  suggestSalesMappings,
} from "../domain/crm/importSales.js"
import { createCrmSeedState } from "../domain/crm/sampleData.js"
import { buildClientView } from "../domain/crm/state.js"
import { parseCsvText } from "../domain/crm/importContacts.js"

const HEADER_ROW = [
  "ID",
  "Date",
  "Inv. #",
  "Sold to",
  "Sold To Address Line1",
  "Sold To Postcode",
  "Email address",
  "Artist",
  "Description",
  "Artwork ID",
  "Edition number",
  "Currency",
  "Sale price (local currency)",
  "Gallery fully paid",
  "Date invoice fully paid",
  "Notes",
].join(",")

test("suggestSalesMappings recognises Arkley sales headings", () => {
  const mappings = suggestSalesMappings([
    "Date",
    "Inv. #",
    "Sold to",
    "Email address",
    "Sale price (local currency)",
    "Gallery\nfully\npaid",
  ])

  assert.equal(mappings.Date, "sale_date")
  assert.equal(mappings["Inv. #"], "invoice_reference")
  assert.equal(mappings["Email address"], "email")
  assert.equal(mappings["Sale price (local currency)"], "sale_amount")
  assert.equal(mappings["Gallery\nfully\npaid"], "payment_paid_flag")
})

test("buildSalesImportPreview separates linked, review, and rejected rows", () => {
  const state = createCrmSeedState()
  const csv = [
    HEADER_ROW,
    `"1","2026-06-01","AFA-1001","Harriet Cole","1 Westbourne Crescent","W2 5RH","harriet@example.com","Lhouette","Night Garden","LH-1001","Edition 1/10","£","1500","Yes","2026-06-01","Exact email match"`,
    `"2","2026-06-02","AFA-1002","James Warren","10 Royal Crescent","BA1 5EX","","Invader","Pixel Bloom","INV-1002","Edition 2/20","£","2000","No","","Name and postcode match"`,
    `"3","2026-06-03","AFA-1003","Unknown Collector","4 Somewhere Lane","SW1A 1AA","","Mr Doodle","Cloud Study","MD-1003","Edition 3/30","£","1750","No","","No client match yet"`,
    `"4","2026-06-04","AFA-1004","Broken Row","","","","Stik","No amount","ST-1004","","£","","No","","Missing amount"`,
  ].join("\n")

  const preview = buildSalesImportPreview({
    text: csv,
    fileName: "sales.csv",
    mappings: suggestSalesMappings(parseCsvText(csv).headers),
    state,
    currentUserId: "user-admin",
  })

  assert.equal(preview.summary.totalRows, 4)
  assert.equal(preview.summary.linked, 2)
  assert.equal(preview.summary.linkedOrders, 2)
  assert.equal(preview.summary.matchedClients, 2)
  assert.equal(preview.summary.reviewRequired, 1)
  assert.equal(preview.summary.rejected, 1)
  assert.equal(preview.rowResults[0].match.matchType, "exact_email")
  assert.equal(preview.rowResults[1].match.matchType, "exact_name_postcode")
  assert.equal(preview.rowResults[2].outcome, "review_required")
  assert.equal(preview.rowResults[3].errors[0], "No sale amount found.")
})

test("applySalesImport groups invoice rows and recalculates client spend from sales history", () => {
  const state = createCrmSeedState()
  const csv = [
    HEADER_ROW,
    `"1","2026-06-01","AFA-2001","Harriet Cole","1 Westbourne Crescent","W2 5RH","harriet@example.com","Lhouette","Night Garden","LH-2001","Edition 1/10","£","1500","Yes","2026-06-01","First line"`,
    `"2","2026-06-01","AFA-2001","Harriet Cole","1 Westbourne Crescent","W2 5RH","harriet@example.com","Invader","City Pixel","INV-2001","Edition 2/20","£","2200","Yes","2026-06-01","Second line"`,
  ].join("\n")

  const preview = buildSalesImportPreview({
    text: csv,
    fileName: "sales.csv",
    mappings: suggestSalesMappings(parseCsvText(csv).headers),
    state,
    currentUserId: "user-admin",
  })

  assert.equal(preview.summary.linkedOrders, 1)

  const imported = applySalesImport(state, preview)
  const batch = imported.importBatches.at(-1)
  const importedSale = imported.sales.find((sale) => sale.invoiceReference === "AFA-2001")
  const importedLines = imported.saleLines.filter((line) => line.saleId === importedSale.id)
  const client = buildClientView(imported, "client-harriet-cole")

  assert.ok(importedSale)
  assert.equal(importedLines.length, 2)
  assert.equal(batch.canReverseSafely, true)
  assert.equal(client.orderCount, 4)
  assert.equal(client.lifetimeSpend, 22300)
  assert.deepEqual(client.artistsPurchased, ["Invader", "Lhouette"])

  const reversed = reverseSalesImport(imported, batch.id)
  const reversedClient = buildClientView(reversed, "client-harriet-cole")

  assert.equal(reversed.sales.length, state.sales.length)
  assert.equal(reversed.saleLines.length, state.saleLines.length)
  assert.equal(reversedClient.orderCount, 3)
  assert.equal(reversedClient.lifetimeSpend, 18600)
})
