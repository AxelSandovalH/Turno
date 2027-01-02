import Anthropic from '@anthropic-ai/sdk'
import { buildSystemPrompt } from './prompts'
import { tools, orderTools, paymentLinkTools, ranchoTools, surpriseTools, conciergeTools, handoffTools, webPaymentTools, onDemandTools } from './tools'
import { hasOrgStripe } from '@/lib/org-stripe'
import { hasCapability } from '@/lib/profiles/registry'
import { handleTool } from './tool-handlers'
import { withPropertyTools, propertyPrompt } from './property-flow'
import { createServiceClient } from '@/lib/supabase/service'
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

interface RunAgentParams {
  organizationId: string
  customerPhone: string
  incomingMessage: string
  ultramsgId?: string
  /** Foto que acaba de mandar el cliente: solo se usa en este turno (no se guarda la imagen) */
  /** Mensaje interno (p. ej. la respuesta del farmacéutico): se guarda con una marca para distinguirlo de lo que escribe el cliente */
  internal?: boolean
  image?: { url: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }
}

export async function runAgent({ organizationId, customerPhone, incomingMessage, ultramsgId, image, internal }: RunAgentParams): Promise<string> {
  const db = createServiceClient()

  // Load org context
  const first = await db
    .from('organizations')
    .select('id, name, slug, business_type, timezone, welcome_message, away_message, whatsapp_number, ultramsg_instance, ultramsg_token, deposit_enabled, deposit_amount, currency, order_accepting, order_delivery_enabled, order_pickup_enabled, order_delivery_fee, order_min_amount, order_cash_enabled, order_card_fee_pct, order_eta_minutes, appointment_prepay')
    .eq('id', organizationId)
    .single()
  let org = first.data
  const orgError = first.error

  // Si una migración todavía no se corrió (columna nueva que no existe), no se cae el bot: se lee el negocio sin las columnas nuevas
  if (!org && orgError) {
    console.error('[agent] consulta del negocio falló, reintentando con todas las columnas:', orgError.message)
    const retry = await db.from('organizations').select('*').eq('id', organizationId).single()
    org = retry.data
  }

  if (!org) return 'Lo sentimos, el negocio no está disponible en este momento.'

  // Load or create branch
  const { data: branch } = await db
    .from('branches')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .single()

  // Load customer profile (name, occupation, notes)
  const { data: customer } = await db
    .from('customers')
    .select('name, occupation, notes')
    .eq('organization_id', organizationId)
    .eq('phone', customerPhone)
    .maybeSingle()

  // Upsert conversation
  const { data: conversation } = await db
    .from('conversations')
    .upsert(
      { organization_id: organizationId, whatsapp_phone: customerPhone, status: 'active', last_message_at: new Date().toISOString() },
      { onConflict: 'organization_id,whatsapp_phone' }
    )
    .select('id')
    .single()

  if (!conversation) return 'Error interno. Por favor intenta de nuevo.'

  // Candado por conversación: si otro mensaje del mismo cliente se está procesando, espera su turno
  // (así ve la respuesta anterior en el historial y no contesta en paralelo ni se contradice).
  const orgNN = org
  const locked = await acquireConversationLock(db, conversation.id)
  try {
    return await runLocked()
  } finally {
    if (locked) await db.from('conversations').update({ processing_until: null }).eq('id', conversation.id)
  }

  async function runLocked(): Promise<string> {
  if (!conversation) return ''
  const org = orgNN
  // Historial reciente (últimos 30 mensajes). Un pedido completo ocupa más de 10, y con
  // una ventana corta el bot olvidaba el platillo antes de confirmar.
  const { data: history } = await db
    .from('messages')
    .select('role, content, created_at')
    .eq('conversation_id', conversation.id)
    .order('created_at', { ascending: false })
    .limit(30)

  // Saluda/preséntate en el primer mensaje de la conversación, o cuando el
  // cliente regresa tras 12+ horas de inactividad (conversación "reabierta").
  const lastMessageAt = history?.[0]?.created_at ? new Date(history[0].created_at).getTime() : 0
  const isFirstMessage =
    !history || history.length === 0 || Date.now() - lastMessageAt > 12 * 60 * 60 * 1000

  const past = (history ?? []).reverse().map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  // La API exige que la conversación empiece con un mensaje del cliente: si la ventana
  // cortó justo después de su mensaje, se descartan las respuestas del bot del inicio.
  while (past.length && past[0].role !== 'user') past.shift()
  const userContent: MessageParam['content'] = image
    ? [{ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } }, { type: 'text', text: incomingMessage }]
    : incomingMessage
  const messages: MessageParam[] = [...past, { role: 'user', content: userContent }]

  // Save incoming message
  await db.from('messages').insert({
    conversation_id: conversation.id,
    organization_id: organizationId,
    role: 'user',
    content: internal ? `[Interno] ${incomingMessage}` : incomingMessage,
    ultramsg_id: ultramsgId ?? null,
  })

  const paymentLinks = await hasOrgStripe(organizationId)
  const ctx = {
    organizationId,
    organizationName: org.name,
    branchId: branch?.id ?? null,
    timezone: org.timezone,
    ownerWhatsapp: org.whatsapp_number,
    ultramsg: { instance: org.ultramsg_instance, token: org.ultramsg_token },
    deposit: { enabled: org.deposit_enabled, amount: Number(org.deposit_amount ?? 0) },
    currency: org.currency ?? 'mxn',
    customerPhone,
    conversationId: conversation.id,
    propertyMode: hasCapability(org.business_type, 'properties'),
    imageUrl: image?.url,
    prepay: !!org.appointment_prepay && paymentLinks,
    cardFeePct: Number(org.order_card_fee_pct) || 0,
  }
  const sellsProducts = hasCapability(org.business_type, 'orders')
  const booksAppointments = hasCapability(org.business_type, 'appointments')
  // Farmacia: citas y pedidos de productos en la misma conversación
  const baseTools = sellsProducts && booksAppointments ? [...tools, ...orderTools] : sellsProducts ? orderTools : tools
  // Con Stripe propio el bot puede pedir links de pago, siempre con aprobación previa del responsable
  // Farmacia (citas + pedidos): puede pasarle el caso al responsable cuando hay receta, controlados o urgencias
  const withLinks = paymentLinks ? [...baseTools, ...paymentLinkTools, ...(sellsProducts && booksAppointments ? [...ranchoTools, ...surpriseTools] : [])] : baseTools
  const allTools = sellsProducts && booksAppointments ? [...withLinks, ...handoffTools, ...conciergeTools, ...webPaymentTools, ...onDemandTools] : withLinks
  const propertyMode = hasCapability(org.business_type, 'properties')
  const agentTools = propertyMode ? withPropertyTools(allTools) : allTools
  let propertyCtx = ''
  if (propertyMode) {
    const { data: host } = await db.from('customers').select('id').eq('organization_id', organizationId).eq('phone', customerPhone).maybeSingle()
    const { data: props } = host
      ? await db.from('properties').select('id, name, zone').eq('customer_id', host.id).eq('is_active', true).order('name')
      : { data: [] }
    propertyCtx = propertyPrompt(props ?? [])
  }
  const system = () => buildSystemPrompt({ ...org, payment_links: paymentLinks }, customer ?? undefined, customerPhone, isFirstMessage) + propertyCtx

  // Agentic loop. Si algo falla (API caída, error inesperado) el cliente recibe una
  // respuesta en lugar de silencio, y el error queda en los logs.
  let text: string
  try {
    let response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: system(),
      tools: agentTools,
      messages,
    })

    while (response.stop_reason === 'tool_use') {
      const toolUses = response.content.filter(b => b.type === 'tool_use')
      const toolResults = await Promise.all(
        toolUses.map(async block => {
          if (block.type !== 'tool_use') return null
          console.log(`[agent] tool call: ${block.name}`, JSON.stringify(block.input))
          let result: string
          try {
            result = await handleTool(block.name, block.input as Record<string, string>, ctx)
          } catch (err) {
            console.error(`[agent] tool ERROR: ${block.name}`, err)
            result = JSON.stringify({ error: 'Falló la herramienta. Dile al cliente que hubo un problema y pídele que lo intente de nuevo.' })
          }
          console.log(`[agent] tool result: ${block.name} ->`, result.slice(0, 400))
          return { type: 'tool_result' as const, tool_use_id: block.id, content: result }
        })
      )

      messages.push({ role: 'assistant', content: response.content })
      messages.push({ role: 'user', content: toolResults.filter(Boolean) as Anthropic.ToolResultBlockParam[] })

      response = await anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        system: system(),
        tools: agentTools,
        messages,
      })
    }

    text = response.content.find(b => b.type === 'text')?.text ?? 'No pude procesar tu mensaje. Por favor intenta de nuevo.'
  } catch (err) {
    console.error('[agent] ERROR al generar la respuesta:', err)
    text = 'Tuve un problema para procesar tu mensaje. ¿Me lo puedes repetir, por favor?'
  }

  // Save assistant response
  await db.from('messages').insert({
    conversation_id: conversation.id,
    organization_id: organizationId,
    role: 'assistant',
    content: text,
  })

  // Update conversation timestamp
  await db.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', conversation.id)

  return text
  }
}

/** Toma el candado de la conversación (atómico). Espera hasta ~30 s a que se libere; si no se puede, sigue sin él. */
async function acquireConversationLock(db: ReturnType<typeof createServiceClient>, conversationId: string): Promise<boolean> {
  const deadline = Date.now() + 30_000
  while (true) {
    const now = new Date()
    const { data, error } = await db.from('conversations')
      .update({ processing_until: new Date(now.getTime() + 60_000).toISOString() })
      .eq('id', conversationId)
      .or(`processing_until.is.null,processing_until.lt.${now.toISOString()}`)
      .select('id')
    if (error) return false // columna aún no migrada: se sigue sin candado
    if (data && data.length) return true
    if (Date.now() > deadline) return false
    await new Promise(r => setTimeout(r, 1000))
  }
}
