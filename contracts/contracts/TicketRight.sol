// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/ITicketRight.sol";

/**
 * @title TicketRight
 * @dev Manages RTB (Right-to-Buy) and RTT (Right-to-Ticket) tokens on-chain.
 */
contract TicketRight is ERC721URIStorage, AccessControl, Pausable, ReentrancyGuard, ITicketRight {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 public constant MARKETPLACE_ROLE = keccak256("MARKETPLACE_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint256 private _nextTokenId;
    mapping(uint256 => AssetData) private _assets;
    mapping(uint256 => uint256) public rtbToRttMapping;
    mapping(bytes32 => uint256) public tokenByOperationKey;
    mapping(bytes32 => bytes32) private _operationPayloadHashes;

    modifier onlyOperatorOrMarketplace() {
        if (!hasRole(MARKETPLACE_ROLE, _msgSender())) _checkRole(OPERATOR_ROLE, _msgSender());
        _;
    }

    constructor(address defaultAdmin) ERC721("VietTicket Right", "VTR") {
        _grantRole(DEFAULT_ADMIN_ROLE, defaultAdmin);
        _grantRole(MINTER_ROLE, defaultAdmin);
        _grantRole(OPERATOR_ROLE, defaultAdmin);
        _grantRole(PAUSER_ROLE, defaultAdmin);
        _nextTokenId = 1;
    }

    function mintRTB(
        address to,
        bytes32 eventId,
        bytes32 categoryId,
        uint256 originalPrice,
        uint256 expiresAt,
        string calldata uri
    ) external onlyRole(MINTER_ROLE) whenNotPaused nonReentrant returns (uint256) {
        return _mintRTB(to, eventId, categoryId, originalPrice, expiresAt, uri);
    }

    function mintRTBWithOperationKey(
        bytes32 operationKey,
        address to,
        bytes32 eventId,
        bytes32 categoryId,
        uint256 originalPrice,
        uint256 expiresAt,
        string calldata uri
    ) external onlyRole(MINTER_ROLE) whenNotPaused nonReentrant returns (uint256) {
        require(operationKey != bytes32(0), "Invalid operation key");
        bytes32 payloadHash = keccak256(abi.encode(
            to, eventId, categoryId, originalPrice, expiresAt, keccak256(bytes(uri))
        ));
        uint256 existingTokenId = tokenByOperationKey[operationKey];
        if (existingTokenId != 0) {
            require(_operationPayloadHashes[operationKey] == payloadHash, "Operation key payload mismatch");
            return existingTokenId;
        }

        uint256 tokenId = _mintRTB(to, eventId, categoryId, originalPrice, expiresAt, uri);
        tokenByOperationKey[operationKey] = tokenId;
        _operationPayloadHashes[operationKey] = payloadHash;
        emit RTBMintedForOperation(operationKey, tokenId);
        return tokenId;
    }

    function _mintRTB(
        address to,
        bytes32 eventId,
        bytes32 categoryId,
        uint256 originalPrice,
        uint256 expiresAt,
        string memory uri
    ) internal returns (uint256) {
        require(to != address(0), "Invalid recipient");
        require(expiresAt > block.timestamp, "Invalid expiration");

        uint256 tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, uri);

        _assets[tokenId] = AssetData({
            assetType: RightType.RTB,
            eventId: eventId,
            categoryId: categoryId,
            originalPrice: originalPrice,
            issuedAt: block.timestamp,
            expiresAt: expiresAt,
            status: RightStatus.ACTIVE
        });

        emit RTBMinted(tokenId, to, eventId, categoryId, originalPrice);
        return tokenId;
    }

    function convertRTBToRTT(
        uint256 rtbTokenId,
        string calldata rttUri
    ) external whenNotPaused nonReentrant returns (uint256) {
        address owner = ownerOf(rtbTokenId);
        require(
            _msgSender() == owner || isApprovedForAll(owner, _msgSender()) || hasRole(OPERATOR_ROLE, _msgSender()),
            "Not authorized to convert"
        );

        AssetData storage rtbAsset = _assets[rtbTokenId];
        require(rtbAsset.assetType == RightType.RTB, "Asset is not RTB");
        require(rtbAsset.status == RightStatus.ACTIVE, "RTB not active");
        require(block.timestamp <= rtbAsset.expiresAt, "RTB expired");

        // Burn RTB
        rtbAsset.status = RightStatus.CONVERTED;
        _burn(rtbTokenId);

        // Mint RTT
        uint256 rttTokenId = _nextTokenId++;
        _safeMint(owner, rttTokenId);
        _setTokenURI(rttTokenId, rttUri);

        _assets[rttTokenId] = AssetData({
            assetType: RightType.RTT,
            eventId: rtbAsset.eventId,
            categoryId: rtbAsset.categoryId,
            originalPrice: rtbAsset.originalPrice,
            issuedAt: block.timestamp,
            expiresAt: rtbAsset.expiresAt,
            status: RightStatus.ACTIVE
        });

        rtbToRttMapping[rtbTokenId] = rttTokenId;

        emit RTBConverted(rtbTokenId, rttTokenId, owner);
        emit RTTMinted(rttTokenId, owner, rtbAsset.eventId, rtbAsset.categoryId, rtbTokenId);

        return rttTokenId;
    }

    function setAssetStatus(uint256 tokenId, RightStatus newStatus) external onlyOperatorOrMarketplace {
        _assets[tokenId].status = newStatus;
        emit AssetStatusChanged(tokenId, newStatus);
    }

    function operatorTransferFrom(
        address from,
        address to,
        uint256 tokenId,
        RightStatus newStatus
    ) external onlyRole(MARKETPLACE_ROLE) whenNotPaused {
        require(ownerOf(tokenId) == from, "Operator transfer owner mismatch");
        require(to != address(0), "Invalid recipient");
        _transfer(from, to, tokenId);
        _assets[tokenId].status = newStatus;
        emit AssetStatusChanged(tokenId, newStatus);
    }

    function getAsset(uint256 tokenId) external view returns (AssetData memory) {
        return _assets[tokenId];
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721URIStorage, AccessControl, IERC165)
        returns (bool)
    {
        return super.supportsInterface(interfaceId) || interfaceId == type(ITicketRight).interfaceId;
    }
}
