import { NextResponse } from 'next/server'
import { handleManualMessage } from '@/lib/manual-takeover'
import { fetchImage } from '@/lib/media'
import { transcribeAudio } from '@/lib/transcribe'
import { isOwnerPhone, handleOwnerDecision, handleOwnerLinkCommand, waId } from '@/lib/payment-links'
import { handleOwnerAnswer, getOpenConcierge, isOnDemandPhone } from '@/lib/owner-consults'
import { trialBlocksBot } from '@/lib/trial'
import { handleOwnerContract } from '@/lib/rancho-contract-flow'
import { createServiceClient } from '@/lib/supabase/service'
import { runAgent } from '@/lib/agent/agent'
import { sendMessage } from '@/lib/ultramsg'
import { conversationLanguage } from '@/lib/language'
import { handleSalesInbound, handleDemoLineInbound, isDemoOrg } from '@/lib/sales/inbound'

export const maxDuration = 60

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'turno-whatsapp-webhook',
    env: {
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      ultramsg_instance: !!process.env.ULTRAMSG_INSTANCE,
      ultramsg_token: !!process.env.ULTRAMSG_TOKEN,
    },
  })
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const msg = body?.data
    console.log('[whatsapp] raw body:', JSON.stringify(body).slice(0, 500))

    // Lo que salió de la línea: si lo escribió una persona a mano, el bot se calla en ese chat
    if (msg?.fromMe) {
      await handleManualMessage(body, msg).catch(err => console.error('[whatsapp] manual takeover falló', err))
      return NextResponse.json({ ok: true })
    }

    const HANDLED = ['chat', 'image', 'location', 'audio', 'ptt', 'voice', 'video', 'document']
    if (!msg || !HANDLED.includes(msg.type) || msg.fromMe) {
      console.log('[whatsapp] skipped — type:', msg?.type, 'fromMe:', msg?.fromMe)
      return NextResponse.json({ ok: true })
    }

    const from: string = msg.from ?? ''
    const msgId: string = msg.id ?? ''
    const rawBody: string = typeof msg.body === 'string' ? msg.body.trim() : ''
    const isUrl = (s: unknown) => typeof s === 'string' && /^https?:\/\//i.test(s)

    // Fotos: el asistente puede verlas. Audio, video y documentos no: se le indica al asistente para que pida el dato por escrito
    let text = rawBody
    let imageUrl = ''
    if (msg.type === 'image') {
      imageUrl = isUrl(msg.media) ? msg.media : isUrl(rawBody) ? rawBody : ''
      const caption = String(msg.caption ?? (isUrl(rawBody) ? '' : rawBody)).trim()
      text = caption ? `[Foto del cliente] ${caption}` : '[Foto del cliente]'
    } else if (msg.type === 'location') {
      text = `[Ubicación compartida por el cliente] ${rawBody}`.trim()
    } else if (['audio', 'ptt', 'voice'].includes(msg.type)) {
      text = '[El cliente mandó un mensaje de voz que NO puedes escuchar]'
    } else if (msg.type === 'video') {
      text = '[El cliente mandó un video que NO puedes ver]'
    } else if (msg.type === 'document') {
      text = '[El cliente mandó un documento que NO puedes abrir]'
    }

    console.log('[whatsapp] from:', from, 'text:', text, 'id:', msgId)

    if (!from || !text) return NextResponse.json({ ok: true })

    const phone = from.replace('@c.us', '').replace(/\D/g, '')
    const db = createServiceClient()

    // Dedup: ignore if we already processed this UltraMsg message ID
    if (msgId) {
      const { data: existing } = await db
        .from('messages')
        .select('id')
        .eq('ultramsg_id', msgId)
        .maybeSingle()
      if (existing) {
        console.log('[whatsapp] duplicate msgId, skipping:', msgId)
        return NextResponse.json({ ok: true })
      }
    }

    // Notas de voz: se transcriben con Whisper y el texto sigue el flujo normal (si falla, queda el aviso de que no se pudo escuchar)
    if (['audio', 'ptt', 'voice'].includes(msg.type)) {
      const audioUrl = isUrl(msg.media) ? msg.media : isUrl(rawBody) ? rawBody : ''
      const heard = audioUrl ? await transcribeAudio(audioUrl) : null
      if (heard) text = `[Mensaje de voz del cliente, transcrito] ${heard}`
    }

    // Agente de ventas: si quien escribe es un prospecto cargado en la línea de ventas, lo atiende ventas
    // y no se trata como cliente de ningún negocio
    const salesInstanceId: string = body?.instanceId ?? body?.instance_id ?? ''
    if (await handleSalesInbound({ instanceId: salesInstanceId, phone, text, msgId })) {
      return NextResponse.json({ ok: true })
    }

    const ORG_FIELDS = 'id, slug, name, currency, subscription_status, whatsapp_number, timezone, ultramsg_instance, ultramsg_token, whatsapp_bot_enabled, business_type'

    // Find org — primary route: by UltraMsg instance ID (multi-tenant)
    const instanceId: string = body?.instanceId ?? body?.instance_id ?? ''
    let organization = null

    if (instanceId) {
      // UltraMsg manda solo los dígitos ("173093") pero la instancia se suele
      // guardar como "instance173093" — aceptamos ambos formatos.
      const candidates = instanceId.startsWith('instance')
        ? [instanceId, instanceId.replace(/^instance/, '')]
        : [instanceId, `instance${instanceId}`]
      const { data } = await db
        .from('organizations')
        .select(ORG_FIELDS)
        .in('ultramsg_instance', candidates)
        .maybeSingle()
      if (data) organization = data
      console.log('[whatsapp] org by instance', instanceId, '->', organization?.id ?? 'not found')
    }

    // Fallback: founder instance (org has no dedicated UltraMsg creds configured yet).
    // The sender's phone is the *customer*, not the org — it can't be used to identify
    // the tenant. is_founder_fallback marks the single org currently using the shared
    // number (enforced unique in the DB — see migration 011); reassign it there, not here.
    if (!organization) {
      const { data, error } = await db
        .from('organizations')
        .select(ORG_FIELDS)
        .eq('is_founder_fallback', true)
        .eq('is_active', true)
        .maybeSingle()
      console.log('[whatsapp] org by founder fallback ->', data?.id ?? 'not found', error?.message ?? '')
      if (data) organization = data
    }

    if (!organization) {
      console.log('[whatsapp] no org found — instanceId:', instanceId, 'phone:', phone)
      return NextResponse.json({ ok: true })
    }

    // Línea de un negocio de demostración: quien escribe ahí busca QuickTurno, lo atiende ventas
    console.log('[whatsapp] org', organization.slug, organization.name, 'demo:', isDemoOrg(organization))
    if (isDemoOrg(organization)) {
      const handled = await handleDemoLineInbound({ orgId: organization.id, phone, text, msgId, creds: organization.ultramsg_instance && organization.ultramsg_token ? { instance: organization.ultramsg_instance, token: organization.ultramsg_token } : undefined })
      if (handled) return NextResponse.json({ ok: true })
    }

    // Org sin bot contratado: no respondemos sus mensajes
    if (organization.whatsapp_bot_enabled === false) {
      console.log('[whatsapp] bot deshabilitado para org:', organization.id)
      return NextResponse.json({ ok: true })
    }

    const creds = { instance: organization.ultramsg_instance, token: organization.ultramsg_token }

    if (['suspended', 'canceled'].includes(organization.subscription_status)) {
      console.log('[whatsapp] org suspended:', organization.id)
      return NextResponse.json({ ok: true })
    }

    // Números de prueba (env CONTRACT_TEST_PHONES, separados por coma): pueden pedir "contrato ..." y reciben el PDF en su propio número,
    // sin ser el responsable ni afectar el resto del flujo
    if (creds.instance && creds.token && !isOwnerPhone(organization.whatsapp_number, phone) && /^\s*contrato\b/i.test(text)) {
      const testers = (process.env.CONTRACT_TEST_PHONES ?? '').split(',').map(n => n.replace(/\D/g, '').slice(-10)).filter(Boolean)
      if (testers.includes(phone.replace(/\D/g, '').slice(-10))) {
        const done = await handleOwnerContract({ id: organization.id, name: organization.name, whatsapp_number: phone, creds }, text).catch(err => { console.error('[whatsapp] contrato de prueba falló', err); return false })
        if (done) return NextResponse.json({ ok: true })
      }
    }

    // Lo que contesta un responsable a una consulta del bot: el bot se lo comunica al cliente con sus palabras
    const relayAnswer = (who: string) => async (customerPhone: string, answer: string, _name: string | null, mode: 'concierge' | 'normal'): Promise<'sent' | 'paused'> => {
      const { data: cv } = await db.from('conversations').select('bot_paused_until').eq('organization_id', organization.id).eq('whatsapp_phone', customerPhone).maybeSingle()
      if (cv?.bot_paused_until && new Date(cv.bot_paused_until).getTime() > Date.now()) return 'paused'
      // Modo concierge: el responsable habla directo con el cliente, sus palabras van tal cual
      if (mode === 'concierge') {
        await sendMessage(`${customerPhone}@c.us`, answer, creds)
        return 'sent'
      }
      const reply = await runAgent({
        organizationId: organization.id,
        customerPhone,
        incomingMessage: `[Mensaje interno del sistema, NO es del cliente] ${who} respondió a tu consulta: "${answer}". Comunícaselo al cliente con tus palabras, breve y amable, en el idioma del cliente.`,
        internal: true,
      })
      await sendMessage(`${customerPhone}@c.us`, reply, creds)
      return 'sent'
    }

    // Responsable de Cabo On Demand (env CABO_ON_DEMAND_WHATSAPP): desde su número contesta los pedidos de la tienda y las cenas
    // de restaurante, y les manda el link de pago ("link 1234 160 usd concepto"). Si no tiene nada pendiente, es un cliente más.
    if (isOnDemandPhone(phone) && !isOwnerPhone(organization.whatsapp_number, phone) && organization.business_type === 'pharmacy' && creds.instance && creds.token) {
      const me = { id: organization.id, name: organization.name, whatsapp_number: phone, currency: organization.currency, creds }
      const linkCmd = await handleOwnerLinkCommand(me, text, 'ondemand').catch(err => { console.error('[whatsapp] link de Cabo On Demand falló', err); return false })
      if (linkCmd) return NextResponse.json({ ok: true })
      const answered = await handleOwnerAnswer(me, text, relayAnswer('El equipo de Cabo On Demand'), 'ondemand').catch(err => { console.error('[whatsapp] respuesta de Cabo On Demand falló', err); return false })
      if (answered) return NextResponse.json({ ok: true })
    }

    // Respuesta del responsable a una solicitud de link de pago ("SI 1234" / "NO 1234"): solo si escribe desde su número
    // y solo cuando hay solicitudes pendientes; cualquier otro mensaje suyo sigue el flujo normal
    if (isOwnerPhone(organization.whatsapp_number, phone) && creds.instance && creds.token) {
      // "link 120 usd concepto" del responsable: se le devuelve un link de Stripe para que lo reenvíe él al cliente
      const linkCmd = await handleOwnerLinkCommand({ id: organization.id, name: organization.name, whatsapp_number: organization.whatsapp_number, currency: organization.currency, creds }, text).catch(err => { console.error('[whatsapp] link del responsable falló', err); return false })
      if (linkCmd) return NextResponse.json({ ok: true })

      // "contrato ..." del responsable: el sistema arma el PDF del contrato de evento y se lo devuelve
      const contract = await handleOwnerContract({ id: organization.id, name: organization.name, whatsapp_number: organization.whatsapp_number, creds }, text).catch(err => { console.error('[whatsapp] contrato falló', err); return false })
      if (contract) return NextResponse.json({ ok: true })

      const handled = await handleOwnerDecision({ id: organization.id, name: organization.name, slug: organization.slug, whatsapp_number: organization.whatsapp_number, currency: organization.currency, creds }, text).catch(err => { console.error('[whatsapp] decisión de link de pago falló', err); return false })
      if (handled) return NextResponse.json({ ok: true })

      // Si el bot le consultó algo, su mensaje es la respuesta: el bot se la comunica al cliente
      const answered = await handleOwnerAnswer({ id: organization.id, name: organization.name, whatsapp_number: organization.whatsapp_number, creds }, text, relayAnswer('El farmacéutico'))
        .catch(err => { console.error('[whatsapp] respuesta del responsable falló', err); return false })
      if (answered) return NextResponse.json({ ok: true })
    }

    // Modo concierge: el responsable lleva este chat desde su conversación con el bot; lo que escribe el cliente se le reenvía a él
    if (organization.whatsapp_number && !isOwnerPhone(organization.whatsapp_number, phone) && creds.instance && creds.token) {
      const cc = await getOpenConcierge(organization.id, phone).catch(() => null)
      if (cc) {
        await sendMessage(`${waId(organization.whatsapp_number)}@c.us`, `💬 *${cc.customer_name || '+' + phone}* (código ${cc.code}):\n${text || '[archivo o foto]'}\n\nResponde con *${cc.code} tu mensaje* si tienes varios chats abiertos.`, creds).catch(() => {})
        return NextResponse.json({ ok: true })
      }
    }

    // Una persona del negocio está atendiendo este chat: el bot no contesta (se guarda el mensaje del cliente)
    const { data: convo } = await db.from('conversations').select('id, bot_paused_until').eq('organization_id', organization.id).eq('whatsapp_phone', phone).maybeSingle()
    if (convo?.bot_paused_until && new Date(convo.bot_paused_until).getTime() > Date.now()) {
      await db.from('messages').insert({ conversation_id: convo.id, organization_id: organization.id, role: 'user', content: text, ultramsg_id: msgId || null })
      await db.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', convo.id)
      console.log('[whatsapp] bot en pausa para', phone, '— atiende una persona')
      return NextResponse.json({ ok: true })
    }

    // ── Intercept confirmation responses (SI / NO) ────────────────────────────
    const normalized = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const isYes = /^(si|sí|yes|confirmo|confirm)$/i.test(normalized)
    const isNo  = /^(no|cancel|cancelo|no\s+puedo|no\s+voy)$/i.test(normalized)

    if (isYes || isNo) {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)

      // Find customer by phone
      const { data: customer } = await db
        .from('customers')
        .select('id')
        .eq('organization_id', organization.id)
        .or(`phone.eq.${phone},phone.eq.52${phone.slice(-10)},phone.eq.521${phone.slice(-10)}`)
        .maybeSingle()

      if (customer) {
        const { data: pendingAppt } = await db
          .from('appointments')
          .select('id, starts_at, service:services(name), staff:staff(name)')
          .eq('customer_id', customer.id)
          .eq('organization_id', organization.id)
          .eq('confirmation_status', 'pending')
          .gte('starts_at', new Date().toISOString())
          .lte('starts_at', tomorrow.toISOString())
          .order('starts_at', { ascending: true })
          .limit(1)
          .maybeSingle()

        if (pendingAppt) {
          const svc = pendingAppt.service as { name: string } | { name: string }[] | null
          const stf = pendingAppt.staff as { name: string } | { name: string }[] | null
          const svcName = (Array.isArray(svc) ? svc[0]?.name : svc?.name) ?? 'tu servicio'
          const stfName = (Array.isArray(stf) ? stf[0]?.name : stf?.name) ?? ''
          const localTime = new Date(pendingAppt.starts_at).toLocaleString('es-MX', {
            timeZone: organization.timezone, weekday: 'long', day: 'numeric', month: 'long',
            hour: '2-digit', minute: '2-digit',
          })

          // La respuesta sale en el idioma en que escribió el cliente (la palabra YES/NO o su conversación)
          const en = /^(yes|cancel|confirm)$/i.test(normalized) || (await conversationLanguage(db, organization.id, phone)) === 'en'
          let reply: string
          if (isYes) {
            await db.from('appointments')
              .update({ confirmation_status: 'confirmed' })
              .eq('id', pendingAppt.id)
            reply = en ? `✅ Perfect! Your attendance is confirmed. See you soon.` : `✅ ¡Perfecto! Tu asistencia quedó confirmada. Te esperamos.`
          } else {
            // Cancel for real — frees the slot so someone else can book it
            await db.from('appointments')
              .update({
                confirmation_status: 'declined',
                status: 'cancelled',
                cancelled_by: 'customer',
                cancellation_reason: 'Declinó la confirmación por WhatsApp',
              })
              .eq('id', pendingAppt.id)

            await db.from('audit_logs').insert({
              organization_id: organization.id,
              actor_type: 'customer',
              action: 'appointment.cancelled',
              resource_type: 'appointment',
              resource_id: pendingAppt.id,
              metadata: { reason: 'declined_confirmation', phone },
            })

            // Notify owner (non-blocking)
            sendMessage(
              `${organization.whatsapp_number}@c.us`,
              `❌ *Cita cancelada por el cliente*\n👤 ${phone}\n💆 ${svcName}${stfName ? ` con ${stfName}` : ''}\n🕐 ${localTime}\nEl horario quedó libre.`,
              creds
            ).catch(() => {})

            reply = en
              ? `Understood, we've cancelled your ${svcName} appointment on ${localTime}. 😊\n\nWould you like to reschedule? Tell me what day works for you and I'll send you the available times.`
              : `Entendido, cancelamos tu cita de ${svcName} del ${localTime}. 😊\n\n¿Te gustaría reagendar? Dime qué día te acomoda y te paso los horarios disponibles.`
          }

          await sendMessage(from, reply, creds)

          // Save the exchange so the agent has context if the customer follows up
          // (also records ultramsg_id so the dedup check covers this path)
          const { data: conversation } = await db
            .from('conversations')
            .upsert(
              { organization_id: organization.id, whatsapp_phone: phone, status: 'active', last_message_at: new Date().toISOString() },
              { onConflict: 'organization_id,whatsapp_phone' }
            )
            .select('id')
            .single()

          if (conversation) {
            await db.from('messages').insert([
              { conversation_id: conversation.id, organization_id: organization.id, role: 'user', content: text, ultramsg_id: msgId || null },
              { conversation_id: conversation.id, organization_id: organization.id, role: 'assistant', content: reply },
            ])
          }

          return NextResponse.json({ ok: true })
        }
      }
    }

    console.log('[whatsapp] running agent for org:', organization.id)
    let image: { url: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string } | undefined
    if (imageUrl) {
      const img = await fetchImage(imageUrl)
      if (img) image = { url: imageUrl, ...img }
      else text = `${text} (la foto no se pudo abrir: pídele que la mande de nuevo o que escriba lo que necesita)`
    }
    // Prueba gratis: pasado el tope de mensajes del Asistente, el bot calla y se avisa al dueño
    if (await trialBlocksBot({ id: organization.id, name: organization.name, whatsapp_number: organization.whatsapp_number }, creds).catch(() => false)) {
      console.log('[whatsapp] tope de la prueba gratis alcanzado:', organization.id)
      return NextResponse.json({ ok: true })
    }

    const reply = await runAgent({
      organizationId: organization.id,
      customerPhone: phone,
      incomingMessage: text,
      ultramsgId: msgId || undefined,
      image,
    })

    console.log('[whatsapp] agent reply:', reply.slice(0, 200))
    await sendMessage(from, reply, creds)

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[whatsapp] FATAL ERROR:', err)
    return NextResponse.json({ ok: true }) // always 200 to UltraMsg
  }
}
