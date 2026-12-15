import type { MarketplaceAccessRequest, MarketplaceUserSubscription } from '@prisma/client'

import { db } from '@/db.server'

export interface MarketplaceClientRow {
  user_id: string
  name: string | null
  email: string
  created_at: Date
  email_verified: boolean
  access_request: Pick<
    MarketplaceAccessRequest,
    'id' | 'status' | 'company_name' | 'business_url' | 'business_type' | 'request_notes' | 'decided_at' | 'created_at' | 'updated_at'
  > | null
  subscription: Pick<MarketplaceUserSubscription, 'status' | 'starts_at' | 'expires_at' | 'updated_at'> | null
}

const ACCESS_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED'] as const

/**
 * Data Access Object para la vista consolidada de clientes del marketplace.
 * Une usuarios (rol USER) con su solicitud de acceso y su vigencia/suscripción.
 */
export class MarketplaceClientDB {
  /**
   * Lista clientes (usuarios con rol USER) con su estado de acceso y vigencia.
   * status:
   *  - PENDING | APPROVED | REJECTED | REVOKED → filtra por estado de solicitud
   *  - NONE → clientes sin solicitud de acceso
   *  - undefined → todos
   */
  static async listClients(params: {
    search?: string
    status?: string
    page: number
    per_page: number
  }): Promise<{ clients: MarketplaceClientRow[]; total: number }> {
    const { search, status, page, per_page } = params
    const skip = (page - 1) * per_page

    const searchWhere = search
      ? {
          OR: [
            { email: { contains: search, mode: 'insensitive' as const } },
            { first_name: { contains: search, mode: 'insensitive' as const } },
            { last_name: { contains: search, mode: 'insensitive' as const } }
          ]
        }
      : {}

    // Restricción de ids por estado de solicitud, si aplica.
    let idConstraint: Record<string, unknown> = {}
    if (status && (ACCESS_STATUSES as readonly string[]).includes(status)) {
      const reqs = await db.marketplaceAccessRequest.findMany({
        where: { status: status as MarketplaceAccessRequest['status'] },
        select: { user_id: true }
      })
      idConstraint = { id: { in: reqs.map((r) => r.user_id) } }
    } else if (status === 'NONE') {
      const reqs = await db.marketplaceAccessRequest.findMany({ select: { user_id: true } })
      idConstraint = { id: { notIn: reqs.map((r) => r.user_id) } }
    }

    const where = { role: 'USER' as const, ...searchWhere, ...idConstraint }

    const [users, total] = await Promise.all([
      db.user.findMany({
        where,
        skip,
        take: per_page,
        orderBy: { created_at: 'desc' },
        select: { id: true, first_name: true, last_name: true, email: true, created_at: true, email_verified: true }
      }),
      db.user.count({ where })
    ])

    const userIds = users.map((u) => u.id)

    const [requests, subscriptions] = await Promise.all([
      db.marketplaceAccessRequest.findMany({
        where: { user_id: { in: userIds } },
        select: {
          id: true,
          user_id: true,
          status: true,
          company_name: true,
          business_url: true,
          business_type: true,
          request_notes: true,
          decided_at: true,
          created_at: true,
          updated_at: true
        }
      }),
      db.marketplaceUserSubscription.findMany({
        where: { user_id: { in: userIds } },
        select: { user_id: true, status: true, starts_at: true, expires_at: true, updated_at: true }
      })
    ])

    const reqMap = new Map(requests.map((r) => [r.user_id, r]))
    const subMap = new Map(subscriptions.map((s) => [s.user_id, s]))

    const clients: MarketplaceClientRow[] = users.map((u) => {
      const req = reqMap.get(u.id)
      const sub = subMap.get(u.id)
      return {
        user_id: u.id,
        name: [u.first_name, u.last_name].filter(Boolean).join(' ') || null,
        email: u.email,
        created_at: u.created_at,
        email_verified: u.email_verified,
        access_request: req
          ? {
              id: req.id,
              status: req.status,
              company_name: req.company_name,
              business_url: req.business_url,
              business_type: req.business_type,
              request_notes: req.request_notes,
              decided_at: req.decided_at,
              created_at: req.created_at,
              updated_at: req.updated_at
            }
          : null,
        subscription: sub ? { status: sub.status, starts_at: sub.starts_at, expires_at: sub.expires_at, updated_at: sub.updated_at } : null
      }
    })

    return { clients, total }
  }

  /**
   * Resumen de KPIs para la cabecera de la vista de clientes.
   */
  static async summary(): Promise<{
    total_clients: number
    pending: number
    approved: number
    rejected: number
    revoked: number
    without_request: number
    active_subscriptions: number
  }> {
    const [totalClients, byStatus, withRequest, activeSubs] = await Promise.all([
      db.user.count({ where: { role: 'USER' } }),
      Promise.all([
        db.marketplaceAccessRequest.count({ where: { status: 'PENDING' } }),
        db.marketplaceAccessRequest.count({ where: { status: 'APPROVED' } }),
        db.marketplaceAccessRequest.count({ where: { status: 'REJECTED' } }),
        db.marketplaceAccessRequest.count({ where: { status: 'REVOKED' } })
      ]),
      db.marketplaceAccessRequest.findMany({ select: { user_id: true } }),
      db.marketplaceUserSubscription.count({ where: { status: 'ACTIVE', expires_at: { gt: new Date() } } })
    ])

    const [pending, approved, rejected, revoked] = byStatus
    const distinctRequestUsers = new Set(withRequest.map((r) => r.user_id)).size

    return {
      total_clients: totalClients,
      pending,
      approved,
      rejected,
      revoked,
      without_request: Math.max(totalClients - distinctRequestUsers, 0),
      active_subscriptions: activeSubs
    }
  }
}
