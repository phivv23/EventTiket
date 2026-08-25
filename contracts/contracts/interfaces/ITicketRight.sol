// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface ITicketRight is IERC721 {
    enum RightType { RTB, RTT }
    enum RightStatus { ACTIVE, LISTED, CONVERTED, BURNED, REVOKED }

    struct AssetData {
        RightType assetType;
        bytes32 eventId;
        bytes32 categoryId;
        uint256 originalPrice;
        uint256 issuedAt;
        uint256 expiresAt;
        RightStatus status;
    }

    event RTBMinted(uint256 indexed tokenId, address indexed to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice);
    event RTBMintedForOperation(bytes32 indexed operationKey, uint256 indexed tokenId);
    event RTTMinted(uint256 indexed tokenId, address indexed to, bytes32 eventId, bytes32 categoryId, uint256 rtbId);
    event RTBConverted(uint256 indexed rtbTokenId, uint256 indexed rttTokenId, address indexed owner);
    event AssetStatusChanged(uint256 indexed tokenId, RightStatus newStatus);

    function mintRTB(address to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice, uint256 expiresAt, string calldata uri) external returns (uint256);
    function mintRTBWithOperationKey(bytes32 operationKey, address to, bytes32 eventId, bytes32 categoryId, uint256 originalPrice, uint256 expiresAt, string calldata uri) external returns (uint256);
    function tokenByOperationKey(bytes32 operationKey) external view returns (uint256);
    function convertRTBToRTT(uint256 rtbTokenId, string calldata rttUri) external returns (uint256);
    function setAssetStatus(uint256 tokenId, RightStatus newStatus) external;
    function operatorTransferFrom(address from, address to, uint256 tokenId, RightStatus newStatus) external;
    function getAsset(uint256 tokenId) external view returns (AssetData memory);
}
