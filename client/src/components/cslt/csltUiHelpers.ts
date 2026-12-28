import type { CsltCaseStatus } from '@gksk/shared';

export function isCsltEditableStatus(status: CsltCaseStatus): boolean {
  return status === 'invalid' || status === 'unsent' || status === 'failed';
}

export function isCsltCheckoutEligibleStatus(status: CsltCaseStatus): boolean {
  return status === 'sent' || status === 'extended';
}
