import type { MarketplaceSubscriptionStatus, MarketplaceUserSubscription } from '@prisma/client'

import { db } from '@/db.server'

export class MarketplaceSubscriptionDB {
  static async findByUserId(user_id: string): Promise<MarketplaceUserSubscription | null> {
    return db.marketplaceUserSubscription.findUnique({ where: { user_id } })
  }

  static async createFromApproval(params: { user_id: string; starts_at: Date; expires_at: Date }): Promise<MarketplaceUserSubscription> {
    return db.marketplaceUserSubscription.create({
      data: {
        user_id: params.user_id,
        status: 'ACTIVE',
        starts_at: params.starts_at,
        expires_at: params.expires_at
      }
    })
  }

  static async updateStatus(params: { user_id: string; status: MarketplaceSubscriptionStatus }): Promise<MarketplaceUserSubscription | null> {
    try {
      return await db.marketplaceUserSubscription.update({
        where: { user_id: params.user_id },
        data: {
          status: params.status
        }
      })
    } catch {
      return null
    }
  }

  /**
   * Crea o reemplaza la vigencia del usuario (reaprobación con plan vencido o inexistente).
   */
  static async resetPeriod(params: { user_id: string; starts_at: Date; expires_at: Date; actor_user_id: string }): Promise<MarketplaceUserSubscription> {
    return db.marketplaceUserSubscription.upsert({
      where: { user_id: params.user_id },
      create: {
        user_id: params.user_id,
        status: 'ACTIVE',
        starts_at: params.starts_at,
        expires_at: params.expires_at,
        renewed_at: new Date(),
        renewed_by_user_id: params.actor_user_id
      },
      update: {
        status: 'ACTIVE',
        starts_at: params.starts_at,
        expires_at: params.expires_at,
        renewed_at: new Date(),
        renewed_by_user_id: params.actor_user_id
      }
    })
  }

  /**
   * Actualiza el periodo de vigencia con guarda de concurrencia (first-write-wins).
   * Si `expected_updated_at` no coincide, no actualiza y retorna updated=false.
   */
  static async updatePeriodIfCurrent(params: {
    user_id: string
    status: MarketplaceSubscriptionStatus
    starts_at: Date
    expires_at: Date
    actor_user_id: string
    expected_updated_at?: Date
    mark_renewed: boolean
  }): Promise<{ updated: boolean; record: MarketplaceUserSubscription | null }> {
    const result = await db.marketplaceUserSubscription.updateMany({
      where: {
        user_id: params.user_id,
        ...(params.expected_updated_at ? { updated_at: params.expected_updated_at } : {})
      },
      data: {
        status: params.status,
        starts_at: params.starts_at,
        expires_at: params.expires_at,
        ...(params.mark_renewed ? { renewed_at: new Date(), renewed_by_user_id: params.actor_user_id } : {})
      }
    })

    if (result.count === 0) {
      return { updated: false, record: null }
    }

    return { updated: true, record: await this.findByUserId(params.user_id) }
  }
}
