const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const ONE = ethers.parseEther("1");
const INITIAL = ethers.parseEther("100000000"); // 100M
const CAP = ethers.parseEther("1000000000"); // 1B
const ADMIN_DELAY = 3 * 24 * 60 * 60; // 3 days

describe("KEToken", function () {
  async function deploy() {
    const [admin, treasury, minter, pauser, alice, bob, newAdmin] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("KEToken");
    const token = await Token.deploy(admin.address, treasury.address, INITIAL, ADMIN_DELAY);
    await token.waitForDeployment();
    const MINTER_ROLE = await token.MINTER_ROLE();
    const PAUSER_ROLE = await token.PAUSER_ROLE();
    await token.connect(admin).grantRole(MINTER_ROLE, minter.address);
    await token.connect(admin).grantRole(PAUSER_ROLE, pauser.address);
    return { token, admin, treasury, minter, pauser, alice, bob, newAdmin, MINTER_ROLE, PAUSER_ROLE };
  }

  describe("deployment", () => {
    it("sets metadata and supply", async () => {
      const { token, treasury } = await loadFixture(deploy);
      expect(await token.name()).to.equal("KE Token");
      expect(await token.symbol()).to.equal("KET");
      expect(await token.decimals()).to.equal(18);
      expect(await token.cap()).to.equal(CAP);
      expect(await token.MAX_SUPPLY()).to.equal(CAP);
      expect(await token.totalSupply()).to.equal(INITIAL);
      expect(await token.balanceOf(treasury.address)).to.equal(INITIAL);
    });

    it("gives the deployer-specified admin the default admin role only", async () => {
      const { token, admin, minter, MINTER_ROLE } = await loadFixture(deploy);
      expect(await token.defaultAdmin()).to.equal(admin.address);
      expect(await token.hasRole(MINTER_ROLE, admin.address)).to.equal(false);
      expect(await token.hasRole(MINTER_ROLE, minter.address)).to.equal(true);
    });

    it("rejects a zero-address treasury", async () => {
      const [admin] = await ethers.getSigners();
      const Token = await ethers.getContractFactory("KEToken");
      await expect(
        Token.deploy(admin.address, ethers.ZeroAddress, INITIAL, ADMIN_DELAY)
      ).to.be.revertedWith("KET: treasury is zero address");
    });

    it("rejects an initial supply above the cap", async () => {
      const [admin, treasury] = await ethers.getSigners();
      const Token = await ethers.getContractFactory("KEToken");
      await expect(
        Token.deploy(admin.address, treasury.address, CAP + 1n, ADMIN_DELAY)
      ).to.be.revertedWithCustomError(Token, "ERC20ExceededCap");
    });
  });

  describe("transfers and allowances", () => {
    it("transfers tokens", async () => {
      const { token, treasury, alice } = await loadFixture(deploy);
      await expect(token.connect(treasury).transfer(alice.address, 5n * ONE))
        .to.changeTokenBalances(token, [treasury, alice], [-5n * ONE, 5n * ONE]);
    });

    it("reverts on insufficient balance", async () => {
      const { token, alice, bob } = await loadFixture(deploy);
      await expect(token.connect(alice).transfer(bob.address, 1n))
        .to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    });

    it("supports approve + transferFrom", async () => {
      const { token, treasury, alice, bob } = await loadFixture(deploy);
      await token.connect(treasury).approve(alice.address, 10n * ONE);
      await token.connect(alice).transferFrom(treasury.address, bob.address, 4n * ONE);
      expect(await token.balanceOf(bob.address)).to.equal(4n * ONE);
      expect(await token.allowance(treasury.address, alice.address)).to.equal(6n * ONE);
    });
  });

  describe("minting", () => {
    it("lets a minter mint", async () => {
      const { token, minter, alice } = await loadFixture(deploy);
      await expect(token.connect(minter).mint(alice.address, 7n * ONE))
        .to.changeTokenBalance(token, alice, 7n * ONE);
    });

    it("blocks non-minters (including the admin)", async () => {
      const { token, admin, alice, MINTER_ROLE } = await loadFixture(deploy);
      await expect(token.connect(alice).mint(alice.address, 1n))
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount")
        .withArgs(alice.address, MINTER_ROLE);
      await expect(token.connect(admin).mint(alice.address, 1n))
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
    });

    it("enforces the hard cap exactly", async () => {
      const { token, minter, alice } = await loadFixture(deploy);
      const remaining = CAP - INITIAL;
      await token.connect(minter).mint(alice.address, remaining); // exactly to the cap
      expect(await token.totalSupply()).to.equal(CAP);
      await expect(token.connect(minter).mint(alice.address, 1n))
        .to.be.revertedWithCustomError(token, "ERC20ExceededCap");
    });

    it("rejects a mint that would overshoot the cap by 1 wei", async () => {
      const { token, minter, alice } = await loadFixture(deploy);
      await expect(token.connect(minter).mint(alice.address, CAP - INITIAL + 1n))
        .to.be.revertedWithCustomError(token, "ERC20ExceededCap");
    });
  });

  describe("burning", () => {
    it("lets holders burn their own tokens, reducing supply", async () => {
      const { token, treasury } = await loadFixture(deploy);
      await token.connect(treasury).burn(10n * ONE);
      expect(await token.totalSupply()).to.equal(INITIAL - 10n * ONE);
    });

    it("burnFrom consumes allowance", async () => {
      const { token, treasury, alice } = await loadFixture(deploy);
      await token.connect(treasury).approve(alice.address, 3n * ONE);
      await token.connect(alice).burnFrom(treasury.address, 3n * ONE);
      expect(await token.allowance(treasury.address, alice.address)).to.equal(0n);
    });

    it("freed supply can be re-minted up to the cap", async () => {
      const { token, treasury, minter, alice } = await loadFixture(deploy);
      await token.connect(treasury).burn(5n * ONE);
      await token.connect(minter).mint(alice.address, CAP - INITIAL + 5n * ONE);
      expect(await token.totalSupply()).to.equal(CAP);
    });
  });

  describe("pausing", () => {
    it("only pausers can pause/unpause", async () => {
      const { token, alice, pauser, PAUSER_ROLE } = await loadFixture(deploy);
      await expect(token.connect(alice).pause())
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount")
        .withArgs(alice.address, PAUSER_ROLE);
      await token.connect(pauser).pause();
      expect(await token.paused()).to.equal(true);
      await expect(token.connect(alice).unpause())
        .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
      await token.connect(pauser).unpause();
      expect(await token.paused()).to.equal(false);
    });

    it("blocks transfers, mints and burns while paused", async () => {
      const { token, treasury, minter, pauser, alice } = await loadFixture(deploy);
      await token.connect(pauser).pause();
      await expect(token.connect(treasury).transfer(alice.address, 1n))
        .to.be.revertedWithCustomError(token, "EnforcedPause");
      await expect(token.connect(minter).mint(alice.address, 1n))
        .to.be.revertedWithCustomError(token, "EnforcedPause");
      await expect(token.connect(treasury).burn(1n))
        .to.be.revertedWithCustomError(token, "EnforcedPause");
    });

    it("still allows approvals while paused (no frozen allowance state)", async () => {
      const { token, treasury, pauser, alice } = await loadFixture(deploy);
      await token.connect(pauser).pause();
      await expect(token.connect(treasury).approve(alice.address, ONE)).to.not.be.reverted;
    });

    it("resumes transfers after unpause", async () => {
      const { token, treasury, pauser, alice } = await loadFixture(deploy);
      await token.connect(pauser).pause();
      await token.connect(pauser).unpause();
      await expect(token.connect(treasury).transfer(alice.address, ONE)).to.not.be.reverted;
    });
  });

  describe("permit (EIP-2612)", () => {
    async function signPermit(token, owner, spender, value, deadline) {
      const { chainId } = await ethers.provider.getNetwork();
      const domain = {
        name: await token.name(),
        version: "1",
        chainId,
        verifyingContract: await token.getAddress(),
      };
      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      };
      const nonce = await token.nonces(owner.address);
      const sig = await owner.signTypedData(domain, types, {
        owner: owner.address, spender, value, nonce, deadline,
      });
      return ethers.Signature.from(sig);
    }

    it("sets allowance from a signature and increments the nonce", async () => {
      const { token, treasury, alice } = await loadFixture(deploy);
      const deadline = (await time.latest()) + 3600;
      const { v, r, s } = await signPermit(token, treasury, alice.address, 9n * ONE, deadline);
      await token.connect(alice).permit(treasury.address, alice.address, 9n * ONE, deadline, v, r, s);
      expect(await token.allowance(treasury.address, alice.address)).to.equal(9n * ONE);
      expect(await token.nonces(treasury.address)).to.equal(1n);
    });

    it("rejects an expired permit", async () => {
      const { token, treasury, alice } = await loadFixture(deploy);
      const deadline = (await time.latest()) + 100;
      const { v, r, s } = await signPermit(token, treasury, alice.address, ONE, deadline);
      await time.increase(200);
      await expect(token.connect(alice).permit(treasury.address, alice.address, ONE, deadline, v, r, s))
        .to.be.revertedWithCustomError(token, "ERC2612ExpiredSignature");
    });

    it("rejects a replayed permit", async () => {
      const { token, treasury, alice } = await loadFixture(deploy);
      const deadline = (await time.latest()) + 3600;
      const { v, r, s } = await signPermit(token, treasury, alice.address, ONE, deadline);
      await token.connect(alice).permit(treasury.address, alice.address, ONE, deadline, v, r, s);
      await expect(token.connect(alice).permit(treasury.address, alice.address, ONE, deadline, v, r, s))
        .to.be.revertedWithCustomError(token, "ERC2612InvalidSigner");
    });
  });

  describe("admin handover (2-step, time-delayed)", () => {
    it("requires the delay to elapse and the new admin to accept", async () => {
      const { token, admin, newAdmin } = await loadFixture(deploy);
      await token.connect(admin).beginDefaultAdminTransfer(newAdmin.address);
      // too early
      await expect(token.connect(newAdmin).acceptDefaultAdminTransfer())
        .to.be.revertedWithCustomError(token, "AccessControlEnforcedDefaultAdminDelay");
      await time.increase(ADMIN_DELAY + 1);
      await token.connect(newAdmin).acceptDefaultAdminTransfer();
      expect(await token.defaultAdmin()).to.equal(newAdmin.address);
    });

    it("lets the current admin cancel a pending transfer", async () => {
      const { token, admin, newAdmin } = await loadFixture(deploy);
      await token.connect(admin).beginDefaultAdminTransfer(newAdmin.address);
      await token.connect(admin).cancelDefaultAdminTransfer();
      await time.increase(ADMIN_DELAY + 1);
      await expect(token.connect(newAdmin).acceptDefaultAdminTransfer())
        .to.be.revertedWithCustomError(token, "AccessControlInvalidDefaultAdmin");
    });

    it("cannot grant the default admin role directly", async () => {
      const { token, admin, alice } = await loadFixture(deploy);
      await expect(token.connect(admin).grantRole(await token.DEFAULT_ADMIN_ROLE(), alice.address))
        .to.be.revertedWithCustomError(token, "AccessControlEnforcedDefaultAdminRules");
    });
  });

  describe("invariants (randomised)", () => {
    it("total supply never exceeds the cap and equals the sum of balances", async () => {
      const { token, treasury, minter, alice, bob } = await loadFixture(deploy);
      const holders = [treasury, alice, bob];
      let seed = 12345n;
      const rnd = () => (seed = (seed * 6364136223846793005n + 1442695040888963407n) % (1n << 64n));
      for (let i = 0; i < 60; i++) {
        const who = holders[Number(rnd() % 3n)];
        const amt = (rnd() % 1_000_000n) * ONE;
        const action = Number(rnd() % 3n);
        try {
          if (action === 0) await token.connect(minter).mint(who.address, amt);
          else if (action === 1) await token.connect(who).burn(amt);
          else await token.connect(who).transfer(holders[Number(rnd() % 3n)].address, amt);
        } catch (_) { /* reverts are expected for impossible amounts */ }
        let sum = 0n;
        for (const h of holders) sum += await token.balanceOf(h.address);
        expect(await token.totalSupply()).to.equal(sum);
        expect(await token.totalSupply()).to.be.lte(CAP);
      }
    });
  });
});
