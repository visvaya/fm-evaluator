import { computeLDC } from '@/computing/ldc';
import { checkOrderConsistency, findLeaguesWithSameLDC } from '@/computing/ldcUtils';
import { type BasketProblem, ldcSettings, type OrderProblem } from '@/config/ldcConfig';

declare global {
  interface Window {
    ldcBasketProblems?: BasketProblem[];
    ldcOrderProblems?: OrderProblem[];
  }
}

export function calculateLDC(): void {
  computeLDC();
  if (ldcSettings.model === 'basket') {
    detectBasketModelProblems();
  }
  validateLeagueOrder();
}

export function detectBasketModelProblems(): void {
  const problems = findLeaguesWithSameLDC();
  window.ldcBasketProblems = problems;
}

export function validateLeagueOrder(): void {
  const orderProblems = checkOrderConsistency(ldcSettings.leagues);
  window.ldcOrderProblems = orderProblems;
}
