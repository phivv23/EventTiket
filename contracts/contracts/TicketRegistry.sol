// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./interfaces/ITicketRegistry.sol";

/**
 * @title TicketRegistry
 * @dev On-chain registry to verify ticket status, gate check-in provenance, and prevent double usage.
 */
contract TicketRegistry is AccessControl, Pausable, ITicketRegistry {
    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");
    bytes32 public constant GATE_STAFF_ROLE = keccak256("GATE_STAFF_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    mapping(bytes32 => TicketRecord) private _tickets;

    constructor(address defaultAdmin) {
        _grantRole(DEFAULT_ADMIN_ROLE, defaultAdmin);
        _grantRole(REGISTRAR_ROLE, defaultAdmin);
        _grantRole(GATE_STAFF_ROLE, defaultAdmin);
        _grantRole(PAUSER_ROLE, defaultAdmin);
    }

    function registerTicket(
        bytes32 ticketHash,
        bytes32 eventId,
        uint256 rttTokenId
    ) external onlyRole(REGISTRAR_ROLE) whenNotPaused {
        require(_tickets[ticketHash].status == TicketStatus.UNREGISTERED, "Ticket already registered");

        _tickets[ticketHash] = TicketRecord({
            ticketHash: ticketHash,
            eventId: eventId,
            rttTokenId: rttTokenId,
            status: TicketStatus.ACTIVE,
            registeredAt: block.timestamp,
            usedAt: 0
        });

        emit TicketRegistered(ticketHash, eventId, rttTokenId);
    }

    function markTicketUsed(bytes32 ticketHash) external onlyRole(GATE_STAFF_ROLE) whenNotPaused {
        TicketRecord storage record = _tickets[ticketHash];
        require(record.status == TicketStatus.ACTIVE, "Ticket is not in active state");

        record.status = TicketStatus.USED;
        record.usedAt = block.timestamp;

        emit TicketCheckedIn(ticketHash, record.eventId, _msgSender(), block.timestamp);
    }

    function revokeTicket(bytes32 ticketHash, string calldata reason) external onlyRole(REGISTRAR_ROLE) {
        TicketRecord storage record = _tickets[ticketHash];
        require(record.status != TicketStatus.UNREGISTERED, "Ticket not registered");
        require(record.status != TicketStatus.USED, "Ticket already used");

        record.status = TicketStatus.REVOKED;
        emit TicketRevoked(ticketHash, reason);
    }

    function getTicketStatus(bytes32 ticketHash) external view returns (TicketStatus) {
        return _tickets[ticketHash].status;
    }

    function getTicketRecord(bytes32 ticketHash) external view returns (TicketRecord memory) {
        return _tickets[ticketHash];
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }
}
