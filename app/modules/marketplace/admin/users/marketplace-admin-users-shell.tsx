import type { JSX } from 'react'

import { CheckCircle, Clock, ShieldX, XCircle } from 'lucide-react'
import { Form, Link } from 'react-router'

interface AccessRequestItem {
  id: string
  status: string
  user_name: string | null
  user_email: string
  created_at: string | Date
  updated_at: string | Date
}

interface MarketplaceAdminUsersShellProps {
  requests: AccessRequestItem[]
  total: number
  statusFilter: string
  loaderError: string | null
  actionError: string | null
  actionStatus?: string
  isSubmitting: boolean
}

const STATUS_BADGE: Record<string, { label: string; icon: typeof Clock; color: string }> = {
  PENDING: { label: 'Pendiente', icon: Clock, color: 'text-amber-700 bg-amber-50 border-amber-200' },
  APPROVED: { label: 'Aprobado', icon: CheckCircle, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  REJECTED: { label: 'Rechazado', icon: XCircle, color: 'text-red-700 bg-red-50 border-red-200' },
  REVOKED: { label: 'Revocado', icon: ShieldX, color: 'text-orange-700 bg-orange-50 border-orange-200' }
}

const STATUS_LABELS: Record<string, string> = {
  '': 'Todos',
  PENDING: 'Pendientes',
  APPROVED: 'Aprobados',
  REJECTED: 'Rechazados',
  REVOKED: 'Revocados'
}

const fmtDate = (value: string | Date): string => {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })
}

function RowActions({ req, isSubmitting }: { req: AccessRequestItem; isSubmitting: boolean }): JSX.Element {
  const hidden = (
    <>
      <input type="hidden" name="request_id" value={req.id} />
      <input type="hidden" name="expected_updated_at" value={new Date(req.updated_at).toISOString()} />
    </>
  )

  const btn = (intent: string, label: string, cls: string): JSX.Element => (
    <Form method="post">
      <input type="hidden" name="intent" value={intent} />
      {hidden}
      <button type="submit" disabled={isSubmitting} className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${cls}`}>
        {label}
      </button>
    </Form>
  )

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {req.status === 'PENDING' && (
        <>
          {btn('approve', 'Aprobar', 'bg-emerald-600 text-white hover:bg-emerald-700')}
          {btn('reject', 'Rechazar', 'border border-red-200 text-red-700 hover:bg-red-50')}
        </>
      )}
      {req.status === 'APPROVED' && btn('revoke', 'Revocar', 'border border-orange-200 text-orange-700 hover:bg-orange-50')}
      {(req.status === 'REJECTED' || req.status === 'REVOKED') && btn('approve', 'Volver a aprobar', 'bg-emerald-600 text-white hover:bg-emerald-700')}
    </div>
  )
}

export function MarketplaceAdminUsersShell({
  requests,
  total,
  statusFilter,
  loaderError,
  actionError,
  actionStatus,
  isSubmitting
}: MarketplaceAdminUsersShellProps): JSX.Element {
  const statuses = ['', 'PENDING', 'APPROVED', 'REJECTED', 'REVOKED']

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-bold text-slate-900">Solicitudes de acceso</h1>
            <p className="mt-1 text-sm text-slate-600">Revisa, aprueba, vuelve a aprobar, rechaza o revoca permisos de acceso al marketplace.</p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-600">
            {total} registros
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {statuses.map((status) => (
            <Link
              key={status || 'all'}
              to={status ? `?status=${status}` : '?'}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === status ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {STATUS_LABELS[status] ?? status}
            </Link>
          ))}
        </div>
      </section>

      {loaderError && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loaderError}</div>}

      {actionError && (
        <div
          className={`rounded-xl border p-4 text-sm ${actionStatus === 'conflict' ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-red-200 bg-red-50 text-red-700'}`}
        >
          {actionError}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Cliente</th>
                <th className="px-3 py-2 font-semibold">Solicitado</th>
                <th className="px-3 py-2 font-semibold">Estado</th>
                <th className="px-3 py-2 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-10 text-center text-sm text-slate-500">
                    No hay solicitudes para mostrar.
                  </td>
                </tr>
              ) : (
                requests.map((req) => {
                  const badge = STATUS_BADGE[req.status] ?? STATUS_BADGE.PENDING
                  const BadgeIcon = badge.icon
                  return (
                    <tr key={req.id} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">{req.user_name ?? req.user_email}</div>
                        <div className="text-xs text-slate-500">{req.user_email}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{fmtDate(req.created_at)}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${badge.color}`}>
                          <BadgeIcon className="h-3.5 w-3.5" />
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <RowActions req={req} isSubmitting={isSubmitting} />
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
