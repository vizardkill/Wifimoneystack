import type { JSX } from 'react'

import { BadgeCheck, CheckCircle, Clock, Search, ShieldX, UserRound, XCircle } from 'lucide-react'
import { Form, Link } from 'react-router'

import type { CONFIG_LIST_MARKETPLACE_CLIENTS } from '@types'

import { ManagePlanDialog } from './manage-plan-dialog'

type ClientRow = CONFIG_LIST_MARKETPLACE_CLIENTS.ClientRow
type Summary = CONFIG_LIST_MARKETPLACE_CLIENTS.Summary

interface MarketplaceAdminClientsShellProps {
  clients: ClientRow[]
  summary: Summary | null
  total: number
  page: number
  perPage: number
  statusFilter: string
  search: string
  loaderError: string | null
  actionError: string | null
  actionSuccess: string | null
  isSubmitting: boolean
}

const ACCESS_BADGE: Record<string, { label: string; icon: typeof Clock; color: string }> = {
  PENDING: { label: 'Pendiente', icon: Clock, color: 'text-amber-700 bg-amber-50 border-amber-200' },
  APPROVED: { label: 'Aprobado', icon: CheckCircle, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  REJECTED: { label: 'Rechazado', icon: XCircle, color: 'text-red-700 bg-red-50 border-red-200' },
  REVOKED: { label: 'Revocado', icon: ShieldX, color: 'text-orange-700 bg-orange-50 border-orange-200' },
  NONE: { label: 'Sin solicitud', icon: UserRound, color: 'text-slate-500 bg-slate-50 border-slate-200' }
}

const FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'PENDING', label: 'Pendientes' },
  { value: 'APPROVED', label: 'Aprobados' },
  { value: 'REJECTED', label: 'Rechazados' },
  { value: 'REVOKED', label: 'Revocados' },
  { value: 'NONE', label: 'Sin solicitud' }
]

const fmtDate = (value: Date | string | null): string => {
  if (value === null) {
    return '—'
  }
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })
}

function SubscriptionCell({ subscription }: { subscription: ClientRow['subscription'] }): JSX.Element {
  if (!subscription) {
    return <span className="text-xs text-slate-400">—</span>
  }
  const expired = subscription.status === 'EXPIRED' || new Date(subscription.expires_at).getTime() < Date.now()
  return expired ? (
    <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
      Vencida {fmtDate(subscription.expires_at)}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
      Activa hasta {fmtDate(subscription.expires_at)}
    </span>
  )
}

function ActionButtons({ client, isSubmitting }: { client: ClientRow; isSubmitting: boolean }): JSX.Element {
  const req = client.access_request
  if (!req) {
    return <span className="text-xs text-slate-400">Sin solicitud</span>
  }

  const expected = new Date(req.updated_at).toISOString()
  const hidden = (
    <>
      <input type="hidden" name="request_id" value={req.id} />
      <input type="hidden" name="expected_updated_at" value={expected} />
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
      {req.status === 'APPROVED' && (
        <>
          <ManagePlanDialog client={client} />
          {btn('revoke', 'Revocar', 'border border-orange-200 text-orange-700 hover:bg-orange-50')}
        </>
      )}
      {(req.status === 'REJECTED' || req.status === 'REVOKED') && btn('approve', 'Reaprobar', 'bg-emerald-600 text-white hover:bg-emerald-700')}
    </div>
  )
}

function Kpi({ label, value, tone = 'slate' }: { label: string; value: number; tone?: string }): JSX.Element {
  const tones: Record<string, string> = {
    slate: 'text-slate-900',
    amber: 'text-amber-600',
    emerald: 'text-emerald-600',
    red: 'text-red-600'
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-0.5 text-2xl font-bold ${tones[tone] ?? tones.slate}`}>{value}</p>
    </div>
  )
}

export function MarketplaceAdminClientsShell({
  clients,
  summary,
  total,
  page,
  perPage,
  statusFilter,
  search,
  loaderError,
  actionError,
  actionSuccess,
  isSubmitting
}: MarketplaceAdminClientsShellProps): JSX.Element {
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const buildPageUrl = (p: number): string => {
    const sp = new URLSearchParams()
    if (statusFilter) {
      sp.set('status', statusFilter)
    }
    if (search) {
      sp.set('q', search)
    }
    sp.set('page', String(p))
    return `?${sp.toString()}`
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-bold text-slate-900">Clientes</h1>
          <p className="text-sm text-slate-600">
            Vista total de clientes con su estado de acceso y vigencia. Gestiona aprobaciones, renovaciones y retiro de planes desde aquí.
          </p>
        </div>

        {summary && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Kpi label="Total clientes" value={summary.total_clients} />
            <Kpi label="Pendientes" value={summary.pending} tone="amber" />
            <Kpi label="Aprobados" value={summary.approved} tone="emerald" />
            <Kpi label="Rechazados" value={summary.rejected} tone="red" />
            <Kpi label="Revocados" value={summary.revoked} tone="red" />
            <Kpi label="Vigencia activa" value={summary.active_subscriptions} tone="emerald" />
          </div>
        )}
      </section>

      {loaderError && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loaderError}</div>}
      {actionError && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{actionError}</div>}
      {actionSuccess && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{actionSuccess}</div>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const active = statusFilter === f.value
              const sp = new URLSearchParams()
              if (f.value) {
                sp.set('status', f.value)
              }
              if (search) {
                sp.set('q', search)
              }
              return (
                <Link
                  key={f.value || 'all'}
                  to={sp.toString() ? `?${sp.toString()}` : '?'}
                  className={
                    active
                      ? 'rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white'
                      : 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50'
                  }
                >
                  {f.label}
                </Link>
              )
            })}
          </div>

          <Form method="get" className="flex items-center gap-2">
            {statusFilter && <input type="hidden" name="status" value={statusFilter} />}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                name="q"
                defaultValue={search}
                placeholder="Buscar por nombre o email"
                className="w-64 rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
              />
            </div>
            <button type="submit" className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:opacity-90">
              Buscar
            </button>
          </Form>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[840px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Cliente</th>
                <th className="px-3 py-2 font-semibold">Empresa</th>
                <th className="px-3 py-2 font-semibold">Registro</th>
                <th className="px-3 py-2 font-semibold">Estado acceso</th>
                <th className="px-3 py-2 font-semibold">Vigencia</th>
                <th className="px-3 py-2 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-sm text-slate-500">
                    No hay clientes para este filtro.
                  </td>
                </tr>
              ) : (
                clients.map((c) => {
                  const status = c.access_request?.status ?? 'NONE'
                  const badge = ACCESS_BADGE[status] ?? ACCESS_BADGE.NONE
                  const BadgeIcon = badge.icon
                  return (
                    <tr key={c.user_id} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          {c.name ?? '—'}
                          {c.email_verified && <BadgeCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Email verificado" />}
                        </div>
                        <div className="text-xs text-slate-500">{c.email}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-slate-700">{c.access_request?.company_name ?? '—'}</div>
                        {c.access_request?.business_type && <div className="text-xs text-slate-400">{c.access_request.business_type}</div>}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{fmtDate(c.created_at)}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${badge.color}`}>
                          <BadgeIcon className="h-3.5 w-3.5" />
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <SubscriptionCell subscription={c.subscription} />
                      </td>
                      <td className="px-3 py-3">
                        <ActionButtons client={c} isSubmitting={isSubmitting} />
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {total} cliente{total === 1 ? '' : 's'} · página {page} de {totalPages}
          </span>
          <div className="flex gap-2">
            <Link
              to={buildPageUrl(Math.max(1, page - 1))}
              aria-disabled={page <= 1}
              className={
                page <= 1
                  ? 'pointer-events-none rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-300'
                  : 'rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50'
              }
            >
              Anterior
            </Link>
            <Link
              to={buildPageUrl(Math.min(totalPages, page + 1))}
              aria-disabled={page >= totalPages}
              className={
                page >= totalPages
                  ? 'pointer-events-none rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-300'
                  : 'rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50'
              }
            >
              Siguiente
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
