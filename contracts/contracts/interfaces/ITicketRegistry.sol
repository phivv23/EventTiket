// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ITicketRegistry {
    enum TicketStatus { UNREGISTERED, ACTIVE, USED, REVOKED }

    struct TicketRecord {
        bytes32 ticketHash;
        bytes32 eventId;
        uint256 rttTokenId;
        TicketStatus status;
        uint256 registeredAt;
        uint256 usedAt;
    }

    event TicketRegistered(bytes32 indexed ticketHash, bytes32 indexed eventId, uint256 rttTokenId);
    event TicketCheckedIn(bytes32 indexed ticketHash, bytes32 indexed eventId, address indexed staff, uint256 timestamp);
    event TicketRevoked(bytes32 indexed ticketHash, string reason);

    function registerTicket(bytes32 ticketHash, bytes32 eventId, uint256 rttTokenId) external;
    function markTicketUsed(bytes32 ticketHash) external;
    function getTicketStatus(bytes32 ticketHash) external view returns (TicketStatus);
}
