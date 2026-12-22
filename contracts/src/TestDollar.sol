// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Farebox Test Dollar: a worthless token for BSC testnet. Anyone may mint up to 1,000 per call.
contract TestDollar is ERC20("Farebox Test Dollar", "tFBX") {
    error TooMuch();

    function mint(address to, uint256 amount) external {
        if (amount > 1_000 ether) revert TooMuch();
        _mint(to, amount);
    }
}
