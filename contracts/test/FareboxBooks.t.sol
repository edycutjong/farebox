// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {FareboxBooks} from "../src/FareboxBooks.sol";
import {TestDollar} from "../src/TestDollar.sol";
import {Bls} from "../src/Bls.sol";
import {BlsHelp as H} from "./BlsHelp.sol";

contract FareboxBooksTest is Test {
    uint256 constant SK0 = 0x1111;
    uint256 constant SK1 = 0x2222;
    uint256 constant PRICE = 1 ether;
    // On the curve, outside the prime-order subgroup.
    bytes constant OUTSIDE =
        hex"00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000a989badd40d6212b33cffc3f3763e9bc760f988c9926b26da9dd85e928483446346b8ed00e1de5d5ea93e354abe706c";

    FareboxBooks books;
    TestDollar token;
    address operator = makeAddr("operator");
    address buyer = makeAddr("buyer");
    address relay = makeAddr("relay");
    bytes blinded;
    bytes signatures;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new TestDollar();
        books = _deploy(token);
        for (uint256 i; i < 3; ++i) {
            address a = [buyer, relay, address(this)][i];
            token.mint(a, 100 ether);
            vm.prank(a);
            token.approve(address(books), type(uint256).max);
        }
        blinded = H.points(1, 50);
        signatures = H.sign(blinded, SK0);
    }

    function _deploy(IERC20 t) internal returns (FareboxBooks) {
        return new FareboxBooks(t, PRICE, operator, uint64(block.timestamp), H.key(SK0), H.key(SK1));
    }

    function _buy() internal returns (uint256 id) {
        vm.prank(buyer);
        id = books.buy(0, blinded);
    }

    function _status(uint256 id) internal view returns (FareboxBooks.Status) {
        return books.getBook(id).status;
    }

    // ── the normal path ──

    function test_buyThenIssue_paysOperator() public {
        uint256 id = _buy();
        assertEq(token.balanceOf(address(books)), PRICE);
        vm.expectEmit(address(books));
        emit FareboxBooks.BookIssued(id, signatures);
        books.issue(id, blinded, signatures);
        assertEq(token.balanceOf(operator), PRICE);
        assertEq(token.balanceOf(address(books)), 0);
        assertEq(uint8(_status(id)), uint8(FareboxBooks.Status.Issued));
        assertEq(books.booksIssued(0), 1);
    }

    function test_nextEpochBook_needsTheKeyOfItsOwnEpoch() public {
        vm.prank(buyer);
        uint256 id = books.buy(1, blinded);
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, signatures); // signed with the key of epoch 0
        books.issue(id, blinded, H.sign(blinded, SK1));
        assertEq(books.booksIssued(1), 1);
    }

    function test_bookIsIssuedUnderItsEpoch_evenAfterTheEpochTurned() public {
        vm.warp(books.genesis() + 60 days - 10 minutes);
        uint256 id = _buy();
        vm.warp(books.genesis() + 60 days + 10 minutes);
        assertEq(books.currentEpoch(), 1);
        books.issue(id, blinded, signatures);
        assertEq(books.booksIssued(0), 1);
    }

    // ── the batch check ──

    function test_issue_rejectsOneWrongSignature() public {
        uint256 id = _buy();
        bytes memory bad = H.put(signatures, 49, H.point(7));
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsSwappedSignatures() public {
        uint256 id = _buy();
        bytes memory bad = H.put(H.put(signatures, 0, H.at(signatures, 1)), 1, H.at(signatures, 0));
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsErrorsThatCancelInAPlainSum() public {
        uint256 id = _buy();
        bytes memory d = H.point(9);
        bytes memory bad = H.put(signatures, 0, H.add(H.at(signatures, 0), d));
        bad = H.put(bad, 1, H.add(H.at(signatures, 1), H.neg(d)));
        // The plain sums are equal, so a check without weights would pay for two dead tickets.
        bytes memory s1 = H.at(signatures, 0);
        bytes memory s2 = H.at(bad, 0);
        for (uint256 i = 1; i < 50; ++i) {
            s1 = H.add(s1, H.at(signatures, i));
            s2 = H.add(s2, H.at(bad, i));
        }
        assertEq(s1, s2);
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    /// @dev The operator knows the weights of the honest batch and picks errors that cancel under exactly those weights.
    ///      It fails only because the weights depend on the signatures themselves.
    function test_issue_rejectsErrorsThatCancelUnderTheHonestWeights() public {
        uint256 id = _buy();
        bytes32 seed = _seed(id, signatures);
        uint256 w0 = uint128(uint256(keccak256(abi.encode(seed, uint256(0)))));
        uint256 w1 = uint128(uint256(keccak256(abi.encode(seed, uint256(1)))));
        bytes memory d = H.point(9);
        bytes memory e0 = H.mul(d, w1);
        bytes memory e1 = H.neg(H.mul(d, w0));
        assertEq(H.add(H.mul(e0, w0), H.mul(e1, w1)), new bytes(128)); // the errors do cancel
        bytes memory bad = H.put(signatures, 0, H.add(H.at(signatures, 0), e0));
        bad = H.put(bad, 1, H.add(H.at(signatures, 1), e1));
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    function _seed(uint256 id, bytes memory sigs) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                block.chainid, address(books), id, uint32(0), keccak256(H.key(SK0)), keccak256(blinded), keccak256(sigs)
            )
        );
    }

    /// @dev Checks the exact bytes that `issue` hands to the MSM precompile, so seed and weights cannot change unnoticed.
    function test_weightsFollowTheWrittenFormula() public {
        uint256 id = _buy();
        bytes32 seed = _seed(id, signatures);
        bytes memory forSignatures;
        bytes memory forPoints;
        for (uint256 i; i < 50; ++i) {
            bytes32 w = bytes32(uint256(uint128(uint256(keccak256(abi.encode(seed, i))))));
            forSignatures = bytes.concat(forSignatures, H.at(signatures, i), w);
            forPoints = bytes.concat(forPoints, H.at(blinded, i), w);
        }
        vm.expectCall(address(0x0c), forSignatures);
        vm.expectCall(address(0x0c), forPoints);
        books.issue(id, blinded, signatures);
    }

    function test_issue_rejectsAnotherKey() public {
        uint256 id = _buy();
        bytes memory bad = H.sign(blinded, SK0 + 1);
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsSignatureOutsideTheSubgroup() public {
        uint256 id = _buy();
        bytes memory bad = H.put(signatures, 3, OUTSIDE);
        vm.expectRevert(Bls.MsmFailed.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsCoordinateAboveTheField() public {
        uint256 id = _buy();
        bytes memory bad =
            H.put(signatures, 3, abi.encode(type(uint128).max, type(uint256).max, uint256(0), uint256(1)));
        vm.expectRevert(Bls.MsmFailed.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsInfinitySignature() public {
        uint256 id = _buy();
        bytes memory bad = H.put(signatures, 3, new bytes(128));
        vm.expectRevert(FareboxBooks.BadSignatures.selector);
        books.issue(id, blinded, bad);
    }

    function test_issue_rejectsPointsTheBuyerDidNotSend() public {
        uint256 id = _buy();
        bytes memory own = H.points(2, 50);
        bytes memory sigs = H.sign(own, SK0);
        vm.expectRevert(FareboxBooks.WrongPoints.selector);
        books.issue(id, own, sigs);
    }

    function test_buyerPointOutsideTheSubgroup_cannotBeIssued_andIsRefunded() public {
        bytes memory bad = H.put(blinded, 0, OUTSIDE);
        vm.prank(buyer);
        uint256 id = books.buy(0, bad);
        vm.expectRevert(Bls.MsmFailed.selector);
        books.issue(id, bad, signatures);
        vm.warp(block.timestamp + 1 hours + 1);
        books.refund(id);
        assertEq(token.balanceOf(buyer), 100 ether);
    }

    function testFuzz_issue_acceptsAnyKeyAndPoints(uint256 seed, uint256 sk) public {
        sk = bound(sk, 1, type(uint128).max);
        vm.assume(sk != SK1);
        FareboxBooks b = new FareboxBooks(token, PRICE, operator, uint64(block.timestamp), H.key(sk), H.key(SK1));
        token.approve(address(b), PRICE);
        bytes memory p = H.points(seed, 50);
        uint256 id = b.buy(0, p);
        b.issue(id, p, H.sign(p, sk));
        assertEq(b.booksIssued(0), 1);
    }

    /// @dev A book made by client/src/tickets.ts, so both sides agree on every byte. `npm run fixture` writes it.
    function test_bookFromTheTypeScriptClientIsIssued() public {
        string memory f = vm.readFile("test/fixtures/book.json");
        bytes memory pk = vm.parseJsonBytes(f, ".publicKey");
        bytes memory b = vm.parseJsonBytes(f, ".blinded");
        FareboxBooks c = new FareboxBooks(token, PRICE, operator, uint64(block.timestamp), pk, H.key(SK1));
        token.approve(address(c), PRICE);
        uint256 id = c.buy(0, b);
        c.issue(id, b, vm.parseJsonBytes(f, ".signatures"));
        assertEq(c.booksIssued(0), 1);
    }

    // ── lengths and infinity ──

    function test_wrongLengthsRevert() public {
        bytes memory short = H.points(1, 49);
        vm.startPrank(buyer);
        vm.expectRevert(FareboxBooks.BadLength.selector);
        books.buy(0, short);
        vm.expectRevert(FareboxBooks.BadLength.selector);
        books.buy(0, bytes.concat(blinded, hex"00"));
        uint256 id = books.buy(0, blinded);
        vm.expectRevert(FareboxBooks.BadLength.selector);
        books.issue(id, blinded, H.at(signatures, 0));
        vm.expectRevert(FareboxBooks.BadLength.selector);
        books.issue(id, short, signatures);
    }

    function testFuzz_buy_rejectsInfinityAnywhere(uint256 i) public {
        bytes memory bad = H.put(blinded, bound(i, 0, 49), new bytes(128));
        vm.prank(buyer);
        vm.expectRevert(FareboxBooks.InfinityPoint.selector);
        books.buy(0, bad);
    }

    // ── states and time ──

    function test_doubleIssueReverts() public {
        uint256 id = _buy();
        books.issue(id, blinded, signatures);
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.issue(id, blinded, signatures);
    }

    function test_unknownBookReverts() public {
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.issue(99, blinded, signatures);
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.refund(99);
    }

    function test_issueAndRefundWindowsNeverOverlap() public {
        uint256 id = _buy();
        uint256 end = block.timestamp + 1 hours;
        vm.warp(end);
        vm.expectRevert(FareboxBooks.TooEarly.selector);
        books.refund(id);
        vm.warp(end + 1);
        vm.expectRevert(FareboxBooks.TooLate.selector);
        books.issue(id, blinded, signatures);
        books.refund(id);
        assertEq(token.balanceOf(buyer), 100 ether);
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.refund(id);
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.issue(id, blinded, signatures);
    }

    function test_issueInTheLastSecond() public {
        uint256 id = _buy();
        vm.warp(block.timestamp + 1 hours);
        books.issue(id, blinded, signatures);
    }

    function test_noRefundAfterIssue() public {
        uint256 id = _buy();
        books.issue(id, blinded, signatures);
        vm.warp(block.timestamp + 2 hours);
        vm.expectRevert(FareboxBooks.NotBought.selector);
        books.refund(id);
    }

    // ── epochs and keys ──

    function test_buyOnlyCurrentOrNextEpoch() public {
        vm.startPrank(buyer);
        vm.expectRevert(FareboxBooks.BadEpoch.selector);
        books.buy(2, blinded);
        vm.warp(books.genesis() + 60 days);
        vm.expectRevert(FareboxBooks.BadEpoch.selector);
        books.buy(0, blinded);
        vm.expectRevert(FareboxBooks.NoKey.selector);
        books.buy(2, blinded);
    }

    function test_publishKey_onceBeforeItsEpochByTheOperator() public {
        bytes memory pk = H.key(3);
        vm.expectRevert(FareboxBooks.NotOperator.selector);
        books.publishKey(2, pk);
        vm.startPrank(operator);
        books.publishKey(2, pk);
        assertEq(books.epochKey(2), pk);
        vm.expectRevert(FareboxBooks.KeyAlreadySet.selector);
        books.publishKey(2, pk);
        vm.expectRevert(FareboxBooks.EpochAlreadyOpen.selector);
        books.publishKey(0, pk);
        vm.warp(books.genesis() + 180 days);
        vm.expectRevert(FareboxBooks.EpochAlreadyOpen.selector);
        books.publishKey(3, pk);
    }

    function test_badKeysAreRefused() public {
        bytes memory good = H.key(SK0);
        bytes[4] memory bad = [new bytes(256), new bytes(255), hex"", bytes.concat(good)];
        bad[3][255] = bytes1(uint8(bad[3][255]) ^ 1); // off the curve
        for (uint256 i; i < 4; ++i) {
            vm.prank(operator);
            vm.expectRevert(FareboxBooks.BadKey.selector);
            books.publishKey(2, bad[i]);
            vm.expectRevert(FareboxBooks.BadKey.selector);
            new FareboxBooks(token, PRICE, operator, uint64(block.timestamp), bad[i], good);
            vm.expectRevert(FareboxBooks.BadKey.selector);
            new FareboxBooks(token, PRICE, operator, uint64(block.timestamp), good, bad[i]);
        }
    }

    function test_oneKeyCannotServeTwoEpochs() public {
        bytes memory pk = H.key(SK0);
        vm.prank(operator);
        vm.expectRevert(FareboxBooks.BadKey.selector);
        books.publishKey(2, pk);
    }

    // ── counting people ──

    function test_newBuyersCountsAddressesOnce() public {
        uint256 first = _buy();
        vm.expectRevert(FareboxBooks.NotIssued.selector);
        books.newBuyersSince(first);
        books.issue(first, blinded, signatures);
        assertEq(books.newBuyersSince(first), 0);

        uint256 again = _buy(); // the same address: a book, not a new person
        books.issue(again, blinded, signatures);
        assertEq(books.newBuyers(0), 1);
        assertEq(books.newBuyersSince(first), 0);

        uint256 other = books.buy(0, blinded); // this contract, a new address
        books.issue(other, blinded, signatures);
        assertEq(books.newBuyers(0), 2);
        assertEq(books.newBuyersSince(first), 1);
        assertEq(books.newBuyersSince(again), 1);
        assertEq(books.newBuyersSince(other), 0);
        assertEq(books.booksIssued(0), 3);
        (uint32 e, uint64 n) = books.firstIssue(address(this));
        assertEq(e, 0);
        assertEq(n, 2);
        (, n) = books.firstIssue(relay);
        assertEq(n, 0);
    }

    function test_refundedBookDoesNotCountAsBuyer() public {
        uint256 id = _buy();
        vm.warp(block.timestamp + 2 hours);
        books.refund(id);
        assertEq(books.newBuyers(0), 0);
        assertEq(books.booksIssued(0), 0);
    }

    // ── signed orders ──

    function _order(uint256 pk, uint256 nonce) internal view returns (FareboxBooks.Order memory o, bytes memory sig) {
        o = FareboxBooks.Order(vm.addr(pk), 0, keccak256(blinded), nonce, block.timestamp + 10 minutes);
        sig = _sign(o, pk, address(books));
    }

    function _sign(FareboxBooks.Order memory o, uint256 pk, address where) internal view returns (bytes memory) {
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Farebox"),
                keccak256("1"),
                block.chainid,
                where
            )
        );
        bytes32 h = keccak256(abi.encode(books.ORDER_TYPEHASH(), o.buyer, o.epoch, o.pointsHash, o.nonce, o.deadline));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", domain, h)));
        return abi.encodePacked(r, s, v);
    }

    function test_buyFor_relayPaysAndGetsTheRefund() public {
        (FareboxBooks.Order memory o, bytes memory sig) = _order(0xA11CE, 7);
        vm.prank(relay);
        uint256 id = books.buyFor(o, blinded, sig);
        assertEq(books.getBook(id).buyer, o.buyer);
        assertEq(books.getBook(id).payer, relay);
        vm.warp(block.timestamp + 2 hours);
        books.refund(id);
        assertEq(token.balanceOf(relay), 100 ether);
    }

    function test_buyFor_rejectsReplayExpiryOtherPointsAndOtherSigner() public {
        (FareboxBooks.Order memory o, bytes memory sig) = _order(0xA11CE, 7);
        bytes memory other = H.points(3, 50);
        vm.startPrank(relay);
        vm.expectRevert(FareboxBooks.BadOrder.selector);
        books.buyFor(o, other, sig);
        FareboxBooks.Order memory changed = o;
        books.buyFor(o, blinded, sig);
        vm.expectRevert(FareboxBooks.BadOrder.selector);
        books.buyFor(o, blinded, sig);
        changed.nonce = 8;
        vm.expectRevert(FareboxBooks.BadOrder.selector);
        books.buyFor(changed, blinded, sig);
        bytes memory wrong = _sign(changed, 0xB0B, address(books));
        vm.expectRevert(FareboxBooks.BadOrder.selector);
        books.buyFor(changed, blinded, wrong);
        sig = _sign(changed, 0xA11CE, address(books));
        vm.warp(changed.deadline + 1);
        vm.expectRevert(FareboxBooks.BadOrder.selector);
        books.buyFor(changed, blinded, sig);
    }

    // ── tokens ──

    function test_feeTokenIsRefused() public {
        FeeToken t = new FeeToken();
        FareboxBooks b = _deploy(t);
        t.approve(address(b), type(uint256).max);
        vm.expectRevert(FareboxBooks.Underpaid.selector);
        b.buy(0, blinded);
    }

    /// @dev Every function that moves money is entered again from inside its own token transfer.
    function test_reentrantTokenIsStopped() public {
        ReentrantToken t = new ReentrantToken();
        FareboxBooks b = _deploy(t);
        t.approve(address(b), type(uint256).max);
        uint256 id = b.buy(0, blinded);
        uint256 late = b.buy(0, blinded);
        (FareboxBooks.Order memory o,) = _order(0xA11CE, 7);
        bytes memory sig = _sign(o, 0xA11CE, address(b));
        t.arm(b);

        bytes4 stopped = ReentrancyGuard.ReentrancyGuardReentrantCall.selector;
        vm.expectRevert(stopped);
        b.buy(0, blinded);
        vm.expectRevert(stopped);
        b.buyFor(o, blinded, sig);
        vm.expectRevert(stopped);
        b.issue(id, blinded, signatures);
        vm.warp(block.timestamp + 2 hours);
        vm.expectRevert(stopped);
        b.refund(late);
    }

    function test_buyWithoutMoneyReverts() public {
        vm.prank(makeAddr("poor"));
        vm.expectRevert();
        books.buy(0, blinded);
    }

    // ── gas, printed by `forge test -vv --match-test gas` ──

    function test_gas_wholeCalls() public {
        vm.prank(buyer);
        uint256 id = books.buy(0, blinded);
        emit log_named_uint("buy, execution gas", vm.lastCallGas().gasTotalUsed);
        books.issue(id, blinded, signatures);
        emit log_named_uint("issue, execution gas", vm.lastCallGas().gasTotalUsed);
    }
}

contract FeeToken is ERC20("Fee", "FEE") {
    constructor() {
        _mint(msg.sender, 100 ether);
    }

    function _update(address from, address to, uint256 v) internal override {
        super._update(from, to, v);
        if (from != address(0) && to != address(0xdead)) super._update(to, address(0xdead), v / 100);
    }
}

contract ReentrantToken is ERC20("Re", "RE") {
    FareboxBooks target;

    constructor() {
        _mint(msg.sender, 100 ether);
    }

    function arm(FareboxBooks t) external {
        target = t;
    }

    function _update(address from, address to, uint256 v) internal override {
        super._update(from, to, v);
        if (address(target) != address(0)) target.refund(99);
    }
}
