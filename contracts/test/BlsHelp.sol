// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @dev Test-only curve work through the same precompiles, so tests can play buyer and operator without another language.
library BlsHelp {
    bytes internal constant G2 =
        hex"00000000000000000000000000000000024aa2b2f08f0a91260805272dc51051c6e47ad4fa403b02b4510b647ae3d1770bac0326a805bbefd48056c8c121bdb80000000000000000000000000000000013e02b6052719f607dacd3a088274f65596bd0d09920b61ab5da61bbdc7f5049334cf11213945d57e5ac7d055d042b7e000000000000000000000000000000000ce5d527727d6e118cc9cdc6da2e351aadfd9baa8cbdd3a76d429a695160d12c923ac9cc3baca289e193548608b82801000000000000000000000000000000000606c4a02ea734cc32acd2b02bc28b99cb3e287e85a763af267492ab572e99ab3f370d275cec1da1aaa9075ff05f79be";

    function pc(uint160 a, bytes memory d) internal view returns (bytes memory r) {
        bool ok;
        (ok, r) = address(a).staticcall(d);
        require(ok && r.length > 0, "precompile");
    }

    /// @dev A point of the prime-order subgroup with an unknown discrete logarithm: what blinding produces.
    function point(uint256 seed) internal view returns (bytes memory) {
        return pc(0x10, abi.encode(uint256(0), uint256(keccak256(abi.encode(seed)))));
    }

    function mul(bytes memory p, uint256 k) internal view returns (bytes memory) {
        return pc(0x0c, bytes.concat(p, bytes32(k)));
    }

    function add(bytes memory a, bytes memory b) internal view returns (bytes memory) {
        return pc(0x0b, bytes.concat(a, b));
    }

    function neg(bytes memory p) internal view returns (bytes memory) {
        return mul(p, 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000000);
    }

    function key(uint256 sk) internal view returns (bytes memory) {
        return pc(0x0e, bytes.concat(G2, bytes32(sk)));
    }

    function at(bytes memory ps, uint256 i) internal pure returns (bytes memory p) {
        p = new bytes(128);
        assembly ("memory-safe") {
            mcopy(add(p, 32), add(add(ps, 32), mul(i, 128)), 128)
        }
    }

    function put(bytes memory ps, uint256 i, bytes memory p) internal pure returns (bytes memory r) {
        r = bytes.concat(ps);
        assembly ("memory-safe") {
            mcopy(add(add(r, 32), mul(i, 128)), add(p, 32), 128)
        }
    }

    function points(uint256 seed, uint256 n) internal view returns (bytes memory r) {
        for (uint256 i; i < n; ++i) {
            r = bytes.concat(r, point(uint256(keccak256(abi.encode(seed, i)))));
        }
    }

    function sign(bytes memory ps, uint256 sk) internal view returns (bytes memory r) {
        for (uint256 i; i < ps.length / 128; ++i) {
            r = bytes.concat(r, mul(at(ps, i), sk));
        }
    }
}
