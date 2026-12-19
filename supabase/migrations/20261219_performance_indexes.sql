-- Performance indexes to eliminate full-table Disk IO scans across Inbox, Orders, Payments & Cash
-- Safe & idempotent: uses CREATE INDEX IF NOT EXISTS on every table.

CREATE INDEX IF NOT EXISTS idx_inbox_conversations_last_msg_desc
  ON public.inbox_conversations (last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_inbox_conversations_dist_last_msg_desc
  ON public.inbox_conversations (distributor_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_inbox_messages_conv_created_desc
  ON public.inbox_messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_dist_created_desc
  ON public.orders (distributor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_status_created_desc
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_order_payments_order_id
  ON public.order_payments (order_id);

CREATE INDEX IF NOT EXISTS idx_distributor_payments_dist_status_created
  ON public.distributor_payments (distributor_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cash_movements_date_created_desc
  ON public.cash_movements (movement_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_container_receptions_dist_status
  ON public.container_receptions (distributor_id, status);
