import { AccessRequestDB } from '@/core/marketplace/db/access-request.db'
import { MarketplaceSubscriptionDB } from '@/core/marketplace/db/marketplace-subscription.db'

import { trackError } from '@lib/functions/_track_error.function'
import { buildSubscriptionAuditMeta, writeMarketplaceAuditEvent } from '@lib/helpers/_marketplace-audit.helper'
import { computeRenewal, isPlanDurationMonths, type PlanDurationMonths, type RenewalComputation } from '@lib/helpers/_marketplace-subscription.helper'

import { CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION } from '@types'

type RequestStatus = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus
type RequestResponse = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestResponse
type Payload = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.Payload

/** Límite superior para fechas personalizadas: evita vigencias "infinitas" por error de tipeo. */
const MAX_CUSTOM_YEARS_AHEAD = 5

/**
 * Renueva (o asigna) la vigencia de un cliente aprobado.
 * Si el plan sigue activo, la duración se suma al vencimiento actual; si venció, cuenta desde hoy.
 */
export class CLS_RenewMarketplaceSubscription {
  private _payload!: Payload
  private _statusRequest: RequestStatus = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Pending
  private _requestResponse: RequestResponse | null = null

  private _now = new Date()
  private _months: PlanDurationMonths | undefined
  private _subscription: Awaited<ReturnType<typeof MarketplaceSubscriptionDB.findByUserId>> = null
  private _renewal: RenewalComputation | null = null

  constructor(payload: Payload) {
    this._payload = payload
  }

  public async main(): Promise<RequestResponse> {
    const steps = [this._validateInput, this._fetchState, this._applyRenewal, this._writeAudit, this._buildSuccess]

    for (const step of steps) {
      if (this._statusRequest === CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Pending) {
        await step.call(this)
      }
    }

    if (this._requestResponse === null) {
      this._statusRequest = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error
      this._requestResponse = { error: true, message: 'No se pudo renovar el plan.' }
    }

    return this._requestResponse
  }

  private _fail(status: RequestStatus, message: string): void {
    this._statusRequest = status
    this._requestResponse = { error: true, message, status }
  }

  private async _validateInput(): Promise<void> {
    const { months, custom_expires_at } = this._payload
    const hasMonths = months !== undefined
    const hasCustom = custom_expires_at !== undefined

    if (hasMonths === hasCustom) {
      this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.InvalidInput, 'Elige una duración o una fecha de vencimiento.')
      return
    }

    if (hasMonths) {
      if (!isPlanDurationMonths(months)) {
        this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.InvalidInput, 'Duración no permitida. Usa 1, 3, 6 o 12 meses.')
        return
      }
      this._months = months
      return
    }

    const custom = custom_expires_at!
    const maxDate = new Date(this._now)
    maxDate.setFullYear(maxDate.getFullYear() + MAX_CUSTOM_YEARS_AHEAD)

    if (Number.isNaN(custom.getTime()) || custom.getTime() <= this._now.getTime()) {
      this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.InvalidInput, 'La fecha de vencimiento debe ser posterior a hoy.')
      return
    }
    if (custom.getTime() > maxDate.getTime()) {
      this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.InvalidInput, `La fecha no puede superar ${MAX_CUSTOM_YEARS_AHEAD} años.`)
    }
  }

  private async _fetchState(): Promise<void> {
    try {
      const accessRequest = await AccessRequestDB.findByUserId(this._payload.user_id)
      if (!accessRequest) {
        this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.NotFound, 'El cliente no tiene solicitud de acceso.')
        return
      }
      if (accessRequest.status !== 'APPROVED') {
        this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.NotApproved, 'Aprueba el acceso del cliente antes de renovar su plan.')
        return
      }

      this._subscription = await MarketplaceSubscriptionDB.findByUserId(this._payload.user_id)
    } catch (err) {
      this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error, 'Error consultando la vigencia del cliente.')
      trackError({ error: err as Error, method: 'CLS_RenewMarketplaceSubscription._fetchState', controller: 'marketplace' })
    }
  }

  private async _applyRenewal(): Promise<void> {
    this._renewal = computeRenewal({
      now: this._now,
      current: this._subscription ? { starts_at: this._subscription.starts_at, expires_at: this._subscription.expires_at } : null,
      months: this._months,
      custom_expires_at: this._payload.custom_expires_at
    })

    try {
      if (!this._subscription) {
        await MarketplaceSubscriptionDB.resetPeriod({
          user_id: this._payload.user_id,
          starts_at: this._renewal.starts_at,
          expires_at: this._renewal.expires_at,
          actor_user_id: this._payload.actor_user_id
        })
        return
      }

      const result = await MarketplaceSubscriptionDB.updatePeriodIfCurrent({
        user_id: this._payload.user_id,
        status: 'ACTIVE',
        starts_at: this._renewal.starts_at,
        expires_at: this._renewal.expires_at,
        actor_user_id: this._payload.actor_user_id,
        expected_updated_at: this._payload.expected_updated_at,
        mark_renewed: true
      })

      if (!result.updated) {
        this._fail(
          CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Conflict,
          'La vigencia cambió mientras la editabas. Recarga la lista e inténtalo de nuevo.'
        )
      }
    } catch (err) {
      this._fail(CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error, 'Error guardando la nueva vigencia.')
      trackError({ error: err as Error, method: 'CLS_RenewMarketplaceSubscription._applyRenewal', controller: 'marketplace' })
    }
  }

  private async _writeAudit(): Promise<void> {
    const renewal = this._renewal!
    await writeMarketplaceAuditEvent({
      actor_user_id: this._payload.actor_user_id,
      target_user_id: this._payload.user_id,
      action: 'SUBSCRIPTION_RENEWED',
      reason: this._payload.reason,
      metadata: buildSubscriptionAuditMeta({
        previous_starts_at: this._subscription?.starts_at ?? null,
        previous_expires_at: this._subscription?.expires_at ?? null,
        new_starts_at: renewal.starts_at,
        new_expires_at: renewal.expires_at,
        months: this._months,
        custom_expires_at: this._payload.custom_expires_at
      })
    })
  }

  private async _buildSuccess(): Promise<void> {
    const renewal = this._renewal!
    this._statusRequest = CONFIG_RENEW_MARKETPLACE_SUBSCRIPTION.RequestStatus.Completed
    this._requestResponse = {
      status: this._statusRequest,
      data: {
        user_id: this._payload.user_id,
        starts_at: renewal.starts_at,
        expires_at: renewal.expires_at,
        previous_expires_at: this._subscription?.expires_at ?? null,
        extended_from_current: renewal.extended_from_current
      }
    }
  }
}
