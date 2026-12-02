// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Capped} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {AccessControlDefaultAdminRules} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/// @title KE Token (KET)
/// @notice Capped, burnable, pausable ERC-20 with gasless approvals (EIP-2612)
///         and role-based access control. Built as a portfolio reference
///         implementation: small surface area, audited building blocks,
///         explicit trust assumptions.
/// @dev Design decisions:
///      - Hard supply cap enforced on every mint (ERC20Capped).
///      - Minting and pausing are separate roles so keys can be split between
///        different operators (least privilege).
///      - Admin uses AccessControlDefaultAdminRules: a single admin with a
///        time-delayed, two-step transfer, which protects against
///        fat-fingered or compromised-key admin handovers.
///      - Pausing blocks mint, burn and transfer. Holders can always still
///        approve/permit, so no allowance state is frozen.
contract KEToken is
    ERC20,
    ERC20Burnable,
    ERC20Capped,
    ERC20Pausable,
    ERC20Permit,
    AccessControlDefaultAdminRules
{
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Maximum tokens that can ever exist (1 billion, 18 decimals).
    uint256 public constant MAX_SUPPLY = 1_000_000_000 ether;

    /// @param admin           Default admin (should be a multisig on mainnet).
    /// @param treasury        Receives the initial supply.
    /// @param initialSupply   Amount minted to treasury at deployment.
    /// @param adminDelay      Seconds before an admin transfer can be accepted.
    constructor(
        address admin,
        address treasury,
        uint256 initialSupply,
        uint48 adminDelay
    )
        ERC20("KE Token", "KET")
        ERC20Capped(MAX_SUPPLY)
        ERC20Permit("KE Token")
        AccessControlDefaultAdminRules(adminDelay, admin)
    {
        require(treasury != address(0), "KET: treasury is zero address");
        _mint(treasury, initialSupply);
    }

    /// @notice Mint new tokens, up to the hard cap.
    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }

    /// @notice Halt all token movement (emergency stop).
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @notice Resume token movement.
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // --- Required overrides (multiple inheritance of _update) ---

    function _update(
        address from,
        address to,
        uint256 value
    ) internal override(ERC20, ERC20Capped, ERC20Pausable) {
        super._update(from, to, value);
    }
}
