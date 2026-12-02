#!/usr/bin/env bash
# One-shot: test -> create GitHub repo -> push -> store secrets -> deploy to Sepolia via CI.
# Needs: git, node (22+), npm, and the GitHub CLI (https://cli.github.com).
# On Windows run this from Git Bash or WSL.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO_NAME="${REPO_NAME:-ke-token}"

for tool in git node npm gh; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool"; exit 1; }
done

echo "==> 1/5 Installing and testing"
npm ci
npm test

echo "==> 2/5 GitHub login"
gh auth status >/dev/null 2>&1 || gh auth login
GH_USER="$(gh api user --jq .login)"
echo "Logged in as $GH_USER"

echo "==> 3/5 Creating repo and pushing"
node -e '
const fs=require("fs");
const r=fs.readFileSync("README.md","utf8").replaceAll("<your-username>", process.argv[1]);
fs.writeFileSync("README.md", r);
' "$GH_USER"
if [ ! -d .git ]; then git init -b main; fi
git add .
git commit -m "feat: KE Token with tests, CI and deploy tooling" || true
gh repo create "$REPO_NAME" --public --source=. --remote=origin --push \
  --description "Capped, pausable, burnable ERC-20 with permit and role-based access (Hardhat, OpenZeppelin v5)"
gh repo edit "$GH_USER/$REPO_NAME" \
  --add-topic solidity --add-topic ethereum --add-topic erc20 \
  --add-topic hardhat --add-topic smart-contracts --add-topic web3

echo "==> 4/5 Storing deployment secrets in GitHub (typed here, never printed or committed)"
read -r -p "Sepolia RPC URL: " RPC
read -r -s -p "Throwaway Sepolia private key (0x...): " PK; echo
read -r -p "Etherscan API key: " ES
DEPLOYER="$(PK="$PK" node -e 'const {Wallet}=require("ethers");console.log(new Wallet(process.env.PK).address)')"
printf %s "$RPC" | gh secret set SEPOLIA_RPC_URL --repo "$GH_USER/$REPO_NAME"
printf %s "$PK"  | gh secret set DEPLOYER_PRIVATE_KEY --repo "$GH_USER/$REPO_NAME"
printf %s "$ES"  | gh secret set ETHERSCAN_API_KEY --repo "$GH_USER/$REPO_NAME"
unset PK RPC ES

echo
echo "Deployer address: $DEPLOYER"
echo "Fund it with Sepolia test ETH from a faucet (e.g. Google Cloud Web3 faucet,"
echo "Alchemy or Infura faucets). Then continue."
read -r -p "Press Enter once the wallet has test ETH... "

echo "==> 5/5 Deploying via GitHub Actions"
gh workflow run deploy-sepolia.yml --repo "$GH_USER/$REPO_NAME"
sleep 8
gh run watch --repo "$GH_USER/$REPO_NAME" \
  "$(gh run list --repo "$GH_USER/$REPO_NAME" --workflow=deploy-sepolia.yml --limit 1 --json databaseId --jq '.[0].databaseId')" \
  --exit-status
git pull --rebase origin main

echo
echo "Done. Repo: https://github.com/$GH_USER/$REPO_NAME"
echo "Remaining manual step: pin the repo on your GitHub profile (Customize your pins)."
