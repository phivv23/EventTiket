const { ethers } = require("ethers");
const { provider, contractAddresses } = require("../config/blockchain");

// Minimal ABI for TicketRight
const TicketRightABI = [
  "function mintRTB(address to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice, uint256 expiresAt, string uri) external returns (uint256)",
  "function mintRTBWithOperationKey(bytes32 operationKey, address to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice, uint256 expiresAt, string uri) external returns (uint256)",
  "function tokenByOperationKey(bytes32 operationKey) external view returns (uint256)",
  "function convertRTBToRTT(uint256 rtbTokenId, string rttUri) external returns (uint256)",
  "function rtbToRttMapping(uint256 rtbTokenId) external view returns (uint256)",
  "function ownerOf(uint256 tokenId) external view returns (address)",
  "function transferFrom(address from, address to, uint256 tokenId) external",
  "function getAsset(uint256 tokenId) external view returns (tuple(uint8 assetType, bytes32 eventId, bytes32 categoryId, uint256 originalPrice, uint256 issuedAt, uint256 expiresAt, uint8 status))",
  "event RTBMinted(uint256 indexed tokenId, address indexed to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice)",
  "event RTBMintedForOperation(bytes32 indexed operationKey, uint256 indexed tokenId)",
  "event RTTMinted(uint256 indexed tokenId, address indexed to, bytes32 eventId, bytes32 categoryId, uint256 rtbId)",
  "event RTBConverted(uint256 indexed rtbTokenId, uint256 indexed rttTokenId, address indexed owner)"
  ,"event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"
];

// Minimal ABI for TicketMarketplace
const TicketMarketplaceABI = [
  "function listAsset(uint256 tokenId, uint256 listingPrice, uint256 maxMultiplierBps) external returns (uint256)",
  "function operatorListAsset(address seller, uint256 tokenId, uint256 listingPrice, uint256 maxMultiplierBps) external returns (uint256)",
  "function activeListingByTokenId(uint256 tokenId) external view returns (uint256)",
  "function executeOperatorSale(uint256 listingId, address buyer, uint256 feeAmount) external",
  "function cancelListing(uint256 listingId) external",
  "function listings(uint256 listingId) external view returns (uint256 listingId_,uint256 tokenId,address seller,uint256 originalPrice,uint256 listingPrice,uint256 maxPrice,bool isActive)",
  "event Listed(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller, uint256 listingPrice)",
  "event SaleExecuted(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller, address buyer, uint256 price, uint256 fee)"
  ,"event ListingCancelled(uint256 indexed listingId, uint256 indexed tokenId, address indexed seller)"
];

// Minimal ABI for TicketRegistry
const TicketRegistryABI = [
  "function registerTicket(bytes32 ticketHash, bytes32 eventId, uint256 rttTokenId) external",
  "function markTicketUsed(bytes32 ticketHash) external",
  "function getTicketStatus(bytes32 ticketHash) external view returns (uint8)",
  "event TicketRegistered(bytes32 indexed ticketHash, bytes32 indexed eventId, uint256 rttTokenId)",
  "event TicketCheckedIn(bytes32 indexed ticketHash, bytes32 indexed eventId, address indexed staff, uint256 timestamp)"
];

function createContracts(runner = provider, addresses = contractAddresses) {
  return {
    ticketRightContract: addresses.ticketRight ? new ethers.Contract(addresses.ticketRight, TicketRightABI, runner) : null,
    ticketMarketplaceContract: addresses.ticketMarketplace ? new ethers.Contract(addresses.ticketMarketplace, TicketMarketplaceABI, runner) : null,
    ticketRegistryContract: addresses.ticketRegistry ? new ethers.Contract(addresses.ticketRegistry, TicketRegistryABI, runner) : null,
  };
}

const { ticketRightContract, ticketMarketplaceContract, ticketRegistryContract } = createContracts();

module.exports = {
  provider,
  createContracts,
  ticketRightContract,
  ticketMarketplaceContract,
  ticketRegistryContract,
  TicketRightABI,
  TicketMarketplaceABI,
  TicketRegistryABI,
};
