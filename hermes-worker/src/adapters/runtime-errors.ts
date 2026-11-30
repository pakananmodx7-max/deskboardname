/**
 * A runtime can answer HTTP 200 with its PROVIDER'S ERROR as the reply text
 * ("API call failed … HTTP 429 …"). Reported as a normal answer, the job
 * would be "succeeded" and the teacher would read an error as if the
 * assistant had said it. This file tells such a reply from an answer and
 * sorts it into: try again later, or do not.
 *
 * Deliberately narrow: a reply counts as an error only when it carries BOTH
 * an error signature and a strong marker of a failed call, and is short.
 * A real answer that merely mentions a status code passes through.
 * Nothing of the provider's text is kept: the queue stores only the class.
 */

export interface RuntimeFailure {
  code: 'provider_quota' | 'provider_rate_limited' | 'provider_unavailable' | 'provider_auth' | 'provider_error'
  /** another attempt may succeed without anyone doing anything */
  retryable: boolean
  /** safe to store and log: contains nothing the provider said */
  message: string
}

const MAX_ERROR_LENGTH = 2000
const STRONG =
  /(API call failed|after \d+ (retries|attempts)|Error code:\s*\d{3}|RESOURCE_EXHAUSTED|"error"\s*:\s*[{"]|^\s*(?:⚠️|❌|\[)?\s*(?:error|provider error|request failed|model error)\b|spending cap|exceeded your current quota|quota exceeded)/im
const SIGNATURE =
  /(API call failed|provider|Error code:\s*\d{3}|HTTP\s*[45]\d\d|status(?: code)?\s*[:=]?\s*[45]\d\d|\b(?:429|401|403|500|502|503|504|529)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|rate.?limit|quota|spending cap|billing|overloaded|timed? ?out)/i

// a cap or a billing state: waiting a few seconds changes nothing, and retrying could only cost money
const QUOTA = /(spending cap|spend cap|monthly (?:spend|limit|cap|budget)|billing|payment|insufficient (?:credit|balance|funds|quota)|credit balance|exceeded your current quota|free tier|per ?day|daily (?:limit|quota)|limit:\s*0\b)/i
const RATE = /(\b429\b|RESOURCE_EXHAUSTED|rate.?limit|too many requests|quota)/i
const AUTH = /(\b401\b|\b403\b|UNAUTHENTICATED|PERMISSION_DENIED|invalid api key|api key not valid|unauthorized|forbidden)/i
const UNAVAILABLE = /(\b50[0234]\b|\b529\b|UNAVAILABLE|overloaded|timed? ?out|DEADLINE_EXCEEDED|connection (?:reset|refused|error)|temporarily)/i

const FAILURES: Record<RuntimeFailure['code'], Omit<RuntimeFailure, 'code'>> = {
  provider_quota: { retryable: false, message: 'the model provider refused the call: quota, spending cap or billing' },
  provider_rate_limited: { retryable: true, message: 'the model provider is rate limiting' },
  provider_unavailable: { retryable: true, message: 'the model provider is unavailable or timed out' },
  provider_auth: { retryable: false, message: 'the model provider rejected the runtime\'s credentials' },
  provider_error: { retryable: false, message: 'the model provider returned an error' },
}

const failure = (code: RuntimeFailure['code']): RuntimeFailure => ({ code, ...FAILURES[code] })

/** Which kind of provider failure a piece of error text describes. */
export function classifyProviderError(text: string): RuntimeFailure {
  if (QUOTA.test(text)) return failure('provider_quota')
  if (RATE.test(text)) return failure('provider_rate_limited')
  if (AUTH.test(text)) return failure('provider_auth')
  if (UNAVAILABLE.test(text)) return failure('provider_unavailable')
  return failure('provider_error')
}

/** null = a normal answer. */
export function providerErrorInReply(text: string): RuntimeFailure | null {
  if (text.length > MAX_ERROR_LENGTH) return null
  if (!STRONG.test(text) || !SIGNATURE.test(text)) return null
  return classifyProviderError(text)
}
