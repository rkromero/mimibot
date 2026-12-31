export const runtime = 'nodejs'

import { randomUUID } from 'crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { ValidationError } from '@/lib/errors'
import { comoAdmin } from '@/lib/mails/api'
import { r2Client, R2_BUCKET } from '@/lib/r2/client'
import { adaptarImagenParaMeta } from '@/lib/whatsapp/imagen-meta'

const MAX_BYTES = 5 * 1024 * 1024

/** Sube una imagen para usar en un mail. Queda en JPG o PNG: es lo que abren todos los correos. */
export const POST = (req: Request) => comoAdmin(async () => {
  const file = (await req.formData()).get('file')
  if (!(file instanceof File)) throw new ValidationError('Falta el archivo')
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new ValidationError('Solo se aceptan imágenes JPG, PNG o WebP')
  if (file.size === 0 || file.size > MAX_BYTES) throw new ValidationError('La imagen no puede superar los 5 MB')
  const { buffer, mimeType } = await adaptarImagenParaMeta({ buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type, filename: file.name })
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') throw new ValidationError('No se pudo leer la imagen')
  const nombre = `${randomUUID()}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
  await r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: `mails/${nombre}`, Body: buffer, ContentType: mimeType }))
  return { src: `/api/mails/imagen/${nombre}` }
})
