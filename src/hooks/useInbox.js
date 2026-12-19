import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  extractCursor,
  advancePollCursor,
  buildCompositeCursorFilter,
  combineOrFiltersWithAnd,
  sanitizePostgrestSearch,
  buildConversationSearchOrFilter,
  mergeMessagesChronologically,
  mergeConversationsByRecency,
  matchesConversationFilters,
  getPendingStatusMessageIds,
  applyMessageStatusUpdates,
} from '@/lib/inbox-sync';

export const PLATFORM_CONFIG = {
  whatsapp: { label: 'WhatsApp', color: '#25D366', icon: '💬', bg: 'bg-green-50', border: 'border-green-200', text: 'text-green-700' },
  messenger: { label: 'Messenger', color: '#0084FF', icon: '💙', bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-700' },
  instagram: { label: 'Instagram', color: '#E4405F', icon: '📸', bg: 'bg-pink-50', border: 'border-pink-200', text: 'text-pink-700' },
};

export function getDemoConversations() {
  return [
    {
      id: 'demo-1',
      contact_name: 'María González',
      platform: 'whatsapp',
      last_message_at: new Date(Date.now() - 300000).toISOString(),
      last_message_preview: 'Hola, me interesa la Mesa Plegable 1.80, ¿la tienen disponible?',
      unread_count: 2,
      contact_phone: '+52 844 123 4567',
      contact_notes: 'Interesada en mesas y sillas para evento. Zona norte de Saltillo.',
      tags: [{ name: 'Interesado', color: '#f59e0b' }, { name: 'Saltillo', color: '#3b82f6' }],
    },
    {
      id: 'demo-2',
      contact_name: 'Carlos Mendoza',
      platform: 'instagram',
      last_message_at: new Date(Date.now() - 3600000).toISOString(),
      last_message_preview: '¿Hacen envíos a Monterrey?',
      unread_count: 0,
      contact_phone: '+52 811 987 6543',
      contact_notes: '',
      tags: [{ name: 'Monterrey', color: '#8b5cf6' }],
    },
    {
      id: 'demo-3',
      contact_name: 'Ana Rodríguez',
      platform: 'messenger',
      last_message_at: new Date(Date.now() - 86400000).toISOString(),
      last_message_preview: 'Perfecto, quedo al pendiente del presupuesto',
      unread_count: 0,
      contact_phone: '+52 833 456 7890',
      contact_notes: 'Pidió cotización para 5 Sillas Plegables C17.',
      tags: [{ name: 'Cotización', color: '#10b981' }, { name: 'Tampico', color: '#ef4444' }],
    },
  ];
}

export function getDemoMessages() {
  const now = Date.now();
  return [
    { id: 'msg-1', direction: 'inbound', content: 'Hola buenas tardes 👋', content_type: 'text', status: 'read', created_at: new Date(now - 600000).toISOString() },
    { id: 'msg-2', direction: 'inbound', content: 'Me interesa la Mesa Plegable 1.80 ¿la tienen disponible?', content_type: 'text', status: 'read', created_at: new Date(now - 540000).toISOString() },
    { id: 'msg-3', direction: 'outbound', content: '¡Hola María! Claro que sí, tenemos la Mesa Plegable 1.80×70 y la de 1.80×75. ¿Cuál te interesa?', content_type: 'text', status: 'read', created_at: new Date(now - 480000).toISOString() },
    { id: 'msg-4', direction: 'inbound', content: 'La de 1.80×70, ¿cuánto cuesta y hacen envíos?', content_type: 'text', status: 'read', created_at: new Date(now - 360000).toISOString() },
    { id: 'msg-5', direction: 'outbound', content: 'La Mesa Plegable 1.80×70 te la dejo en $2,800 MXN. Sí hacemos envíos a domicilio en zona urbana de Saltillo. 🚚📦', content_type: 'text', status: 'delivered', created_at: new Date(now - 300000).toISOString() },
  ];
}

export function formatTimeAgo(dateStr) {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now - date;
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);

  if (diffMin < 1) return 'ahora';
  if (diffMin < 60) return `${diffMin}m`;
  if (diffHr < 24) return `${diffHr}h`;
  if (diffDay < 7) return `${diffDay}d`;
  return date.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' });
}

export function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

const CONV_PAGE_SIZE = 60;
const MSG_PAGE_SIZE = 60;

const CONV_SELECT = `
  id, contact_id, last_message_at, last_message_preview, unread_count, funnel_stage_id, chatbot_active, tags, notes,
  inbox_contacts!inner(display_name, phone, email, notes, created_at),
  inbox_channels!inner(platform)
`;

const MSG_SELECT = 'id, conversation_id, direction, content, content_type, media_url, status, created_at';

function mapConversationRow(c) {
  return {
    id: c.id,
    contact_id: c.contact_id,
    contact_name: c.inbox_contacts?.display_name,
    contact_phone: c.inbox_contacts?.phone,
    contact_email: c.inbox_contacts?.email,
    contact_notes: c.inbox_contacts?.notes,
    contact_created: c.inbox_contacts?.created_at,
    platform: c.inbox_channels?.platform,
    last_message_at: c.last_message_at,
    last_message_preview: c.last_message_preview,
    unread_count: c.unread_count,
    funnel_stage_id: c.funnel_stage_id,
    chatbot_active: c.chatbot_active !== false,
    tags: c.tags || [],
    notes: c.notes || '',
  };
}

export function useInbox() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Core state
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [hasChannels, setHasChannels] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);

  // Server-backed filtered/searched conversations state
  const [filteredServerConvs, setFilteredServerConvs] = useState([]);
  const [hasMoreFilteredConvs, setHasMoreFilteredConvs] = useState(false);
  const [searchingConversations, setSearchingConversations] = useState(false);
  const [unreadTotal, setUnreadTotal] = useState(0);

  // Active chat & messages state
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [platformFilter, setPlatformFilter] = useState(null);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [showMobileChat, setShowMobileChat] = useState(false);

  // View mode: list or funnel
  const [viewMode, setViewMode] = useState('list');
  const [funnelStages, setFunnelStages] = useState([]);
  const [activeFunnelId, setActiveFunnelId] = useState(null);
  const [draggedConv, setDraggedConv] = useState(null);
  const [dragOverStage, setDragOverStage] = useState(null);
  const [showSalePanel, setShowSalePanel] = useState(false);

  // Refs for cached auth, authoritative poll cursors, and race-condition guards
  const authCtxRef = useRef({ userId: null, isAdmin: false });
  const conversationsRef = useRef([]);
  conversationsRef.current = conversations;
  const filteredServerConvsRef = useRef([]);
  filteredServerConvsRef.current = filteredServerConvs;
  const messagesRef = useRef([]);
  messagesRef.current = messages;
  const activeConvIdRef = useRef(null);
  activeConvIdRef.current = activeConversation?.id || null;
  const activeFiltersRef = useRef({ hasActiveFilter: false, searchTerm: '', platformFilter: null, showUnreadOnly: false });

  // Monotonic counters to discard stale async responses when switching chats or filters
  const activeChatSessionRef = useRef(0);
  const filterRequestIdRef = useRef(0);

  // Authoritative server-confirmed incremental poll cursors (NEVER advanced by Realtime!)
  const convPollCursorRef = useRef(null);
  const msgPollCursorRef = useRef(null);
  const msgInitialLoadedRef = useRef(false);

  const hasActiveFilter = Boolean(searchTerm.trim() || platformFilter || showUnreadOnly);
  activeFiltersRef.current = { hasActiveFilter, searchTerm, platformFilter, showUnreadOnly };
  const isDemoMode = useMemo(
    () => conversations.some(c => String(c.id).startsWith('demo-')),
    [conversations]
  );

  // Lightweight query to compute true unread count across ALL conversations in DB (not just loaded 60)
  const refreshUnreadTotal = useCallback(async () => {
    const { userId, isAdmin } = authCtxRef.current;
    if (!userId) return;
    try {
      let q = supabase
        .from('inbox_conversations')
        .select('id, unread_count')
        .gt('unread_count', 0);
      if (!isAdmin) q = q.eq('distributor_id', userId);
      const { data } = await q;
      if (data) {
        setUnreadTotal(data.reduce((sum, r) => sum + (Number(r.unread_count) || 0), 0));
      }
    } catch (e) {}
  }, [supabase]);

  // Shared server-backed conversation page fetcher with composite (last_message_at, id) cursor
  const fetchConversationsPage = useCallback(async ({
    userId,
    isAdmin,
    search = '',
    platform = null,
    unreadOnly = false,
    beforeCursor = null,
  }) => {
    const cleanSearch = sanitizePostgrestSearch(search);
    let searchOrFilter = null;

    if (cleanSearch) {
      const { data: matchedContacts } = await supabase
        .from('inbox_contacts')
        .select('id')
        .or(`display_name.ilike."%${cleanSearch}%",phone.ilike."%${cleanSearch}%"`)
        .order('created_at', { ascending: false })
        .limit(200);
      const contactIds = (matchedContacts || []).map(c => c.id);
      searchOrFilter = buildConversationSearchOrFilter(cleanSearch, contactIds);
    }

    const cursorOrFilter = buildCompositeCursorFilter('last_message_at', beforeCursor, 'before');
    const combinedOr = combineOrFiltersWithAnd(searchOrFilter, cursorOrFilter);

    let query = supabase
      .from('inbox_conversations')
      .select(CONV_SELECT)
      .order('last_message_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(CONV_PAGE_SIZE + 1);

    if (!isAdmin) query = query.eq('distributor_id', userId);
    if (platform) query = query.eq('inbox_channels.platform', platform);
    if (unreadOnly) query = query.gt('unread_count', 0);
    if (combinedOr) query = query.or(combinedOr);

    const { data, error } = await query;
    if (error) throw error;

    const rawRows = data || [];
    const hasMore = rawRows.length > CONV_PAGE_SIZE;
    const pageRaw = hasMore ? rawRows.slice(0, CONV_PAGE_SIZE) : rawRows;
    return {
      rawRows: pageRaw,
      mapped: pageRaw.map(mapConversationRow),
      hasMore,
    };
  }, [supabase]);

  // Helper to update a conversation across both main & filtered lists
  const patchConversationInLists = useCallback((convId, updater) => {
    setConversations(prev => prev.map(c => (c.id === convId ? updater(c) : c)));
    setFilteredServerConvs(prev => prev.map(c => (c.id === convId ? updater(c) : c)));
  }, []);

  // Fetch user and initial conversations + Realtime + authoritative incremental poll
  useEffect(() => {
    async function init() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { router.push('/login'); return; }

        const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
        const isAdmin = profile?.role === 'admin';
        authCtxRef.current = { userId: user.id, isAdmin };
        setAuthReady(true);

        let channelQuery = supabase
          .from('inbox_channels')
          .select('id')
          .eq('is_active', true)
          .limit(1);
        if (!isAdmin) channelQuery = channelQuery.eq('distributor_id', user.id);
        const { data: channelData } = await channelQuery;
        setHasChannels(channelData && channelData.length > 0);

        const [{ rawRows, mapped: initialMapped, hasMore }] = await Promise.all([
          fetchConversationsPage({ userId: user.id, isAdmin }),
          refreshUnreadTotal(),
        ]);

        if (initialMapped.length > 0) {
          let mapped = initialMapped;
          convPollCursorRef.current = advancePollCursor(null, rawRows, 'last_message_at');
          setHasMoreConversations(hasMore);

          const convParam = searchParams.get('conv');
          if (convParam) {
            let target = mapped.find(c => c.id === convParam);
            if (!target) {
              let singleQ = supabase
                .from('inbox_conversations')
                .select(CONV_SELECT)
                .eq('id', convParam);
              if (!isAdmin) singleQ = singleQ.eq('distributor_id', user.id);
              const { data: singleConv } = await singleQ.maybeSingle();
              if (singleConv) {
                target = mapConversationRow(singleConv);
                mapped = [target, ...mapped];
              }
            }
            if (target) {
              setActiveConversation(target);
              setShowMobileChat(true);
            }
          }
          setConversations(mapped);
        } else {
          setHasMoreConversations(false);
          if (isAdmin) {
            const demos = getDemoConversations();
            setConversations(demos);
            setUnreadTotal(demos.reduce((s, c) => s + (c.unread_count || 0), 0));
          }
        }

        const { data: tmplData } = await supabase
          .from('inbox_templates')
          .select('*')
          .eq('distributor_id', user.id);
        setTemplates(tmplData || []);

        try {
          const { data: funnelData } = await supabase
            .from('inbox_funnels')
            .select('*')
            .eq('distributor_id', user.id)
            .order('created_at')
            .limit(1);

          if (funnelData && funnelData.length > 0) {
            setFunnelStages(funnelData[0].stages || []);
            setActiveFunnelId(funnelData[0].id);
          } else {
            setFunnelStages([
              { id: 'new', name: 'Nuevo', color: '#3b82f6', order: 0 },
              { id: 'interested', name: 'Interesado', color: '#f59e0b', order: 1 },
              { id: 'quoted', name: 'Cotizado', color: '#8b5cf6', order: 2 },
              { id: 'negotiating', name: 'Negociando', color: '#f97316', order: 3 },
              { id: 'closed', name: 'Cerrado', color: '#6a9a04', order: 4 },
              { id: 'lost', name: 'Perdido', color: '#ef4444', order: 5 },
            ]);
          }
        } catch (e) { console.error('Funnel load error:', e); }

      } catch (err) {
        console.error('Inbox init error:', err);
        try {
          const { data: { user: fbUser } } = await supabase.auth.getUser();
          if (fbUser) {
            const { data: fbProfile } = await supabase.from('profiles').select('role').eq('id', fbUser.id).single();
            if (fbProfile?.role === 'admin') {
              const demos = getDemoConversations();
              setConversations(demos);
              setUnreadTotal(demos.reduce((s, c) => s + (c.unread_count || 0), 0));
            }
          }
        } catch (_) {}
      } finally {
        setLoading(false);
      }
    }
    init();

    // Realtime conversation updates (NEVER advances convPollCursorRef!)
    const convChannel = supabase
      .channel('inbox-conversations-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'inbox_conversations',
      }, async (payload) => {
        const { userId, isAdmin } = authCtxRef.current;
        if (!userId) return;
        if (!isAdmin && payload.new?.distributor_id && payload.new.distributor_id !== userId) return;

        if (payload.eventType === 'INSERT') {
          let singleQ = supabase
            .from('inbox_conversations')
            .select(CONV_SELECT)
            .eq('id', payload.new.id);
          if (!isAdmin) singleQ = singleQ.eq('distributor_id', userId);
          const { data: newConv } = await singleQ.maybeSingle();
          if (newConv) {
            const mapped = mapConversationRow(newConv);
            setConversations(prev => mergeConversationsByRecency(
              prev.filter(c => !String(c.id).startsWith('demo-')),
              [mapped]
            ));
            if (activeFiltersRef.current.hasActiveFilter && matchesConversationFilters(mapped, activeFiltersRef.current)) {
              setFilteredServerConvs(prev => mergeConversationsByRecency(prev, [mapped]));
            }
            refreshUnreadTotal();
          }
        } else if (payload.eventType === 'UPDATE') {
          const existingConv = conversationsRef.current.find(c => c.id === payload.new.id);
          if (existingConv) {
            const patch = {
              id: payload.new.id,
              last_message_at: payload.new.last_message_at,
              last_message_preview: payload.new.last_message_preview,
              unread_count: payload.new.unread_count,
              funnel_stage_id: payload.new.funnel_stage_id,
            };
            const mergedConv = { ...existingConv, ...patch };
            setConversations(prev => mergeConversationsByRecency(prev, [patch]));
            if (activeFiltersRef.current.hasActiveFilter) {
              setFilteredServerConvs(prev => {
                const alreadyInFiltered = prev.some(c => c.id === payload.new.id);
                if (alreadyInFiltered) {
                  return mergeConversationsByRecency(prev, [patch]);
                }
                if (matchesConversationFilters(mergedConv, activeFiltersRef.current)) {
                  return mergeConversationsByRecency(prev, [mergedConv]);
                }
                return prev;
              });
            }
          } else {
            // An older conversation outside the first 60 became active again -> fetch single row by PK
            let singleQ = supabase
              .from('inbox_conversations')
              .select(CONV_SELECT)
              .eq('id', payload.new.id);
            if (!isAdmin) singleQ = singleQ.eq('distributor_id', userId);
            const { data: revivedConv } = await singleQ.maybeSingle();
            if (revivedConv) {
              const mapped = mapConversationRow(revivedConv);
              setConversations(prev => mergeConversationsByRecency(
                prev.filter(c => !String(c.id).startsWith('demo-')),
                [mapped]
              ));
              if (activeFiltersRef.current.hasActiveFilter && matchesConversationFilters(mapped, activeFiltersRef.current)) {
                setFilteredServerConvs(prev => mergeConversationsByRecency(prev, [mapped]));
              }
            }
          }
          refreshUnreadTotal();
        }
      })
      .subscribe();

    // Authoritative incremental fallback (every 20s): uses server-confirmed composite (last_message_at, id) cursor
    const pollInterval = setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      const { userId, isAdmin } = authCtxRef.current;
      if (!userId) return;
      try {
        const afterFilter = buildCompositeCursorFilter('last_message_at', convPollCursorRef.current, 'after');
        let pollQuery = supabase
          .from('inbox_conversations')
          .select(CONV_SELECT)
          .order('last_message_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(50);
        if (!isAdmin) pollQuery = pollQuery.eq('distributor_id', userId);
        if (afterFilter) pollQuery = pollQuery.or(afterFilter);

        const { data: freshConvs } = await pollQuery;
        if (freshConvs && freshConvs.length > 0) {
          convPollCursorRef.current = advancePollCursor(convPollCursorRef.current, freshConvs, 'last_message_at');
          const freshMapped = freshConvs.map(mapConversationRow);
          setConversations(prev => mergeConversationsByRecency(
            prev.filter(c => !String(c.id).startsWith('demo-')),
            freshMapped
          ));
          if (activeFiltersRef.current.hasActiveFilter) {
            const matchingFresh = freshMapped.filter(c => matchesConversationFilters(c, activeFiltersRef.current));
            if (matchingFresh.length > 0) {
              setFilteredServerConvs(prev => mergeConversationsByRecency(prev, matchingFresh));
            }
          }
          refreshUnreadTotal();
        }
      } catch (e) {}
    }, 20000);

    return () => {
      supabase.removeChannel(convChannel);
      clearInterval(pollInterval);
    };
  }, []);

  // Server-side search & filter execution (searches ALL conversations in Supabase, not just loaded 60)
  useEffect(() => {
    if (!authReady) return;
    const requestId = ++filterRequestIdRef.current;

    if (!hasActiveFilter) {
      setFilteredServerConvs([]);
      setHasMoreFilteredConvs(false);
      setSearchingConversations(false);
      return;
    }

    if (isDemoMode) {
      setSearchingConversations(false);
      setHasMoreFilteredConvs(false);
      return;
    }

    const { userId, isAdmin } = authCtxRef.current;
    if (!userId) return;

    const delayMs = searchTerm.trim() ? 250 : 0;
    setSearchingConversations(true);

    const timer = setTimeout(async () => {
      try {
        const { mapped, hasMore } = await fetchConversationsPage({
          userId,
          isAdmin,
          search: searchTerm,
          platform: platformFilter,
          unreadOnly: showUnreadOnly,
        });
        if (filterRequestIdRef.current !== requestId) return;
        setFilteredServerConvs(mapped);
        setHasMoreFilteredConvs(hasMore);
      } catch (err) {
        if (filterRequestIdRef.current !== requestId) return;
        console.error('Error searching conversations:', err);
      } finally {
        if (filterRequestIdRef.current === requestId) {
          setSearchingConversations(false);
        }
      }
    }, delayMs);

    return () => clearTimeout(timer);
  }, [authReady, hasActiveFilter, isDemoMode, searchTerm, platformFilter, showUnreadOnly, fetchConversationsPage]);

  // Load older conversations on demand ("Cargar más conversaciones") using composite (last_message_at, id) cursor
  const loadMoreConversations = useCallback(async () => {
    const activeMoreFlag = hasActiveFilter ? hasMoreFilteredConvs : hasMoreConversations;
    if (loadingMoreConversations || !activeMoreFlag || isDemoMode) return;
    const { userId, isAdmin } = authCtxRef.current;
    if (!userId) return;

    const sourceList = hasActiveFilter
      ? filteredServerConvsRef.current
      : conversationsRef.current.filter(c => !String(c.id).startsWith('demo-'));
    const beforeCursor = extractCursor(sourceList[sourceList.length - 1], 'last_message_at');
    if (!beforeCursor) {
      if (hasActiveFilter) setHasMoreFilteredConvs(false);
      else setHasMoreConversations(false);
      return;
    }

    const requestFilterId = filterRequestIdRef.current;
    setLoadingMoreConversations(true);
    try {
      const { mapped, hasMore } = await fetchConversationsPage({
        userId,
        isAdmin,
        search: hasActiveFilter ? searchTerm : '',
        platform: hasActiveFilter ? platformFilter : null,
        unreadOnly: hasActiveFilter ? showUnreadOnly : false,
        beforeCursor,
      });
      if (hasActiveFilter && filterRequestIdRef.current !== requestFilterId) return;

      if (hasActiveFilter) {
        setHasMoreFilteredConvs(hasMore);
        if (mapped.length > 0) {
          setFilteredServerConvs(prev => mergeConversationsByRecency(prev, mapped));
        }
      } else {
        setHasMoreConversations(hasMore);
        if (mapped.length > 0) {
          setConversations(prev => mergeConversationsByRecency(prev, mapped));
        }
      }
    } catch (err) {
      console.error('Error loading more conversations:', err);
    } finally {
      setLoadingMoreConversations(false);
    }
  }, [
    hasActiveFilter,
    hasMoreFilteredConvs,
    hasMoreConversations,
    loadingMoreConversations,
    isDemoMode,
    searchTerm,
    platformFilter,
    showUnreadOnly,
    fetchConversationsPage,
  ]);

  // Load latest 60 messages on active conversation change + Realtime + authoritative incremental poll & status sync
  useEffect(() => {
    const requestSession = ++activeChatSessionRef.current;
    const requestConvId = activeConversation?.id || null;
    msgPollCursorRef.current = null;
    msgInitialLoadedRef.current = false;

    // Immediately clear previous conversation's messages & pagination state to prevent cross-chat mixing
    setMessages([]);
    setHasMoreMessages(false);
    setLoadingOlderMessages(false);

    if (!requestConvId) {
      return;
    }

    if (requestConvId.startsWith('demo-')) {
      setMessages(requestConvId === 'demo-1' ? getDemoMessages() : []);
      return;
    }

    let cancelled = false;
    const isStale = () =>
      cancelled ||
      activeChatSessionRef.current !== requestSession ||
      activeConvIdRef.current !== requestConvId;

    async function fetchLatestMessages() {
      const { data, error } = await supabase
        .from('inbox_messages')
        .select(MSG_SELECT)
        .eq('conversation_id', requestConvId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MSG_PAGE_SIZE + 1);
      if (isStale()) return;
      if (error) {
        console.error('Error fetching messages:', error);
        return;
      }
      const rows = data || [];
      const hasMore = rows.length > MSG_PAGE_SIZE;
      const pageRows = (hasMore ? rows.slice(0, MSG_PAGE_SIZE) : rows).reverse();

      msgPollCursorRef.current = advancePollCursor(null, pageRows, 'created_at');
      msgInitialLoadedRef.current = true;
      setHasMoreMessages(hasMore);
      setMessages(prev => mergeMessagesChronologically(prev, pageRows, { expectedConversationId: requestConvId }));
    }
    fetchLatestMessages();

    // Realtime INSERT/UPDATE (NEVER advances msgPollCursorRef!)
    const channel = supabase
      .channel(`messages-${requestConvId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'inbox_messages',
        filter: `conversation_id=eq.${requestConvId}`,
      }, (payload) => {
        if (isStale()) return;
        setMessages(prev => mergeMessagesChronologically(prev, [payload.new], { expectedConversationId: requestConvId }));
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'inbox_messages',
        filter: `conversation_id=eq.${requestConvId}`,
      }, (payload) => {
        if (isStale()) return;
        setMessages(prev => mergeMessagesChronologically(prev, [payload.new], { expectedConversationId: requestConvId }));
      })
      .subscribe();

    // Authoritative incremental fallback + outbound status reconciliation (every 10s when visible)
    const msgPoll = setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      if (isStale() || !msgInitialLoadedRef.current) return;

      try {
        const afterFilter = buildCompositeCursorFilter('created_at', msgPollCursorRef.current, 'after');
        let newMsgsQuery = supabase
          .from('inbox_messages')
          .select(MSG_SELECT)
          .eq('conversation_id', requestConvId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(50);
        if (afterFilter) {
          newMsgsQuery = newMsgsQuery.or(afterFilter);
        }

        const pendingStatusIds = getPendingStatusMessageIds(messagesRef.current, 30);
        const statusPromise = pendingStatusIds.length > 0
          ? supabase
              .from('inbox_messages')
              .select('id, status')
              .eq('conversation_id', requestConvId)
              .in('id', pendingStatusIds)
          : Promise.resolve({ data: null });

        const [newMsgsRes, statusRes] = await Promise.all([newMsgsQuery, statusPromise]);
        if (isStale()) return;

        const incoming = newMsgsRes.data || [];
        if (incoming.length > 0) {
          msgPollCursorRef.current = advancePollCursor(msgPollCursorRef.current, incoming, 'created_at');
          setMessages(prev => mergeMessagesChronologically(prev, incoming, { expectedConversationId: requestConvId }));
        }

        const statusRows = statusRes.data || [];
        if (statusRows.length > 0) {
          setMessages(prev => applyMessageStatusUpdates(prev, statusRows));
        }
      } catch (e) {}
    }, 10000);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      clearInterval(msgPoll);
    };
  }, [activeConversation?.id]);

  // Load older messages on demand with composite (created_at, id) cursor + strict session guard
  const loadOlderMessages = useCallback(async () => {
    const requestConvId = activeConversation?.id || null;
    if (!requestConvId || requestConvId.startsWith('demo-')) return;
    if (loadingOlderMessages || !hasMoreMessages) return;

    const oldest = messagesRef.current.find(
      m => m.id && !String(m.id).startsWith('opt-') && m.created_at
    );
    const beforeCursor = extractCursor(oldest, 'created_at');
    if (!beforeCursor) {
      setHasMoreMessages(false);
      return;
    }

    const requestSession = activeChatSessionRef.current;
    const isStale = () =>
      activeChatSessionRef.current !== requestSession ||
      activeConvIdRef.current !== requestConvId;

    setLoadingOlderMessages(true);
    try {
      const beforeFilter = buildCompositeCursorFilter('created_at', beforeCursor, 'before');
      const { data, error } = await supabase
        .from('inbox_messages')
        .select(MSG_SELECT)
        .eq('conversation_id', requestConvId)
        .or(beforeFilter)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MSG_PAGE_SIZE + 1);

      if (isStale()) return;
      if (error) throw error;

      const rows = data || [];
      const more = rows.length > MSG_PAGE_SIZE;
      const olderPage = (more ? rows.slice(0, MSG_PAGE_SIZE) : rows).reverse();
      setHasMoreMessages(more);
      if (olderPage.length > 0) {
        setMessages(prev => mergeMessagesChronologically(prev, olderPage, { expectedConversationId: requestConvId }));
      }
    } catch (err) {
      if (!isStale()) {
        console.error('Error loading older messages:', err);
      }
    } finally {
      if (activeChatSessionRef.current === requestSession) {
        setLoadingOlderMessages(false);
      }
    }
  }, [activeConversation?.id, loadingOlderMessages, hasMoreMessages, supabase]);

  // Displayed conversations (server-backed when filtered/searched; demo mode falls back to local filter)
  const filteredConversations = useMemo(() => {
    if (!hasActiveFilter) return conversations;
    if (!isDemoMode) return filteredServerConvs;
    return conversations.filter(c => {
      const matchSearch = !searchTerm ||
        c.contact_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.contact_phone?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.last_message_preview?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchPlatform = !platformFilter || c.platform === platformFilter;
      const matchUnread = !showUnreadOnly || (c.unread_count || 0) > 0;
      return matchSearch && matchPlatform && matchUnread;
    });
  }, [hasActiveFilter, isDemoMode, conversations, filteredServerConvs, searchTerm, platformFilter, showUnreadOnly]);

  const effectiveHasMoreConversations = hasActiveFilter ? hasMoreFilteredConvs : hasMoreConversations;

  // Toggle chatbot
  const handleToggleBot = useCallback(async () => {
    if (!activeConversation || activeConversation.id?.startsWith('demo-')) return;
    const convId = activeConversation.id;
    const newState = !activeConversation.chatbot_active;

    setActiveConversation(prev => (prev?.id === convId ? { ...prev, chatbot_active: newState } : prev));
    patchConversationInLists(convId, c => ({ ...c, chatbot_active: newState }));

    await supabase
      .from('inbox_conversations')
      .update({ chatbot_active: newState })
      .eq('id', convId);
  }, [activeConversation, supabase, patchConversationInLists]);

  // Send text message (session-guarded against fast chat switching)
  const handleSendMessage = useCallback(async (content) => {
    if (!activeConversation) return;
    const targetConvId = activeConversation.id;
    const requestSession = activeChatSessionRef.current;

    if (activeConversation.chatbot_active && !targetConvId?.startsWith('demo-')) {
      setActiveConversation(prev => (prev?.id === targetConvId ? { ...prev, chatbot_active: false } : prev));
      patchConversationInLists(targetConvId, c => ({ ...c, chatbot_active: false }));
      await supabase
        .from('inbox_conversations')
        .update({ chatbot_active: false })
        .eq('id', targetConvId);
    }

    if (targetConvId?.startsWith('demo-')) {
      const newMsg = {
        id: `msg-${Date.now()}`,
        conversation_id: targetConvId,
        direction: 'outbound',
        content,
        content_type: 'text',
        status: 'sent',
        created_at: new Date().toISOString(),
      };
      setMessages(prev => [...prev, newMsg]);

      setTimeout(() => {
        if (activeChatSessionRef.current !== requestSession) return;
        setMessages(prev => [...prev, {
          id: `msg-${Date.now() + 1}`,
          conversation_id: targetConvId,
          direction: 'inbound',
          content: '¡Gracias! Lo voy a considerar. 😊',
          content_type: 'text',
          status: 'read',
          created_at: new Date().toISOString(),
        }]);
      }, 2000);
      return;
    }

    const optimisticId = `opt-${Date.now()}`;
    const optimisticMsg = {
      id: optimisticId,
      conversation_id: targetConvId,
      direction: 'outbound',
      content,
      content_type: 'text',
      status: 'sending',
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimisticMsg]);

    try {
      const res = await fetch('/api/inbox/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: targetConvId,
          content,
          content_type: 'text',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        console.error('Send error:', err);
        if (activeChatSessionRef.current === requestSession) {
          setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'failed' } : m));
        }
        alert(`⚠️ Error al enviar mensaje:\n${err.detail || err.error || 'Error desconocido'}\n\nPlataforma: ${err.platform || 'N/A'}`);
      } else {
        const data = await res.json();
        if (activeChatSessionRef.current === requestSession) {
          if (data.message) {
            setMessages(prev => mergeMessagesChronologically(
              prev.filter(m => m.id !== optimisticId),
              [data.message],
              { expectedConversationId: targetConvId }
            ));
          } else {
            setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'sent' } : m));
          }
        }
      }
    } catch (err) {
      console.error('Send error:', err);
      if (activeChatSessionRef.current === requestSession) {
        setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'failed' } : m));
      }
      alert('⚠️ Error de red al enviar mensaje. Verifica tu conexión.');
    }
  }, [activeConversation, supabase, patchConversationInLists]);

  // Send media message (session-guarded against fast chat switching)
  const handleSendMedia = useCallback(async (mediaUrl, contentType, fileName) => {
    if (!activeConversation) return;
    const targetConvId = activeConversation.id;
    const requestSession = activeChatSessionRef.current;

    if (activeConversation.chatbot_active && !targetConvId?.startsWith('demo-')) {
      setActiveConversation(prev => (prev?.id === targetConvId ? { ...prev, chatbot_active: false } : prev));
      patchConversationInLists(targetConvId, c => ({ ...c, chatbot_active: false }));
      await supabase
        .from('inbox_conversations')
        .update({ chatbot_active: false })
        .eq('id', targetConvId);
    }

    const optimisticId = `opt-${Date.now()}`;
    const isImage = contentType === 'image';
    const optimisticMsg = {
      id: optimisticId,
      conversation_id: targetConvId,
      direction: 'outbound',
      content: isImage ? mediaUrl : fileName || 'Archivo',
      content_type: contentType,
      media_url: mediaUrl,
      status: 'sending',
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimisticMsg]);

    try {
      const res = await fetch('/api/inbox/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: targetConvId,
          content: mediaUrl,
          content_type: contentType,
          media_url: mediaUrl,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        console.error('Send media error:', err);
        if (activeChatSessionRef.current === requestSession) {
          setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'failed' } : m));
        }
        alert(`⚠️ Error al enviar archivo:\n${err.detail || err.error || 'Error desconocido'}`);
      } else {
        const data = await res.json();
        if (activeChatSessionRef.current === requestSession) {
          if (data.message) {
            setMessages(prev => mergeMessagesChronologically(
              prev.filter(m => m.id !== optimisticId),
              [data.message],
              { expectedConversationId: targetConvId }
            ));
          } else {
            setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'sent' } : m));
          }
        }
      }
    } catch (err) {
      console.error('Send media error:', err);
      if (activeChatSessionRef.current === requestSession) {
        setMessages(prev => prev.map(m => m.id === optimisticId ? { ...m, status: 'failed' } : m));
      }
      alert('⚠️ Error de red al enviar archivo.');
    }
  }, [activeConversation, supabase, patchConversationInLists]);

  // Delete conversation
  const handleDeleteConversation = useCallback(async (convId) => {
    try {
      const { error: msgErr } = await supabase.from('inbox_messages').delete().eq('conversation_id', convId);
      if (msgErr) throw msgErr;
      const { data: delRows, error: convErr } = await supabase.from('inbox_conversations').delete().eq('id', convId).select('id');
      if (convErr) throw convErr;
      if (!delRows?.length) throw new Error('No se borró (sin permiso o ya no existe).');
      setConversations(prev => prev.filter(c => c.id !== convId));
      setFilteredServerConvs(prev => prev.filter(c => c.id !== convId));
      if (activeConvIdRef.current === convId) {
        setActiveConversation(null);
        setMessages([]);
        setShowMobileChat(false);
      }
      refreshUnreadTotal();
    } catch (err) {
      console.error('Delete error:', err);
      alert('Error al borrar conversación: ' + (err?.message || err));
    }
  }, [supabase, refreshUnreadTotal]);

  // Select conversation
  const handleSelectConversation = useCallback(async (conv) => {
    setActiveConversation(conv);
    setShowMobileChat(true);

    if (conv.unread_count > 0 && !conv.id?.startsWith('demo-')) {
      const prevUnread = Number(conv.unread_count) || 0;
      patchConversationInLists(conv.id, c => ({ ...c, unread_count: 0 }));
      setUnreadTotal(prev => Math.max(0, prev - prevUnread));
      await supabase
        .from('inbox_conversations')
        .update({ unread_count: 0 })
        .eq('id', conv.id);
    }
  }, [supabase, patchConversationInLists]);

  // Update contact notes
  const handleUpdateNotes = useCallback(async (notes) => {
    if (!activeConversation) return;
    const convId = activeConversation.id;
    await supabase.from('inbox_conversations').update({ notes }).eq('id', convId);
    setActiveConversation(prev => (prev?.id === convId ? { ...prev, notes } : prev));
    patchConversationInLists(convId, c => ({ ...c, notes }));
  }, [activeConversation, supabase, patchConversationInLists]);

  // Update contact tags
  const handleUpdateTags = useCallback(async (tags) => {
    if (!activeConversation) return;
    const convId = activeConversation.id;
    await supabase.from('inbox_conversations').update({ tags }).eq('id', convId);
    setActiveConversation(prev => (prev?.id === convId ? { ...prev, tags } : prev));
    patchConversationInLists(convId, c => ({ ...c, tags }));
  }, [activeConversation, supabase, patchConversationInLists]);

  return {
    supabase,
    loading,
    hasChannels,
    conversations,
    setConversations,
    hasMoreConversations: effectiveHasMoreConversations,
    loadingMoreConversations,
    searchingConversations,
    unreadTotal,
    loadMoreConversations,
    filteredConversations,
    activeConversation,
    setActiveConversation,
    messages,
    hasMoreMessages,
    loadingOlderMessages,
    loadOlderMessages,
    templates,
    searchTerm,
    setSearchTerm,
    platformFilter,
    setPlatformFilter,
    showUnreadOnly,
    setShowUnreadOnly,
    showMobileChat,
    setShowMobileChat,
    viewMode,
    setViewMode,
    funnelStages,
    setFunnelStages,
    activeFunnelId,
    draggedConv,
    setDraggedConv,
    dragOverStage,
    setDragOverStage,
    showSalePanel,
    setShowSalePanel,
    handleSelectConversation,
    handleSendMessage,
    handleSendMedia,
    handleToggleBot,
    handleDeleteConversation,
    handleUpdateNotes,
    handleUpdateTags,
  };
}
