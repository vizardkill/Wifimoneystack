import { UserDB } from '@/core/auth/db/user.db'
import { MarketplaceClientDB } from '@/core/marketplace/db/marketplace-client.db'

import { trackError } from '@lib/functions/_track_error.function'

import { CONFIG_LIST_MARKETPLACE_CLIENTS } from '@types'

type RequestStatus = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus
type RequestResponse = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestResponse
type Payload = CONFIG_LIST_MARKETPLACE_CLIENTS.Payload

/**
 * Lista consolidada de clientes (rol USER) con estado de acceso y vigencia,
 * para que el admin gestione aprobaciones desde una sola tabla.
 */
export class CLS_ListMarketplaceClients {
  private _payload!: Payload
  private _statusRequest: RequestStatus = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Pending
  private _requestResponse: RequestResponse | null = null

  private _page = 1
  private _perPage = 20
  private _result: Awaited<ReturnType<typeof MarketplaceClientDB.listClients>> = { clients: [], total: 0 }
  private _summary: Awaited<ReturnType<typeof MarketplaceClientDB.summary>> | null = null

  constructor(payload: Payload) {
    this._payload = payload
  }

  public async main(): Promise<RequestResponse> {
    const steps = [this._verifyActorRole, this._fetch, this._buildResponse]

    for (const step of steps) {
      if (this._statusRequest === CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Pending) {
        await step.call(this)
      }
    }

    if (this._requestResponse === null) {
      this._statusRequest = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Error
      this._requestResponse = { error: true, message: 'No se pudo listar los clientes.' }
    }

    return this._requestResponse
  }

  private async _verifyActorRole(): Promise<void> {
    try {
      const actor = await UserDB.getById(this._payload.actor_user_id)
      const hasAccess = actor?.role === 'ADMIN' || actor?.role === 'SUPERADMIN'
      if (!hasAccess) {
        this._statusRequest = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Forbidden
        this._requestResponse = {
          error: true,
          message: 'Sin permisos para ver clientes.',
          status: CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Forbidden
        }
      }
    } catch (err) {
      this._statusRequest = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Error
      this._requestResponse = { error: true, message: 'Error validando permisos del actor.' }
      trackError({ error: err as Error, method: 'CLS_ListMarketplaceClients._verifyActorRole', controller: 'marketplace' })
    }
  }

  private async _fetch(): Promise<void> {
    try {
      this._page = Math.max(1, this._payload.page ?? 1)
      this._perPage = Math.min(Math.max(1, this._payload.per_page ?? 20), 100)

      const [result, summary] = await Promise.all([
        MarketplaceClientDB.listClients({
          search: this._payload.search?.trim() || undefined,
          status: this._payload.status?.trim() || undefined,
          page: this._page,
          per_page: this._perPage
        }),
        MarketplaceClientDB.summary()
      ])

      this._result = result
      this._summary = summary
    } catch (err) {
      this._statusRequest = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Error
      this._requestResponse = { error: true, message: 'Error cargando clientes.' }
      trackError({ error: err as Error, method: 'CLS_ListMarketplaceClients._fetch', controller: 'marketplace' })
    }
  }

  private async _buildResponse(): Promise<void> {
    this._statusRequest = CONFIG_LIST_MARKETPLACE_CLIENTS.RequestStatus.Completed
    this._requestResponse = {
      data: {
        clients: this._result.clients,
        summary: this._summary!,
        total: this._result.total,
        page: this._page,
        per_page: this._perPage
      }
    }
  }
}
