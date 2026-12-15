import { MarketplaceSubscriptionDB } from '@/core/marketplace/db/marketplace-subscription.db'

import { trackError } from '@lib/functions/_track_error.function'
import { buildSubscriptionAuditMeta, writeMarketplaceAuditEvent } from '@lib/helpers/_marketplace-audit.helper'

import { CONFIG_END_MARKETPLACE_SUBSCRIPTION } from '@types'

type RequestStatus = CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus
type RequestResponse = CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestResponse
type Payload = CONFIG_END_MARKETPLACE_SUBSCRIPTION.Payload

/**
 * Retira el plan de un cliente: la vigencia vence de inmediato.
 * El acceso sigue APPROVED, así que el admin puede renovarlo después sin reaprobar.
 * Para bloquear al cliente de forma definitiva se usa la revocación de acceso.
 */
export class CLS_EndMarketplaceSubscription {
  private _payload!: Payload
  private _statusRequest: RequestStatus = CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Pending
  private _requestResponse: RequestResponse | null = null

  private _now = new Date()
  private _subscription: Awaited<ReturnType<typeof MarketplaceSubscriptionDB.findByUserId>> = null

  constructor(payload: Payload) {
    this._payload = payload
  }

  public async main(): Promise<RequestResponse> {
    const steps = [this._fetchSubscription, this._applyEnd, this._writeAudit, this._buildSuccess]

    for (const step of steps) {
      if (this._statusRequest === CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Pending) {
        await step.call(this)
      }
    }

    if (this._requestResponse === null) {
      this._statusRequest = CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error
      this._requestResponse = { error: true, message: 'No se pudo finalizar la vigencia.' }
    }

    return this._requestResponse
  }

  private _fail(status: RequestStatus, message: string): void {
    this._statusRequest = status
    this._requestResponse = { error: true, message, status }
  }

  private async _fetchSubscription(): Promise<void> {
    try {
      this._subscription = await MarketplaceSubscriptionDB.findByUserId(this._payload.user_id)
      if (!this._subscription) {
        this._fail(CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.NotFound, 'El cliente no tiene un plan registrado.')
        return
      }
      if (this._subscription.expires_at.getTime() <= this._now.getTime()) {
        this._fail(CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.AlreadyExpired, 'El plan del cliente ya está vencido.')
      }
    } catch (err) {
      this._fail(CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error, 'Error consultando la vigencia del cliente.')
      trackError({ error: err as Error, method: 'CLS_EndMarketplaceSubscription._fetchSubscription', controller: 'marketplace' })
    }
  }

  private async _applyEnd(): Promise<void> {
    try {
      const result = await MarketplaceSubscriptionDB.updatePeriodIfCurrent({
        user_id: this._payload.user_id,
        status: 'EXPIRED',
        starts_at: this._subscription!.starts_at,
        expires_at: this._now,
        actor_user_id: this._payload.actor_user_id,
        expected_updated_at: this._payload.expected_updated_at,
        mark_renewed: false
      })

      if (!result.updated) {
        this._fail(
          CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Conflict,
          'La vigencia cambió mientras la editabas. Recarga la lista e inténtalo de nuevo.'
        )
      }
    } catch (err) {
      this._fail(CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Error, 'Error finalizando la vigencia.')
      trackError({ error: err as Error, method: 'CLS_EndMarketplaceSubscription._applyEnd', controller: 'marketplace' })
    }
  }

  private async _writeAudit(): Promise<void> {
    await writeMarketplaceAuditEvent({
      actor_user_id: this._payload.actor_user_id,
      target_user_id: this._payload.user_id,
      action: 'SUBSCRIPTION_ENDED',
      reason: this._payload.reason,
      metadata: buildSubscriptionAuditMeta({
        previous_starts_at: this._subscription!.starts_at,
        previous_expires_at: this._subscription!.expires_at,
        new_starts_at: this._subscription!.starts_at,
        new_expires_at: this._now
      })
    })
  }

  private async _buildSuccess(): Promise<void> {
    this._statusRequest = CONFIG_END_MARKETPLACE_SUBSCRIPTION.RequestStatus.Completed
    this._requestResponse = {
      status: this._statusRequest,
      data: {
        user_id: this._payload.user_id,
        expires_at: this._now,
        previous_expires_at: this._subscription!.expires_at
      }
    }
  }
}
