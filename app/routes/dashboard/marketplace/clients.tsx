import type { JSX } from 'react'

import { type ActionFunctionArgs, data, type LoaderFunctionArgs, redirect } from 'react-router'
import { useActionData, useLoaderData, useNavigation } from 'react-router'

import { MarketplaceAdminClientsShell } from '@modules/marketplace/admin/clients'

export async function loader({ request }: LoaderFunctionArgs) {
  const { getSession } = await import('@/core/auth/cookie.server')
  const { verifyUserToken } = await import('@/core/auth/verify_token.server')
  const { CLS_ListMarketplaceClients } = await import('@/core/marketplace/marketplace.server')

  const session = await getSession(request.headers.get('Cookie'))
  const token = typeof session.get('token') === 'string' ? (session.get('token') as string) : ''
  const user = token ? verifyUserToken(token) : null

  if (!user) {
    throw redirect('/login')
  }
  const hasMarketplaceAdminAccess = user.role === 'ADMIN' || user.role === 'SUPERADMIN'
  if (!hasMarketplaceAdminAccess) {
    throw redirect('/dashboard')
  }

  const url = new URL(request.url)
  const statusFilter = url.searchParams.get('status') ?? ''
  const search = url.searchParams.get('q') ?? ''
  const page = Number(url.searchParams.get('page') ?? '1')

  const result = await new CLS_ListMarketplaceClients({
    actor_user_id: user.id,
    status: statusFilter || undefined,
    search: search || undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
    per_page: 20
  }).main()

  return data({
    clients: result.data?.clients ?? [],
    summary: result.data?.summary ?? null,
    total: result.data?.total ?? 0,
    page: result.data?.page ?? 1,
    per_page: result.data?.per_page ?? 20,
    status_filter: statusFilter,
    search,
    error: result.error ? (result.message ?? 'No se pudieron listar los clientes.') : null
  })
}

export async function action({ request }: ActionFunctionArgs) {
  const { getSession } = await import('@/core/auth/cookie.server')
  const { verifyUserToken } = await import('@/core/auth/verify_token.server')
  const { CLS_DecideMarketplaceAccessRequest, CLS_RevokeMarketplaceAccess, CLS_RenewMarketplaceSubscription, CLS_EndMarketplaceSubscription } =
    await import('@/core/marketplace/marketplace.server')
  const { parsePlanEndDate } = await import('@lib/helpers/_marketplace-subscription.helper')

  const session = await getSession(request.headers.get('Cookie'))
  const token = typeof session.get('token') === 'string' ? (session.get('token') as string) : ''
  const user = token ? verifyUserToken(token) : null

  if (!user) {
    throw redirect('/login')
  }
  const hasMarketplaceAdminAccess = user.role === 'ADMIN' || user.role === 'SUPERADMIN'
  if (!hasMarketplaceAdminAccess) {
    return data({ error: true, message: 'Sin permisos.' }, { status: 403 })
  }

  const formData = await request.formData()
  const intent = formData.get('intent') as string
  const request_id = formData.get('request_id') as string
  const reason = (formData.get('reason') as string | null) ?? ''
  const expectedUpdatedAtRaw = formData.get('expected_updated_at') as string | null
  const expectedUpdatedAtCandidate = expectedUpdatedAtRaw ? new Date(expectedUpdatedAtRaw) : undefined
  const expected_updated_at = expectedUpdatedAtCandidate && !Number.isNaN(expectedUpdatedAtCandidate.getTime()) ? expectedUpdatedAtCandidate : undefined
  const user_id = (formData.get('user_id') as string | null) ?? ''

  let result: { error?: boolean; message?: string; status?: string } | null = null
  let successMessage: string | null = null

  if (intent === 'renew') {
    const planMode = formData.get('plan_mode') as string | null
    const monthsRaw = Number(formData.get('months'))
    const customRaw = formData.get('custom_expires_at') as string | null
    const custom_expires_at = planMode === 'custom' ? parsePlanEndDate(customRaw) : null

    if (planMode === 'custom' && !custom_expires_at) {
      return data({ error: true, message: 'Indica una fecha de vencimiento válida.' }, { status: 400 })
    }

    const renewResult = await new CLS_RenewMarketplaceSubscription({
      user_id,
      actor_user_id: user.id,
      months: planMode === 'custom' ? undefined : monthsRaw,
      custom_expires_at: custom_expires_at ?? undefined,
      reason,
      expected_updated_at
    }).main()
    result = renewResult
    if (renewResult.data) {
      const until = renewResult.data.expires_at.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Bogota' })
      successMessage = `Plan renovado. Vigente hasta el ${until}.`
    }
  } else if (intent === 'end_plan') {
    result = await new CLS_EndMarketplaceSubscription({ user_id, actor_user_id: user.id, reason, expected_updated_at }).main()
    successMessage = 'Vigencia finalizada. El cliente ya no puede usar el marketplace hasta que renueves su plan.'
  } else if (intent === 'revoke') {
    result = await new CLS_RevokeMarketplaceAccess({ request_id, actor_user_id: user.id, reason, expected_updated_at }).main()
  } else if (intent === 'approve' || intent === 'reject') {
    result = await new CLS_DecideMarketplaceAccessRequest({
      request_id,
      actor_user_id: user.id,
      decision: intent === 'approve' ? 'APPROVED' : 'REJECTED',
      reason,
      expected_updated_at
    }).main()
  } else {
    return data({ error: true, message: 'Acción no soportada.' }, { status: 400 })
  }

  if (result.error) {
    const isConflict = result.status === 'conflict'
    return data(
      {
        error: true,
        message: result.message ?? (isConflict ? 'El cliente fue actualizado por otro administrador.' : 'No se pudo completar la acción.'),
        status: result.status
      },
      { status: isConflict ? 409 : 400 }
    )
  }

  if (successMessage) {
    return data({ error: false, message: successMessage })
  }

  return redirect(request.url)
}

export default function AdminMarketplaceClientsPage(): JSX.Element {
  const { clients, summary, total, page, per_page, status_filter, search, error } = useLoaderData<typeof loader>()
  const actionData = useActionData<typeof action>()
  const navigation = useNavigation()
  const isSubmitting = navigation.state === 'submitting'
  const actionError = actionData?.error === true ? (typeof actionData.message === 'string' ? actionData.message : 'No se pudo completar la acción.') : null
  const actionSuccess = actionData?.error === false && typeof actionData.message === 'string' ? actionData.message : null

  return (
    <MarketplaceAdminClientsShell
      clients={clients}
      summary={summary}
      total={total}
      page={page}
      perPage={per_page}
      statusFilter={status_filter}
      search={search}
      loaderError={error}
      actionError={actionError}
      actionSuccess={actionSuccess}
      isSubmitting={isSubmitting}
    />
  )
}
