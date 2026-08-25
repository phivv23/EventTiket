// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/ITicketMarketplace.sol";
import "./interfaces/ITicketRight.sol";

/**
 * @title TicketMarketplace
 * @dev Manages secondary ticket resale, on-chain price caps, and operator escrow execution for VND fiat flows.
 */
contract TicketMarketplace is AccessControl, Pausable, ReentrancyGuard, ITicketMarketplace {
    uint256 private constant PLATFORM_MAX_MULTIPLIER_BPS = 11000;
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    ITicketRight public immutable ticketRightContract;

    uint256 private _nextListingId;
    mapping(uint256 => Listing) public listings;
    mapping(uint256 => uint256) public activeListingByTokenId;

    constructor(address defaultAdmin, address ticketRightAddress) {
        require(ticketRightAddress != address(0), "Invalid ticket right address");
        _grantRole(DEFAULT_ADMIN_ROLE, defaultAdmin);
        _grantRole(OPERATOR_ROLE, defaultAdmin);
        _grantRole(PAUSER_ROLE, defaultAdmin);

        ticketRightContract = ITicketRight(ticketRightAddress);
        _nextListingId = 1;
    }

    function listAsset(
        uint256 tokenId,
        uint256 listingPrice,
        uint256 maxMultiplierBps // e.g. 11000 for 110% (1.10x)
    ) external whenNotPaused nonReentrant returns (uint256) {
        return _listAsset(_msgSender(), tokenId, listingPrice, maxMultiplierBps, false);
    }

    function operatorListAsset(
        address seller,
        uint256 tokenId,
        uint256 listingPrice,
        uint256 maxMultiplierBps
    ) external onlyRole(OPERATOR_ROLE) whenNotPaused nonReentrant returns (uint256) {
        require(seller != address(0), "Invalid seller");
        return _listAsset(seller, tokenId, listingPrice, maxMultiplierBps, true);
    }

    function _listAsset(
        address seller,
        uint256 tokenId,
        uint256 listingPrice,
        uint256 maxMultiplierBps,
        bool operatorCustody
    ) internal returns (uint256) {
        require(ticketRightContract.ownerOf(tokenId) == seller, "Caller is not asset owner");
        require(maxMultiplierBps <= PLATFORM_MAX_MULTIPLIER_BPS, "Multiplier exceeds platform cap");

        ITicketRight.AssetData memory asset = ticketRightContract.getAsset(tokenId);
        require(asset.status == ITicketRight.RightStatus.ACTIVE, "Asset not in active state");
        require(block.timestamp < asset.expiresAt, "Asset expired");

        uint256 maxAllowedPrice = (asset.originalPrice * maxMultiplierBps) / 10000;
        require(listingPrice <= maxAllowedPrice, "Price exceeds allowed cap");
        require(listingPrice > 0, "Invalid price");

        // Escrow transfer to Marketplace
        if (operatorCustody) {
            ticketRightContract.operatorTransferFrom(seller, address(this), tokenId, ITicketRight.RightStatus.LISTED);
        } else {
            ticketRightContract.transferFrom(seller, address(this), tokenId);
            ticketRightContract.setAssetStatus(tokenId, ITicketRight.RightStatus.LISTED);
        }

        uint256 listingId = _nextListingId++;
        listings[listingId] = Listing({
            listingId: listingId,
            tokenId: tokenId,
            seller: seller,
            originalPrice: asset.originalPrice,
            listingPrice: listingPrice,
            maxPrice: maxAllowedPrice,
            isActive: true
        });

        activeListingByTokenId[tokenId] = listingId;

        emit Listed(listingId, tokenId, seller, listingPrice);
        return listingId;
    }

    function executeOperatorSale(
        uint256 listingId,
        address buyer,
        uint256 feeAmount
    ) external onlyRole(OPERATOR_ROLE) whenNotPaused nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.isActive, "Listing is not active");
        require(buyer != address(0), "Invalid buyer");
        require(buyer != listing.seller, "Buyer cannot be seller");

        listing.isActive = false;
        activeListingByTokenId[listing.tokenId] = 0;

        // Transfer token to buyer and set ACTIVE
        ticketRightContract.transferFrom(address(this), buyer, listing.tokenId);
        ticketRightContract.setAssetStatus(listing.tokenId, ITicketRight.RightStatus.ACTIVE);

        emit SaleExecuted(listingId, listing.tokenId, listing.seller, buyer, listing.listingPrice, feeAmount);
    }

    function cancelListing(uint256 listingId) external whenNotPaused nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.isActive, "Listing not active");
        require(
            _msgSender() == listing.seller || hasRole(OPERATOR_ROLE, _msgSender()),
            "Not authorized to cancel"
        );

        listing.isActive = false;
        activeListingByTokenId[listing.tokenId] = 0;

        // Return token to seller
        ticketRightContract.transferFrom(address(this), listing.seller, listing.tokenId);
        ticketRightContract.setAssetStatus(listing.tokenId, ITicketRight.RightStatus.ACTIVE);

        emit ListingCancelled(listingId, listing.tokenId, listing.seller);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }
}
