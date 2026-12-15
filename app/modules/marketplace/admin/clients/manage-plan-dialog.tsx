import { type JSX, useEffect, useMemo, useState } from 'react'

import { CalendarClock } from 'lucide-react'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@ui/dialog'

import { computeRenewal, parsePlanEndDate, PLAN_DURATION_MONTHS, type PlanDurationMonths } from '@lib/helpers/_marketplace-subscription.helper'

import type { CONFIG_LIST_MARKETPLACE_CLIENTS } from '@types'

type ClientRow = CONFIG_LIST_MARKETPLACE_CLIENTS.ClientRow

type ActionResult = { error: boolean; message?: string }

type PlanMode = PlanDurationMonths | 'custom'

const fmtLong = (value: Date | string | null): string => {
  if (value === null) {
    return '—'
  }
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Bogota' })
}

const toDateInputValue = (date: Date): string => {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const MONTH_LABEL: Record<PlanDurationMonths, string> = { 1: '1 mes', 3: '3 meses', 6: '6 meses', 12: '12 meses' }

export function ManagePlanDialog({ client }: { client: ClientRow }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<PlanMode>(6)
  const [customDate, setCustomDate] = useState('')
  const [confirmEnd, setConfirmEnd] = useState(false)
  const fetcher = useFetcher<ActionResult>()
  const isBusy = fetcher.state !== 'idle'
  const submittedIntent = fetcher.formData?.get('intent')

  const sub = client.subscription
  const isActive = sub !== null && new Date(sub.expires_at).getTime() > Date.now()
  const expectedUpdatedAt = sub ? new Date(sub.updated_at).toISOString() : ''

  // Cierra el diálogo y notifica cuando la acción termina bien; el loader se revalida solo.
  useEffect(() => {
    if (fetcher.state !== 'idle' || !fetcher.data) {
      return
    }
    if (fetcher.data.error) {
      toast.error(fetcher.data.message ?? 'No se pudo completar la acción.')
      return
    }
    toast.success(fetcher.data.message ?? 'Plan actualizado.')
    setOpen(false)
  }, [fetcher.state, fetcher.data])

  useEffect(() => {
    if (!open) {
      setConfirmEnd(false)
      setMode(6)
      setCustomDate('')
    }
  }, [open])

  const preview = useMemo(() => {
    const now = new Date()
    const current = sub ? { starts_at: new Date(sub.starts_at), expires_at: new Date(sub.expires_at) } : null
    if (mode === 'custom') {
      const custom = parsePlanEndDate(customDate)
      return custom ? computeRenewal({ now, current, custom_expires_at: custom }) : null
    }
    return computeRenewal({ now, current, months: mode })
  }, [mode, customDate, sub])

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
        >
          <CalendarClock className="h-3.5 w-3.5" />
          Plan
        </button>
      </DialogTrigger>

      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Plan de {client.name ?? client.email}</DialogTitle>
          <DialogDescription>
            {sub === null
              ? 'El cliente todavía no tiene un plan registrado.'
              : isActive
                ? `Plan activo hasta el ${fmtLong(sub.expires_at)}.`
                : `El plan venció el ${fmtLong(sub.expires_at)}.`}
          </DialogDescription>
        </DialogHeader>

        <fetcher.Form method="post" className="space-y-4">
          <input type="hidden" name="intent" value="renew" />
          <input type="hidden" name="user_id" value={client.user_id} />
          <input type="hidden" name="expected_updated_at" value={expectedUpdatedAt} />
          <input type="hidden" name="plan_mode" value={mode === 'custom' ? 'custom' : 'months'} />
          {mode !== 'custom' && <input type="hidden" name="months" value={mode} />}

          <fieldset>
            <legend className="text-sm font-semibold text-slate-900">Renovar plan</legend>
            <p className="mt-0.5 text-xs text-slate-500">{isActive ? 'La duración se suma al vencimiento actual.' : 'La nueva vigencia empieza hoy.'}</p>
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {PLAN_DURATION_MONTHS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={
                    mode === m
                      ? 'rounded-lg bg-slate-900 px-2 py-1.5 text-xs font-semibold text-white'
                      : 'rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50'
                  }
                >
                  {MONTH_LABEL[m]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setMode('custom')}
                aria-pressed={mode === 'custom'}
                className={
                  mode === 'custom'
                    ? 'rounded-lg bg-slate-900 px-2 py-1.5 text-xs font-semibold text-white'
                    : 'rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50'
                }
              >
                Fecha
              </button>
            </div>

            {mode === 'custom' && (
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Vence el
                <input
                  type="date"
                  name="custom_expires_at"
                  required
                  min={toDateInputValue(tomorrow)}
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
                />
              </label>
            )}
          </fieldset>

          <label className="block text-xs font-medium text-slate-600">
            Motivo (opcional)
            <textarea
              name="reason"
              rows={2}
              maxLength={500}
              placeholder="Ej. pago recibido, cortesía, ajuste comercial"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </label>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            Nuevo vencimiento: <span className="font-semibold text-slate-900">{preview ? fmtLong(preview.expires_at) : '—'}</span>
          </div>

          <button
            type="submit"
            disabled={isBusy || preview === null}
            className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
          >
            {isBusy && submittedIntent === 'renew' ? 'Renovando…' : 'Renovar plan'}
          </button>
        </fetcher.Form>

        {isActive && (
          <div className="border-t border-slate-200 pt-4">
            <p className="text-sm font-semibold text-slate-900">Retirar plan</p>
            <p className="mt-0.5 text-xs text-slate-500">
              La vigencia vence hoy y el cliente pierde el acceso a apps y subapps. Sigue aprobado, así que puedes renovarlo después. Para bloquearlo del todo
              usa «Revocar».
            </p>
            {confirmEnd ? (
              <fetcher.Form method="post" className="mt-3 flex gap-2">
                <input type="hidden" name="intent" value="end_plan" />
                <input type="hidden" name="user_id" value={client.user_id} />
                <input type="hidden" name="expected_updated_at" value={expectedUpdatedAt} />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                >
                  {isBusy && submittedIntent === 'end_plan' ? 'Finalizando…' : 'Sí, finalizar hoy'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEnd(false)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
              </fetcher.Form>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEnd(true)}
                className="mt-3 w-full rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50"
              >
                Finalizar vigencia
              </button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
