// Replaces the <contract address> placeholder in README.md with the address
// from deployments/sepolia.json. Run automatically by the deploy workflow.
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "deployments", "sepolia.json");
if (!fs.existsSync(file)) {
  console.error("deployments/sepolia.json not found. Deploy first.");
  process.exit(1);
}
const { address } = JSON.parse(fs.readFileSync(file, "utf8"));
const readmePath = path.join(__dirname, "..", "README.md");
const readme = fs.readFileSync(readmePath, "utf8");
const updated = readme
  .replaceAll("<contract address>", address)
  .replace(/_ ?fill in after deploying_/, "");
fs.writeFileSync(readmePath, updated);
console.log(`README updated with ${address}`);
