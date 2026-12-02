# KE Token (KET)

[![CI](https://github.com/hkkorir-lang/ke-token/actions/workflows/ci.yml/badge.svg)](https://github.com/hkkorir-lang/ke-token/actions)
![Solidity](https://img.shields.io/badge/solidity-0.8.24-363636)
![License](https://img.shields.io/badge/license-MIT-green)

A capped, pausable, burnable **ERC-20 token** with **gasless approvals (EIP-2612)** and
**role-based access control**, built on audited OpenZeppelin v5 components. Written as a
reference implementation: small attack surface, explicit trust assumptions, and a test suite
that covers the failure modes, not just the happy path.

> **Live on Sepolia:** `0x11fc8923b588802b2AA8810e544e668368c06DD4` ([Etherscan](https://sepolia.etherscan.io/address/0x11fc8923b588802b2AA8810e544e668368c06DD4#code)) — 

## Features

| Feature | Implementation | Why |
|---|---|---|
| Hard supply cap (1B KET) | `ERC20Capped` | Supply can never exceed the cap, even by a compromised minter |
| Role-based minting | `MINTER_ROLE` | Mint authority is separate from admin, so it can live on a different key/contract |
| Emergency stop | `PAUSER_ROLE` + `ERC20Pausable` | Halts mint, burn and transfer during an incident |
| Burning | `ERC20Burnable` | Holders can reduce supply; freed supply can be re-minted up to the cap |
| Gasless approvals | `ERC20Permit` (EIP-2612) | Better UX for dApps: approve + spend in one transaction |
| Safe admin handover | `AccessControlDefaultAdminRules` | One admin only, 2-step transfer with a time delay (default 3 days) |

## Design decisions and trust assumptions

- **Separation of duties.** The admin can grant/revoke roles but **cannot mint or pause** unless it grants itself those roles (and that grant is visible on-chain). On mainnet, the admin should be a multisig (e.g. Safe) and the minter a contract or separate key.
- **Admin is time-delayed.** A stolen admin key cannot instantly take over: transfers require the delay to elapse and the new admin to accept, and the current admin can cancel.
- **Pause scope.** Pause blocks token movement (transfer, mint, burn) but not `approve`/`permit`, so no allowance state is frozen.
- **No upgradeability.** The contract is immutable by design. This removes the proxy/storage-collision attack class at the cost of not being able to patch bugs; the pause switch is the mitigation.
- **Centralisation risk, stated plainly.** Pausers can freeze transfers and minters can inflate supply up to the cap. Holders must trust those role holders.
- **Custom errors from OpenZeppelin** are used for gas-efficient, machine-readable reverts. The only string revert is the constructor's zero-address check.

## Project structure

```
contracts/KEToken.sol        # the token
test/KEToken.test.js         # 25 tests: deployment, roles, cap, pause, burn, permit, admin handover, invariants
scripts/deploy.js            # deploys, saves deployments/<network>.json, verifies on Etherscan
.github/workflows/ci.yml     # compile + tests + coverage + Slither static analysis
```

## Getting started

```bash
git clone https://github.com/hkkorir-lang/ke-token.git
cd ke-token
npm ci
npm test              # run the suite
npm run gas           # gas report per method
npm run coverage      # coverage report
```

## Deploy to Sepolia

1. Copy `.env.example` to `.env` and fill in a Sepolia RPC URL, a **throwaway** testnet private key, and an Etherscan API key. Get test ETH from a Sepolia faucet.
2. (Optional) set `ADMIN_ADDRESS`, `TREASURY_ADDRESS`, `INITIAL_SUPPLY`, `ADMIN_DELAY_SECONDS`.
3. Deploy:
   ```bash
   npm run deploy:sepolia
   ```
   The script prints the address, writes `deployments/sepolia.json`, waits 5 confirmations, and verifies the source on Etherscan.
4. Paste the address into the badge/link at the top of this README.

## Testing approach

The suite checks behaviour and failure modes:

- Exact-cap boundary (mint to the cap succeeds, 1 wei over reverts)
- Role enforcement, including that the admin alone **cannot** mint
- Pause blocks transfer/mint/burn but not approvals
- EIP-2612 permit: valid signature, expired deadline, replay protection
- Admin handover: too-early accept, cancel, and direct `grantRole(DEFAULT_ADMIN_ROLE)` blocked
- A randomised sequence of mint/burn/transfer calls asserting the invariants `totalSupply == sum(balances)` and `totalSupply <= cap`

CI also runs [Slither](https://github.com/crytic/slither) on every push and fails on medium-severity or higher findings.

## Security

This is a portfolio/reference project and **has not been professionally audited**. Do not use it with real funds without an independent review. Report issues via a GitHub issue.

## Roadmap

- [ ] Foundry fuzz and invariant tests alongside the Hardhat suite
- [ ] Vesting contract for team/treasury allocations
- [ ] Minimal dApp frontend (React + wagmi/viem) for connect, balance, transfer and permit

## Author

**Henry Kipkoech Korir** — Network & Systems Engineer moving into Web3 infrastructure and security.
Portfolio: https://henrikretans.netlify.app

## License

MIT
