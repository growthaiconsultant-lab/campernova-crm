import { afterEach, expect, it, vi } from 'vitest'
import * as Sentry from '@sentry/nextjs'
import { Children, isValidElement, type ReactNode } from 'react'
import GlobalError from './global-error'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: (effect: () => void) => effect(),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function findRetry(node: ReactNode): (() => void) | undefined {
  if (!isValidElement(node)) return
  if (node.type === 'button') return node.props.onClick
  return Children.toArray(node.props.children).map(findRetry).find(Boolean)
}

it('registra el error y solo recarga el documento al pulsar, sin remontar el router roto', () => {
  const reload = vi.fn()
  vi.stubGlobal('window', { location: { reload } })
  const error = new Error('router unavailable')
  const reset = vi.fn()
  const props = { error, reset }
  const retry = findRetry(GlobalError(props))

  expect(Sentry.captureException).toHaveBeenCalledWith(error)
  expect(reload).not.toHaveBeenCalled()
  expect(retry).toBeTypeOf('function')
  retry!()
  expect(reload).toHaveBeenCalledTimes(1)
  expect(reset).not.toHaveBeenCalled()
})
