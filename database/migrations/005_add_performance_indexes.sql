-- Migration 005: Add performance indexes for production
-- These indexes address frequently-queried columns that currently cause full-table scans.

-- Orders
CREATE INDEX idx_orders_user_status ON orders (user_id, status);
CREATE INDEX idx_orders_status_expires ON orders (status, expires_at);

-- Payments
CREATE INDEX idx_payments_order_status ON payments (order_id, status);
CREATE INDEX idx_payments_transaction ON payments (transaction_id);

-- RTBs
CREATE INDEX idx_rtbs_wallet_status ON rtbs (owner_wallet, status);
CREATE INDEX idx_rtbs_token ON rtbs (token_id);

-- RTTs
CREATE INDEX idx_rtts_wallet_status ON rtts (owner_wallet, status);
CREATE INDEX idx_rtts_token ON rtts (token_id);

-- Tickets (CRITICAL: ticket_hash is scanned on every check-in)
CREATE INDEX idx_tickets_hash ON tickets (ticket_hash);
CREATE INDEX idx_tickets_owner_status ON tickets (owner_user_id, status);

-- Listings
CREATE INDEX idx_listings_event_status ON listings (event_id, status, created_at);
CREATE INDEX idx_listings_asset ON listings (asset_id, asset_type);

-- Outbox Events (polled every 15 seconds)
CREATE INDEX idx_outbox_poll ON outbox_events (status, retry_count, created_at);
CREATE INDEX idx_outbox_aggregate ON outbox_events (aggregate_id, event_type);

-- Blockchain Transactions
CREATE INDEX idx_blockchain_tx_hash ON blockchain_transactions (tx_hash);
CREATE INDEX idx_blockchain_entity ON blockchain_transactions (entity_type, entity_id);

-- Checkins
CREATE INDEX idx_checkins_event ON checkins (event_id, scanned_at);

-- Events
CREATE INDEX idx_events_sales ON events (sales_status, start_at);
