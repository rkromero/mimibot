import { Bot, Check, CheckCheck, Clock, AlertCircle, Reply } from 'lucide-react'
import { cn, relativeTime } from '@/lib/utils'
import Avatar from '@/components/shared/Avatar'
import { tildeDe } from '@/lib/whatsapp/estado-mensaje'
import { emitirCitar, sePuedeCitar } from '@/lib/inbox/cita'
import { CitaEnMensaje } from './Cita'
import type { MessageWithAttachments } from '@/types/db'

type Props = {
  message: MessageWithAttachments
  /** Mensaje al que responde; null si cita uno que no está en el sistema */
  citado?: MessageWithAttachments | null
  /** Lleva la lista hasta el mensaje citado */
  onIrACitado?: (messageId: string) => void
}

export default function MessageBubble({ message, citado = null, onIrACitado }: Props) {
  const isOutbound = message.direction === 'outbound'
  const esBot = isOutbound && message.senderType === 'bot'
  const isInternal = message.contentType === 'internal_note'

  if (isInternal) {
    return (
      <div className="flex justify-center">
        <div className="max-w-xs px-3 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
          <p className="text-xs text-amber-800 dark:text-amber-300">{message.body}</p>
          <p className="text-xs text-amber-600/70 dark:text-amber-500/70 mt-0.5">
            {relativeTime(message.sentAt)}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      data-message-id={message.id}
      className={cn(
        'group flex items-end gap-2 rounded-lg transition-colors duration-500',
        isOutbound ? 'flex-row-reverse' : 'flex-row',
      )}
    >
      {/* Avatar del agente/bot si es outbound */}
      {isOutbound && message.sender && (
        <Avatar
          name={message.sender.name ?? 'Bot'}
          color={message.sender.avatarColor}
          size="sm"
        />
      )}

      <div
        className={cn(
          'max-w-[70%] flex flex-col gap-0.5',
          isOutbound ? 'items-end' : 'items-start',
        )}
      >
        {/* Etiqueta bot/agente */}
        {esBot && (
          <span className="inline-flex items-center gap-1 px-1 text-xs font-medium text-sky-700 dark:text-sky-300"><Bot size={12} />Bot</span>
        )}

        <div
          className={cn(
            'px-3 py-2 rounded-lg text-sm leading-relaxed',
            // Un color por cada uno que habla; el rojo queda para botones y alertas
            !isOutbound
              ? 'bg-zinc-100 dark:bg-zinc-800 text-foreground rounded-bl-sm'
              : esBot
                ? 'bg-sky-100 text-sky-950 dark:bg-sky-900/50 dark:text-sky-50 rounded-br-sm'
                : 'bg-emerald-100 text-emerald-950 dark:bg-emerald-900/50 dark:text-emerald-50 rounded-br-sm',
          )}
        >
          {message.waContextId && (
            <CitaEnMensaje
              citado={citado}
              onIr={() => citado && onIrACitado?.(citado.id)}
            />
          )}
          {message.contentType === 'text' || message.contentType === 'internal_note' ? (
            <p className="whitespace-pre-wrap break-words">{message.body}</p>
          ) : message.contentType === 'template' && message.body ? (
            <>
              {/* Plantilla aprobada de Meta: el cuerpo guardado ya tiene las variables resueltas */}
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <p className="text-[11.5px] uppercase tracking-wide opacity-70 mt-1">
                {message.envioMasivo ? `Envío masivo · ${message.envioMasivo.nombre}` : 'Plantilla'}
              </p>
            </>
          ) : message.body ? (
            <>
              {/* Media con texto: p. ej. transcripción automática de una nota de voz */}
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              {message.contentType === 'audio' && (
                <p className="text-[11.5px] uppercase tracking-wide opacity-70 mt-1">Transcripción automática</p>
              )}
            </>
          ) : message.attachments.length === 0 ? (
            <p className="text-xs italic opacity-80">
              [{contentTypeLabel(message.contentType)}]
            </p>
          ) : null}

          {message.attachments.length > 0 && (
            <div className="mt-1.5 space-y-1">
              {message.attachments.map((att) => (
                <AttachmentThumb key={att.id} mimeType={att.mimeType} r2Key={att.r2Key} />
              ))}
            </div>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground px-1">
          {relativeTime(message.sentAt)}
          {isOutbound && <span title={tildeDe(message).label}><Tildes message={message} /></span>}
        </span>
      </div>

      {/* En la compu aparece al pasar el mouse; en el celular está siempre */}
      {sePuedeCitar(message) && (
        <button
          type="button"
          onClick={() => emitirCitar(message)}
          className="self-center shrink-0 p-1.5 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
          title="Responder citando"
          aria-label="Responder citando este mensaje"
        >
          <Reply size={16} />
        </button>
      )}
    </div>
  )
}

/** Tildes de WhatsApp: reloj (pendiente), ✓ enviado, ✓✓ entregado, ✓✓ azul leído, ! fallido. */
function Tildes({ message }: { message: MessageWithAttachments }) {
  const t = tildeDe(message)
  const common = 'shrink-0'
  if (t.fallo) return <AlertCircle size={13} className={cn(common, 'text-destructive')} aria-label={t.label} />
  if (t.cantidad === 0) return <Clock size={12} className={cn(common, 'opacity-70')} aria-label={t.label} />
  if (t.cantidad === 1) return <Check size={13} className={common} aria-label={t.label} />
  return (
    <CheckCheck
      size={13}
      className={cn(common, t.leido ? 'text-sky-500 dark:text-sky-400' : '')}
      aria-label={t.label}
    />
  )
}

function contentTypeLabel(type: string): string {
  const map: Record<string, string> = {
    image: 'imagen',
    audio: 'audio',
    video: 'video',
    document: 'documento',
    template: 'plantilla',
  }
  return map[type] ?? type
}

function AttachmentThumb({ mimeType, r2Key }: { mimeType: string; r2Key: string }) {
  const src = `/api/attachments/url?key=${encodeURIComponent(r2Key)}`

  if (mimeType.startsWith('image/')) {
    return (
      <img
        src={src}
        alt="adjunto"
        className="max-w-[200px] rounded-md"
        loading="lazy"
      />
    )
  }

  if (mimeType.startsWith('audio/')) {
    return (
      // eslint-disable-next-line jsx-a11y/media-has-caption
      <audio controls preload="metadata" src={src} className="max-w-[240px]" />
    )
  }

  if (mimeType.startsWith('video/')) {
    return (
      // eslint-disable-next-line jsx-a11y/media-has-caption
      <video controls preload="metadata" className="max-w-[240px] rounded-md">
        <source src={src} type={mimeType} />
      </video>
    )
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="text-xs underline opacity-80"
    >
      Ver archivo
    </a>
  )
}
