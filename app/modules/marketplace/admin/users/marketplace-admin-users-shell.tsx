import type { JSX } from 'react'

import { CheckCircle, ChevronLeft, ChevronRight, Clock, Search, ShieldX, XCircle } from 'lucide-react'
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
  page: number
  perPage: number
  statusFilter: string
  search: string
  loaderError: string | null
  actionError: string | null
  actionStatus?: string
  isSubmitting: boolean
}

function buildQs(params: { status?: string; search?: string; page?: number }): string {
  const qs = new URLSearchParams()
  if (params.status) {
    qs.set('status', params.status)
  }
  if (params.search) {
    qs.set('search', params.search)
  }
  if (params.page && params.page > 1) {
    qs.set('page', String(params.page))
  }
  const str = qs.toString()
  return str ? `?${str}` : '?'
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
  page,
  perPage,
  statusFilter,
  search,
  loaderError,
  actionError,
  actionStatus,
  isSubmitting
}: MarketplaceAdminUsersShellProps): JSX.Element {
  const statuses = ['', 'PENDING', 'APPROVED', 'REJECTED', 'REVOKED']
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const rangeStart = total === 0 ? 0 : (currentPage - 1) * perPage + 1
  const rangeEnd = Math.min(currentPage * perPage, total)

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

        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {statuses.map((status) => (
              <Link
                key={status || 'all'}
                to={buildQs({ status, search, page: 1 })}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === status ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {STATUS_LABELS[status] ?? status}
              </Link>
            ))}
          </div>

          <Form method="get" className="flex items-center gap-2">
            {statusFilter && <input type="hidden" name="status" value={statusFilter} />}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                name="search"
                defaultValue={search}
                placeholder="Buscar por nombre o correo…"
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-700 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 sm:w-64"
              />
            </div>
            <button type="submit" className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-700">
              Buscar
            </button>
            {search && (
              <Link
                to={buildQs({ status: statusFilter, page: 1 })}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
              >
                Limpiar
              </Link>
            )}
          </Form>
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

        {total > 0 && (
          <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row">
            <p className="text-xs text-slate-500">
              Mostrando <span className="font-semibold text-slate-700">{rangeStart}</span>–<span className="font-semibold text-slate-700">{rangeEnd}</span> de{' '}
              <span className="font-semibold text-slate-700">{total}</span>
            </p>
            <div className="flex items-center gap-1.5">
              {currentPage > 1 ? (
                <Link
                  to={buildQs({ status: statusFilter, search, page: currentPage - 1 })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg border border-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-300">
                  <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                </span>
              )}
              <span className="px-2 text-xs font-medium text-slate-600">
                Página {currentPage} de {totalPages}
              </span>
              {currentPage < totalPages ? (
                <Link
                  to={buildQs({ status: statusFilter, search, page: currentPage + 1 })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  Siguiente <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg border border-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-300">
                  Siguiente <ChevronRight className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
