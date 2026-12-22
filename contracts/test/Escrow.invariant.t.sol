// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FareboxBooks} from "../src/FareboxBooks.sol";
import {TestDollar} from "../src/TestDollar.sol";
import {BlsHelp as H} from "./BlsHelp.sol";

/// @dev Random purchases, issues, refunds and time jumps. All calls are made valid, so none may revert.
contract Clerk is Test {
    FareboxBooks public books;
    TestDollar public token;
    bytes blinded = H.points(1, 50);
    bytes[2] sigs = [H.sign(blinded, 5), H.sign(blinded, 6)];
    uint256 public paidOut;
    uint256 public refunded;

    constructor() {
        token = new TestDollar();
        books = new FareboxBooks(token, 1 ether, address(0xBEEF), uint64(block.timestamp), H.key(5), H.key(6));
    }

    function buy(uint8 who) external {
        address a = address(uint160(0x1000 + who % 8));
        if (books.currentEpoch() > 1) return;
        token.mint(a, 1 ether);
        vm.startPrank(a);
        token.approve(address(books), 1 ether);
        books.buy(books.currentEpoch(), blinded);
        vm.stopPrank();
    }

    function settle(uint256 pick) external {
        uint256 n = books.lastBookId();
        if (n == 0) return;
        uint256 id = 1 + pick % n;
        FareboxBooks.Book memory b = books.getBook(id);
        if (b.status != FareboxBooks.Status.Bought) return;
        if (block.timestamp <= uint256(b.boughtAt) + 1 hours) {
            books.issue(id, blinded, sigs[b.epoch]);
            paidOut += 1 ether;
        } else {
            books.refund(id);
            refunded += 1 ether;
        }
    }

    function wait_(uint16 s) external {
        vm.warp(block.timestamp + s);
    }

    function open() external view returns (uint256 n) {
        for (uint256 i = 1; i <= books.lastBookId(); ++i) {
            if (books.getBook(i).status == FareboxBooks.Status.Bought) ++n;
        }
    }
}

contract EscrowInvariant is Test {
    Clerk clerk;

    function setUp() public {
        vm.warp(1_800_000_000);
        clerk = new Clerk();
        targetContract(address(clerk));
    }

    function invariant_escrowEqualsOpenBooks() public view {
        assertEq(clerk.token().balanceOf(address(clerk.books())), clerk.open() * 1 ether);
    }

    function invariant_operatorIsPaidOnlyForIssuedBooks() public view {
        assertEq(clerk.token().balanceOf(address(0xBEEF)), clerk.paidOut());
        assertEq(clerk.books().booksIssued(0) + clerk.books().booksIssued(1), clerk.paidOut() / 1 ether);
        assertLe(clerk.books().newBuyers(0) + clerk.books().newBuyers(1), 8);
    }
}
