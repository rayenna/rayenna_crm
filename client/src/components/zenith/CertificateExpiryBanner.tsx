import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import axiosInstance from '../../utils/axios'
import { useAuth } from '../../contexts/AuthContext'
import { ROUTE_ROLES } from '../../constants/routeRoles'

type Alert = {
  id: string
  name: string
  expiryDate: string
  daysLeft: number
  bucket: 30 | 60 | 90
}

export default function CertificateExpiryBanner() {
  const { hasRole } = useAuth()
  const canView = hasRole([...ROUTE_ROLES.companyDetails])

  const { data: alerts } = useQuery({
    queryKey: ['company-certificate-alerts'],
    queryFn: async () => {
      const res = await axiosInstance.get('/api/company-details/certificate-alerts')
      return res.data as Alert[]
    },
    enabled: canView,
    staleTime: 5 * 60 * 1000,
  })

  if (!canView || !alerts?.length) return null

  const urgent = alerts.filter((a) => a.bucket === 30)
  const label =
    urgent.length > 0
      ? `${urgent.length} company certificate${urgent.length === 1 ? '' : 's'} expiring within 30 days`
      : `${alerts.length} company certificate${alerts.length === 1 ? '' : 's'} expiring within 90 days`

  return (
    <div className="mx-auto w-full max-w-[1400px] px-3 sm:px-5">
      <Link
        to="/settings/company"
        className="mb-3 flex items-start gap-2 rounded-xl border border-[color:var(--accent-gold-border)] bg-[color:var(--accent-gold-muted)] px-3 py-2.5 text-sm text-[color:var(--text-primary)] hover:opacity-95"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--accent-gold)]" aria-hidden />
        <span className="min-w-0">
          <span className="font-semibold">{label}</span>
          <span className="mt-0.5 block text-xs text-[color:var(--text-secondary)]">
            {alerts
              .slice(0, 3)
              .map((a) => `${a.name} (${a.daysLeft}d)`)
              .join(' · ')}
            {alerts.length > 3 ? ` · +${alerts.length - 3} more` : ''} — open Company Details
          </span>
        </span>
      </Link>
    </div>
  )
}
