import type { MarketplaceAccessRequest, MarketplaceUserSubscription } from '@prisma/client'
import assert from 'node:assert/strict'
import test from 'node:test'

import { AccessRequestDB } from '@/core/marketplace/db/access-request.db'
import { MarketplaceAuditEventDB } from '@/core/marketplace/db/marketplace-audit-event.db'
import { MarketplaceSubscriptionDB } from '@/core/marketplace/db/marketplace-subscription.db'
import { CLS_DecideMarketplaceAccessRequest } from '@/core/marketplace/services/_decide-access-request.service'
import { CLS_EndMarketplaceSubscription } from '@/core/marketplace/services/_end-subscription.service'
import { CLS_RenewMarketplaceSubscription } from '@/core/marketplace/services/_renew-subscription.service'

import { addMonthsPreservingCalendar, computeRenewal, parsePlanEndDate } from '@lib/helpers/_marketplace-subscription.helper'

import { overrideStaticMethod, withOverrides } from '../helpers/mock-static'

const DAY = 24 * 60 * 60 * 1000

const approvedRequest = (user_id: string): MarketplaceAccessRequest => ({
  id: `req-${user_id}`,
  user_id,
  status: 'APPROVED',
  company_name: null,
  business_url: null,
  business_type: null,
  request_notes: null,
  decision_reason: null,
  decided_by_user_id: 'admin-1',
  decided_at: new Date('2026-01-01T00:00:00.000Z'),
  revoked_at: null,
  created_at: new Date('2026-01-01T00:00:00.000Z'),
  updated_at: new Date('2026-01-01T00:00:00.000Z')
})

const subscription = (user_id: string, starts_at: Date, expires_at: Date): MarketplaceUserSubscription => ({
  id: `sub-${user_id}`,
  user_id,
  status: expires_at.getTime() > Date.now() ? 'ACTIVE' : 'EXPIRED',
  starts_at,
  expires_at,
  renewed_at: null,
  renewed_by_user_id: null,
  created_at: starts_at,
  updated_at: new Date('2026-02-01T00:00:00.000Z')
})

const auditCapture = (sink: string[]): (() => void) =>
  overrideStaticMethod(MarketplaceAuditEventDB, 'create', async (input) => {
    sink.push(input.action)
    return {
      id: `audit-${sink.length}`,
      actor_user_id: input.actor_user_id,
      target_user_id: input.target_user_id ?? null,
      app_id: null,
      action: input.action,
      reason: input.reason ?? null,
      metadata: null,
      created_at: new Date()
    }
  })

test('computeRenewal suma la duración al vencimiento actual cuando el plan sigue activo', () => {
  const now = new Date('2026-12-14T12:00:00.000Z')
  const current = { starts_at: new Date('2026-07-01T00:00:00.000Z'), expires_at: new Date('2027-01-10T00:00:00.000Z') }

  const result = computeRenewal({ now, current, months: 3 })

  assert.equal(result.extended_from_current, true)
  assert.equal(result.starts_at.getTime(), current.starts_at.getTime())
  assert.equal(result.expires_at.getTime(), addMonthsPreservingCalendar(current.expires_at, 3).getTime())
})

test('computeRenewal cuenta desde hoy cuando el plan ya venció', () => {
  const now = new Date('2026-12-14T12:00:00.000Z')
  const current = { starts_at: new Date('2026-01-01T00:00:00.000Z'), expires_at: new Date('2026-07-01T00:00:00.000Z') }

  const result = computeRenewal({ now, current, months: 1 })

  assert.equal(result.extended_from_current, false)
  assert.equal(result.starts_at.getTime(), now.getTime())
  assert.equal(result.expires_at.getTime(), addMonthsPreservingCalendar(now, 1).getTime())
})

test('parsePlanEndDate interpreta la fecha como fin del día en Colombia y rechaza formatos inválidos', () => {
  assert.equal(parsePlanEndDate('2027-03-15')?.toISOString(), '2027-03-16T04:59:59.999Z')
  assert.equal(parsePlanEndDate('15/03/2027'), null)
  assert.equal(parsePlanEndDate(''), null)
})

test('CLS_RenewMarketplaceSubscription extiende un plan activo y registra auditoría', async () => {
  const userId = 'user-renew-1'
  const current = subscription(userId, new Date(Date.now() - 30 * DAY), new Date(Date.now() + 20 * DAY))
  const audits: string[] = []
  let savedExpiresAt: Date | null = null

  const restores = [
    overrideStaticMethod(AccessRequestDB, 'findByUserId', async () => approvedRequest(userId)),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => current),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'updatePeriodIfCurrent', async (params) => {
      savedExpiresAt = params.expires_at
      assert.equal(params.status, 'ACTIVE')
      assert.equal(params.mark_renewed, true)
      return { updated: true, record: { ...current, expires_at: params.expires_at } }
    }),
    auditCapture(audits)
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_RenewMarketplaceSubscription({
      user_id: userId,
      actor_user_id: 'admin-1',
      months: 6,
      expected_updated_at: current.updated_at
    }).main()

    assert.equal(result.error, undefined)
    assert.equal(result.data?.extended_from_current, true)
    assert.equal(savedExpiresAt!.getTime(), addMonthsPreservingCalendar(current.expires_at, 6).getTime())
    assert.deepEqual(audits, ['SUBSCRIPTION_RENEWED'])
  })
})

test('CLS_RenewMarketplaceSubscription crea el plan si el cliente aprobado no tenía uno', async () => {
  const userId = 'user-renew-2'
  let created = false

  const restores = [
    overrideStaticMethod(AccessRequestDB, 'findByUserId', async () => approvedRequest(userId)),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => null),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'resetPeriod', async (params) => {
      created = true
      return subscription(userId, params.starts_at, params.expires_at)
    }),
    auditCapture([])
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_RenewMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1', months: 12 }).main()
    assert.equal(result.error, undefined)
    assert.equal(created, true)
  })
})

test('CLS_RenewMarketplaceSubscription rechaza duraciones no permitidas, fechas pasadas y clientes no aprobados', async () => {
  const userId = 'user-renew-3'

  const badMonths = await new CLS_RenewMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1', months: 2 }).main()
  assert.equal(badMonths.status, 'invalid_input')

  const pastDate = await new CLS_RenewMarketplaceSubscription({
    user_id: userId,
    actor_user_id: 'admin-1',
    custom_expires_at: new Date(Date.now() - DAY)
  }).main()
  assert.equal(pastDate.status, 'invalid_input')

  const both = await new CLS_RenewMarketplaceSubscription({
    user_id: userId,
    actor_user_id: 'admin-1',
    months: 3,
    custom_expires_at: new Date(Date.now() + 10 * DAY)
  }).main()
  assert.equal(both.status, 'invalid_input')

  const restores = [overrideStaticMethod(AccessRequestDB, 'findByUserId', async () => ({ ...approvedRequest(userId), status: 'REVOKED' as const }))]
  await withOverrides(restores, async () => {
    const revoked = await new CLS_RenewMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1', months: 3 }).main()
    assert.equal(revoked.status, 'not_approved')
  })
})

test('CLS_RenewMarketplaceSubscription retorna conflicto si la vigencia cambió (first-write-wins)', async () => {
  const userId = 'user-renew-4'
  const current = subscription(userId, new Date(Date.now() - 30 * DAY), new Date(Date.now() + 20 * DAY))
  const audits: string[] = []

  const restores = [
    overrideStaticMethod(AccessRequestDB, 'findByUserId', async () => approvedRequest(userId)),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => current),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'updatePeriodIfCurrent', async () => ({ updated: false, record: null })),
    auditCapture(audits)
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_RenewMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1', months: 1 }).main()
    assert.equal(result.status, 'conflict')
    assert.deepEqual(audits, [])
  })
})

test('CLS_EndMarketplaceSubscription vence el plan hoy y registra auditoría; falla si ya estaba vencido', async () => {
  const userId = 'user-end-1'
  const active = subscription(userId, new Date(Date.now() - 30 * DAY), new Date(Date.now() + 60 * DAY))
  const audits: string[] = []
  let savedStatus: string | null = null

  const restores = [
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => active),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'updatePeriodIfCurrent', async (params) => {
      savedStatus = params.status
      assert.ok(params.expires_at.getTime() <= Date.now())
      return { updated: true, record: { ...active, status: 'EXPIRED' as const, expires_at: params.expires_at } }
    }),
    auditCapture(audits)
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_EndMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1' }).main()
    assert.equal(result.error, undefined)
    assert.equal(savedStatus, 'EXPIRED')
    assert.deepEqual(audits, ['SUBSCRIPTION_ENDED'])
  })

  const expired = subscription(userId, new Date(Date.now() - 200 * DAY), new Date(Date.now() - DAY))
  await withOverrides([overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => expired)], async () => {
    const result = await new CLS_EndMarketplaceSubscription({ user_id: userId, actor_user_id: 'admin-1' }).main()
    assert.equal(result.status, 'already_expired')
  })
})

test('reaprobar un cliente revocado con plan vencido arranca una vigencia nueva de 6 meses desde hoy', async () => {
  const userId = 'user-reapprove-1'
  const revoked = { ...approvedRequest(userId), status: 'REVOKED' as const }
  const expired = subscription(userId, new Date(Date.now() - 300 * DAY), new Date(Date.now() - 10 * DAY))
  let reset: { starts_at: Date; expires_at: Date } | null = null

  const restores = [
    overrideStaticMethod(AccessRequestDB, 'findById', async () => revoked),
    overrideStaticMethod(AccessRequestDB, 'updateDecisionIfCurrent', async () => ({ updated: true, record: { ...revoked, status: 'APPROVED' as const } })),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => expired),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'resetPeriod', async (params) => {
      reset = { starts_at: params.starts_at, expires_at: params.expires_at }
      return subscription(userId, params.starts_at, params.expires_at)
    }),
    auditCapture([])
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_DecideMarketplaceAccessRequest({ request_id: revoked.id, actor_user_id: 'admin-1', decision: 'APPROVED' }).main()
    assert.equal(result.error, undefined)
    assert.ok(reset)
    const { starts_at, expires_at } = reset
    assert.ok(Math.abs(starts_at.getTime() - Date.now()) < 5000)
    assert.equal(expires_at.getTime(), addMonthsPreservingCalendar(starts_at, 6).getTime())
  })
})

test('reaprobar con plan todavía vigente conserva la vigencia existente', async () => {
  const userId = 'user-reapprove-2'
  const revoked = { ...approvedRequest(userId), status: 'REVOKED' as const }
  const active = subscription(userId, new Date(Date.now() - 30 * DAY), new Date(Date.now() + 30 * DAY))
  let resetCalled = false

  const restores = [
    overrideStaticMethod(AccessRequestDB, 'findById', async () => revoked),
    overrideStaticMethod(AccessRequestDB, 'updateDecisionIfCurrent', async () => ({ updated: true, record: { ...revoked, status: 'APPROVED' as const } })),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'findByUserId', async () => active),
    overrideStaticMethod(MarketplaceSubscriptionDB, 'resetPeriod', async (params) => {
      resetCalled = true
      return subscription(userId, params.starts_at, params.expires_at)
    }),
    auditCapture([])
  ]

  await withOverrides(restores, async () => {
    const result = await new CLS_DecideMarketplaceAccessRequest({ request_id: revoked.id, actor_user_id: 'admin-1', decision: 'APPROVED' }).main()
    assert.equal(result.error, undefined)
    assert.equal(resetCalled, false)
  })
})
