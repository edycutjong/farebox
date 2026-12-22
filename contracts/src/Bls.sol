// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Calls to the EIP-2537 precompiles, for exactly the check Farebox needs.
/// @dev G1MSM and PAIRING reject any point outside the prime-order subgroup. G1ADD does not, so it is not used here.
library Bls {
    uint256 internal constant G1_BYTES = 128;
    uint256 internal constant G2_BYTES = 256;
    // G1MSM is precompile 0x0c, used by number below because assembly takes no address constants.
    address internal constant PAIRING = address(0x0f);

    /// @dev minus the generator of G2, uncompressed.
    bytes internal constant NEG_G2 =
        hex"00000000000000000000000000000000024aa2b2f08f0a91260805272dc51051c6e47ad4fa403b02b4510b647ae3d1770bac0326a805bbefd48056c8c121bdb80000000000000000000000000000000013e02b6052719f607dacd3a088274f65596bd0d09920b61ab5da61bbdc7f5049334cf11213945d57e5ac7d055d042b7e000000000000000000000000000000000d1b3cc2c7027888be51d9ef691d77bcb679afda66c73f17f9ee3837a55024f78c71363275a75d75d86bab79f74782aa0000000000000000000000000000000013fa4d4a0ad8b1ce186ed5061789213d993923066dddaf1040bc3ff59f825c78df74f2d75467e25e0f55f8a00fa030ed";

    error MsmFailed();

    /// @notice One hash over everything the batch weights depend on.
    function weightSeed(uint256 id, uint32 epoch, bytes32 keyHash, bytes calldata blinded, bytes calldata signatures)
        internal
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(block.chainid, address(this), id, epoch, keyHash, keccak256(blinded), keccak256(signatures))
        );
    }

    /// @notice Sum of w_i * P_i with w_i = the low 128 bits of keccak256(abi.encode(seed, i)). Reverts on a bad point.
    function weightedSum(bytes32 seed, bytes calldata points, uint256 n) internal view returns (bytes memory sum) {
        sum = new bytes(G1_BYTES);
        bool ok;
        assembly ("memory-safe") {
            let buf := mload(0x40)
            mstore(0x00, seed)
            for { let i := 0 } lt(i, n) { i := add(i, 1) } {
                let at := add(buf, mul(i, 160))
                calldatacopy(at, add(points.offset, mul(i, 128)), 128)
                mstore(0x20, i)
                mstore(add(at, 128), and(keccak256(0x00, 0x40), 0xffffffffffffffffffffffffffffffff))
            }
            ok := staticcall(gas(), 0x0c, buf, mul(n, 160), add(sum, 32), 128)
            ok := and(ok, eq(returndatasize(), 128))
        }
        if (!ok) revert MsmFailed();
    }

    /// @notice True when e(x, -G2) * e(y, key) == 1. False also when the precompile rejects a point.
    function pairingHolds(bytes memory x, bytes memory y, bytes memory key) internal view returns (bool) {
        (bool ok, bytes memory out) = PAIRING.staticcall(bytes.concat(x, NEG_G2, y, key));
        return ok && out.length == 32 && abi.decode(out, (uint256)) == 1;
    }

    /// @notice True for 256 bytes that hold a point of the prime-order subgroup of G2 other than infinity.
    function isValidKey(bytes memory key) internal view returns (bool) {
        if (key.length != G2_BYTES || keccak256(key) == keccak256(new bytes(G2_BYTES))) return false;
        (bool ok, bytes memory out) = PAIRING.staticcall(bytes.concat(new bytes(G1_BYTES), key));
        return ok && out.length == 32;
    }

    /// @notice True when one of the n points is all zeros, the encoding of infinity.
    function hasInfinity(bytes calldata points, uint256 n) internal pure returns (bool found) {
        assembly ("memory-safe") {
            for { let i := 0 } lt(i, n) { i := add(i, 1) } {
                let at := add(points.offset, mul(i, 128))
                if iszero(
                    or(
                        or(calldataload(at), calldataload(add(at, 32))),
                        or(calldataload(add(at, 64)), calldataload(add(at, 96)))
                    )
                ) {
                    found := 1
                    break
                }
            }
        }
    }
}
