const fs = require("fs");
const path = require("path");
const { ethers, network, run } = require("hardhat");

// Configure via environment (see .env.example). Sensible defaults for local runs.
async function main() {
  const [deployer] = await ethers.getSigners();
  const admin = process.env.ADMIN_ADDRESS || deployer.address;
  const treasury = process.env.TREASURY_ADDRESS || deployer.address;
  const initialSupply = ethers.parseEther(process.env.INITIAL_SUPPLY || "100000000");
  const adminDelay = Number(process.env.ADMIN_DELAY_SECONDS || 3 * 24 * 60 * 60);

  console.log(`Network:   ${network.name}`);
  console.log(`Deployer:  ${deployer.address}`);
  console.log(`Admin:     ${admin}`);
  console.log(`Treasury:  ${treasury}`);
  console.log(`Supply:    ${ethers.formatEther(initialSupply)} KET`);

  const Token = await ethers.getContractFactory("KEToken");
  const token = await Token.deploy(admin, treasury, initialSupply, adminDelay);
  await token.waitForDeployment();
  const address = await token.getAddress();
  const tx = token.deploymentTransaction();
  console.log(`KEToken deployed to ${address} (tx ${tx.hash})`);

  const out = {
    network: network.name,
    address,
    txHash: tx.hash,
    constructorArgs: [admin, treasury, initialSupply.toString(), adminDelay],
    deployedAt: new Date().toISOString(),
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2) + "\n");

  // Verify on Etherscan for live networks (wait for a few confirmations first).
  if (network.name !== "hardhat" && network.name !== "localhost" && process.env.ETHERSCAN_API_KEY) {
    console.log("Waiting for 5 confirmations before verifying...");
    await tx.wait(5);
    try {
      await run("verify:verify", { address, constructorArguments: out.constructorArgs });
      console.log("Verified on Etherscan.");
    } catch (e) {
      console.log("Verification skipped/failed:", e.message);
    }
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
