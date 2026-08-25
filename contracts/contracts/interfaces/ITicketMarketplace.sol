// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ITicketMarketplace {
    struct Listing {
        uint256 listingId;
        uint256 tokenId;
        address seller;
        uint256 originalPrice;
        uint256 listingPrice;
        uint256 maxPrice;
        bool isActive;
    }

    event Listed(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller, uint256 listingPrice);
    event SaleExecuted(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller, address buyer, uint256 price, uint256 fee);
    event ListingCancelled(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller);

    function listAsset(uint256 tokenId, uint256 listingPrice, uint256 maxMultiplierBps) external returns (uint256);
    function operatorListAsset(address seller, uint256 tokenId, uint256 listingPrice, uint256 maxMultiplierBps) external returns (uint256);
    function executeOperatorSale(uint256 listingId, address buyer, uint256 feeAmount) external;
    function cancelListing(uint256 listingId) external;
}
