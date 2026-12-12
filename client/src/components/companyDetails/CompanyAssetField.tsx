import { useRef, useState } from 'react'
import { Download, Eye, Loader2, Trash2, Upload } from 'lucide-react'
import toast from 'react-hot-toast'
import axiosInstance, { getFriendlyApiErrorMessage } from '../../utils/axios'

export type CompanyAssetPurpose = 'branding' | 'signature' | 'certificate' | 'bank-qr'

type Props = {
  label: string
  value: string
  onChange: (url: string) => void
  canEdit: boolean
  purpose: CompanyAssetPurpose
  /** e.g. image/* or image/*,application/pdf */
  accept?: string
  required?: boolean
}

const inputClass =
  'w-full min-h-[40px] rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-input)] px-3 text-sm text-[color:var(--text-primary)] disabled:opacity-60'
const labelClass = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-[color:var(--text-muted)]'
const btnClass =
  'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[color:var(--border-default)] px-3 text-xs font-semibold text-[color:var(--text-primary)] hover:bg-[color:var(--bg-table-hover)] disabled:opacity-50'

function isProbablyImage(url: string): boolean {
  return /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(url) || url.includes('/image/upload/')
}

async function downloadUrl(url: string, filenameHint: string) {
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) throw new Error('Download failed')
  const blob = await res.blob()
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = filenameHint || 'company-asset'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(objectUrl)
}

export default function CompanyAssetField({
  label,
  value,
  onChange,
  canEdit,
  purpose,
  accept = 'image/jpeg,image/png,image/webp,image/gif,application/pdf',
  required,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [downloading, setDownloading] = useState(false)

  const upload = async (file: File) => {
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('purpose', purpose)
      const res = await axiosInstance.post('/api/company-details/upload', form)
      const url = String(res.data?.url || '')
      if (!url) throw new Error('Upload returned no URL')
      onChange(url)
      toast.success('Uploaded to Cloudinary')
    } catch (err) {
      toast.error(getFriendlyApiErrorMessage(err))
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="block min-w-0 sm:col-span-2">
      <span className={labelClass}>
        {label}
        {required ? <span className="text-[color:var(--accent-red)]"> *</span> : null}
      </span>
      <div className="space-y-2 rounded-xl border border-[color:var(--border-default)] p-3">
        {value && isProbablyImage(value) ? (
          <div className="flex h-24 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--border-default)] bg-[color:var(--bg-surface)]">
            <img src={value} alt={label} className="max-h-full max-w-full object-contain" />
          </div>
        ) : null}
        <input
          className={inputClass}
          disabled={!canEdit}
          value={value}
          placeholder="Upload a file or paste a URL"
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <>
              <input
                ref={inputRef}
                type="file"
                className="hidden"
                accept={accept}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void upload(file)
                }}
              />
              <button
                type="button"
                className={btnClass}
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </>
          ) : null}
          {value ? (
            <>
              <a
                href={value}
                target="_blank"
                rel="noopener noreferrer"
                className={btnClass}
              >
                <Eye className="h-3.5 w-3.5" /> View
              </a>
              <button
                type="button"
                className={btnClass}
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true)
                  try {
                    const hint = value.split('/').pop()?.split('?')[0] || 'company-asset'
                    await downloadUrl(value, hint)
                  } catch {
                    // CORS may block Cloudinary fetch — open in new tab as fallback
                    window.open(value, '_blank', 'noopener,noreferrer')
                  } finally {
                    setDownloading(false)
                  }
                }}
              >
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Download
              </button>
              {canEdit ? (
                <button
                  type="button"
                  className={`${btnClass} border-[color:var(--accent-red-border)] text-[color:var(--accent-red)]`}
                  onClick={() => onChange('')}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
