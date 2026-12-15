/**
 * Reglas de vigencia (planes) del marketplace.
 * Centraliza duración por defecto, duraciones permitidas y cálculo de vencimientos
 * para que aprobación, renovación y snapshot usen la misma aritmética de fechas.
 */

export const DEFAULT_PLAN_MONTHS = 6

export const PLAN_DURATION_MONTHS = [1, 3, 6, 12] as const
export type PlanDurationMonths = (typeof PLAN_DURATION_MONTHS)[number]

/** Offset fijo de Colombia (sin horario de verano). */
const APP_UTC_OFFSET = '-05:00'

export function isPlanDurationMonths(value: number): value is PlanDurationMonths {
  return (PLAN_DURATION_MONTHS as readonly number[]).includes(value)
}

/**
 * Suma meses respetando el calendario: si el día no existe en el mes destino
 * (ej. 31 → febrero) se ajusta al último día de ese mes.
 */
export function addMonthsPreservingCalendar(baseDate: Date, months: number): Date {
  const result = new Date(baseDate)
  const originalDay = result.getDate()

  result.setMonth(result.getMonth() + months)
  if (result.getDate() < originalDay) {
    result.setDate(0)
  }

  return result
}

/**
 * Convierte una fecha `YYYY-MM-DD` (input type=date) al final de ese día en hora de Colombia.
 * Retorna null si el formato no es válido.
 */
export function parsePlanEndDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }
  const date = new Date(`${value}T23:59:59.999${APP_UTC_OFFSET}`)
  return Number.isNaN(date.getTime()) ? null : date
}

export type RenewalComputation = {
  starts_at: Date
  expires_at: Date
  /** true si la extensión se sumó a una vigencia todavía activa. */
  extended_from_current: boolean
}

/**
 * Calcula la nueva vigencia de un plan renovado.
 *  - Vigencia activa  → la duración se suma al vencimiento actual (no se pierden días); starts_at se conserva.
 *  - Vencida o sin plan → la duración cuenta desde `now`; starts_at = now.
 *  - Fecha personalizada → expires_at = fecha indicada; starts_at igual que arriba.
 */
export function computeRenewal(params: {
  now: Date
  current: { starts_at: Date; expires_at: Date } | null
  months?: PlanDurationMonths
  custom_expires_at?: Date
}): RenewalComputation {
  const { now, current } = params
  const isActive = current !== null && current.expires_at.getTime() > now.getTime()
  const startsAt = isActive ? current.starts_at : now
  const base = isActive ? current.expires_at : now

  if (params.custom_expires_at) {
    return { starts_at: startsAt, expires_at: params.custom_expires_at, extended_from_current: false }
  }

  return {
    starts_at: startsAt,
    expires_at: addMonthsPreservingCalendar(base, params.months ?? DEFAULT_PLAN_MONTHS),
    extended_from_current: isActive
  }
}
