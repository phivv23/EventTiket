const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("admin dashboard displays the protected M2 operational issue queue", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "..", "frontend", "src", "pages", "OrganizerDashboardPage.jsx"),
    "utf8"
  );
  assert.match(source, /organizer\/operations\/issues/);
  assert.match(source, /operationalIssues/);
  assert.match(source, /FULFILLMENT_TIMEOUT/);
  assert.match(source, /PAYMENT_MISMATCH/);
  assert.match(source, /LEDGER_IMBALANCE/);
});
