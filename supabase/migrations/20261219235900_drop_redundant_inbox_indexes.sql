-- Drop redundant Inbox indexes that duplicate pre-existing production indexes
-- on inbox_conversations(distributor_id, last_message_at DESC) and
-- inbox_messages(conversation_id, created_at DESC), avoiding unnecessary write Disk IO.

DROP INDEX IF EXISTS public.idx_inbox_conversations_dist_last_msg_desc;
DROP INDEX IF EXISTS public.idx_inbox_messages_conv_created_desc;
