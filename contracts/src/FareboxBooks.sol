// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Bls} from "./Bls.sol";

/// @title FareboxBooks: escrow and on-chain check for books of 50 blind-signed tickets
/// @notice A buyer pays for 50 blinded points. The operator is paid only if it returns 50 signatures that verify under the
///         one public key of that epoch. If it does not do so within an hour, the payer takes the money back.
/// @dev The contract proves 50 valid signatures, not 50 different tickets: sending one point 50 times harms only the buyer.
///      Tokens that call back or that change balances by themselves are not supported.
contract FareboxBooks is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Bought,
        Issued,
        Refunded
    }

    struct Book {
        address payer;
        uint32 epoch;
        uint64 boughtAt;
        address buyer;
        Status status;
        uint64 newBuyersAtIssue;
        bytes32 pointsHash;
    }

    struct Order {
        address buyer;
        uint32 epoch;
        bytes32 pointsHash;
        uint256 nonce;
        uint256 deadline;
    }

    struct FirstIssue {
        uint32 epoch;
        uint64 number;
    }

    uint256 public constant TICKETS = 50;
    uint256 public constant EPOCH = 60 days;
    uint256 public constant ISSUE_WINDOW = 1 hours;
    uint256 public constant POINTS_BYTES = TICKETS * 128;
    bytes32 public constant ORDER_TYPEHASH =
        keccak256("BookOrder(address buyer,uint32 epoch,bytes32 pointsHash,uint256 nonce,uint256 deadline)");

    IERC20 public immutable payToken;
    uint256 public immutable price;
    address public immutable operator;
    uint64 public immutable genesis;

    uint256 public lastBookId;
    /// @notice Books issued for an epoch: an upper bound of the crowd.
    mapping(uint32 epoch => uint256) public booksIssued;
    /// @notice Addresses whose first book ever is for this epoch.
    mapping(uint32 epoch => uint256) public newBuyers;
    /// @notice For an address: the epoch and running number of its first issued book. Number 0 means never.
    mapping(address buyer => FirstIssue) public firstIssue;
    mapping(address buyer => mapping(uint256 nonce => bool)) public nonceUsed;

    mapping(uint256 id => Book) private _books;
    mapping(uint32 epoch => bytes) private _keys;
    mapping(bytes32 keyHash => bool) private _keyUsed;

    event KeyPublished(uint32 indexed epoch, bytes key);
    event BookBought(uint256 indexed id, address indexed buyer, uint32 indexed epoch, bytes blinded);
    event BookIssued(uint256 indexed id, bytes signatures);
    event BookRefunded(uint256 indexed id);

    error BadConstructor();
    error NotOperator();
    error KeyAlreadySet();
    error EpochAlreadyOpen();
    error BadKey();
    error BadEpoch();
    error NoKey();
    error BadLength();
    error InfinityPoint();
    error Underpaid();
    error BadOrder();
    error NotBought();
    error NotIssued();
    error TooLate();
    error TooEarly();
    error WrongPoints();
    error BadSignatures();

    constructor(
        IERC20 payToken_,
        uint256 price_,
        address operator_,
        uint64 genesis_,
        bytes memory pk0,
        bytes memory pk1
    ) EIP712("Farebox", "1") {
        if (address(payToken_).code.length == 0 || price_ == 0 || operator_ == address(0) || genesis_ > block.timestamp)
        {
            revert BadConstructor();
        }
        payToken = payToken_;
        price = price_;
        operator = operator_;
        genesis = genesis_;
        _setKey(0, pk0);
        _setKey(1, pk1);
    }

    // ───────────────────────────── operator ─────────────────────────────

    /// @notice Sets the key of a future epoch, once and for good.
    function publishKey(uint32 epoch, bytes calldata pk) external {
        if (msg.sender != operator) revert NotOperator();
        if (block.timestamp >= uint256(genesis) + uint256(epoch) * EPOCH) revert EpochAlreadyOpen();
        if (_keys[epoch].length != 0) revert KeyAlreadySet();
        _setKey(epoch, pk);
    }

    /// @notice Delivers the 50 blind signatures and pays the operator. Anyone may send it.
    function issue(uint256 id, bytes calldata blinded, bytes calldata signatures) external nonReentrant {
        Book storage book = _books[id];
        if (book.status != Status.Bought) revert NotBought();
        if (block.timestamp > uint256(book.boughtAt) + ISSUE_WINDOW) revert TooLate();
        if (blinded.length != POINTS_BYTES || signatures.length != POINTS_BYTES) revert BadLength();
        // Without this an operator could sign 50 points of its own and leave the buyer with nothing.
        if (keccak256(blinded) != book.pointsHash) revert WrongPoints();

        uint32 epoch = book.epoch;
        bytes memory key = _keys[epoch];
        bytes32 seed = Bls.weightSeed(id, epoch, keccak256(key), blinded, signatures);
        bytes memory x = Bls.weightedSum(seed, signatures, TICKETS);
        bytes memory y = Bls.weightedSum(seed, blinded, TICKETS);
        if (!Bls.pairingHolds(x, y, key)) revert BadSignatures();

        book.status = Status.Issued;
        booksIssued[epoch] += 1;
        uint256 count = newBuyers[epoch];
        address buyer = book.buyer;
        if (firstIssue[buyer].number == 0) {
            count += 1;
            newBuyers[epoch] = count;
            firstIssue[buyer] = FirstIssue(epoch, uint64(count));
        }
        book.newBuyersAtIssue = uint64(count);

        emit BookIssued(id, signatures);
        payToken.safeTransfer(operator, price);
    }

    // ────────────────────────────── buyers ──────────────────────────────

    /// @notice Buys one book for the current or the next epoch.
    function buy(uint32 epoch, bytes calldata blinded) external nonReentrant returns (uint256 id) {
        return _buy(msg.sender, epoch, blinded, keccak256(blinded));
    }

    /// @notice Buys one book for someone who signed an order. The sender pays, and a refund goes to the sender.
    function buyFor(Order calldata o, bytes calldata blinded, bytes calldata sig)
        external
        nonReentrant
        returns (uint256 id)
    {
        bytes32 pointsHash = keccak256(blinded);
        if (block.timestamp > o.deadline || pointsHash != o.pointsHash || nonceUsed[o.buyer][o.nonce]) {
            revert BadOrder();
        }
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(ORDER_TYPEHASH, o.buyer, o.epoch, o.pointsHash, o.nonce, o.deadline))
        );
        if (ECDSA.recover(digest, sig) != o.buyer) revert BadOrder();
        nonceUsed[o.buyer][o.nonce] = true;
        return _buy(o.buyer, o.epoch, blinded, pointsHash);
    }

    /// @notice Returns the price of a book that was not issued in time to whoever paid it. Anyone may call.
    function refund(uint256 id) external nonReentrant {
        Book storage book = _books[id];
        if (book.status != Status.Bought) revert NotBought();
        if (block.timestamp <= uint256(book.boughtAt) + ISSUE_WINDOW) revert TooEarly();
        book.status = Status.Refunded;
        emit BookRefunded(id);
        payToken.safeTransfer(book.payer, price);
    }

    // ─────────────────────────────── views ──────────────────────────────

    function currentEpoch() public view returns (uint32) {
        return uint32((block.timestamp - genesis) / EPOCH);
    }

    function epochKey(uint32 epoch) external view returns (bytes memory) {
        return _keys[epoch];
    }

    function getBook(uint256 id) external view returns (Book memory) {
        return _books[id];
    }

    /// @notice New buyers of the book's epoch that were served after this book. Reverts while the book is not issued.
    function newBuyersSince(uint256 id) external view returns (uint256) {
        Book storage book = _books[id];
        if (book.status != Status.Issued) revert NotIssued();
        return newBuyers[book.epoch] - book.newBuyersAtIssue;
    }

    // ────────────────────────────── internal ────────────────────────────

    function _buy(address buyer, uint32 epoch, bytes calldata blinded, bytes32 pointsHash)
        private
        returns (uint256 id)
    {
        uint32 current = currentEpoch();
        if (epoch != current && epoch != current + 1) revert BadEpoch();
        if (_keys[epoch].length == 0) revert NoKey();
        if (blinded.length != POINTS_BYTES) revert BadLength();
        // 50 infinity points would pass the batch check with 50 infinity signatures.
        if (Bls.hasInfinity(blinded, TICKETS)) revert InfinityPoint();

        id = ++lastBookId;
        _books[id] = Book(msg.sender, epoch, uint64(block.timestamp), buyer, Status.Bought, 0, pointsHash);
        emit BookBought(id, buyer, epoch, blinded);

        uint256 before = payToken.balanceOf(address(this));
        payToken.safeTransferFrom(msg.sender, address(this), price);
        if (payToken.balanceOf(address(this)) < before + price) revert Underpaid();
    }

    /// @dev A blinded point hides its epoch, so with one key for two epochs a book of one could hold tickets of the other.
    function _setKey(uint32 epoch, bytes memory pk) private {
        if (!Bls.isValidKey(pk) || _keyUsed[keccak256(pk)]) revert BadKey();
        _keyUsed[keccak256(pk)] = true;
        _keys[epoch] = pk;
        emit KeyPublished(epoch, pk);
    }
}
