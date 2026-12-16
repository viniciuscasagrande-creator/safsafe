import type { AppUser, Producer } from '../auth/model'

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3333/api').replace(/\/+$/, '')

let token = typeof window !== 'undefined'
  ? (sessionStorage.getItem('disk_token') || localStorage.getItem('disk_token') || '')
  : ''

export function setApiToken(value: string, remember = false) {
  token = value
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('disk_token')
    localStorage.removeItem('disk_token')
    ;(remember ? localStorage : sessionStorage).setItem('disk_token', value)
  }
}

export function clearApiToken() {
  token = ''
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('disk_token')
    localStorage.removeItem('disk_token')
  }
}

export function hasStoredToken() {
  return !!token
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let r: Response
  try {
    r = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    })
  } catch {
    throw new Error('Não foi possível conectar à API. Verifique sua conexão e se o servidor está ativo.')
  }

  const data = await r.json().catch(() => ({}))
  // Qualquer 401 fora do login significa sessão inválida/expirada/revogada: limpa token e volta ao login.
  if (r.status === 401 && !path.startsWith('/auth/login') && typeof window !== 'undefined') {
    clearApiToken()
    sessionStorage.setItem('disk_session_msg', data.message || 'Sua sessão expirou. Entre novamente.')
    if (window.location.pathname !== '/login') {
      window.location.assign('/login')
    }
  }
  if (!r.ok) throw new Error(data.message || 'Erro na API')
  return data as T
}

function qs(values: Record<string, string | number | undefined>) {
  const p = new URLSearchParams()
  Object.entries(values).forEach(([k, v]) => {
    if (v !== undefined && v !== '') p.set(k, String(v))
  })
  const q = p.toString()
  return q ? `?${q}` : ''
}

// ===== Auth, Produtoras, Usuários, Eventos, Auditoria =====
export const login = (email: string, password: string) =>
  request<{ token: string; user: AppUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
export const logoutApi = () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' })
export const getMe = () => request<AppUser>('/auth/me')

export const getProducers = () => request<Producer[]>('/producers')
export const createProducer = (body: { name: string; document: string }) =>
  request<Producer>('/producers', { method: 'POST', body: JSON.stringify(body) })
export const updateProducer = (id: number, body: { name?: string; document?: string }) =>
  request<Producer>(`/producers/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const setProducerStatus = (id: number, status: 'ativo' | 'inativo') =>
  request<Producer>(`/producers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })

export const getUsers = () => request<AppUser[]>('/users')
export const createUser = (body: { name: string; email: string; password: string; role: string; producerId: number | null }) =>
  request<AppUser>('/users', { method: 'POST', body: JSON.stringify(body) })
export const updateUser = (id: number, body: { name?: string; role?: string; producerId?: number | null; password?: string }) =>
  request<AppUser>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const revokeUserSessions = (id: number) => request<{ ok: boolean }>(`/users/${id}/revoke-sessions`, { method: 'POST' })
export const setUserStatus = (id: number, status: 'ativo' | 'inativo') =>
  request<AppUser>(`/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
export const unlockUser = (id: number) => request<AppUser>(`/users/${id}/unlock`, { method: 'POST' })

export type EventInput = {
  code: string
  title: string
  venue: string
  city: string
  date: string
  endDate?: string
  available?: number
  cover?: string
  badge?: string
  status?: 'ativo' | 'rascunho' | 'encerrado' | 'cancelado' | 'pausado'
  description?: string
  category?: string
  visibility?: 'publico' | 'privado' | 'oculto'
  producerId?: number
}
export const getEvents = (producerId?: number) => request<any[]>(`/events${qs({ producerId })}`)
export const createEvent = (body: EventInput) => request<any>('/events', { method: 'POST', body: JSON.stringify(body) })
export const updateEvent = (id: number, body: Partial<Omit<EventInput, 'producerId'>>) =>
  request<any>(`/events/${id}`, { method: 'PUT', body: JSON.stringify(body) })

export type AuditEntry = {
  id: number
  userId: number | null
  producerId: number | null
  action: string
  resource: string
  resourceId: string | null
  status: string
  ip: string | null
  details: string | null
  createdAt: string
  user?: { name: string; email: string } | null
  producer?: { name: string } | null
}
export const getAudit = (limit = 300, producerId?: number) => request<AuditEntry[]>(`/audit${qs({ limit, producerId })}`)

// ===== Operação, Participantes, Check-in, Ingressos, Pedidos =====
export type OperationalSummary = {
  events: number
  lots: number
  orders: number
  tickets: number
  participants: number
  checkins: number
  terminals: number
  payouts: number | null
  balanceCents: number | null
}
export const getOperationalSummary = (producerId?: number) => request<OperationalSummary>(`/operations/summary${qs({ producerId })}`)
export const getLots = (eventId?: number, producerId?: number) => request<any[]>(`/lots${qs({ eventId, producerId })}`)
export const getOrders = (eventId?: number, producerId?: number) => request<any[]>(`/orders${qs({ eventId, producerId })}`)
export const getParticipantsApi = (eventId?: number, producerId?: number) => request<any[]>(`/participants${qs({ eventId, producerId })}`)
export const getCheckins = (eventId?: number, producerId?: number) => request<any[]>(`/checkins${qs({ eventId, producerId })}`)
export const createCheckin = (body: { eventId: number; participantId?: number; ticketId?: number; gate?: string; method?: string }) =>
  request<any>('/checkins', { method: 'POST', body: JSON.stringify(body) })
export const getTickets = (eventId?: number, producerId?: number) => request<any[]>(`/tickets${qs({ eventId, producerId })}`)

// ===== Tracking público (/r/:code) =====
export const resolvePublicTracking = (code: string, visitorKey?: string) =>
  request<{ sessionKey: string; expiresAt: string; attributionId: number; destination: string; utm: Record<string, string | null> }>(
    `/tracking/resolve/${encodeURIComponent(code)}`,
    { method: 'POST', body: JSON.stringify(visitorKey ? { visitorKey } : {}) },
  )

// ===== Marketing & UTM =====
export type MarketingCampaign = {
  id: number; name: string; channel: string; objective: string; status: string
  budgetCents: number; spentCents: number; revenueCents: number; impressions: number; clicks: number; conversions: number
  producerId: number; eventId: number | null
  event?: { id: number; title: string } | null; producer?: { id: number; name: string }
}
export type TrackingLink = {
  id: number; code: string; name: string; destination: string; source: string | null; medium: string | null
  campaign: string | null; content: string | null; term: string | null; clicks: number; conversions: number
  producerId: number; eventId: number | null; trackedUrl: string; qrPayload: string
  event?: { id: number; title: string } | null
}
export type TrackingConfig = {
  id?: number; provider: string; scope: 'global' | 'producer' | 'event'; mode: 'inherit' | 'own' | 'disabled'
  externalId: string | null; configJson?: string | null; producerId?: number | null; eventId?: number | null
}
export type ResolvedTracking = { provider: string; source: string; mode: string; externalId: string | null; configJson: string | null }
export const getMarketingCampaigns = (producerId?: number, eventId?: number) => request<MarketingCampaign[]>(`/marketing/campaigns${qs({ producerId, eventId })}`)
export const createMarketingCampaign = (body: any) => request<MarketingCampaign>('/marketing/campaigns', { method: 'POST', body: JSON.stringify(body) })
export const updateMarketingCampaign = (id: number, body: any) => request<MarketingCampaign>(`/marketing/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const getTrackingLinks = (producerId?: number, eventId?: number) => request<TrackingLink[]>(`/marketing/links${qs({ producerId, eventId })}`)
export const createTrackingLink = (body: any) => request<TrackingLink>('/marketing/links', { method: 'POST', body: JSON.stringify(body) })

export type UtmJourneyAction = { id: number; action: 'added' | 'checkout' | 'removed' | 'abandoned' | 'finalized'; orderCode: string | null; customerName: string | null; customerEmail: string | null; ticketSummary: string | null; amountCents: number; createdAt: string }
export type UtmSummary = { visits: number; attributedSessions: number; activeAttributions: number; abandonedAttributions: number; convertedAttributions: number; added: number; checkout: number; removed: number; abandoned: number; finalized: number; revenueCents: number; avgTicketCents: number; conversionRate: number }
export type UtmTimelinePoint = { date: string; added: number; checkout: number; removed: number; abandoned: number; finalized: number; revenueCents: number }
export type UtmHourPoint = { hour: number; added: number; checkout: number; removed: number; abandoned: number; finalized: number }
export type UtmAttribution = { id: number; sessionKey: string; status: string; customerName: string | null; customerEmail: string | null; customerPhone: string | null; cartValueCents: number; firstSeenAt: string; lastActivityAt: string; convertedAt: string | null; abandonedAt: string | null; order?: { id: number; code: string; status: string; grossCents: number } | null }
export type UtmDashboard = { link: TrackingLink; summary: UtmSummary; timeline: UtmTimelinePoint[]; hours: UtmHourPoint[]; actions: UtmJourneyAction[]; attributions: UtmAttribution[] }
export const getUtmDashboard = (eventId: number, linkId: number, days?: number) =>
  request<UtmDashboard>(`/marketing/utm/dashboard${qs({ eventId, linkId, days })}`)
export const createUtmJourneyAction = (body: any) => request<UtmJourneyAction>('/marketing/utm/actions', { method: 'POST', body: JSON.stringify(body) })
export const sweepUtmAbandonments = (eventId: number, linkId: number, inactiveMinutes = 30) =>
  request<{ processed: number; recoveries: number }>('/marketing/utm/abandon-sweep', { method: 'POST', body: JSON.stringify({ eventId, linkId, inactiveMinutes }) })
export const getTrackingConfigs = (producerId?: number, eventId?: number) => request<TrackingConfig[]>(`/marketing/tracking${qs({ producerId, eventId })}`)
export const saveTrackingConfig = (body: TrackingConfig) => request<TrackingConfig>('/marketing/tracking', { method: 'PUT', body: JSON.stringify(body) })
export const getResolvedTracking = (producerId?: number, eventId?: number) => request<ResolvedTracking[]>(`/marketing/tracking/resolved${qs({ producerId, eventId })}`)

// ===== Automações & Recuperação =====
export type AutomationFlow = { id: number; name: string; trigger: string; channel: 'whatsapp' | 'email' | 'multicanal'; audience: string; status: string; delayMinutes: number; sentCount: number; convertedCount: number; revenueCents: number; producerId: number; eventId: number | null; event?: { id: number; title: string } | null }
export type MessageTemplate = { id: number; name: string; channel: 'whatsapp' | 'email'; category: string; subject: string | null; body: string; status: string; producerId: number; eventId: number | null; event?: { id: number; title: string } | null }
export type AutomationExecution = { id: number; channel: string; destination: string | null; status: string; scheduledAt: string; executedAt: string | null; messagePreview: string | null; revenueCents: number; flow: { id: number; name: string; trigger: string }; event?: { id: number; title: string } | null }
export type RecoveryAttempt = { id: number; channel: string; destination: string | null; status: string; attemptNumber: number; templateName: string | null; messagePreview: string | null; scheduledAt: string; sentAt: string | null; deliveredAt: string | null; readAt: string | null; errorMessage: string | null }
export type RecoveryOpportunity = { id: number; code: string; kind: string; customerName: string; email: string | null; phone: string | null; amountCents: number; status: string; preferredChannel: string; lastActivityAt: string; firstContactAt: string | null; nextAttemptAt: string | null; attemptCount: number; recoveredAt: string | null; revenueCents: number; producerId: number; eventId: number | null; event?: { id: number; title: string } | null; trackingLink?: { id: number; name: string; source: string | null; medium: string | null; campaign: string | null; code: string } | null; flow?: { id: number; name: string; channel: string; delayMinutes: number } | null; attempts?: RecoveryAttempt[] }
export type AutomationSummary = { activeFlows: number; totalFlows: number; templates: number; executions: number; openRecoveries: number; potentialCents: number; recoveredCount: number; recoveredCents: number; sent: number; conversions: number }
export const getAutomationFlows = (producerId?: number, eventId?: number) => request<AutomationFlow[]>(`/automation/flows${qs({ producerId, eventId })}`)
export const createAutomationFlow = (body: any) => request<AutomationFlow>('/automation/flows', { method: 'POST', body: JSON.stringify(body) })
export const updateAutomationFlow = (id: number, body: any) => request<AutomationFlow>(`/automation/flows/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const testAutomationFlow = (id: number) => request<any>(`/automation/flows/${id}/test`, { method: 'POST' })
export const getMessageTemplates = (producerId?: number, eventId?: number, channel?: string) =>
  request<MessageTemplate[]>(`/automation/templates${qs({ producerId, eventId, channel })}`)
export const createMessageTemplate = (body: any) => request<MessageTemplate>('/automation/templates', { method: 'POST', body: JSON.stringify(body) })
export const updateMessageTemplate = (id: number, body: any) => request<MessageTemplate>(`/automation/templates/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const getAutomationExecutions = (producerId?: number) => request<AutomationExecution[]>(`/automation/executions${qs({ producerId })}`)
export const getRecoveries = (producerId?: number, eventId?: number, kind?: string) =>
  request<RecoveryOpportunity[]>(`/automation/recoveries${qs({ producerId, eventId, kind })}`)
export const createRecovery = (body: any) => request<RecoveryOpportunity>('/automation/recoveries', { method: 'POST', body: JSON.stringify(body) })
export const markRecoveryRecovered = (id: number, revenueCents?: number) =>
  request<RecoveryOpportunity>(`/automation/recoveries/${id}/recover`, { method: 'PATCH', body: JSON.stringify(revenueCents === undefined ? {} : { revenueCents }) })
export const startRecovery = (id: number, channel?: 'whatsapp' | 'email' | 'multicanal') =>
  request<any>(`/automation/recoveries/${id}/start`, { method: 'POST', body: JSON.stringify(channel ? { channel } : {}) })
export const processRecoveryQueue = (producerId?: number) =>
  request<{ enrolled?: number; processed: number; sent: number }>(`/automation/recoveries/process-queue${qs({ producerId })}`, {
    method: 'POST',
    body: JSON.stringify({ limit: 100 }),
  })
export type RecoveryDashboard = { open: number; inRecovery: number; recovered: number; potentialCents: number; recoveredCents: number; byChannel: Record<string, { attempts: number; recovered: number; revenueCents: number }>; campaigns: Array<{ campaign: string; source: string | null; opportunities: number; recovered: number; revenueCents: number }> }
export const getRecoveryDashboard = (producerId?: number, eventId?: number) => request<RecoveryDashboard>(`/automation/recovery-dashboard${qs({ producerId, eventId })}`)
export const getAutomationSummary = (producerId?: number) => request<AutomationSummary>(`/automation/summary${qs({ producerId })}`)

// ===== SAC =====
export type SupportTicket = { id: number; code: string; subject: string; description: string; category: string; impact: string; urgency: string; priority: string; status: string; channel: string; requesterName: string; requesterEmail: string | null; requesterPhone: string | null; assignedTo: string | null; responseDueAt: string; resolutionDueAt: string; resolvedAt: string | null; slaBreached: boolean; producerId: number; eventId: number | null; createdAt: string }
export type SupportTicketMessage = { id: number; author: string; body: string; channel: string; internal: boolean; ticketId: number; createdAt: string }
export type SupportSummary = { total: number; open: number; p1: number; overdue: number; resolved: number; slaCompliance: number }
export type SlaPolicy = { id: number; name: string; priority: string; responseMinutes: number; resolutionMinutes: number; businessHours: string; active: boolean; producerId: number }
export type SupportIntegration = { id: number; name: string; type: string; status: string; description: string | null; producerId: number }
export const getSupportTickets = (producerId?: number) => request<SupportTicket[]>(`/support/tickets${qs({ producerId })}`)
export const getSupportTicketMessages = (id: number) => request<SupportTicketMessage[]>(`/support/tickets/${id}/messages`)
export const createSupportTicket = (body: any) => request<SupportTicket>('/support/tickets', { method: 'POST', body: JSON.stringify(body) })
export const updateSupportTicket = (id: number, body: any) => request<SupportTicket>(`/support/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const addSupportMessage = (id: number, body: { body: string; channel?: string; internal?: boolean }) =>
  request<SupportTicketMessage>(`/support/tickets/${id}/messages`, { method: 'POST', body: JSON.stringify(body) })
export const getSupportSummary = (producerId?: number) => request<SupportSummary>(`/support/summary${qs({ producerId })}`)
export const getSlaPolicies = (producerId?: number) => request<SlaPolicy[]>(`/support/sla-policies${qs({ producerId })}`)
export const getSupportIntegrations = (producerId?: number) => request<SupportIntegration[]>(`/support/integrations${qs({ producerId })}`)

// ===== Comunicação =====
export type CommunicationChannel = { id: number; type: string; provider: string; sender: string | null; status: string; webhookMode: string; producerId: number }
export type ContactConsent = { id: number; contact: string; channel: string; status: string; source: string; producerId: number; updatedAt: string }
export type CommunicationSummary = { channels: number; activeChannels: number; queued: number; sent: number; failed: number; optOuts: number }
export const getCommunicationSummary = (producerId?: number) => request<CommunicationSummary>(`/communication/summary${qs({ producerId })}`)
export const getCommunicationChannels = (producerId?: number) => request<CommunicationChannel[]>(`/communication/channels${qs({ producerId })}`)
export const updateCommunicationChannel = (id: number, body: any) => request<CommunicationChannel>(`/communication/channels/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const getCommunicationQueue = (producerId?: number) => request<any[]>(`/communication/queue${qs({ producerId })}`)
export const getContactConsents = (producerId?: number) => request<ContactConsent[]>(`/communication/consents${qs({ producerId })}`)

// ===== Pixels / Integrações =====
export type TrackingIntegration = {
  id: number; name: string; provider: string; integrationType: string; pixelId: string; apiTokenMasked: string; status: string
  applyToAllEvents: boolean; enabledEvents: string[]; producerId: number; lastTestAt: string | null; lastTestStatus: string | null
  lastError: string | null; lastSentAt: string | null; events: Array<{ eventId: number; event: { id: number; title: string; code: string } }>
  _count?: { deliveryLogs: number }; createdAt: string; updatedAt: string
}
export type TrackingDeliveryLog = { id: number; eventName: string; status: string; responseCode: number | null; message: string | null; createdAt: string; event?: { id: number; title: string } | null }
export const getTrackingIntegrations = (producerId?: number, eventId?: number) => request<TrackingIntegration[]>(`/marketing/integrations${qs({ producerId, eventId })}`)
export const createTrackingIntegration = (body: any) => request<TrackingIntegration>('/marketing/integrations', { method: 'POST', body: JSON.stringify(body) })
export const updateTrackingIntegration = (id: number, body: any) => request<TrackingIntegration>(`/marketing/integrations/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deleteTrackingIntegration = (id: number) => request<void>(`/marketing/integrations/${id}`, { method: 'DELETE' })
export const testTrackingIntegration = (id: number) => request<{ ok: boolean; message: string; lastTestAt: string; simulated?: boolean }>(`/marketing/integrations/${id}/test`, { method: 'POST' })
export const getTrackingIntegrationLogs = (id: number) => request<TrackingDeliveryLog[]>(`/marketing/integrations/${id}/logs`)

// ===== Cupons, Afiliados, Segmentações e Públicos =====
export type Coupon = { id: number; code: string; description: string | null; discountType: 'percent' | 'fixed'; discountValue: number; minOrderCents: number; maxUses: number | null; usedCount: number; discountGivenCents: number; revenueCents: number; startsAt: string | null; endsAt: string | null; status: string; producerId: number; eventId: number | null; event?: { id: number; title: string } | null }
export const getCoupons = (producerId?: number, eventId?: number) => request<Coupon[]>(`/growth/coupons${qs({ producerId, eventId })}`)
export const createCoupon = (body: any) => request<Coupon>('/growth/coupons', { method: 'POST', body: JSON.stringify(body) })
export const updateCoupon = (id: number, body: any) => request<Coupon>(`/growth/coupons/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deleteCoupon = (id: number) => request<void>(`/growth/coupons/${id}`, { method: 'DELETE' })
export const validateCoupon = (body: { code: string; amountCents: number; eventId?: number; producerId?: number }) =>
  request<{ valid: boolean; message: string; discountCents?: number; finalCents?: number }>('/growth/coupons/validate', { method: 'POST', body: JSON.stringify(body) })

export type Affiliate = { id: number; name: string; email: string | null; phone: string | null; document: string | null; commissionPercent: number; status: string; producerId: number; eventId: number | null; event?: { id: number; title: string } | null; clicks: number; sales: number; revenueCents: number; commissionCents: number; trackedUrl: string; shortUrl: string }
export type AffiliateSale = { code: string; buyerName: string; grossCents: number; status: string; createdAt: string; event: { title: string }; commissionCents: number }
export const getAffiliates = (producerId?: number, eventId?: number) => request<Affiliate[]>(`/growth/affiliates${qs({ producerId, eventId })}`)
export const createAffiliate = (body: any) => request<Affiliate>('/growth/affiliates', { method: 'POST', body: JSON.stringify(body) })
export const updateAffiliate = (id: number, body: any) => request<Affiliate>(`/growth/affiliates/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const getAffiliateSales = (id: number) => request<AffiliateSale[]>(`/growth/affiliates/${id}/sales`)

export type SegmentRules = { source: 'buyers' | 'participants' | 'carts' | 'checkins'; eventIds?: number[]; minSpentCents?: number; maxSpentCents?: number; minOrders?: number; purchasedWithinDays?: number; noPurchaseForDays?: number; paymentMethods?: string[]; requireEmail?: boolean; requirePhone?: boolean }
export type Segment = { id: number; name: string; description: string | null; rules: SegmentRules; producerId: number; createdAt: string; _count?: { audiences: number } }
export type SegmentContact = { name: string; email: string | null; phone: string | null; orders: number; spentCents: number; lastPurchaseAt: string | null; events: string[] }
export type SegmentPreview = { total: number; withEmail: number; withPhone: number; excludedOptOut: number; contacts: SegmentContact[] }
export const getSegments = (producerId?: number) => request<Segment[]>(`/growth/segments${qs({ producerId })}`)
export const previewSegment = (rules: SegmentRules, producerId?: number) => request<SegmentPreview>(`/growth/segments/preview${qs({ producerId })}`, { method: 'POST', body: JSON.stringify({ rules }) })
export const createSegment = (body: any) => request<Segment>('/growth/segments', { method: 'POST', body: JSON.stringify(body) })
export const deleteSegment = (id: number) => request<void>(`/growth/segments/${id}`, { method: 'DELETE' })

export type Audience = { id: number; name: string; destination: string; status: string; size: number; withEmail: number; withPhone: number; refreshedAt: string | null; segmentId: number; producerId: number; segment?: { id: number; name: string } }
export const getAudiences = (producerId?: number) => request<Audience[]>(`/growth/audiences${qs({ producerId })}`)
export const createAudience = (body: any) => request<Audience>('/growth/audiences', { method: 'POST', body: JSON.stringify(body) })
export const refreshAudience = (id: number) => request<Audience>(`/growth/audiences/${id}/refresh`, { method: 'POST' })
export const updateAudience = (id: number, body: any) => request<Audience>(`/growth/audiences/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deleteAudience = (id: number) => request<void>(`/growth/audiences/${id}`, { method: 'DELETE' })
export const exportAudience = (id: number) => request<{ audience: { id: number; name: string; destination: string }; contacts: SegmentContact[] }>(`/growth/audiences/${id}/export`)

export type EventMarketingOverview = {
  event: { id: number; title: string; code: string }
  traffic: { clicks: number; sessions: number; convertedSessions: number; attributedRevenueCents: number; sources: Array<{ source: string; links: number; clicks: number; conversions: number }>; links: Array<{ id: number; name: string; source: string | null; medium: string | null; campaign: string | null; clicks: number; conversions: number }> }
  funnel: Record<string, { count: number; amountCents: number }>
  campaigns: MarketingCampaign[]
  recovery: { open: number; inRecovery: number; recovered: number; potentialCents: number; recoveredCents: number; byKind: Record<string, number> }
  tracking: Array<{ provider: string; scope: string; mode: string; externalId: string | null }>
}
export const getEventMarketingOverview = (eventId: number) => request<EventMarketingOverview>(`/growth/events/${eventId}/overview`)

// ===== Permissões & Segurança =====
export type PermAction = 'view' | 'create' | 'edit' | 'delete'
export type PermissionCell = { allowed: boolean; editable: boolean }
export type PermissionsDoc = { modules: { key: string; label: string }[]; actions: PermAction[]; locked: { module: string; action: PermAction }[]; editableRoles: string[]; roles: Record<string, Record<string, Record<PermAction, PermissionCell>>> }
export const getPermissions = () => request<PermissionsDoc>('/permissions')
export const savePermissions = (role: string, changes: { module: string; action: PermAction; allowed: boolean }[]) =>
  request<{ ok: boolean; applied: number; ignored: number }>('/permissions', { method: 'PUT', body: JSON.stringify({ role, changes }) })
export const resetPermissions = (role: string) => request<{ ok: boolean }>(`/permissions/${encodeURIComponent(role)}`, { method: 'DELETE' })

export type SecurityPolicy = { passwordMinLength: number; passwordRequireMixed: boolean; sessionHours: number; lockoutEnabled: boolean; lockoutAttempts: number; lockoutMinutes: number }
export const getSecurity = () => request<{ policy: SecurityPolicy; passwordRule: string }>('/security')
export const saveSecurity = (policy: SecurityPolicy) => request<{ policy: SecurityPolicy; passwordRule: string }>('/security', { method: 'PUT', body: JSON.stringify(policy) })

// ===== Financeiro: Saldo, Transações e Repasses =====
export type Payout = { id: number; code: string; amountCents: number; status: 'solicitado' | 'aprovado' | 'pago' | 'rejeitado' | 'cancelado'; bankAccount: string | null; notes: string | null; requestedAt: string; paidAt: string | null; producerId: number; producer?: { name: string } }
export type FinanceBalance = { entriesCents: number; exitsCents: number; pendingCents: number; balanceCents: number }
export type FinanceTransactionRow = {
  id: number; code: string; type: 'entrada' | 'saida' | 'despesa' | string; category: string; description: string
  amountCents: number; status: 'pendente' | 'liquidado' | 'cancelado' | string; occurredAt: string
  producerId: number; eventId: number | null; payoutId: number | null
  event?: { title: string } | null
}
export const getBalance = (producerId?: number) => request<FinanceBalance>(`/finance/balance${qs({ producerId })}`)
export const getFinanceBalance = getBalance
export const getFinanceTransactions = (producerId?: number, eventId?: number) =>
  request<FinanceTransactionRow[]>(`/finance/transactions${qs({ producerId, eventId })}`)
export const getPayouts = (producerId?: number) => request<Payout[]>(`/finance/payouts${qs({ producerId })}`)
export const createPayout = (body: { amountCents: number; bankAccount?: string; bankAccountId?: number; notes?: string; producerId?: number }) =>
  request<Payout>('/finance/payouts', { method: 'POST', body: JSON.stringify(body) })
export const setPayoutStatus = (id: number, status: Payout['status'], notes?: string) =>
  request<Payout>(`/finance/payouts/${id}`, { method: 'PATCH', body: JSON.stringify({ status, notes }) })

// ===== PDV =====
export type PosTerminal = { id: number; code: string; name: string; status: 'online' | 'offline' | 'bloqueado'; operatorName: string | null; lastSyncAt: string | null; producerId: number; eventId: number | null; event?: { id: number; title: string } | null; _count?: { transactions: number } }
export type PosSale = { id: number; code: string; amountCents: number; paymentMethod: 'credito' | 'debito' | 'pix' | 'dinheiro'; status: 'aprovada' | 'cancelada'; eventId: number; terminalId: number; closingId: number | null; createdAt: string; terminal?: { code: string; name: string }; event?: { id: number; title: string } }
export type PosClosing = { id: number; code: string; totalCents: number; salesCount: number; cancelledCount: number; byMethodJson: string; notes: string | null; eventId: number | null; closedAt: string }
export const getPosTerminals = (producerId?: number) => request<PosTerminal[]>(`/pos/terminals${qs({ producerId })}`)
export const createPosTerminal = (body: { name: string; operatorName?: string; eventId?: number; producerId?: number }) => request<PosTerminal>('/pos/terminals', { method: 'POST', body: JSON.stringify(body) })
export const setPosTerminalStatus = (id: number, status: PosTerminal['status']) => request<PosTerminal>(`/pos/terminals/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
export const syncPosTerminals = (producerId?: number) => request<{ synced: number }>(`/pos/terminals/sync${qs({ producerId })}`, { method: 'POST' })
export const getPosSales = (producerId?: number) => request<PosSale[]>(`/pos/transactions${qs({ producerId })}`)
export const createPosSale = (body: { amountCents: number; paymentMethod: PosSale['paymentMethod']; eventId: number; terminalId: number }) => request<PosSale>('/pos/transactions', { method: 'POST', body: JSON.stringify(body) })
export const cancelPosSale = (id: number) => request<PosSale>(`/pos/transactions/${id}/cancel`, { method: 'POST' })
export const getPosClosings = (producerId?: number) => request<PosClosing[]>(`/pos/closings${qs({ producerId })}`)
export const closePosCash = (body: { eventId?: number; producerId?: number; notes?: string }) => request<PosClosing>('/pos/closings', { method: 'POST', body: JSON.stringify(body) })

// ===== Lotes =====
export type LotRow = { id: number; name: string; sector: string | null; priceCents: number; capacity: number; sold: number; status: string; startsAt: string | null; endsAt: string | null; eventId: number; producerId: number }
export const getEventLots = (eventId: number) => request<LotRow[]>(`/lots${qs({ eventId })}`)
export const createLot = (body: { name: string; sector?: string; priceCents: number; capacity: number; status?: string; startsAt?: string | null; endsAt?: string | null; eventId: number }) =>
  request<LotRow>('/lots', { method: 'POST', body: JSON.stringify(body) })
export const updateLot = (id: number, body: Partial<{ name: string; sector: string; priceCents: number; capacity: number; status: string; startsAt: string | null; endsAt: string | null }>) =>
  request<LotRow>(`/lots/${id}`, { method: 'PUT', body: JSON.stringify(body) })
export const deleteLot = (id: number) => request<void>(`/lots/${id}`, { method: 'DELETE' })

// ===== Despesas / Contas a Pagar =====
export type ExpenseCategory = 'infraestrutura' | 'equipe' | 'marketing' | 'tecnologia' | 'taxas' | 'artistas' | 'operacional' | 'outros'
export type PayMethod = 'pix' | 'boleto' | 'ted' | 'cartao' | 'dinheiro' | 'debito-automatico'
export type Expense = { id: number; description: string; supplier: string; category: ExpenseCategory; amountCents: number; dueDate: string; status: 'pendente' | 'pago' | 'cancelado'; paymentMethod: PayMethod | null; documentNumber: string | null; notes: string | null; paidAt: string | null; producerId: number; eventId: number | null; event?: { id: number; title: string } | null; producer?: { name: string } }
export type ExpenseInput = { description: string; supplier: string; category: ExpenseCategory; amountCents: number; dueDate: string; paymentMethod?: PayMethod | null; documentNumber?: string | null; notes?: string | null; eventId?: number | null; producerId?: number; paidAt?: string | null }
export const getExpenses = (producerId?: number) => request<Expense[]>(`/finance/expenses${qs({ producerId })}`)
export const createExpense = (body: ExpenseInput) => request<Expense>('/finance/expenses', { method: 'POST', body: JSON.stringify(body) })
export const updateExpense = (id: number, body: Partial<ExpenseInput>) => request<Expense>(`/finance/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const setExpenseStatus = (id: number, status: Expense['status'], extra: { paidAt?: string; paymentMethod?: PayMethod } = {}) =>
  request<Expense>(`/finance/expenses/${id}/status`, { method: 'POST', body: JSON.stringify({ status, ...extra }) })
export const deleteExpense = (id: number) => request<void>(`/finance/expenses/${id}`, { method: 'DELETE' })

// ===== Contas Bancárias =====
export type BankAccountRow = { id: number; bankCode: string; bankName: string; accountType: 'corrente' | 'poupanca' | 'pagamento'; agency: string; accountNumber: string; holderName: string; holderDocument: string; pixKey: string | null; pixType: string | null; isPrimary: boolean; status: 'ativa' | 'inativa'; producerId: number; producer?: { name: string }; _count?: { payouts: number } }
export type BankAccountInput = { bankCode: string; bankName: string; accountType: BankAccountRow['accountType']; agency: string; accountNumber: string; holderName: string; holderDocument: string; pixType?: string | null; pixKey?: string | null; isPrimary?: boolean; producerId?: number }
export const getBankAccounts = (producerId?: number) => request<BankAccountRow[]>(`/finance/bank-accounts${qs({ producerId })}`)
export const createBankAccount = (body: BankAccountInput) => request<BankAccountRow>('/finance/bank-accounts', { method: 'POST', body: JSON.stringify(body) })
export const updateBankAccount = (id: number, body: Partial<BankAccountInput> & { status?: 'ativa' | 'inativa' }) =>
  request<BankAccountRow>(`/finance/bank-accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const setPrimaryBankAccount = (id: number) => request<{ ok: boolean }>(`/finance/bank-accounts/${id}/primary`, { method: 'POST' })
export const deleteBankAccount = (id: number) => request<void>(`/finance/bank-accounts/${id}`, { method: 'DELETE' })

// ===== Conciliação Bancária =====
export type StatementLine = { id: number; fitId: string; postedAt: string; amountCents: number; description: string; status: 'pendente' | 'conciliado' | 'ignorado'; importBatch: string; bankAccountId: number; transactionId: number | null; matchedAt: string | null; bankAccount?: { id: number; bankName: string; agency: string; accountNumber: string }; transaction?: { id: number; code: string; type: string; category: string; description: string; amountCents: number; occurredAt: string; payoutId: number | null } | null }
export type MatchCandidate = { id: number; code: string; type: string; category: string; description: string; amountCents: number; occurredAt: string; diffCents: number; diffDays: number; event?: { title: string } | null }
export type ImportResult = { format: 'ofx' | 'csv'; imported: number; duplicates: number; matched: number; errors: string[] }
export const getStatementLines = (bankAccountId?: number, producerId?: number) => request<StatementLine[]>(`/finance/reconciliation${qs({ bankAccountId, producerId })}`)
export const importStatement = (bankAccountId: number, filename: string, content: string) =>
  request<ImportResult>('/finance/reconciliation/import', { method: 'POST', body: JSON.stringify({ bankAccountId, filename, content }) })
export const autoReconcile = (bankAccountId: number) => request<{ matched: number }>('/finance/reconciliation/auto', { method: 'POST', body: JSON.stringify({ bankAccountId }) })
export const getMatchCandidates = (lineId: number) => request<MatchCandidate[]>(`/finance/reconciliation/${lineId}/candidates`)
export const matchStatementLine = (lineId: number, transactionId: number) =>
  request<StatementLine>(`/finance/reconciliation/${lineId}/match`, { method: 'POST', body: JSON.stringify({ transactionId }) })
export const setStatementLineStatus = (lineId: number, status: 'pendente' | 'ignorado') =>
  request<StatementLine>(`/finance/reconciliation/${lineId}/status`, { method: 'POST', body: JSON.stringify({ status }) })
export const expenseFromStatementLine = (lineId: number, body: { category: ExpenseCategory; supplier: string; description?: string; eventId?: number }) =>
  request<StatementLine>(`/finance/reconciliation/${lineId}/create-expense`, { method: 'POST', body: JSON.stringify(body) })
export const deleteStatementLine = (lineId: number) => request<void>(`/finance/reconciliation/${lineId}`, { method: 'DELETE' })
