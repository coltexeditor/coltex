// Ported from PilotDeck (https://github.com/OpenBMB/PilotDeck), AGPL-3.0.
// Upstream: src/router/health/ProviderHealthTracker.ts @ 52660d5
// ColTex: tracks the last error per provider for the admin page, drops the
// success-rate window and the unused helpers, and uses ColTex's thresholds.

export type ProviderHealthState = 'healthy' | 'degraded' | 'open' | 'half_open'

/** Consecutive failures before a provider counts as degraded, and before requests go elsewhere. */
const DEGRADE_THRESHOLD = 2
const OPEN_THRESHOLD = 3
/** How long requests go elsewhere before one is let through to try again. */
const OPEN_DURATION_MS = 60_000

type ProviderRecord = {
  state: ProviderHealthState
  consecutiveFailures: number
  /** When the circuit was opened. */
  openedAt: number
  lastError: string | null
  lastErrorAt: number | null
}

/**
 * A circuit breaker per provider, for the instance's shared credentials:
 *   healthy  → degraded  after DEGRADE_THRESHOLD consecutive failures
 *   degraded → open      after OPEN_THRESHOLD consecutive failures
 *   open     → half_open after OPEN_DURATION_MS (one request may try again)
 *   half_open → healthy on success, open on failure
 * In memory: a restart starts everyone healthy again.
 */
class Circuits {
  private readonly records = new Map<string, ProviderRecord>()
  protected readonly openDurationMs: number

  constructor(options?: { openDurationMs?: number }) {
    this.openDurationMs = options?.openDurationMs ?? OPEN_DURATION_MS
  }

  private record(providerId: string): ProviderRecord {
    let rec = this.records.get(providerId)
    if (!rec) {
      rec = { state: 'healthy', consecutiveFailures: 0, openedAt: 0, lastError: null, lastErrorAt: null }
      this.records.set(providerId, rec)
    }
    return rec
  }

  recordSuccess(providerId: string): void {
    const rec = this.record(providerId)
    rec.consecutiveFailures = 0
    rec.state = 'healthy'
  }

  recordFailure(providerId: string, error: string): void {
    const rec = this.record(providerId)
    rec.consecutiveFailures++
    rec.lastError = error.slice(0, 500)
    rec.lastErrorAt = Date.now()
    if (rec.state === 'half_open' || rec.consecutiveFailures >= OPEN_THRESHOLD) {
      if (rec.state !== 'open') {
        rec.state = 'open'
        rec.openedAt = Date.now()
      }
    } else if (rec.consecutiveFailures >= DEGRADE_THRESHOLD && rec.state === 'healthy') {
      rec.state = 'degraded'
    }
  }

  state(providerId: string): ProviderHealthState {
    const rec = this.records.get(providerId)
    if (!rec) return 'healthy'
    if (rec.state === 'open' && Date.now() - rec.openedAt >= this.openDurationMs) rec.state = 'half_open'
    return rec.state
  }

  /** Requests should go elsewhere for now. */
  isOpen(providerId: string): boolean {
    return this.state(providerId) === 'open'
  }

  snapshot(providerId: string): { state: ProviderHealthState; failures: number; lastError: string | null; lastErrorAt: string | null } {
    const rec = this.records.get(providerId)
    return {
      state: this.state(providerId),
      failures: rec?.consecutiveFailures ?? 0,
      lastError: rec?.lastError ?? null,
      lastErrorAt: rec?.lastErrorAt ? new Date(rec.lastErrorAt).toISOString() : null,
    }
  }

  reset(providerId: string): void {
    this.records.delete(providerId)
  }
}

const unsupportedTools = /(?:does not support|unsupported|not support).{0,50}(?:tools?|function calling)|(?:tools?|tool calling|function calling).{0,50}(?:not supported|unsupported)|no endpoints.{0,50}tool/i

export class ProviderHealth extends Circuits {
  private readonly models = new Map<string, Circuits>()
  private readonly toolFailures = new Map<string, Map<string, number>>()

  unavailable(model: ModelKey, tools = false): boolean {
    return this.isOpen(model.provider) || !!this.models.get(model.provider)?.isOpen(model.id)
      || (tools && (this.toolFailures.get(model.provider)?.get(model.id) ?? 0) > Date.now())
  }

  outcome(model: ModelKey, outcome: 'ok' | 'error' | 'aborted', error = 'Request failed', tools = false): FailureScope | undefined {
    if (outcome === 'ok') {
      this.recordSuccess(model.provider)
      this.models.get(model.provider)?.recordSuccess(model.id)
      if (tools) this.toolFailures.get(model.provider)?.delete(model.id)
    } else if (outcome === 'error') {
      const scope = failureScope(error)
      if (scope === 'provider' || scope === 'billing') this.recordFailure(model.provider, error)
      if (scope === 'model' && tools && unsupportedTools.test(error)) {
        // The same model may still be a perfectly good text-only judge.
        const failures = this.toolFailures.get(model.provider) ?? new Map<string, number>()
        failures.set(model.id, Date.now() + OPEN_DURATION_MS)
        this.toolFailures.set(model.provider, failures)
      } else if (scope === 'model') {
        const tracker = this.models.get(model.provider) ?? new Circuits({ openDurationMs: this.openDurationMs })
        tracker.recordFailure(model.id, error)
        this.models.set(model.provider, tracker)
      }
      return scope
    }
    return undefined
  }

  override reset(providerId: string): void {
    super.reset(providerId)
    this.models.delete(providerId)
    this.toolFailures.delete(providerId)
  }
}

type ModelKey = { provider: string; id: string }
export type FailureScope = 'request' | 'model' | 'provider' | 'billing'

/** Pi exposes a string, often an HTTP status followed by a provider JSON
 * error. A request-specific limit must not take down an entire gateway. */
export function failureScope(error: string): FailureScope {
  const msg = error.slice(0, 4096).trim().toLowerCase()
  const status = Number(/^(?:(?:error:\s*|http(?: error)?\s*))?(\d{3})\b/.exec(msg)?.[1]
    ?? /["']?(?:status(?:code)?|code)["']?\s*[:=]\s*["']?(\d{3})\b/.exec(msg)?.[1])
  if (/cancelled|canceled|aborted|context[_ ](?:length|window)|too (?:many tokens|long)|maximum.*tokens|fewer max_tokens|can only afford|content[_ ](?:filter|policy)|safety policy|invalid image|image.*too large/.test(msg)) return 'request'
  if (status === 402 || /insufficient[_ ](?:quota|credits|balance)|billing_error|out of credits/.test(msg)) return 'billing'
  if (status === 401 || /invalid[_ ]api[_ ]key|authentication_error|invalid token|econnrefused|enotfound|eai_again|connection refused|fetch failed/.test(msg)) return 'provider'
  if (unsupportedTools.test(msg) || status === 403 || status === 404 || /model[_ ](?:not|unavailable|overloaded)|no endpoints|(?:unsupported|does not support).*(?:tool|image)|(?:tool|image).*(?:not supported|unsupported)|rate limit.*model/.test(msg)) return 'model'
  if (status === 429 || status >= 500 || /rate limit|service unavailable/.test(msg)) return 'provider'
  if (status === 408 || /timeout|timed out|overloaded|econnreset|connection error|network_error/.test(msg)) return 'model'
  // Do not replay unknown failures, malformed requests or local adapter errors.
  return 'request'
}
